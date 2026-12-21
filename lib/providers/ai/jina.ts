import { cleanMarkdownSnippet, decodeHtmlEntities } from '../../search-engine';
import { getDisplayUrl } from '../../search/fusion';
import { AI_PAGE1_FETCH_COUNT, QUOTA_429_MS, UPSTREAM_5XX_MS } from '../../search/runtime';
import type { ReaderContent, SearchResult } from '../../search-types';
import { isCooldownActive, recordCooldown, recordSuccess } from '../../server-cache';
import { callMcpTool, fetchWithDeadline } from '../http';
import type {
  AdapterExecutionContext,
  ProviderAdapter,
  ProviderOutcome,
  ReaderAdapter,
} from '../types';
import { markdownToReaderContent } from './reader-helper';

const JINA_READER_BASE_URL = 'https://r.jina.ai/';
const JINA_SEARCH_BASE_URL = 'https://s.jina.ai/';
const JINA_MCP_URL = 'https://mcp.jina.ai/v1';

function isJinaRateLimited(res: Response): boolean {
  if (res.status === 429 || res.status === 402) return true;
  const remaining = res.headers.get('x-ratelimit-remaining');
  return remaining !== null && remaining.trim() === '0';
}

/**
 * Fetches Markdown via Jina Reader (`https://r.jina.ai/<url>`) honoring the shared
 * `CooldownLedger` (`20 req/min` keyless bucket or keyed Tier 2 `Bearer` token).
 */
