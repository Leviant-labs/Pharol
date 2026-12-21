// SPDX-License-Identifier: AGPL-3.0-or-later
// Adapted from SearXNG's DuckDuckGo engine.
// Upstream revision and license: ../../../third_party/searxng/NOTICE.md
import * as cheerio from 'cheerio';
import { browserFetch, buildBrowserHeaders, type BrowserRequestInit } from '../../browser-transport';
import { cleanMarkdownSnippet, decodeHtmlEntities, resolveRegionProfile } from '../../search-engine';
import { extractDomain, getDisplayUrl } from '../../search/fusion';
import { acquirePacerSlot, DDG_202_MS, QUOTA_429_MS } from '../../search/runtime';
import type { SearchRegion, SearchResult, TimeRange } from '../../search-types';
import { getRuntimeStores, sha256Prefix12 } from '../../server-cache';
import type { AdapterExecutionContext, ProviderAdapter, ProviderOutcome } from '../types';

const TIME_RANGES: Record<TimeRange, string> = {
  day: 'd',
  week: 'w',
  month: 'm',
  year: 'y',
  all: '',
};

const DDG_VQD_TTL_MS = 3_600_000;
const DDG_DEFAULT_TIMEOUT_MS = 4_000;

function formatDdgQuery(query: string): string {
  return query.replace(/(^|\s)(![\w]+)/g, '$1"$2"');
}

function makeDdgCacheKey(query: string, region: SearchRegion, timeRange: TimeRange): string {
  return sha256Prefix12(
    JSON.stringify([query.trim().toLowerCase(), region, timeRange, process.env.PHAROL_WEB_TRANSPORT ?? ''])
  );
}

export function buildDuckDuckGoPostRequest(
  query: string,
  region: SearchRegion,
  timeRange: TimeRange,
  page: number,
  vqd?: string
): { url: string; init: BrowserRequestInit } | null {
  if (query.length >= 500) return null;
  const profile = resolveRegionProfile(region, query);
  const range = TIME_RANGES[timeRange];
  const params = new URLSearchParams({ q: formatDdgQuery(query), kl: profile.ddgKl });
  if (range) params.set('df', range);

  if (page <= 1) {
    params.set('b', '');
  } else if (vqd) {
    params.set('vqd', vqd);
    params.set('nextParams', '');
    params.set('api', 'd.js');
    params.set('o', 'json');
    params.set('v', 'l');
    const offset = 10 + (page - 2) * 15;
    params.set('s', String(offset));
    params.set('dc', String(offset + 1));
  } else {
    return null;
  }

  const headers = buildBrowserHeaders(`${profile.bingLang},${profile.lang};q=0.7`, {
    'Content-Type': 'application/x-www-form-urlencoded',
    Referer: 'https://html.duckduckgo.com/html/',
    Cookie: `kl=${profile.ddgKl}${range ? `; df=${range}` : ''}`,
    'Sec-Fetch-Dest': 'document',
    'Sec-Fetch-Mode': 'navigate',
    'Sec-Fetch-Site': 'same-origin',
    'Sec-Fetch-User': '?1',
  });

  return {
    url: 'https://html.duckduckgo.com/html/',
    init: {
      method: 'POST',
      headers,
      body: params.toString(),
      redirect: 'manual',
    },
  };
}

export function buildDuckDuckGoGetUrl(
  query: string,
  region: SearchRegion,
  timeRange: TimeRange
): { url: string; headers: Record<string, string> } {
  const profile = resolveRegionProfile(region, query);
  const range = TIME_RANGES[timeRange];
  const params = new URLSearchParams({ q: formatDdgQuery(query), kl: profile.ddgKl });
  if (range) params.set('df', range);
  return {
    url: `https://html.duckduckgo.com/html/?${params.toString()}`,
    headers: buildBrowserHeaders(`${profile.bingLang},${profile.lang};q=0.7`, {
      Referer: 'https://html.duckduckgo.com/',
      Cookie: `kl=${profile.ddgKl}${range ? `; df=${range}` : ''}`,
    }),
  };
}

