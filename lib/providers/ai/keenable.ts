import { cleanMarkdownSnippet, decodeHtmlEntities } from '../../search-engine';
import { getDisplayUrl } from '../../search/fusion';
import { AI_PAGE1_FETCH_COUNT, QUOTA_429_MS, UPSTREAM_5XX_MS } from '../../search/runtime';
import type { ReaderContent, SearchResult } from '../../search-types';
import { callMcpTool } from '../http';
import type {
  AdapterExecutionContext,
  ProviderAdapter,
  ProviderOutcome,
  ReaderAdapter,
} from '../types';
import { markdownToReaderContent } from './reader-helper';

const KEENABLE_KEYLESS_URL = 'https://api.keenable.ai/mcp-public';
const KEENABLE_KEYED_URL = 'https://api.keenable.ai/mcp';
const KEENABLE_DEFAULT_TIMEOUT_MS = 4_000;

function mapPublishedAfter(timeRange: AdapterExecutionContext['timeRange']): string | undefined {
  if (timeRange === 'day') return '24h';
  if (timeRange === 'week') return '7d';
  if (timeRange === 'month') return '1mo';
  if (timeRange === 'year') return '1y';
  return undefined;
}

export async function searchKeenable(
  query: string,
  ctx: AdapterExecutionContext
): Promise<ProviderOutcome> {
  if (ctx.tier === 'keyed' && !ctx.apiKey) {
    return {
      status: 'auth_required',
      data: [],
      tier: ctx.tier,
      error: 'Missing Keenable API key',
    };
  }

  const endpoint = ctx.tier === 'keyed' ? KEENABLE_KEYED_URL : KEENABLE_KEYLESS_URL;
  const headers: Record<string, string> =
    ctx.tier === 'keyed' && ctx.apiKey ? { 'X-API-Key': ctx.apiKey } : {};

  const maxResults = ctx.maxResults ?? AI_PAGE1_FETCH_COUNT;
  const args: Record<string, unknown> = {
    query,
    mode: 'pro',
    max_results: maxResults,
    output_format: 'json',
  };
  const site = ctx.site ?? ctx.parsedQuery?.site;
  if (site) args.site = site;
  const pubAfter = mapPublishedAfter(ctx.timeRange);
  if (pubAfter) args.published_after = pubAfter;

  try {
    const res = await callMcpTool(
      endpoint,
      headers,
      'search_web_pages',
      args,
      ctx.timeoutMs ?? KEENABLE_DEFAULT_TIMEOUT_MS,
      ctx.signal
    );

    if (res.status === 401 || res.status === 403) {
      return { status: 'auth_required', data: [], tier: ctx.tier, error: `HTTP ${res.status}` };
    }
    if (res.status === 429 || res.status === 402 || res.envelope.isError) {
      return {
        status: 'cooldown',
        data: [],
        tier: ctx.tier,
        retryAfterMs: QUOTA_429_MS,
        error: res.envelope.rpcError?.message || `Keenable HTTP ${res.status}`,
      };
    }
    if (res.status >= 500) {
      return {
        status: 'error',
        data: [],
        tier: ctx.tier,
        retryAfterMs: UPSTREAM_5XX_MS,
        error: `Keenable HTTP ${res.status}`,
      };
    }
    if (!res.envelope.text) {
      return { status: 'empty', data: [], tier: ctx.tier };
    }

    const parsed = JSON.parse(res.envelope.text) as { results?: Array<Record<string, unknown>> };
    const list = Array.isArray(parsed.results) ? parsed.results.slice(0, maxResults) : [];
    const mapped: SearchResult[] = [];

    for (let i = 0; i < list.length; i++) {
      const r = list[i];
      const url = typeof r?.url === 'string' ? r.url : '';
      const title = typeof r?.title === 'string' ? r.title : '';
      if (!url || !title) continue;
      mapped.push({
        id: `keenable-${i}-${Date.now()}`,
        title: decodeHtmlEntities(title),
        url,
        displayedUrl: getDisplayUrl(url),
        snippet: cleanMarkdownSnippet(String(r.snippet || r.description || title), 280),
        engine: 'keenable',
        category: ctx.category,
        publishedDate: typeof r.published_at === 'string' ? r.published_at.slice(0, 10) : undefined,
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

export async function extractKeenablePage(
  url: string,
  ctx: AdapterExecutionContext
): Promise<ProviderOutcome<ReaderContent | null>> {
  if (ctx.tier === 'keyed' && !ctx.apiKey) {
    return { status: 'auth_required', data: null, tier: ctx.tier, error: 'Missing Keenable key' };
  }

  const endpoint = ctx.tier === 'keyed' ? KEENABLE_KEYED_URL : KEENABLE_KEYLESS_URL;
  const headers: Record<string, string> =
    ctx.tier === 'keyed' && ctx.apiKey ? { 'X-API-Key': ctx.apiKey } : {};

  try {
    const res = await callMcpTool(
      endpoint,
      headers,
      'fetch_page_content',
      { url },
      ctx.timeoutMs ?? 6_500,
      ctx.signal
    );

    if (res.status === 401 || res.status === 403) {
      return { status: 'auth_required', data: null, tier: ctx.tier, error: `HTTP ${res.status}` };
    }
    if (res.status === 429 || res.status === 402 || res.envelope.isError) {
      return {
        status: 'cooldown',
        data: null,
        tier: ctx.tier,
        retryAfterMs: QUOTA_429_MS,
        error: `Keenable reader HTTP ${res.status}`,
      };
    }
    if (res.status >= 500 || !res.envelope.text) {
      return { status: 'error', data: null, tier: ctx.tier, error: `Keenable HTTP ${res.status}` };
    }

    let md = res.envelope.text;
    let overrideTitle: string | undefined;
    if (md.trim().startsWith('{')) {
      try {
        const obj = JSON.parse(md) as {
          content?: string;
          markdown?: string;
          text?: string;
          title?: string;
        };
        md = obj.content || obj.markdown || obj.text || md;
        overrideTitle = obj.title;
      } catch {
        // treat as markdown text
      }
    }

    const content = markdownToReaderContent(md, url, 'keenable', overrideTitle);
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

export const keenableAdapter: ProviderAdapter = {
  id: 'keenable',
  run: searchKeenable,
};

export const keenableReaderAdapter: ReaderAdapter = {
  id: 'keenable',
  extract: extractKeenablePage,
};
