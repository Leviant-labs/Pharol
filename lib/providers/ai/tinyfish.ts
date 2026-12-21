import { cleanMarkdownSnippet, decodeHtmlEntities, resolveRegionProfile } from '../../search-engine';
import { getDisplayUrl } from '../../search/fusion';
import { AI_PAGE1_FETCH_COUNT, QUOTA_429_MS, UPSTREAM_5XX_MS } from '../../search/runtime';
import type { SearchResult } from '../../search-types';
import { callMcpTool } from '../http';
import type { AdapterExecutionContext, ProviderAdapter, ProviderOutcome } from '../types';

const TINYFISH_MCP_URL = 'https://agent.tinyfish.ai/mcp';
const TINYFISH_DEFAULT_TIMEOUT_MS = 4_200;

function mapIntervalMinutes(timeRange: AdapterExecutionContext['timeRange']): number | undefined {
  if (timeRange === 'day') return 1_440;
  if (timeRange === 'week') return 10_080;
  if (timeRange === 'month') return 43_200;
  if (timeRange === 'year') return 525_600;
  return undefined;
}

export async function searchTinyFish(
  query: string,
  ctx: AdapterExecutionContext
): Promise<ProviderOutcome> {
  if (ctx.tier === 'keyed' && !ctx.apiKey) {
    return { status: 'auth_required', data: [], tier: ctx.tier, error: 'Missing TinyFish API key' };
  }

  const maxResults = ctx.maxResults ?? AI_PAGE1_FETCH_COUNT;
  const domainType = ctx.domainType ?? (ctx.category === 'news' ? 'news' : 'web');
  const regionProfile = resolveRegionProfile(ctx.region, query);
  const mins = mapIntervalMinutes(ctx.timeRange);

  const args: Record<string, unknown> = {
    query,
    domain_type: domainType,
    max_results: maxResults,
    page: Math.max(0, Math.min(10, ctx.page - 1)),
    ...(regionProfile.code !== 'global'
      ? { location: regionProfile.country, language: regionProfile.lang }
      : {}),
    ...(ctx.site ?? ctx.parsedQuery?.site
      ? { include_domains: ctx.site ?? ctx.parsedQuery?.site }
      : {}),
    ...(mins ? { published_within_minutes: mins } : {}),
  };

  const headers: Record<string, string> =
    ctx.tier === 'keyed' && ctx.apiKey
      ? { 'X-API-Key': ctx.apiKey }
      : { 'X-TinyFish-Access-Mode': 'keyless' };

  try {
    const res = await callMcpTool(
      TINYFISH_MCP_URL,
      headers,
      'search',
      args,
      ctx.timeoutMs ?? TINYFISH_DEFAULT_TIMEOUT_MS,
      ctx.signal
    );

    if (res.status === 401 || res.status === 403) {
      return { status: 'auth_required', data: [], tier: ctx.tier, error: `TinyFish HTTP ${res.status}` };
    }
    if (res.status === 429 || res.status === 402 || res.envelope.isError) {
      return {
        status: 'cooldown',
        data: [],
        tier: ctx.tier,
        retryAfterMs: QUOTA_429_MS,
        error: res.envelope.rpcError?.message || `TinyFish HTTP ${res.status}`,
      };
    }
    if (res.status >= 500) {
      return {
        status: 'error',
        data: [],
        tier: ctx.tier,
        retryAfterMs: UPSTREAM_5XX_MS,
        error: `TinyFish HTTP ${res.status}`,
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
        id: `tinyfish-${i}-${Date.now()}`,
        title: decodeHtmlEntities(title),
        url,
        displayedUrl: getDisplayUrl(url),
        snippet: cleanMarkdownSnippet(String(r.snippet || r.content || title), 280),
        engine: 'tinyfish',
        category: ctx.category,
        publishedDate:
          typeof r.published_at === 'string'
            ? r.published_at.slice(0, 10)
            : typeof r.date === 'string'
            ? r.date.slice(0, 10)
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

export const tinyfishAdapter: ProviderAdapter = {
  id: 'tinyfish',
  run: searchTinyFish,
};
