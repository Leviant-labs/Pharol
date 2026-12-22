import { cleanMarkdownSnippet, decodeHtmlEntities } from '../../search-engine';
import { getDisplayUrl } from '../../search/fusion';
import {
  acquirePacerSlot,
  AI_PAGE1_FETCH_COUNT,
  QUOTA_429_MS,
  UPSTREAM_5XX_MS,
} from '../../search/runtime';
import type { ReaderContent, SearchResult } from '../../search-types';
import { getRuntimeStores, sha256Prefix12 } from '../../server-cache';
import { callMcpTool, fetchWithDeadline } from '../http';
import type {
  AdapterExecutionContext,
  ProviderAdapter,
  ProviderOutcome,
  ReaderAdapter,
} from '../types';
import { markdownToReaderContent } from './reader-helper';

const PARALLEL_SEARCH_MCP_URL = 'https://search.parallel.ai/mcp';
const PARALLEL_IMAGE_MCP_URL = 'https://mcp.parallel.ai/mcp';
const PARALLEL_DEFAULT_TIMEOUT_MS = 6_000;
const MIN_REINIT_BUDGET_MS = 1_500;

function sessionStoreKey(endpoint: string, apiKey?: string): string {
  return `${endpoint}:${apiKey ? `keyed:${sha256Prefix12(apiKey)}` : 'keyless'}`;
}

async function initializeParallelSession(
  endpoint: string,
  headers: Record<string, string>,
  timeoutMs: number,
  signal?: AbortSignal
): Promise<string | null> {
  // Session handshake does not consume a search pacer slot; `callParallelSessionTool`
  // reserves the single pacer slot right before the actual `tools/call`.
  const initRes = await fetchWithDeadline(
    endpoint,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        ...headers,
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: {
          protocolVersion: '2024-11-05',
          capabilities: {},
          clientInfo: { name: 'pharol', version: '1.0' },
        },
      }),
    },
    Math.min(2_500, timeoutMs),
    signal
  );

  if (!initRes.ok) return null;
  return initRes.headers.get('mcp-session-id');
}

async function getOrInitParallelSessionId(
  endpoint: string,
  headers: Record<string, string>,
  apiKey: string | undefined,
  timeoutMs: number,
  signal?: AbortSignal
): Promise<string | null> {
  const { parallelSessions } = getRuntimeStores();
  const key = sessionStoreKey(endpoint, apiKey);
  let state = parallelSessions.get(key);
  if (!state) {
    state = { sessionId: null, inFlightInit: null, updatedAt: 0 };
    parallelSessions.set(key, state);
  }

  if (state.sessionId) return state.sessionId;
  if (state.inFlightInit) return await state.inFlightInit;

  const initPromise = (async () => {
    try {
      const sid = await initializeParallelSession(endpoint, headers, timeoutMs, signal);
      state!.sessionId = sid;
      state!.updatedAt = Date.now();
      return sid;
    } finally {
      state!.inFlightInit = null;
    }
  })();

  state.inFlightInit = initPromise;
  return await initPromise;
}

function clearParallelSessionId(endpoint: string, apiKey?: string): void {
  const { parallelSessions } = getRuntimeStores();
  const key = sessionStoreKey(endpoint, apiKey);
  const state = parallelSessions.get(key);
  if (state) {
    state.sessionId = null;
  }
}

function isSessionExpiredError(status: number, message?: string): boolean {
  if (status === 404) return true;
  if (!message) return false;
  return /session|expired|not initialized|unknown session/i.test(message);
}

async function callParallelSessionTool(
  endpoint: string,
  toolName: string,
  args: Record<string, unknown>,
  ctx: AdapterExecutionContext
): Promise<{
  status: number;
  text: string | null;
  isError: boolean;
  rpcMessage?: string;
  pacerBlocked?: boolean;
}> {
  const totalBudgetMs = ctx.timeoutMs ?? PARALLEL_DEFAULT_TIMEOUT_MS;
  const startedAt = Date.now();
  const baseHeaders: Record<string, string> =
    ctx.tier === 'keyed' && ctx.apiKey ? { 'x-api-key': ctx.apiKey } : {};

  for (let attempt = 0; attempt < 2; attempt++) {
    const remaining = totalBudgetMs - (Date.now() - startedAt);
    if (remaining <= 0) break;

    const sid = await getOrInitParallelSessionId(
      endpoint,
      baseHeaders,
      ctx.tier === 'keyed' ? ctx.apiKey : undefined,
      remaining,
      ctx.signal
    );

    const remainingAfterInit = totalBudgetMs - (Date.now() - startedAt);
    if (remainingAfterInit <= 0) break;

    const pace = await acquirePacerSlot('parallel', remainingAfterInit, {
      maxWaitMs: ctx.pacerWaitMs ?? 1_500,
      signal: ctx.signal,
    });
    if (!pace.allowed) {
      return { status: 429, text: null, isError: true, pacerBlocked: true };
    }

    const callHeaders: Record<string, string> = {
      ...baseHeaders,
      ...(sid ? { 'Mcp-Session-Id': sid } : {}),
    };

    const callRes = await callMcpTool(
      endpoint,
      callHeaders,
      toolName,
      args,
      Math.max(200, totalBudgetMs - (Date.now() - startedAt)),
      ctx.signal,
      2
    );

    const expired = isSessionExpiredError(
      callRes.status,
      callRes.envelope.rpcError?.message || (callRes.envelope.isError ? callRes.envelope.text || '' : undefined)
    );

    if (expired && attempt === 0) {
      clearParallelSessionId(endpoint, ctx.tier === 'keyed' ? ctx.apiKey : undefined);
      const afterClearRemaining = totalBudgetMs - (Date.now() - startedAt);
      if (afterClearRemaining >= MIN_REINIT_BUDGET_MS) {
        continue;
      }
    }

    return {
      status: callRes.status,
      text: callRes.envelope.text,
      isError: callRes.envelope.isError,
      rpcMessage: callRes.envelope.rpcError?.message,
    };
  }

  return { status: 504, text: null, isError: true, rpcMessage: 'Parallel deadline exhausted' };
}

