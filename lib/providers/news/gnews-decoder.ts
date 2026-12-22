import * as cheerio from 'cheerio';
import { browserFetch, buildBrowserHeaders } from '../../browser-transport';
import { decodeHtmlEntities, resolveRegionProfile } from '../../search-engine';
import { extractDomain, getDisplayUrl } from '../../search/fusion';
import { GNEWS_CONSENT_MS } from '../../search/runtime';
import { GNewsUrlCache } from '../../search/storage';
import type { SearchRegion, SearchResult } from '../../search-types';
import { isCooldownActive, recordCooldown, recordSuccess } from '../../server-cache';
import { fetchWithDeadline } from '../http';

export const MAX_HYBRID_GNEWS_DECODES = 6;
const GNEWS_BATCH_CONCURRENCY = 3;
const GNEWS_PER_ITEM_TIMEOUT_MS = 2_000;
const GNEWS_BATCH_DEADLINE_MS = 2_500;
const GNEWS_PROVIDER_ID = 'gnews-decoder';

export function extractGoogleNewsToken(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.hostname !== 'news.google.com') return null;
    const match = parsed.pathname.match(/^\/(?:rss\/)?articles\/([^/?#]+)/);
    return match?.[1] ?? null;
  } catch {
    return null;
  }
}

export function buildFbv4jeFormBody(token: string, sg: string, ts: number | string): string {
  const innerArgs = [
    'garturlreq',
    [
      [
        'en-US',
        'US',
        ['FINANCE_TOP_INDICES', 'WEB_TEST_1_0_0'],
        null,
        null,
        1,
        1,
        'US:en',
        null,
        180,
        null,
        null,
        null,
        null,
        null,
        0,
        null,
        null,
        [1608992183, 723341000],
      ],
      'en-US',
      'US',
      1,
      [2, 3, 4, 8],
      1,
      0,
      '655000234',
      0,
      0,
      null,
      0,
    ],
    token,
    typeof ts === 'string' ? Number(ts) || ts : ts,
    sg,
  ];

  const payload = [[['Fbv4je', JSON.stringify(innerArgs), null, 'generic']]];
  return new URLSearchParams({ 'f.req': JSON.stringify(payload) }).toString();
}

export function parseFbv4jeResponse(rawBody: string): string | null {
  if (!rawBody) return null;
  const cleaned = rawBody.replace(/^\)\]\}'\s*/, '').trim();
  const lines = cleaned.split(/\r?\n/).filter((l) => l.trim().startsWith('['));

  for (const line of lines) {
    try {
      const outer = JSON.parse(line) as unknown[];
      for (const entry of outer) {
        if (!Array.isArray(entry)) continue;
        if (entry[0] === 'wrb.fr' && entry[1] === 'Fbv4je' && typeof entry[2] === 'string') {
          const inner = JSON.parse(entry[2]) as unknown[];
          const candidate = inner[1];
          if (typeof candidate === 'string' && /^https?:\/\//i.test(candidate)) {
            const host = extractDomain(candidate);
            if (host !== 'news.google.com' && host !== 'consent.google.com') {
              return candidate;
            }
          }
        }
      }
    } catch {
      // Try next batch line
    }
  }

  return null;
}

function isGoogleConsentOrBlock(url: string, html: string): boolean {
  const host = extractDomain(url);
  if (host === 'consent.google.com' || url.includes('consent.google.com')) return true;
  if (/Before you continue to Google|consent\.google\.com/i.test(html)) return true;
  return false;
}

/**
 * Decodes a single `news.google.com/articles/<token>` or `/rss/articles/<token>` URL
 * into its underlying publisher URL via Google's `Fbv4je` `batchexecute` RPC.
 */
