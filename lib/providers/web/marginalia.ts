import { decodeHtmlEntities } from '../../search-engine';
import { getDisplayUrl } from '../../search/fusion';
import { QUOTA_429_MS } from '../../search/runtime';
import type { SearchResult } from '../../search-types';
import { fetchWithDeadline } from '../http';
import type { AdapterExecutionContext, ProviderAdapter, ProviderOutcome } from '../types';

const MARGINALIA_SEARCH_URL = 'https://api2.marginalia-search.com/search';
const MARGINALIA_DEFAULT_TIMEOUT_MS = 4_000;

interface MarginaliaHit {
  url?: string;
  title?: string;
  description?: string;
}

interface MarginaliaResponse {
  results?: MarginaliaHit[];
}

/**
 * Pure Marginalia v2 search adapter (`api2.marginalia-search.com`).
 * Uses `API-Key: public` on keyless tier and `ctx.apiKey` when keyed (zero `process.env` reads).
 */
export async function searchMarginalia(
  query: string,
  ctx: AdapterExecutionContext
): Promise<ProviderOutcome> {
  if (ctx.tier === 'keyed' && !ctx.apiKey) {
    return {
      status: 'auth_required',
      data: [],
      tier: ctx.tier,
      error: 'Missing Marginalia API key for keyed tier',
    };
  }

  const count = ctx.maxResults ?? 8;
  const index = Math.max(0, (ctx.page - 1) * count);
  const url = `${MARGINALIA_SEARCH_URL}?query=${encodeURIComponent(query)}&count=${count}&index=${index}`;
  const apiKey = ctx.tier === 'keyed' && ctx.apiKey ? ctx.apiKey : 'public';

  try {
    const res = await fetchWithDeadline(
      url,
      {
        method: 'GET',
        headers: {
          Accept: 'application/json',
          'API-Key': apiKey,
        },
      },
      ctx.timeoutMs ?? MARGINALIA_DEFAULT_TIMEOUT_MS,
      ctx.signal
    );

    if (res.status === 429) {
      return {
        status: 'cooldown',
        data: [],
        tier: ctx.tier,
        retryAfterMs: QUOTA_429_MS,
        error: 'Marginalia API v2 rate limit (HTTP 429)',
      };
    }

    if (res.status === 401 || res.status === 403) {
      return {
        status: 'auth_required',
        data: [],
        tier: ctx.tier,
        error: `Marginalia API v2 HTTP ${res.status}`,
      };
    }

    if (!res.ok) {
      return {
        status: 'error',
        data: [],
        tier: ctx.tier,
        error: `Marginalia API v2 HTTP ${res.status}`,
      };
    }

    const data = (await res.json()) as MarginaliaResponse;
    const list = Array.isArray(data.results) ? data.results.slice(0, count) : [];
    const mapped: SearchResult[] = [];

    for (let i = 0; i < list.length; i++) {
      const r = list[i];
      if (!r?.url || !r?.title) continue;
      mapped.push({
        id: `marginalia-${ctx.page}-${i}-${Date.now()}`,
        title: decodeHtmlEntities(r.title),
        url: r.url,
        displayedUrl: getDisplayUrl(r.url),
        snippet: decodeHtmlEntities(r.description || r.title),
        engine: 'marginalia',
        category: 'all',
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

export const marginaliaAdapter: ProviderAdapter = {
  id: 'marginalia',
  run: searchMarginalia,
};
