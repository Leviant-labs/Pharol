import { cleanMarkdownSnippet, decodeHtmlEntities } from '../../search-engine';
import { getDisplayUrl } from '../../search/fusion';
import { AI_PAGE1_FETCH_COUNT, QUOTA_429_MS, UPSTREAM_5XX_MS } from '../../search/runtime';
import type { ReaderContent, SearchResult } from '../../search-types';
import { fetchWithDeadline, parseMcpJsonRpcEnvelope } from '../http';
import type {
  AdapterExecutionContext,
  ProviderAdapter,
  ProviderOutcome,
  ReaderAdapter,
} from '../types';
import { markdownToReaderContent } from './reader-helper';

const YOU_KEYLESS_MCP_URL = 'https://api.you.com/mcp/free';
const YOU_KEYED_MCP_URL = 'https://api.you.com/mcp';
const YOU_DEFAULT_TIMEOUT_MS = 4_200;

async function callYouMcp(
  toolName: string,
  args: Record<string, unknown>,
  ctx: AdapterExecutionContext,
  timeoutMs: number
) {
  const endpoint = ctx.tier === 'keyed' ? YOU_KEYED_MCP_URL : YOU_KEYLESS_MCP_URL;
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json, text/event-stream',
    ...(ctx.tier === 'keyed' && ctx.apiKey ? { Authorization: `Bearer ${ctx.apiKey}` } : {}),
  };

  const res = await fetchWithDeadline(
    endpoint,
    {
      method: 'POST',
      headers,
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name: toolName, arguments: args },
      }),
    },
    timeoutMs,
    ctx.signal
  );

  const raw = await res.text();
  return {
    status: res.status,
    envelope: parseMcpJsonRpcEnvelope(raw),
  };
}

export async function searchYou(
  query: string,
  ctx: AdapterExecutionContext
): Promise<ProviderOutcome> {
  if (ctx.tier === 'keyed' && !ctx.apiKey) {
    return { status: 'auth_required', data: [], tier: ctx.tier, error: 'Missing You.com API key' };
  }

  const maxResults = ctx.maxResults ?? AI_PAGE1_FETCH_COUNT;
  try {
    const res = await callYouMcp(
      'you-search',
      { query, count: maxResults },
      ctx,
      ctx.timeoutMs ?? YOU_DEFAULT_TIMEOUT_MS
    );

    if (res.status === 401 || res.status === 403) {
      return { status: 'auth_required', data: [], tier: ctx.tier, error: `You.com HTTP ${res.status}` };
    }
    // You.com returns rate-limit errors as HTTP 200 with MCP `isError: true`
    if (res.status === 429 || res.status === 402 || res.envelope.isError) {
      return {
        status: 'cooldown',
        data: [],
        tier: ctx.tier,
        retryAfterMs: QUOTA_429_MS,
        error: res.envelope.rpcError?.message || res.envelope.text || `You.com HTTP ${res.status}`,
      };
    }
    if (res.status >= 500) {
      return {
        status: 'error',
        data: [],
        tier: ctx.tier,
        retryAfterMs: UPSTREAM_5XX_MS,
        error: `You.com HTTP ${res.status}`,
      };
    }
    if (!res.envelope.text) {
      return { status: 'empty', data: [], tier: ctx.tier };
    }

    const parsed = JSON.parse(res.envelope.text) as {
      results?: { web?: Array<Record<string, unknown>> } | Array<Record<string, unknown>>;
      hits?: Array<Record<string, unknown>>;
    };
    const list = Array.isArray(parsed.results)
      ? parsed.results
      : Array.isArray(parsed.results?.web)
      ? parsed.results.web
      : Array.isArray(parsed.hits)
      ? parsed.hits
      : [];

    const mapped: SearchResult[] = [];
    for (let i = 0; i < Math.min(list.length, maxResults); i++) {
      const r = list[i];
      const url = typeof r?.url === 'string' ? r.url : '';
      const title = typeof r?.title === 'string' ? r.title : '';
      if (!url || !title) continue;
      const snippetRaw = Array.isArray(r.snippets)
        ? r.snippets.join(' ')
        : String(r.description || r.snippet || title);
      mapped.push({
        id: `you-${i}-${Date.now()}`,
        title: decodeHtmlEntities(title),
        url,
        displayedUrl: getDisplayUrl(url),
        snippet: cleanMarkdownSnippet(snippetRaw, 280),
        engine: 'you',
        category: ctx.category,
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

export async function extractYouPage(
  url: string,
  ctx: AdapterExecutionContext
): Promise<ProviderOutcome<ReaderContent | null>> {
  if (ctx.tier === 'keyed' && !ctx.apiKey) {
    return { status: 'auth_required', data: null, tier: ctx.tier, error: 'Missing You.com API key' };
  }

  try {
    const res = await callYouMcp(
      'you-extract',
      { urls: [url] },
      ctx,
      ctx.timeoutMs ?? 6_500
    );

    if (res.status === 401 || res.status === 403) {
      return { status: 'auth_required', data: null, tier: ctx.tier, error: `You.com HTTP ${res.status}` };
    }
    if (res.status === 429 || res.status === 402 || res.envelope.isError) {
      return {
        status: 'cooldown',
        data: null,
        tier: ctx.tier,
        retryAfterMs: QUOTA_429_MS,
        error: res.envelope.rpcError?.message || res.envelope.text || `You.com HTTP ${res.status}`,
      };
    }
    if (!res.envelope.text) {
      return { status: 'empty', data: null, tier: ctx.tier };
    }

    let markdown = res.envelope.text;
    if (markdown.trim().startsWith('{') || markdown.trim().startsWith('[')) {
      try {
        const parsed = JSON.parse(markdown) as
          | { results?: Array<{ markdown?: string; html?: string; contents?: string }> }
          | Array<{ markdown?: string; contents?: string }>;
        const first = Array.isArray(parsed) ? parsed[0] : parsed.results?.[0];
        markdown = first?.markdown || first?.contents || markdown;
      } catch {
        // Use raw text
      }
    }

    const content = markdownToReaderContent(markdown, url, 'you');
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

export const youAdapter: ProviderAdapter = {
  id: 'you',
  run: searchYou,
};

export const youReaderAdapter: ReaderAdapter = {
  id: 'you',
  extract: extractYouPage,
};