export async function decodeGoogleNewsUrl(
  rawUrl: string,
  options: { timeoutMs?: number; signal?: AbortSignal } = {}
): Promise<string | null> {
  const token = extractGoogleNewsToken(rawUrl);
  if (!token) return null;
  if (isCooldownActive(GNEWS_PROVIDER_ID, 'keyless')) return null;

  const timeoutMs = options.timeoutMs ?? GNEWS_PER_ITEM_TIMEOUT_MS;
  const startedAt = Date.now();
  const articleUrl = `https://news.google.com/articles/${encodeURIComponent(token)}`;

  try {
    const pageSig = options.signal
      ? AbortSignal.any([options.signal, AbortSignal.timeout(timeoutMs)])
      : AbortSignal.timeout(timeoutMs);
    const pageRes = await browserFetch(
      articleUrl,
      {
        method: 'GET',
        headers: buildBrowserHeaders('en-US,en;q=0.9'),
        redirect: 'follow',
        signal: pageSig,
      },
      'firefox144'
    );

    if (pageRes.status === 429) {
      recordCooldown(GNEWS_PROVIDER_ID, 'keyless', GNEWS_CONSENT_MS, { reason: 'HTTP 429 on article' });
      return null;
    }
    if (!pageRes.ok) {
      recordCooldown(GNEWS_PROVIDER_ID, 'keyless', GNEWS_CONSENT_MS, { reason: `HTTP ${pageRes.status}` });
      return null;
    }

    const html = await pageRes.text();
    if (isGoogleConsentOrBlock(pageRes.url || articleUrl, html)) {
      recordCooldown(GNEWS_PROVIDER_ID, 'keyless', GNEWS_CONSENT_MS, { reason: 'consent.google.com' });
      return null;
    }

    const sgMatch = html.match(/data-n-a-sg=["']([^"']+)["']/);
    const tsMatch = html.match(/data-n-a-ts=["'](\d+)["']/);
    if (!sgMatch?.[1] || !tsMatch?.[1]) {
      recordCooldown(GNEWS_PROVIDER_ID, 'keyless', GNEWS_CONSENT_MS, { reason: 'Missing data-n-a-sg/ts' });
      return null;
    }

    const remaining = Math.max(400, timeoutMs - (Date.now() - startedAt));
    const rpcRes = await fetchWithDeadline(
      'https://news.google.com/_/DotsSplashUi/data/batchexecute?rpcids=Fbv4je',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
          Referer: 'https://news.google.com/',
        },
        body: buildFbv4jeFormBody(token, sgMatch[1], tsMatch[1]),
      },
      remaining,
      options.signal
    );

    if (rpcRes.status === 429) {
      recordCooldown(GNEWS_PROVIDER_ID, 'keyless', GNEWS_CONSENT_MS, { reason: 'HTTP 429 on batchexecute' });
      return null;
    }
    if (!rpcRes.ok) {
      recordCooldown(GNEWS_PROVIDER_ID, 'keyless', GNEWS_CONSENT_MS, { reason: `batchexecute HTTP ${rpcRes.status}` });
      return null;
    }

    const rpcBody = await rpcRes.text();
    const decoded = parseFbv4jeResponse(rpcBody);
    if (!decoded) {
      recordCooldown(GNEWS_PROVIDER_ID, 'keyless', GNEWS_CONSENT_MS, { reason: 'Fbv4je parse failure' });
      return null;
    }

    recordSuccess(GNEWS_PROVIDER_ID, 'keyless');
    return decoded;
  } catch {
    return null;
  }
}

export function parseGoogleNewsRssItems(xml: string, maxItems: number = 18): SearchResult[] {
  const $ = cheerio.load(xml, { xmlMode: true });
  const items: SearchResult[] = [];

  $('item').each((i, el) => {
    if (i >= maxItems) return false;
    const rawTitle = $(el).find('title').text().trim();
    const rawLink = $(el).find('link').text().trim();
    const rawDesc = $(el).find('description').text().trim();
    const pubDate = $(el).find('pubDate').text().trim();
    const sourceEl = $(el).find('source').first();
    const sourceName = sourceEl.text().trim();
    const sourceUrl = sourceEl.attr('url')?.trim();

    if (!rawTitle || !rawLink) return;

    const cleanTitle = decodeHtmlEntities(rawTitle).replace(/\s+-\s+[^-]+$/, '').trim() || decodeHtmlEntities(rawTitle);
    const publisherUrl =
      sourceUrl && /^https?:\/\//i.test(sourceUrl) ? sourceUrl : undefined;
    const sourceDomain = publisherUrl ? extractDomain(publisherUrl) : undefined;
    const cleanSnippet = decodeHtmlEntities(rawDesc).replace(/<[^>]*>/g, '').trim() || cleanTitle;

    items.push({
      id: `google-news-${i}-${Date.now()}`,
      title: cleanTitle,
      url: rawLink,
      displayedUrl: sourceName || sourceDomain || getDisplayUrl(rawLink),
      ...(publisherUrl ? { publisherUrl } : {}),
      ...(sourceDomain ? { sourceDomain } : {}),
      snippet: cleanSnippet,
      engine: 'google-news',
      category: 'news',
      publishedDate: pubDate || undefined,
      author: sourceName || sourceDomain,
      rankPosition: i,
    });
  });

  return items;
}

