import { cleanMarkdownSnippet, decodeHtmlEntities } from '../../search-engine';
import { getDisplayUrl } from '../../search/fusion';
import { AI_PAGE1_FETCH_COUNT, QUOTA_429_MS, TAVILY_CAP_MS, UPSTREAM_5XX_MS } from '../../search/runtime';
import type { ReaderContent, SearchResult } from '../../search-types';
import { fetchWithDeadline } from '../http';
import type {
  AdapterExecutionContext,
  ProviderAdapter,
  ProviderOutcome,
  ReaderAdapter,
} from '../types';
import { markdownToReaderContent } from './reader-helper';

const TAVILY_BASE_URL = 'https://api.tavily.com';
const TAVILY_DEFAULT_TIMEOUT_MS = 4_000;

function mapDays(timeRange: AdapterExecutionContext['timeRange']): number | undefined {
  if (timeRange === 'day') return 1;
  if (timeRange === 'week') return 7;
  if (timeRange === 'month') return 30;
  if (timeRange === 'year') return 365;
  return undefined;
}

function classifyTavilyJsonCode(code: unknown): 'cooldown' | 'unsupported' | null {
  if (typeof code !== 'string') return null;
  if (code.startsWith('monthly_cap_reached')) return 'cooldown';
  if (code === 'unsupported_endpoint') return 'unsupported';
  return null;
}

function buildTavilyHeaders(ctx: AdapterExecutionContext): Record<string, string> {
  return {
    'Content-Type': 'application/json',
    ...(ctx.tier === 'keyed' && ctx.apiKey
      ? { Authorization: `Bearer ${ctx.apiKey}` }
      : { 'X-Tavily-Access-Mode': 'keyless' }),
  };
}

export async function searchTavily(
  query: string,
  ctx: AdapterExecutionContext
): Promise<ProviderOutcome> {
  if (ctx.tier === 'keyed' && !ctx.apiKey) {
    return { status: 'auth_required', data: [], tier: ctx.tier, error: 'Missing Tavily API key' };
  }

  const maxResults = ctx.maxResults ?? AI_PAGE1_FETCH_COUNT;
  const days = mapDays(ctx.timeRange);
  const body: Record<string, unknown> = {
    query,
    max_results: maxResults,
    search_depth: 'basic',
    ...(days ? { days } : {}),
  };

  try {
    const res = await fetchWithDeadline(
      `${TAVILY_BASE_URL}/search`,
      {
        method: 'POST',
        headers: buildTavilyHeaders(ctx),
        body: JSON.stringify(body),
      },
      ctx.timeoutMs ?? TAVILY_DEFAULT_TIMEOUT_MS,
      ctx.signal
    );

    if (res.status === 401 || res.status === 403) {
      return { status: 'auth_required', data: [], tier: ctx.tier, error: `HTTP ${res.status}` };
    }
    if (res.status === 429 || res.status === 402) {
      return {
        status: 'cooldown',
        data: [],
        tier: ctx.tier,
        retryAfterMs: QUOTA_429_MS,
        error: `Tavily HTTP ${res.status}`,
      };
    }
    if (res.status >= 500) {
      return {
        status: 'error',
        data: [],
        tier: ctx.tier,
        retryAfterMs: UPSTREAM_5XX_MS,
        error: `Tavily HTTP ${res.status}`,
      };
    }
    if (!res.ok) {
      return { status: 'error', data: [], tier: ctx.tier, error: `Tavily HTTP ${res.status}` };
    }

    const data = (await res.json()) as {
      code?: string;
      results?: Array<Record<string, unknown>>;
    };

    const jsonStatus = classifyTavilyJsonCode(data.code);
    if (jsonStatus === 'cooldown') {
      return {
        status: 'cooldown',
        data: [],
        tier: ctx.tier,
        retryAfterMs: TAVILY_CAP_MS,
        error: `Tavily cap code: ${data.code}`,
      };
    }
    if (jsonStatus === 'unsupported') {
      return {
        status: 'unsupported',
        data: [],
        tier: ctx.tier,
        error: 'Tavily unsupported_endpoint',
      };
    }

    const list = Array.isArray(data.results) ? data.results.slice(0, maxResults) : [];
    const mapped: SearchResult[] = [];
    for (let i = 0; i < list.length; i++) {
      const r = list[i];
      const url = typeof r?.url === 'string' ? r.url : '';
      const title = typeof r?.title === 'string' ? r.title : '';
      if (!url || !title) continue;
      mapped.push({
        id: `tavily-${i}-${Date.now()}`,
        title: decodeHtmlEntities(title),
        url,
        displayedUrl: getDisplayUrl(url),
        snippet: cleanMarkdownSnippet(String(r.content || title), 280),
        engine: 'tavily',
        category: ctx.category,
        score: typeof r.score === 'number' ? r.score : undefined,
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

export async function extractTavilyPage(
  url: string,
  ctx: AdapterExecutionContext
): Promise<ProviderOutcome<ReaderContent | null>> {
  if (ctx.tier === 'keyed' && !ctx.apiKey) {
    return { status: 'auth_required', data: null, tier: ctx.tier, error: 'Missing Tavily key' };
  }

  try {
    const res = await fetchWithDeadline(
      `${TAVILY_BASE_URL}/extract`,
      {
        method: 'POST',
        headers: buildTavilyHeaders(ctx),
        body: JSON.stringify({ urls: [url] }),
      },
      ctx.timeoutMs ?? 6_500,
      ctx.signal
    );

    if (res.status === 401 || res.status === 403) {
      return { status: 'auth_required', data: null, tier: ctx.tier, error: `HTTP ${res.status}` };
    }
    if (res.status === 429 || res.status === 402) {
      return {
        status: 'cooldown',
        data: null,
        tier: ctx.tier,
        retryAfterMs: QUOTA_429_MS,
        error: `Tavily extract HTTP ${res.status}`,
      };
    }
    if (!res.ok) {
      return { status: 'error', data: null, tier: ctx.tier, error: `Tavily HTTP ${res.status}` };
    }

    const data = (await res.json()) as {
      code?: string;
      results?: Array<{ url?: string; raw_content?: string }>;
    };
    const jsonStatus = classifyTavilyJsonCode(data.code);
    if (jsonStatus === 'cooldown') {
      return {
        status: 'cooldown',
        data: null,
        tier: ctx.tier,
        retryAfterMs: TAVILY_CAP_MS,
        error: `Tavily cap code: ${data.code}`,
      };
    }
    if (jsonStatus === 'unsupported') {
      return { status: 'unsupported', data: null, tier: ctx.tier, error: 'Tavily unsupported_endpoint' };
    }

    const rawContent = data.results?.[0]?.raw_content || '';
    const content = markdownToReaderContent(rawContent, url, 'tavily');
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

export const tavilyAdapter: ProviderAdapter = {
  id: 'tavily',
  run: searchTavily,
};

export const tavilyReaderAdapter: ReaderAdapter = {
  id: 'tavily',
  extract: extractTavilyPage,
};