export function parseDuckDuckGoHtml(
  html: string,
  responseUrl: string,
  page: number
): { results: SearchResult[]; vqd?: string; challenge: boolean } {
  const $ = cheerio.load(html);

  const isChallenge =
    $('.anomaly-modal').length > 0 ||
    $('#challenge-form, #captcha, form[action*="/sorry/"]').length > 0 ||
    /anomaly-modal|challenge-form/i.test(html);

  if (isChallenge) {
    return { results: [], challenge: true };
  }

  const results: SearchResult[] = [];
  $('#links > div.web-result:not(.result--ad)').each((_, element) => {
    const card = $(element);
    const link = card.find('h2 a').first();
    const href = link.attr('href');
    const title = link.text().trim();
    if (!href || !title) return;

    let target: URL;
    try {
      target = new URL(href, responseUrl);
      if (target.searchParams.has('uddg')) {
        target = new URL(target.searchParams.get('uddg')!);
      }
    } catch {
      return;
    }
    if (target.protocol !== 'http:' && target.protocol !== 'https:') return;

    const snippet = card.find('a.result__snippet').first().text().trim() || title;
    results.push({
      id: `duckduckgo-${page}-${results.length}`,
      title: decodeHtmlEntities(title),
      url: target.href,
      displayedUrl: getDisplayUrl(target.href),
      snippet: decodeHtmlEntities(snippet),
      engine: 'duckduckgo',
      category: 'all',
      rankPosition: results.length,
    });
  });

  const vqd = $('input[name="vqd"]').first().attr('value')?.trim() || undefined;
  return { results, vqd, challenge: false };
}

function storeVqdToken(key: string, vqd: string, nowMs: number = Date.now()): void {
  const { ddgVqdCache } = getRuntimeStores();
  if (ddgVqdCache.size >= 100) {
    const oldest = ddgVqdCache.keys().next().value;
    if (oldest !== undefined) ddgVqdCache.delete(oldest);
  }
  ddgVqdCache.set(key, { vqd, updatedAt: nowMs });
}

function readCachedVqdToken(key: string, nowMs: number = Date.now()): string | undefined {
  const { ddgVqdCache } = getRuntimeStores();
  const hit = ddgVqdCache.get(key);
  if (!hit) return undefined;
  if (nowMs - hit.updatedAt > DDG_VQD_TTL_MS) {
    ddgVqdCache.delete(key);
    return undefined;
  }
  return hit.vqd;
}

async function fetchDdgGetFallback(
  query: string,
  region: SearchRegion,
  timeRange: TimeRange,
  page: number,
  timeoutMs: number,
  signal?: AbortSignal
): Promise<ProviderOutcome> {
  const fallback = buildDuckDuckGoGetUrl(query, region, timeRange);
  const timeoutSig = AbortSignal.timeout(Math.max(200, timeoutMs));
  const combined = signal ? AbortSignal.any([signal, timeoutSig]) : timeoutSig;

  const res = await browserFetch(
    fallback.url,
    { method: 'GET', headers: fallback.headers, redirect: 'manual', signal: combined },
    'firefox144'
  );

  if (res.status === 202 || res.status === 403 || res.status === 429) {
    return {
      status: 'cooldown',
      data: [],
      tier: 'keyless',
      retryAfterMs: DDG_202_MS,
      error: `DuckDuckGo GET fallback returned HTTP ${res.status}`,
    };
  }
  if (!res.ok) {
    return {
      status: 'error',
      data: [],
      tier: 'keyless',
      error: `DuckDuckGo GET fallback returned HTTP ${res.status}`,
    };
  }

  const parsed = parseDuckDuckGoHtml(await res.text(), res.url || fallback.url, page);
  if (parsed.challenge) {
    return {
      status: 'cooldown',
      data: [],
      tier: 'keyless',
      retryAfterMs: DDG_202_MS,
      error: 'DuckDuckGo challenge detected on GET fallback',
    };
  }

  if (parsed.vqd) {
    storeVqdToken(makeDdgCacheKey(query, region, timeRange), parsed.vqd);
  }

  return {
    status: parsed.results.length > 0 ? 'ok' : 'empty',
    data: parsed.results,
    tier: 'keyless',
  };
}

