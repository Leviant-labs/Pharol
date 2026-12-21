import { parseExaMcpTextResponse } from '../../search-engine';
import { getDisplayUrl } from '../../search/fusion';
import {
  acquirePacerSlot,
  AI_PAGE1_FETCH_COUNT,
  QUOTA_429_MS,
  UPSTREAM_5XX_MS,
} from '../../search/runtime';
import type { ReaderContent, SearchResult } from '../../search-types';
import { callMcpTool } from '../http';
import type {
  AdapterExecutionContext,
  ProviderAdapter,
  ProviderOutcome,
  ReaderAdapter,
} from '../types';
import { markdownToReaderContent } from './reader-helper';

// Pinned strictly to keyless-safe tools; never include agent_run or deep_*
const EXA_MCP_ENDPOINT =
  'https://mcp.exa.ai/mcp?tools=web_search_exa,web_fetch_exa,web_search_advanced_exa';
const EXA_DEFAULT_TIMEOUT_MS = 4_200;

export async function searchExa(
  query: string,
  ctx: AdapterExecutionContext
): Promise<ProviderOutcome> {
  if (ctx.tier === 'keyed' && !ctx.apiKey) {
    return { status: 'auth_required', data: [], tier: ctx.tier, error: 'Missing Exa API key' };
  }

  const timeoutMs = ctx.timeoutMs ?? EXA_DEFAULT_TIMEOUT_MS;
  const pace = await acquirePacerSlot('exa', timeoutMs, {
    maxWaitMs: ctx.pacerWaitMs ?? 1_500,
    signal: ctx.signal,
  });
  if (!pace.allowed) {
    return {
      status: 'cooldown',
      data: [],
      tier: ctx.tier,
      retryAfterMs: 2_000,
      error: 'Exa 2 QPS pacer wait exceeded budget',
    };
  }

  const numResults = ctx.maxResults ?? AI_PAGE1_FETCH_COUNT;
  const useAdvanced = Boolean(ctx.exaCategory || ctx.startPublishedDate);
  const toolName = useAdvanced ? 'web_search_advanced_exa' : 'web_search_exa';
  const args: Record<string, unknown> = {
    query,
    numResults,
    ...(ctx.exaCategory ? { category: ctx.exaCategory } : {}),
    ...(ctx.startPublishedDate ? { startPublishedDate: ctx.startPublishedDate } : {}),
  };

  const headers: Record<string, string> =
    ctx.tier === 'keyed' && ctx.apiKey ? { 'x-api-key': ctx.apiKey } : {};

  try {
    const res = await callMcpTool(
      EXA_MCP_ENDPOINT,
      headers,
      toolName,
      args,
      timeoutMs,
      ctx.signal
    );

    if (res.status === 401 || res.status === 403) {
      return { status: 'auth_required', data: [], tier: ctx.tier, error: `Exa HTTP ${res.status}` };
    }
    if (res.status === 429 || res.status === 402 || res.envelope.isError) {
      return {
        status: 'cooldown',
        data: [],
        tier: ctx.tier,
        retryAfterMs: QUOTA_429_MS,
        error: res.envelope.rpcError?.message || `Exa HTTP ${res.status}`,
      };
    }
    if (res.status >= 500) {
      return {
        status: 'error',
        data: [],
        tier: ctx.tier,
        retryAfterMs: UPSTREAM_5XX_MS,
        error: `Exa HTTP ${res.status}`,
      };
    }
    if (!res.envelope.text) {
      return { status: 'empty', data: [], tier: ctx.tier };
    }

    const parsedItems = parseExaMcpTextResponse(res.envelope.text).slice(0, numResults);
    const mapped: SearchResult[] = parsedItems.map((it, i) => ({
      id: `exa-${i}-${Date.now()}`,
      title: it.title,
      url: it.url,
      displayedUrl: getDisplayUrl(it.url),
      snippet: it.snippet,
      engine: 'exa',
      category: ctx.category,
      publishedDate: it.publishedDate,
      author: it.author,
      rankPosition: i,
    }));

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

export async function extractExaPage(
  url: string,
  ctx: AdapterExecutionContext
): Promise<ProviderOutcome<ReaderContent | null>> {
  if (ctx.tier === 'keyed' && !ctx.apiKey) {
    return { status: 'auth_required', data: null, tier: ctx.tier, error: 'Missing Exa API key' };
  }

  const timeoutMs = ctx.timeoutMs ?? 6_500;
  const pace = await acquirePacerSlot('exa', timeoutMs, {
    maxWaitMs: ctx.pacerWaitMs ?? 1_500,
    signal: ctx.signal,
  });
  if (!pace.allowed) {
    return { status: 'cooldown', data: null, tier: ctx.tier, retryAfterMs: 2_000 };
  }

  const headers: Record<string, string> =
    ctx.tier === 'keyed' && ctx.apiKey ? { 'x-api-key': ctx.apiKey } : {};

  try {
    const res = await callMcpTool(
      EXA_MCP_ENDPOINT,
      headers,
      'web_fetch_exa',
      { url },
      timeoutMs,
      ctx.signal
    );

    if (res.status === 401 || res.status === 403) {
      return { status: 'auth_required', data: null, tier: ctx.tier, error: `Exa HTTP ${res.status}` };
    }
    if (res.status === 429 || res.status === 402 || res.envelope.isError) {
      return {
        status: 'cooldown',
        data: null,
        tier: ctx.tier,
        retryAfterMs: QUOTA_429_MS,
        error: `Exa web_fetch HTTP ${res.status}`,
      };
    }
    if (!res.envelope.text) {
      return { status: 'empty', data: null, tier: ctx.tier };
    }

    const content = markdownToReaderContent(res.envelope.text, url, 'exa');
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

export const exaAdapter: ProviderAdapter = {
  id: 'exa',
  run: searchExa,
};

export const exaReaderAdapter: ReaderAdapter = {
  id: 'exa',
  extract: extractExaPage,
};
