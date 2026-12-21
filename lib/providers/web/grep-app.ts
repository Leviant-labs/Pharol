import { browserFetch, buildBrowserHeaders } from '../../browser-transport';
import { cleanMarkdownSnippet, decodeHtmlEntities } from '../../search-engine';
import { getDisplayUrl } from '../../search/fusion';
import { QUOTA_429_MS } from '../../search/runtime';
import type { SearchResult } from '../../search-types';
import type { AdapterExecutionContext, ProviderAdapter, ProviderOutcome } from '../types';

const GREP_APP_SEARCH_URL = 'https://grep.app/api/search';
const GREP_APP_DEFAULT_TIMEOUT_MS = 3_500;

interface GrepAppRawHit {
  repo?: { raw?: string } | string;
  path?: { raw?: string } | string;
  branch?: { raw?: string } | string;
  content?: { snippet?: string };
}

function readRawField(val: unknown): string {
  if (typeof val === 'string') return val.trim();
  if (val && typeof val === 'object' && typeof (val as { raw?: unknown }).raw === 'string') {
    return (val as { raw: string }).raw.trim();
  }
  return '';
}

/**
 * Pure grep.app code search adapter using `impit` `firefox144` TLS fingerprinting.
 */
export async function searchGrepApp(
  query: string,
  ctx: AdapterExecutionContext
): Promise<ProviderOutcome> {
  const timeoutMs = ctx.timeoutMs ?? GREP_APP_DEFAULT_TIMEOUT_MS;
  const maxResults = ctx.maxResults ?? 6;
  const timeoutSig = AbortSignal.timeout(Math.max(200, timeoutMs));
  const combinedSig = ctx.signal ? AbortSignal.any([ctx.signal, timeoutSig]) : timeoutSig;

  try {
    const url = `${GREP_APP_SEARCH_URL}?q=${encodeURIComponent(query)}`;
    const res = await browserFetch(
      url,
      {
        method: 'GET',
        headers: buildBrowserHeaders('en-US,en;q=0.9', {
          Accept: 'application/json',
          Referer: 'https://grep.app/',
        }),
        signal: combinedSig,
      },
      'firefox144'
    );

    if (res.status === 429 || res.status === 403) {
      return {
        status: 'cooldown',
        data: [],
        tier: 'keyless',
        retryAfterMs: QUOTA_429_MS,
        error: `grep.app returned HTTP ${res.status}`,
      };
    }

    if (!res.ok) {
      return {
        status: 'error',
        data: [],
        tier: 'keyless',
        error: `grep.app returned HTTP ${res.status}`,
      };
    }

    const json = (await res.json()) as { hits?: { hits?: GrepAppRawHit[] } };
    const hits = Array.isArray(json?.hits?.hits) ? json.hits.hits.slice(0, maxResults) : [];
    const mapped: SearchResult[] = [];

    for (let i = 0; i < hits.length; i++) {
      const hit = hits[i];
      const repo = readRawField(hit.repo);
      const filePath = readRawField(hit.path);
      if (!repo || !filePath) continue;
      const branch = readRawField(hit.branch) || 'HEAD';
      const targetUrl = `https://github.com/${repo}/blob/${encodeURIComponent(branch)}/${filePath}`;
      const rawSnippet =
        typeof hit.content?.snippet === 'string'
          ? hit.content.snippet.replace(/<[^>]*>/g, ' ')
          : '';

      mapped.push({
        id: `grep-app-${ctx.page}-${i}-${Date.now()}`,
        title: `${repo}: ${filePath}`,
        url: targetUrl,
        displayedUrl: getDisplayUrl(targetUrl),
        snippet: cleanMarkdownSnippet(decodeHtmlEntities(rawSnippet), 260) || `${repo}/${filePath}`,
        engine: 'grep-app',
        category: 'code',
        codeSection: 'repos',
        rankPosition: i,
      });
    }

    return {
      status: mapped.length > 0 ? 'ok' : 'empty',
      data: mapped,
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

export const grepAppAdapter: ProviderAdapter = {
  id: 'grep-app',
  run: searchGrepApp,
};