export async function searchDuckDuckGo(
  query: string,
  ctx: AdapterExecutionContext
): Promise<ProviderOutcome> {
  const timeoutMs = ctx.timeoutMs ?? DDG_DEFAULT_TIMEOUT_MS;
  const pace = await acquirePacerSlot('ddg', timeoutMs, {
    maxWaitMs: ctx.pacerWaitMs ?? 1_500,
    signal: ctx.signal,
  });
  if (!pace.allowed) {
    return {
      status: 'cooldown',
      data: [],
      tier: 'keyless',
      retryAfterMs: 2_000,
      error: 'DuckDuckGo pacer wait exceeded budget',
    };
  }

  const cacheKey = makeDdgCacheKey(query, ctx.region, ctx.timeRange);
  let vqd = readCachedVqdToken(cacheKey);

  try {
    if (ctx.page > 1 && !vqd) {
      const bootstrapReq = buildDuckDuckGoPostRequest(query, ctx.region, ctx.timeRange, 1);
      if (bootstrapReq) {
        const bSignal = ctx.signal
          ? AbortSignal.any([ctx.signal, AbortSignal.timeout(timeoutMs)])
          : AbortSignal.timeout(timeoutMs);
        const bRes = await browserFetch(
          bootstrapReq.url,
          { ...bootstrapReq.init, signal: bSignal },
          'firefox144'
        );
        if (bRes.ok && bRes.status !== 202 && bRes.status !== 303) {
          const parsedBoot = parseDuckDuckGoHtml(await bRes.text(), bRes.url || bootstrapReq.url, 1);
          if (parsedBoot.challenge) {
            return {
              status: 'cooldown',
              data: [],
              tier: 'keyless',
              retryAfterMs: DDG_202_MS,
              error: 'DuckDuckGo challenge detected during vqd bootstrap',
            };
          }
          if (parsedBoot.vqd) {
            vqd = parsedBoot.vqd;
            storeVqdToken(cacheKey, vqd);
          }
        }
      }
    }

    const req = buildDuckDuckGoPostRequest(query, ctx.region, ctx.timeRange, ctx.page, vqd);
    if (!req) {
      return {
        status: 'empty',
        data: [],
        tier: 'keyless',
        error: ctx.page > 1 ? 'DuckDuckGo pagination token missing' : 'Query exceeds DDG length limit',
      };
    }

    const sig = ctx.signal
      ? AbortSignal.any([ctx.signal, AbortSignal.timeout(timeoutMs)])
      : AbortSignal.timeout(timeoutMs);
    const res = await browserFetch(req.url, { ...req.init, signal: sig }, 'firefox144');

    // Execute 1 GET fallback on POST 303/202 before classifying as cooldown
    if (res.status === 303 || res.status === 202) {
      return await fetchDdgGetFallback(query, ctx.region, ctx.timeRange, ctx.page, timeoutMs, ctx.signal);
    }

    if (res.status === 403 || res.status === 429) {
      return {
        status: 'cooldown',
        data: [],
        tier: 'keyless',
        retryAfterMs: QUOTA_429_MS,
        error: `DuckDuckGo HTTP ${res.status}`,
      };
    }

    if (!res.ok) {
      return {
        status: 'error',
        data: [],
        tier: 'keyless',
        error: `DuckDuckGo HTTP ${res.status}`,
      };
    }

    const parsed = parseDuckDuckGoHtml(await res.text(), res.url || req.url, ctx.page);
    if (parsed.challenge) {
      return {
        status: 'cooldown',
        data: [],
        tier: 'keyless',
        retryAfterMs: DDG_202_MS,
        error: 'DuckDuckGo bot challenge page',
      };
    }

    if (parsed.vqd) {
      storeVqdToken(cacheKey, parsed.vqd);
    }

    return {
      status: parsed.results.length > 0 ? 'ok' : 'empty',
      data: parsed.results,
      tier: 'keyless',
    };
  } catch (err) {
    return {
      status: 'error',
      data: [],
      tier: 'keyless',
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

async function fetchDdgVqdForMedia(
  query: string,
  region: SearchRegion,
  timeoutMs: number,
  signal?: AbortSignal
): Promise<string | null> {
  const profile = resolveRegionProfile(region, query);
  const sig = signal
    ? AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)])
    : AbortSignal.timeout(timeoutMs);
  const res = await browserFetch(
    `https://duckduckgo.com/?q=${encodeURIComponent(query)}&kl=${encodeURIComponent(profile.ddgKl)}`,
    {
      headers: buildBrowserHeaders(`${profile.bingLang},${profile.lang};q=0.7`),
      signal: sig,
    },
    'firefox144'
  );
  if (!res.ok) return null;
  const html = await res.text();
  const match = html.match(/vqd=["']([^"']+)["']/) || html.match(/vqd=([0-9-]+)/);
  return match?.[1] ?? null;
}

