import { cleanMarkdownSnippet, decodeHtmlEntities, resolveRegionProfile } from '../../search-engine';
import { getDisplayUrl } from '../../search/fusion';
import { AI_PAGE1_FETCH_COUNT, QUOTA_429_MS, UPSTREAM_5XX_MS } from '../../search/runtime';
import type { ReaderContent, SearchResult } from '../../search-types';
import { fetchWithDeadline } from '../http';
import type {
  AdapterExecutionContext,
  ProviderAdapter,
  ProviderOutcome,
  ReaderAdapter,
} from '../types';
import { markdownToReaderContent } from './reader-helper';

const FIRECRAWL_BASE_URL = 'https://api.firecrawl.dev';
const FIRECRAWL_DEFAULT_TIMEOUT_MS = 4_200;

function mapFirecrawlTbs(timeRange: AdapterExecutionContext['timeRange']): string | undefined {
  if (timeRange === 'day') return 'qdr:d';
  if (timeRange === 'week') return 'qdr:w';
  if (timeRange === 'month') return 'qdr:m';
  if (timeRange === 'year') return 'qdr:y';
  return undefined;
}

function buildFirecrawlHeaders(ctx: AdapterExecutionContext): Record<string, string> {
  return {
    'Content-Type': 'application/json',
    ...(ctx.tier === 'keyed' && ctx.apiKey ? { Authorization: `Bearer ${ctx.apiKey}` } : {}),
  };
}

export async function searchFirecrawl(
  query: string,
  ctx: AdapterExecutionContext
): Promise<ProviderOutcome> {
  if (ctx.tier === 'keyed' && !ctx.apiKey) {
    return { status: 'auth_required', data: [], tier: ctx.tier, error: 'Missing Firecrawl API key' };
  }

  const limit = ctx.maxResults ?? AI_PAGE1_FETCH_COUNT;
  const isImages = ctx.category === 'images';
  const regionProfile = resolveRegionProfile(ctx.region, query);
  const tbs = mapFirecrawlTbs(ctx.timeRange);

  const body: Record<string, unknown> = {
    query,
    sources: isImages ? ['images'] : ['web'],
    limit,
    ...(regionProfile.code !== 'global'
      ? { location: regionProfile.countryName, country: regionProfile.country }
      : {}),
    ...(tbs ? { tbs } : {}),
  };

  try {
    const res = await fetchWithDeadline(
      `${FIRECRAWL_BASE_URL}/v2/search`,
      {
        method: 'POST',
        headers: buildFirecrawlHeaders(ctx),
        body: JSON.stringify(body),
      },
      ctx.timeoutMs ?? FIRECRAWL_DEFAULT_TIMEOUT_MS,
      ctx.signal
    );

    if (res.status === 401 || res.status === 403) {
      return { status: 'auth_required', data: [], tier: ctx.tier, error: `Firecrawl HTTP ${res.status}` };
    }
    if (res.status === 429 || res.status === 402) {
      return {
        status: 'cooldown',
        data: [],
        tier: ctx.tier,
        retryAfterMs: QUOTA_429_MS,
        error: `Firecrawl HTTP ${res.status}`,
      };
    }
    if (res.status >= 500) {
      return {
        status: 'error',
        data: [],
        tier: ctx.tier,
        retryAfterMs: UPSTREAM_5XX_MS,
        error: `Firecrawl HTTP ${res.status}`,
      };
    }
    if (!res.ok) {
      return { status: 'error', data: [], tier: ctx.tier, error: `Firecrawl HTTP ${res.status}` };
    }

    const json = (await res.json()) as {
      data?:
        | { web?: Array<Record<string, unknown>>; images?: Array<Record<string, unknown>> }
        | Array<Record<string, unknown>>;
    };

    const rawList = isImages
      ? Array.isArray((json.data as { images?: unknown })?.images)
        ? (json.data as { images: Array<Record<string, unknown>> }).images
        : []
      : Array.isArray((json.data as { web?: unknown })?.web)
      ? (json.data as { web: Array<Record<string, unknown>> }).web
      : Array.isArray(json.data)
      ? json.data
      : [];

    const mapped: SearchResult[] = [];
    for (let i = 0; i < Math.min(rawList.length, limit); i++) {
      const r = rawList[i];
      const url =
        typeof r?.url === 'string'
          ? r.url
          : typeof r?.imageUrl === 'string'
          ? r.imageUrl
          : '';
      const title = typeof r?.title === 'string' ? r.title : getDisplayUrl(url);
      if (!url) continue;
      mapped.push({
        id: `firecrawl-${i}-${Date.now()}`,
        title: decodeHtmlEntities(title),
        url,
        displayedUrl: getDisplayUrl(url),
        snippet: cleanMarkdownSnippet(String(r.description || r.markdown || title), 280),
        engine: 'firecrawl',
        category: ctx.category,
        thumbnail: isImages
          ? typeof r.imageUrl === 'string'
            ? r.imageUrl
            : url
          : undefined,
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

export async function extractFirecrawlPage(
  url: string,
  ctx: AdapterExecutionContext
): Promise<ProviderOutcome<ReaderContent | null>> {
  if (ctx.tier === 'keyed' && !ctx.apiKey) {
    return { status: 'auth_required', data: null, tier: ctx.tier, error: 'Missing Firecrawl key' };
  }

  try {
    const res = await fetchWithDeadline(
      `${FIRECRAWL_BASE_URL}/v2/scrape`,
      {
        method: 'POST',
        headers: buildFirecrawlHeaders(ctx),
        body: JSON.stringify({ url, formats: ['markdown'] }),
      },
      ctx.timeoutMs ?? 6_500,
      ctx.signal
    );

    if (res.status === 401 || res.status === 403) {
      return { status: 'auth_required', data: null, tier: ctx.tier, error: `Firecrawl HTTP ${res.status}` };
    }
    if (res.status === 429 || res.status === 402) {
      return {
        status: 'cooldown',
        data: null,
        tier: ctx.tier,
        retryAfterMs: QUOTA_429_MS,
        error: `Firecrawl scrape HTTP ${res.status}`,
      };
    }
    if (!res.ok) {
      return { status: 'error', data: null, tier: ctx.tier, error: `Firecrawl HTTP ${res.status}` };
    }

    const json = (await res.json()) as {
      data?: { markdown?: string; metadata?: { title?: string } };
    };
    const markdown = json.data?.markdown || '';
    const content = markdownToReaderContent(markdown, url, 'firecrawl', json.data?.metadata?.title);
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

export const firecrawlAdapter: ProviderAdapter = {
  id: 'firecrawl',
  run: searchFirecrawl,
};

export const firecrawlReaderAdapter: ReaderAdapter = {
  id: 'firecrawl',
  extract: extractFirecrawlPage,
};