function buildGoogleNewsRssUrl(query: string | undefined, topic: string, region: SearchRegion): string {
  const profile = resolveRegionProfile(region, query);
  const hl = profile.code === 'global' ? 'en-US' : profile.code;
  const gl = profile.country;
  const ceid = `${gl}:${profile.lang}`;

  if (query && query.trim()) {
    return `https://news.google.com/rss/search?q=${encodeURIComponent(query.trim())}&hl=${encodeURIComponent(hl)}&gl=${encodeURIComponent(gl)}&ceid=${encodeURIComponent(ceid)}`;
  }

  const t = topic.toUpperCase();
  if (t && t !== 'TOP') {
    return `https://news.google.com/rss/headlines/section/topic/${encodeURIComponent(t)}?hl=${encodeURIComponent(hl)}&gl=${encodeURIComponent(gl)}&ceid=${encodeURIComponent(ceid)}`;
  }

  return `https://news.google.com/rss?hl=${encodeURIComponent(hl)}&gl=${encodeURIComponent(gl)}&ceid=${encodeURIComponent(ceid)}`;
}

/**
 * Fetches localized Google News RSS, attributes `<source url>` logical publisher domains
 * at zero HTTP cost, checks `GNewsUrlCache`, and runs bounded hybrid `Fbv4je` decoding
 * only when `decodeMode === 'hybrid'`.
 */
export async function fetchGoogleNewsRss(options: {
  query?: string;
  topic?: string;
  region: SearchRegion;
  decodeMode: 'hybrid' | 'lazy-only' | 'off';
  maxDecodes?: number;
  maxItems?: number;
  timeoutMs?: number;
  signal?: AbortSignal;
}): Promise<SearchResult[]> {
  const rssUrl = buildGoogleNewsRssUrl(options.query, options.topic || 'TOP', options.region);

  let xml: string;
  try {
    const res = await fetchWithDeadline(
      rssUrl,
      {
        headers: {
          Accept: 'application/rss+xml, application/xml, text/xml',
          'User-Agent': 'Pharol/1.0',
        },
      },
      options.timeoutMs ?? 3_500,
      options.signal
    );
    if (!res.ok) return [];
    xml = await res.text();
  } catch {
    return [];
  }

  const items = parseGoogleNewsRssItems(xml, options.maxItems ?? 18);
  if (items.length === 0) return [];
  if (options.decodeMode === 'off') return items;

  const tokenForIndex = items.map((item) => extractGoogleNewsToken(item.url));
  const tokens = tokenForIndex.filter((t): t is string => Boolean(t));
  const urlCache = new GNewsUrlCache();
  const cachedHits = tokens.length > 0 ? await urlCache.getMany(tokens) : new Map<string, string>();

  const uncachedIndices: number[] = [];
  for (let i = 0; i < items.length; i++) {
    const tok = tokenForIndex[i];
    if (!tok) continue;
    const hit = cachedHits.get(tok);
    if (hit) {
      items[i].url = hit;
      items[i].displayedUrl = getDisplayUrl(hit);
      items[i].sourceDomain = items[i].sourceDomain || extractDomain(hit);
    } else {
      uncachedIndices.push(i);
    }
  }

  const maxDecodes = Math.min(
    MAX_HYBRID_GNEWS_DECODES,
    Math.max(0, options.maxDecodes ?? MAX_HYBRID_GNEWS_DECODES)
  );
  if (
    options.decodeMode !== 'hybrid' ||
    maxDecodes === 0 ||
    uncachedIndices.length === 0 ||
    isCooldownActive(GNEWS_PROVIDER_ID, 'keyless')
  ) {
    return items;
  }

  const batchDeadlineAt = Date.now() + GNEWS_BATCH_DEADLINE_MS;
  const targets = uncachedIndices.slice(0, maxDecodes);
  const resolvedEntries: Record<string, string> = {};
  let cursor = 0;

  const worker = async () => {
    while (cursor < targets.length) {
      if (isCooldownActive(GNEWS_PROVIDER_ID, 'keyless')) break;
      const remaining = batchDeadlineAt - Date.now();
      if (remaining <= 200 || options.signal?.aborted) break;

      const idx = targets[cursor++];
      const tok = tokenForIndex[idx];
      if (!tok) continue;

      const decoded = await decodeGoogleNewsUrl(items[idx].url, {
        timeoutMs: Math.min(GNEWS_PER_ITEM_TIMEOUT_MS, remaining),
        signal: options.signal,
      });

      if (decoded) {
        items[idx].url = decoded;
        items[idx].displayedUrl = getDisplayUrl(decoded);
        items[idx].sourceDomain = items[idx].sourceDomain || extractDomain(decoded);
        resolvedEntries[tok] = decoded;
      }
    }
  };

  await Promise.allSettled(
    Array.from({ length: Math.min(GNEWS_BATCH_CONCURRENCY, targets.length) }, () => worker())
  );

  if (Object.keys(resolvedEntries).length > 0) {
    await urlCache.setMany(resolvedEntries);
  }

  return items;
}