export async function searchDuckDuckGoImages(
  query: string,
  region: SearchRegion,
  timeoutMs: number = 3_500,
  signal?: AbortSignal
): Promise<SearchResult[]> {
  try {
    const vqd = await fetchDdgVqdForMedia(query, region, timeoutMs, signal);
    if (!vqd) return [];
    const profile = resolveRegionProfile(region, query);
    const sig = signal
      ? AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)])
      : AbortSignal.timeout(timeoutMs);
    const res = await browserFetch(
      `https://duckduckgo.com/i.js?q=${encodeURIComponent(query)}&o=json&vqd=${encodeURIComponent(vqd)}&l=${encodeURIComponent(profile.ddgKl)}`,
      {
        headers: buildBrowserHeaders(`${profile.bingLang},${profile.lang};q=0.7`, {
          Referer: 'https://duckduckgo.com/',
        }),
        signal: sig,
      },
      'firefox144'
    );
    if (!res.ok) return [];
    const json = (await res.json()) as { results?: Array<Record<string, unknown>> };
    const list = Array.isArray(json.results) ? json.results.slice(0, 12) : [];
    const out: SearchResult[] = [];
    for (let i = 0; i < list.length; i++) {
      const item = list[i];
      const url = typeof item.url === 'string' ? item.url : '';
      const image = typeof item.image === 'string' ? item.image : '';
      const title = typeof item.title === 'string' ? item.title : '';
      if (!url || !image) continue;
      out.push({
        id: `ddg-img-${i}-${Date.now()}`,
        title: decodeHtmlEntities(title || getDisplayUrl(url)),
        url,
        displayedUrl: getDisplayUrl(url),
        snippet: decodeHtmlEntities(title || extractDomain(url)),
        engine: 'duckduckgo',
        category: 'images',
        thumbnail: typeof item.thumbnail === 'string' ? item.thumbnail : image,
        imageWidth: typeof item.width === 'number' ? item.width : undefined,
        imageHeight: typeof item.height === 'number' ? item.height : undefined,
        rankPosition: i,
      });
    }
    return out;
  } catch {
    return [];
  }
}