export async function searchParallel(
  query: string,
  ctx: AdapterExecutionContext
): Promise<ProviderOutcome> {
  if (ctx.tier === 'keyed' && !ctx.apiKey) {
    return { status: 'auth_required', data: [], tier: ctx.tier, error: 'Missing Parallel API key' };
  }

  const isImages = ctx.category === 'images';
  const endpoint = isImages ? PARALLEL_IMAGE_MCP_URL : PARALLEL_SEARCH_MCP_URL;
  const toolName = isImages ? 'image_search' : 'web_search';
  const maxResults = ctx.maxResults ?? AI_PAGE1_FETCH_COUNT;
  const args = isImages
    ? { query, max_results: maxResults }
    : {
        objective: `Search authoritative pages for: ${query}`,
        search_queries: [query],
        max_results: maxResults,
      };

  try {
    const res = await callParallelSessionTool(endpoint, toolName, args, ctx);
    if (res.pacerBlocked || res.status === 429 || res.status === 402) {
      return {
        status: 'cooldown',
        data: [],
        tier: ctx.tier,
        retryAfterMs: QUOTA_429_MS,
        error: res.rpcMessage || `Parallel HTTP ${res.status}`,
      };
    }
    if (res.status === 401 || res.status === 403) {
      return { status: 'auth_required', data: [], tier: ctx.tier, error: `HTTP ${res.status}` };
    }
    if (res.status >= 500 || res.isError) {
      return {
        status: 'error',
        data: [],
        tier: ctx.tier,
        retryAfterMs: UPSTREAM_5XX_MS,
        error: res.rpcMessage || `Parallel HTTP ${res.status}`,
      };
    }
    if (!res.text) {
      return { status: 'empty', data: [], tier: ctx.tier };
    }

    const parsed = JSON.parse(res.text) as {
      results?: Array<Record<string, unknown>>;
      images?: Array<Record<string, unknown>>;
    };
    const list = Array.isArray(parsed.results)
      ? parsed.results
      : Array.isArray(parsed.images)
      ? parsed.images
      : [];
    const mapped: SearchResult[] = [];

    for (let i = 0; i < Math.min(list.length, maxResults); i++) {
      const r = list[i];
      const url = typeof r?.url === 'string' ? r.url : typeof r?.image_url === 'string' ? r.image_url : '';
      const title = typeof r?.title === 'string' ? r.title : typeof r?.alt === 'string' ? r.alt : '';
      if (!url || !title) continue;
      const rawExcerpt = Array.isArray(r.excerpts)
        ? r.excerpts.join(' ')
        : String(r.snippet || title);
      mapped.push({
        id: `parallel-${i}-${Date.now()}`,
        title: decodeHtmlEntities(title),
        url,
        displayedUrl: getDisplayUrl(url),
        snippet: cleanMarkdownSnippet(rawExcerpt, 280) || title,
        engine: 'parallel',
        category: ctx.category,
        thumbnail: isImages
          ? typeof r.image_url === 'string'
            ? r.image_url
            : url
          : undefined,
        publishedDate:
          typeof r.publish_date === 'string' ? r.publish_date.slice(0, 10) : undefined,
        rankPosition: i,
      });
    }

    return {
      status: mapped.length > 0 ? 'ok' : 'empty',
      data: mapped,
      tier: ctx.tier,
    };
  } catch (err) {
    return {
      status: 'error',
      data: [],
      tier: ctx.tier,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function extractParallelPage(
  url: string,
  ctx: AdapterExecutionContext
): Promise<ProviderOutcome<ReaderContent | null>> {
  if (ctx.tier === 'keyed' && !ctx.apiKey) {
    return { status: 'auth_required', data: null, tier: ctx.tier, error: 'Missing Parallel key' };
  }

  try {
    const res = await callParallelSessionTool(
      PARALLEL_SEARCH_MCP_URL,
      'web_fetch',
      { urls: [url] },
      { ...ctx, timeoutMs: ctx.timeoutMs ?? 6_500 }
    );

    if (res.status === 401 || res.status === 403) {
      return { status: 'auth_required', data: null, tier: ctx.tier, error: `HTTP ${res.status}` };
    }
    if (res.pacerBlocked || res.status === 429 || res.status === 402) {
      return {
        status: 'cooldown',
        data: null,
        tier: ctx.tier,
        retryAfterMs: QUOTA_429_MS,
        error: `Parallel web_fetch HTTP ${res.status}`,
      };
    }
    if (!res.text || res.isError) {
      return { status: 'error', data: null, tier: ctx.tier, error: res.rpcMessage };
    }

    let markdown = res.text;
    if (markdown.trim().startsWith('{')) {
      try {
        const json = JSON.parse(markdown) as { results?: Array<{ content?: string; full_content?: string }> };
        markdown = json.results?.[0]?.full_content || json.results?.[0]?.content || markdown;
      } catch {
        // Use raw text
      }
    }

    const content = markdownToReaderContent(markdown, url, 'parallel');
    return {
      status: content ? 'ok' : 'empty',
      data: content,
      tier: ctx.tier,
    };
  } catch (err) {
    return {
      status: 'error',
      data: null,
      tier: ctx.tier,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export const parallelAdapter: ProviderAdapter = {
  id: 'parallel',
  run: searchParallel,
};

export const parallelReaderAdapter: ReaderAdapter = {
  id: 'parallel',
  extract: extractParallelPage,
};