export async function fetchJinaMarkdown(
  url: string,
  ctx: {
    tier?: 'keyless' | 'keyed';
    apiKey?: string;
    timeoutMs?: number;
    signal?: AbortSignal;
  } = {}
): Promise<ProviderOutcome<string | null>> {
  const tier = ctx.tier ?? (ctx.apiKey ? 'keyed' : 'keyless');
  if (tier === 'keyed' && !ctx.apiKey) {
    return { status: 'auth_required', data: null, tier, error: 'Missing Jina API key' };
  }

  if (isCooldownActive('jina-reader', tier, ctx.apiKey)) {
    return {
      status: 'cooldown',
      data: null,
      tier,
      retryAfterMs: QUOTA_429_MS,
      error: 'Jina Reader is cooling down',
    };
  }

  try {
    const res = await fetchWithDeadline(
      `${JINA_READER_BASE_URL}${url}`,
      {
        method: 'GET',
        headers: {
          Accept: 'text/plain',
          'User-Agent': 'Pharol-Reader/1.0',
          ...(tier === 'keyed' && ctx.apiKey ? { Authorization: `Bearer ${ctx.apiKey}` } : {}),
        },
      },
      ctx.timeoutMs ?? 1_400,
      ctx.signal
    );

    if (res.status === 401 || res.status === 403) {
      recordCooldown('jina-reader', tier, QUOTA_429_MS, { apiKey: ctx.apiKey, reason: `HTTP ${res.status}` });
      return { status: 'auth_required', data: null, tier, error: `Jina HTTP ${res.status}` };
    }

    if (isJinaRateLimited(res)) {
      recordCooldown('jina-reader', tier, QUOTA_429_MS, {
        apiKey: ctx.apiKey,
        reason: 'x-ratelimit-remaining=0 or HTTP 429',
      });
      return {
        status: 'cooldown',
        data: null,
        tier,
        retryAfterMs: QUOTA_429_MS,
        error: `Jina Reader rate limit (HTTP ${res.status})`,
      };
    }

    if (res.status >= 500) {
      recordCooldown('jina-reader', tier, UPSTREAM_5XX_MS, { apiKey: ctx.apiKey });
      return { status: 'error', data: null, tier, error: `Jina HTTP ${res.status}` };
    }

    if (!res.ok) {
      return { status: 'error', data: null, tier, error: `Jina HTTP ${res.status}` };
    }

    const md = await res.text();
    if (!md || md.trim().length < 80) {
      return { status: 'empty', data: null, tier };
    }

    recordSuccess('jina-reader', tier, ctx.apiKey);
    return { status: 'ok', data: md, tier };
  } catch (err) {
    return {
      status: 'error',
      data: null,
      tier,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function extractJinaPage(
  url: string,
  ctx: AdapterExecutionContext
): Promise<ProviderOutcome<ReaderContent | null>> {
  const res = await fetchJinaMarkdown(url, {
    tier: ctx.tier,
    apiKey: ctx.apiKey,
    timeoutMs: ctx.timeoutMs ?? 7_500,
    signal: ctx.signal,
  });

  if (res.status !== 'ok' || !res.data) {
    return {
      status: res.status,
      data: null,
      tier: res.tier,
      retryAfterMs: res.retryAfterMs,
      error: res.error,
    };
  }

  const content = markdownToReaderContent(res.data, url, 'jina-reader');
  return {
    status: content ? 'ok' : 'empty',
    data: content,
    tier: res.tier,
  };
}

export async function searchJinaKeyed(
  query: string,
  ctx: AdapterExecutionContext
): Promise<ProviderOutcome> {
  if (!ctx.apiKey) {
    return {
      status: 'auth_required',
      data: [],
      tier: 'keyed',
      error: 'Jina Search requires a free personal JINA_API_KEY',
    };
  }

  const maxResults = ctx.maxResults ?? AI_PAGE1_FETCH_COUNT;
  const mode = ctx.jinaMode;

  if (mode === 'arxiv' && !isCooldownActive('arxiv', 'keyless')) {
    return {
      status: 'unsupported',
      data: [],
      tier: 'keyed',
      error: 'Jina search_arxiv is gated exclusively to native arxiv:keyless cooldown',
    };
  }

  try {
    if (mode === 'ssrn' || mode === 'images' || mode === 'pdf' || mode === 'arxiv') {
      const toolName =
        mode === 'ssrn'
          ? 'search_ssrn'
          : mode === 'images'
          ? 'search_images'
          : mode === 'pdf'
          ? 'extract_pdf'
          : 'search_arxiv';
      const args = toolName === 'extract_pdf' ? { url: query } : { query, num: maxResults };
      const res = await callMcpTool(
        JINA_MCP_URL,
        { Authorization: `Bearer ${ctx.apiKey}` },
        toolName,
        args,
        ctx.timeoutMs ?? 5_000,
        ctx.signal
      );

      if (res.status === 401 || res.status === 403) {
        return { status: 'auth_required', data: [], tier: 'keyed', error: `HTTP ${res.status}` };
      }
      if (res.status === 429 || res.status === 402 || res.envelope.isError) {
        return {
          status: 'cooldown',
          data: [],
          tier: 'keyed',
          retryAfterMs: QUOTA_429_MS,
          error: res.envelope.rpcError?.message || `Jina MCP HTTP ${res.status}`,
        };
      }
      if (!res.envelope.text) {
        return { status: 'empty', data: [], tier: 'keyed' };
      }

      const parsed = JSON.parse(res.envelope.text) as { results?: Array<Record<string, unknown>> };
      const list = Array.isArray(parsed.results) ? parsed.results.slice(0, maxResults) : [];
      const mapped: SearchResult[] = [];
      for (let i = 0; i < list.length; i++) {
        const r = list[i];
        const url = typeof r?.url === 'string' ? r.url : '';
        const title = typeof r?.title === 'string' ? r.title : getDisplayUrl(url);
        if (!url) continue;
        mapped.push({
          id: `jina-${mode}-${i}-${Date.now()}`,
          title: decodeHtmlEntities(title),
          url,
          displayedUrl: getDisplayUrl(url),
          snippet: cleanMarkdownSnippet(String(r.snippet || r.description || title), 280),
          engine: 'jina-search',
          category: ctx.category,
          rankPosition: i,
        });
      }
      return { status: mapped.length > 0 ? 'ok' : 'empty', data: mapped, tier: 'keyed' };
    }

    // Standard s.jina.ai web search with token-saving X-Respond-With: no-content
    const res = await fetchWithDeadline(
      `${JINA_SEARCH_BASE_URL}?q=${encodeURIComponent(query)}`,
      {
        method: 'GET',
        headers: {
          Accept: 'application/json',
          Authorization: `Bearer ${ctx.apiKey}`,
          'X-Respond-With': 'no-content',
        },
      },
      ctx.timeoutMs ?? 4_200,
      ctx.signal
    );

    if (res.status === 401 || res.status === 403) {
      return { status: 'auth_required', data: [], tier: 'keyed', error: `HTTP ${res.status}` };
    }
    if (isJinaRateLimited(res)) {
      return {
        status: 'cooldown',
        data: [],
        tier: 'keyed',
        retryAfterMs: QUOTA_429_MS,
        error: `Jina Search HTTP ${res.status}`,
      };
    }
    if (!res.ok) {
      return { status: 'error', data: [], tier: 'keyed', error: `Jina Search HTTP ${res.status}` };
    }

    const json = (await res.json()) as { data?: Array<Record<string, unknown>> };
    const list = Array.isArray(json.data) ? json.data.slice(0, maxResults) : [];
    const mapped: SearchResult[] = [];
    for (let i = 0; i < list.length; i++) {
      const r = list[i];
      const url = typeof r?.url === 'string' ? r.url : '';
      const title = typeof r?.title === 'string' ? r.title : '';
      if (!url || !title) continue;
      mapped.push({
        id: `jina-search-${i}-${Date.now()}`,
        title: decodeHtmlEntities(title),
        url,
        displayedUrl: getDisplayUrl(url),
        snippet: cleanMarkdownSnippet(String(r.description || title), 280),
        engine: 'jina-search',
        category: ctx.category,
        rankPosition: i,
      });
    }

    return { status: mapped.length > 0 ? 'ok' : 'empty', data: mapped, tier: 'keyed' };
  } catch (err) {
    return {
      status: 'error',
      data: [],
      tier: 'keyed',
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export const jinaReaderAdapter: ReaderAdapter = {
  id: 'jina-reader',
  extract: extractJinaPage,
};

export const jinaSearchAdapter: ProviderAdapter = {
  id: 'jina-search',
  run: searchJinaKeyed,
};