export async function searchDuckDuckGoVideos(
  query: string,
  region: SearchRegion,
  timeoutMs: number = 3_500,
  signal?: AbortSignal
): Promise<SearchResult[]> {
  try {
    const vqd = await fetchDdgVqdForMedia(query, region, timeoutMs, signal);
    if (!vqd) return [];
    const profile = resolveRegionProfile(region, query);
    const sig = signal
      ? AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)])
      : AbortSignal.timeout(timeoutMs);
    const res = await browserFetch(
      `https://duckduckgo.com/v.js?q=${encodeURIComponent(query)}&o=json&vqd=${encodeURIComponent(vqd)}&l=${encodeURIComponent(profile.ddgKl)}`,
      {
        headers: buildBrowserHeaders(`${profile.bingLang},${profile.lang};q=0.7`, {
          Referer: 'https://duckduckgo.com/',
        }),
        signal: sig,
      },
      'firefox144'
    );
    if (!res.ok) return [];
    const json = (await res.json()) as { results?: Array<Record<string, unknown>> };
    const list = Array.isArray(json.results) ? json.results.slice(0, 12) : [];
    const out: SearchResult[] = [];
    for (let i = 0; i < list.length; i++) {
      const item = list[i];
      const content = typeof item.content === 'string' ? item.content : '';
      const title = typeof item.title === 'string' ? item.title : '';
      if (!content || !title) continue;
      const images = item.images as Record<string, unknown> | undefined;
      const thumb =
        (typeof images?.medium === 'string' && images.medium) ||
        (typeof images?.small === 'string' && images.small) ||
        undefined;
      out.push({
        id: `ddg-vid-${i}-${Date.now()}`,
        title: decodeHtmlEntities(title),
        url: content,
        displayedUrl: getDisplayUrl(content),
        snippet: cleanMarkdownSnippet(String(item.description || title), 220),
        engine: 'duckduckgo',
        category: 'videos',
        thumbnail: thumb,
        duration: typeof item.duration === 'string' ? item.duration : undefined,
        rankPosition: i,
      });
    }
    return out;
  } catch {
    return [];
  }
}

export async function searchDuckDuckGoNews(
  query: string,
  region: SearchRegion,
  timeoutMs: number = 3_500,
  signal?: AbortSignal
): Promise<SearchResult[]> {
  try {
    const vqd = await fetchDdgVqdForMedia(query, region, timeoutMs, signal);
    if (!vqd) return [];
    const profile = resolveRegionProfile(region, query);
    const sig = signal
      ? AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)])
      : AbortSignal.timeout(timeoutMs);
    const res = await browserFetch(
      `https://duckduckgo.com/news.js?q=${encodeURIComponent(query)}&o=json&vqd=${encodeURIComponent(vqd)}&l=${encodeURIComponent(profile.ddgKl)}`,
      {
        headers: buildBrowserHeaders(`${profile.bingLang},${profile.lang};q=0.7`, {
          Referer: 'https://duckduckgo.com/',
        }),
        signal: sig,
      },
      'firefox144'
    );
    if (!res.ok) return [];
    const json = (await res.json()) as { results?: Array<Record<string, unknown>> };
    const list = Array.isArray(json.results) ? json.results.slice(0, 18) : [];
    const out: SearchResult[] = [];
    for (let i = 0; i < list.length; i++) {
      const item = list[i];
      const url = typeof item.url === 'string' ? item.url : '';
      const title = typeof item.title === 'string' ? item.title : '';
      if (!url || !title) continue;
      const sourceName =
        typeof item.source === 'string' && item.source.trim()
          ? decodeHtmlEntities(item.source)
          : extractDomain(url);
      out.push({
        id: `ddg-news-${i}-${Date.now()}`,
        title: decodeHtmlEntities(title),
        url,
        displayedUrl: sourceName || getDisplayUrl(url),
        snippet: decodeHtmlEntities(String(item.excerpt || title)),
        engine: 'duckduckgo-news',
        category: 'news',
        publishedDate:
          typeof item.relative_time === 'string'
            ? item.relative_time
            : typeof item.date === 'string'
            ? item.date.slice(0, 10)
            : undefined,
        author: sourceName,
        thumbnail: typeof item.image === 'string' ? item.image : undefined,
        rankPosition: i,
      });
    }
    return out;
  } catch {
    return [];
  }
}

export const duckduckgoAdapter: ProviderAdapter = {
  id: 'duckduckgo',
  run: searchDuckDuckGo,
};
