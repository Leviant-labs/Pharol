import * as cheerio from 'cheerio';
import { resolveProviderConfig, type ProviderContext } from './provider-config';
import { openAlexGet, mapOpenAlexWork, OpenAlexError } from './openalex';
import { getProviderSpec } from './providers/manifest';
import { exaAdapter } from './providers/ai/exa';
import { firecrawlAdapter } from './providers/ai/firecrawl';
import { jinaSearchAdapter } from './providers/ai/jina';
import { keenableAdapter } from './providers/ai/keenable';
import { parallelAdapter } from './providers/ai/parallel';
import { tavilyAdapter } from './providers/ai/tavily';
import { tinyfishAdapter } from './providers/ai/tinyfish';
import { youAdapter } from './providers/ai/you';
import { fetchGoogleNewsRss } from './providers/news/gnews-decoder';
import type { AdapterExecutionContext, ProviderAdapter } from './providers/types';
import { duckduckgoAdapter } from './providers/web/duckduckgo';
import { grepAppAdapter } from './providers/web/grep-app';
import { marginaliaAdapter } from './providers/web/marginalia';
import {
  parseSearchSyntax,
  filterResultsBySyntax,
  decodeHtmlEntities,
  getDisplayUrl,
  extractBingTargetUrl,
  extractDomain,
  reconstructOpenAlexAbstract,
  cleanMarkdownSnippet,
  parseMcpJsonRpcPayload,
  parseContext7ResolveResponse,
  parseContext7DocsResponse,
  buildRepoWikiLinks,
  isDeepWikiErrorText,
  sanitizeTrustedBaseUrl,
  detectQueryRegionHint,
  detectSearchIntent,
  normalizeConceptKeywords,
  extractWikidataAttributes,
  fuseAndRankResults,
  resolveRegionProfile,
} from './search-engine';
import { loadSearchProfile } from './search/profile';
import {
  ARXIV_403_MS,
  executeAiPoolSlot,
  executeWithKeylessFirst,
  QUOTA_429_MS,
} from './search/runtime';
import {
  buildSearchCacheKey,
  computeCategoryKeyHash,
  getCachedSearchResponse,
  isCooldownActive,
  recordCooldown,
  recordSuccess,
  setCachedSearchResponse,
  sha256Prefix12,
} from './server-cache';
import { evaluateInstantUtility } from './instant-tools';
import {
  buildUpstreamNewsQuery,
  classifySportsNewsItem,
  isSportsQuery,
  searchNews,
} from './news-service';
import {
  AiPoolConfig,
  SearchCategory,
  SearchPolicyOverrides,
  SearchRegion,
  SearchResult,
  NewsAccessFilter,
  KnowledgeBox,
  ConceptOverview,
  IntentSectionStrip,
  InstantAnswer,
  SearchResponse,
  EngineHealth,
  TimeRange,
} from './search-types';

const ALL_MODULAR_ADAPTERS = new Map<string, ProviderAdapter>([
  ['duckduckgo', duckduckgoAdapter],
  ['marginalia', marginaliaAdapter],
  ['grep-app', grepAppAdapter],
  ['keenable', keenableAdapter],
  ['tavily', tavilyAdapter],
  ['parallel', parallelAdapter],
  ['exa', exaAdapter],
  ['tinyfish', tinyfishAdapter],
  ['you', youAdapter],
  ['firecrawl', firecrawlAdapter],
  ['jina-search', jinaSearchAdapter],
]);

const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

class RateLimitQuotaError extends Error {
  constructor(engineId: string) {
    super(`Rate limit hit for ${engineId}`);
    this.name = 'RateLimitQuotaError';
  }
}

function checkQuotaResponse(engineId: string, res: Response): void {
  if (res.status === 429 || res.status === 402) {
    throw new RateLimitQuotaError(engineId);
  }
}

function buildRelatedQueries(
  cleanQ: string,
  results: SearchResult[],
  newsHighlights: SearchResult[],
  lang: string
): string[] {
  const candidates: string[] = [];
  const lowerQ = cleanQ.toLowerCase();

  if (newsHighlights.length > 0 && !/\b(news|notícias|noticias)\b/i.test(cleanQ)) {
    candidates.push(lang === 'pt' ? `${cleanQ} notícias` : `${cleanQ} latest news`);
  }

  for (const r of results.slice(0, 6)) {
    const cleanTitle = r.title.split(/\s[-—|:]\s/)[0]?.trim() || '';
    if (
      cleanTitle.length > cleanQ.length + 4 &&
      cleanTitle.length <= 44 &&
      cleanTitle.toLowerCase() !== lowerQ &&
      !candidates.some((c) => c.toLowerCase() === cleanTitle.toLowerCase())
    ) {
      candidates.push(cleanTitle);
    }
    if (candidates.length >= 4) break;
  }

  if (candidates.length < 3) {
    const fallbacks =
      lang === 'pt'
        ? [`${cleanQ} biografia`, `${cleanQ} site oficial`, `${cleanQ} hoje`]
        : [`${cleanQ} overview`, `${cleanQ} official site`, `${cleanQ} recent updates`];
    for (const fb of fallbacks) {
      if (!candidates.some((c) => c.toLowerCase() === fb.toLowerCase())) {
        candidates.push(fb);
      }
      if (candidates.length >= 4) break;
    }
  }

  return candidates.slice(0, 4);
}

async function fetchWithTimeout(url: string, options: RequestInit = {}, timeoutMs = 3800) {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const onParentAbort = () => {
    if (timer) {
      clearTimeout(timer);
      timer = undefined;
    }
    controller.abort();
  };
  if (options.signal?.aborted) {
    controller.abort();
  } else if (options.signal) {
    options.signal.addEventListener('abort', onParentAbort, { once: true });
  }
  if (!controller.signal.aborted) {
    timer = setTimeout(() => controller.abort(), Math.max(1, timeoutMs));
  }
  const signal = options.signal
    ? AbortSignal.any([options.signal, controller.signal])
    : controller.signal;
  try {
    return await fetch(url, {
      ...options,
      signal,
    });
  } finally {
    if (timer) clearTimeout(timer);
    options.signal?.removeEventListener('abort', onParentAbort);
  }
}

function raceWithBudget<T>(
  promise: Promise<T>,
  budgetMs: number,
  signal?: AbortSignal
): Promise<T | null> {
  if (budgetMs <= 0 || signal?.aborted) {
    promise.catch(() => {});
    return Promise.resolve(null);
  }
  return new Promise<T | null>((resolve, reject) => {
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    function cleanup() {
      if (timer) {
        clearTimeout(timer);
        timer = undefined;
      }
      signal?.removeEventListener('abort', onAbort);
    }
    function onAbort() {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(null);
    }
    signal?.addEventListener('abort', onAbort, { once: true });
    timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(null);
    }, budgetMs);
    promise.then(
      (value) => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve(value);
      },
      (err) => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(err);
      }
    );
  });
}

async function callMcpSearchTool(
  engineId: string,
  endpoint: string,
  headers: Record<string, string>,
  toolName: string,
  toolArgs: Record<string, unknown>,
  timeoutMs: number,
  signal?: AbortSignal
): Promise<string | null> {
  const res = await fetchWithTimeout(
    endpoint,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        ...headers,
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name: toolName, arguments: toolArgs },
      }),
      ...(signal ? { signal } : {}),
    },
    timeoutMs
  );
  checkQuotaResponse(engineId, res);
  if (!res.ok) return null;
  const raw = await res.text();
  return parseMcpJsonRpcPayload(raw);
}

export interface RunMetasearchOptions extends ProviderContext {
  rawQuery: string;
  category: SearchCategory;
  enginesParam?: string | null;
  page?: number;
  timeRange?: TimeRange;
  region?: SearchRegion;
  acceptLanguage?: string;
  includeConceptOverview?: boolean;
  includeSyntheticFallbacks?: boolean;
  ignoreBangRouting?: boolean;
  newsTopic?: 'TOP' | 'TECHNOLOGY' | 'SCIENCE' | 'BUSINESS';
  newsAccess?: NewsAccessFilter;
  policyOverrides?: SearchPolicyOverrides;
  onBatch?: (partial: SearchResponse) => void;
  /** Total request budget in ms (defaults by category). */
  deadlineMs?: number;
  /** Optional caller cancellation signal (e.g. HTTP request abort). */
  signal?: AbortSignal;
}

export async function runMetasearch(options: RunMetasearchOptions): Promise<SearchResponse> {
  const startTime = Date.now();
  const rawQuery = options.rawQuery.trim();
  const page = Math.max(1, Math.min(10, options.page || 1));
  const providers = resolveProviderConfig(options);
  const {
    context7ApiKey: c7Key,
    semanticScholarApiKey: s2Key,
    coreApiKey: coreKey,
    githubToken: ghToken,
    jinaApiKey: jinaKey,
  } = providers;

  if (!rawQuery) {
    if (options.category === 'news') {
      const newsResp = await searchNews({
        query: undefined,
        topic: options.newsTopic || 'TOP',
        access: options.newsAccess || 'free',
        region: options.region || 'auto',
        timeRange: options.timeRange && options.timeRange !== 'all' ? options.timeRange : undefined,
        acceptLanguage: options.acceptLanguage,
        policyOverrides: options.policyOverrides,
        signal: options.signal,
        userConfig: options.userConfig,
        providerDefaults: options.providerDefaults,
      });
      const newsResponse: SearchResponse = {
        query: '',
        parsedQuery: parseSearchSyntax(''),
        category: 'news',
        results: newsResp.items,
        totalResults: newsResp.items.length,
        timeTakenMs: Date.now() - startTime,
        relatedTopics: newsResp.clusters.slice(0, 6).map((c) => c.topic),
        enginesUsed: newsResp.sourcesUsed,
        page,
        hasMore: false,
        cacheHit: false,
        engineHealth: newsResp.engineHealth ?? [],
      };
      options.onBatch?.(newsResponse);
      return newsResponse;
    }
    return {
      query: '',
      parsedQuery: parseSearchSyntax(''),
      category: options.category,
      results: [],
      totalResults: 0,
      timeTakenMs: 0,
      enginesUsed: [],
      page,
      hasMore: false,
      engineHealth: [],
    };
  }

  const parsedQuery = parseSearchSyntax(rawQuery);
  const timeRange: TimeRange =
    parsedQuery.timeRange ??
    (options.timeRange && options.timeRange !== 'all' ? options.timeRange : 'all');
  parsedQuery.timeRange = timeRange;

  // Allow !bang shortcuts to steer category and/or targeted engines seamlessly
  const effectiveCategory: SearchCategory =
    (!options.ignoreBangRouting && parsedQuery.bang?.category) || options.category;
  const bangEngines = options.ignoreBangRouting ? undefined : parsedQuery.bang?.engines;

  const explicitEnginesList = bangEngines
    ? bangEngines.map((e) => e.toLowerCase())
    : options.enginesParam?.trim()
    ? options.enginesParam
        .split(',')
        .map((e) => e.trim().toLowerCase())
        .filter(Boolean)
    : null;

  const allowedEngines = explicitEnginesList ? new Set(explicitEnginesList) : null;

  const profileOverrides: SearchPolicyOverrides | undefined =
    options.policyOverrides || options.enginesParam
      ? {
          ...options.policyOverrides,
          ...(!options.policyOverrides?.engines && explicitEnginesList
            ? { engines: explicitEnginesList }
            : {}),
        }
      : undefined;

  const profile = await loadSearchProfile(profileOverrides, effectiveCategory);
  const activeProfileSets: Record<SearchCategory, Set<string>> = {
    all: new Set(profile.categories.all.activeEngines.map((e) => e.toLowerCase())),
    code: new Set(profile.categories.code.activeEngines.map((e) => e.toLowerCase())),
    science: new Set(profile.categories.science.activeEngines.map((e) => e.toLowerCase())),
    news: new Set(profile.categories.news.activeEngines.map((e) => e.toLowerCase())),
    images: new Set(profile.categories.images.activeEngines.map((e) => e.toLowerCase())),
    videos: new Set(profile.categories.videos.activeEngines.map((e) => e.toLowerCase())),
  };

  const isEngineEnabled = (eng: string, scope: SearchCategory = effectiveCategory) =>
    allowedEngines
      ? allowedEngines.has(eng.toLowerCase())
      : activeProfileSets[scope].has(eng.toLowerCase());

  const hasNewsOperators =
    Boolean(parsedQuery.bang) ||
    Boolean(parsedQuery.timeRange && parsedQuery.timeRange !== 'all') ||
    Boolean(parsedQuery.regionOverride) ||
    Boolean(parsedQuery.newsAccess) ||
    Boolean(parsedQuery.newsTopic);
  const effectiveNewsQuery = parsedQuery.cleanQuery
    ? parsedQuery.cleanQuery
    : hasNewsOperators
    ? undefined
    : rawQuery;
  const warnings: string[] = [];
  if (/\sOR\s/.test(parsedQuery.cleanQuery)) {
    warnings.push(
      'Boolean OR operators are treated literally by most keyless engines; prefer concise natural keywords.'
    );
  }

  const quotedTokens = parsedQuery.exactPhrases.map((p) => `"${p}"`).join(' ');
  const upstreamTerms =
    [quotedTokens, parsedQuery.cleanQuery].filter(Boolean).join(' ').trim() || rawQuery;
  const rankingTerms =
    [...parsedQuery.exactPhrases, parsedQuery.cleanQuery].filter(Boolean).join(' ').trim() ||
    rawQuery;
  const cleanQ = rankingTerms;
  const effectiveQuery = parsedQuery.site
    ? `${upstreamTerms} site:${parsedQuery.site}`
    : upstreamTerms;
  const searchIntent = detectSearchIntent(cleanQ);
  const regionProfile = resolveRegionProfile(
    parsedQuery.regionOverride || options.region || 'auto',
    cleanQ,
    options.acceptLanguage
  );

  const instantUtility =
    effectiveCategory === 'all' || effectiveCategory === 'code'
      ? evaluateInstantUtility(cleanQ)
      : null;

  const categoryStrategy =
    profile.categories[effectiveCategory].aiPool?.strategy ?? 'keyless-first';
  const categoryKeyHash = computeCategoryKeyHash(effectiveCategory, providers);
  const effectiveProfileHash = sha256Prefix12(
    JSON.stringify({
      profile,
      enginesParam: options.enginesParam || '',
      bangEngines: bangEngines || [],
      newsTopic: parsedQuery.newsTopic ?? options.newsTopic ?? '',
      newsAccess: parsedQuery.newsAccess ?? options.newsAccess ?? '',
    })
  );

  const keylessCacheKey = buildSearchCacheKey({
    query: rawQuery,
    category: effectiveCategory,
    region: regionProfile.code,
    timeRange,
    page,
    includeConceptOverview: options.includeConceptOverview !== false,
    effectiveProfileHash,
    effectiveTier: 'keyless',
  });
  const keyedCacheKey =
    categoryKeyHash !== 'nokey'
      ? buildSearchCacheKey({
          query: rawQuery,
          category: effectiveCategory,
          region: regionProfile.code,
          timeRange,
          page,
          includeConceptOverview: options.includeConceptOverview !== false,
          effectiveProfileHash,
          effectiveTier: `keyed:${categoryKeyHash}`,
        })
      : null;

  const probeCached = (): SearchResponse | null => {
    if (categoryStrategy === 'keyed-only' || categoryStrategy === 'keyed-first') {
      if (keyedCacheKey) {
        const hit = getCachedSearchResponse(keyedCacheKey);
        if (hit) return hit;
      }
      if (categoryStrategy === 'keyed-only') return null;
    }
    const keylessHit = getCachedSearchResponse(keylessCacheKey);
    if (keylessHit) return keylessHit;
    if (keyedCacheKey && categoryStrategy !== 'keyless-only') {
      return getCachedSearchResponse(keyedCacheKey);
    }
    return null;
  };

  const cached = probeCached();
  if (cached) {
    const hydrated: SearchResponse = {
      ...cached,
      instantAnswer: instantUtility || cached.instantAnswer,
    };
    options.onBatch?.(hydrated);
    return hydrated;
  }

  const totalDeadlineMs =
    options.deadlineMs ??
    (effectiveCategory === 'code' || effectiveCategory === 'science' || effectiveCategory === 'news'
      ? 7_500
      : 6_000);
  const deadlineAt = startTime + totalDeadlineMs;
  const deadlineController = new AbortController();
  const remainingBudgetMs = () => Math.max(0, deadlineAt - Date.now());
  let finalized = false;
  const onParentAbort = () => {
    deadlineController.abort(options.signal?.reason ?? new Error('Request aborted'));
  };
  if (options.signal) {
    if (options.signal.aborted) {
      deadlineController.abort(options.signal.reason ?? new Error('Request aborted'));
    } else {
      options.signal.addEventListener('abort', onParentAbort, { once: true });
    }
  }
  const deadlineTimer = setTimeout(() => {
    deadlineController.abort(new Error('Search request deadline exceeded'));
  }, Math.max(0, deadlineAt - Date.now()));
  const cleanupDeadline = () => {
    clearTimeout(deadlineTimer);
    options.signal?.removeEventListener('abort', onParentAbort);
    if (!deadlineController.signal.aborted) {
      deadlineController.abort(new Error('Metasearch finalized'));
    }
  };
  const budgetFetch = (url: string, init: RequestInit = {}, maxTimeoutMs = 3800) =>
    fetchWithTimeout(
      url,
      {
        ...init,
        signal: init.signal
          ? AbortSignal.any([init.signal, deadlineController.signal])
          : deadlineController.signal,
      },
      Math.max(1, Math.min(maxTimeoutMs, remainingBudgetMs()))
    );

  // Delegate full `news` category runs directly to `searchNews` (`lib/news-service.ts`)
  if (effectiveCategory === 'news') {
    try {
      const newsResp = await searchNews({
        query: effectiveNewsQuery,
        topic: parsedQuery.newsTopic ?? options.newsTopic ?? 'TOP',
        access: parsedQuery.newsAccess ?? options.newsAccess ?? 'free',
        region: parsedQuery.regionOverride || options.region || 'auto',
        timeRange: timeRange !== 'all' ? timeRange : undefined,
        parsedQuery,
        acceptLanguage: options.acceptLanguage,
        profile,
        signal: deadlineController.signal,
        userConfig: options.userConfig,
        providerDefaults: options.providerDefaults,
      });
      const usedKeyedNews = Boolean(
        newsResp.engineHealth?.some((h) => h.tier === 'keyed' && (h.status === 'ok' || h.status === 'empty'))
      );
      const newsResponse: SearchResponse = {
        query: rawQuery,
        parsedQuery,
        category: 'news',
        results: newsResp.items,
        totalResults: newsResp.items.length,
        timeTakenMs: Date.now() - startTime,
        instantAnswer: instantUtility,
        relatedTopics: newsResp.clusters.slice(0, 6).map((c) => c.topic),
        enginesUsed: newsResp.sourcesUsed,
        page,
        hasMore: false,
        cacheHit: false,
        engineHealth: newsResp.engineHealth ?? [],
      };
      options.onBatch?.(newsResponse);
      if (!options.signal?.aborted) {
        setCachedSearchResponse(
          usedKeyedNews && keyedCacheKey ? keyedCacheKey : keylessCacheKey,
          newsResponse
        );
      }
      return newsResponse;
    } finally {
      finalized = true;
      cleanupDeadline();
    }
  }

  const enginesUsed: string[] = [];
  const aggregatedResults: SearchResult[] = [];
  const engineHealthMap = new Map<string, EngineHealth>();
  let knowledgeBox: KnowledgeBox | null = null;
  let conceptOverview: ConceptOverview | null = null;
  let instantAnswer: InstantAnswer | null = instantUtility;
  let newsHighlights: SearchResult[] = [];
  let relatedTopics: string[] = [];
  let usedKeyedProvenance = false;

  const coreTasks: Promise<unknown>[] = [];
  const supplementalTasks: Promise<unknown>[] = [];
  const scheduleSupplemental = (task: Promise<unknown>): Promise<unknown> => {
    const guarded = task.catch(() => {});
    supplementalTasks.push(guarded);
    return guarded;
  };

  const trackEngine = async (
    engineId: string,
    label: string,
    fn: () => Promise<number>,
    tier: 'keyless' | 'keyed' = 'keyless',
    apiKey?: string
  ) => {
    if (isCooldownActive(engineId, tier, apiKey)) {
      engineHealthMap.set(engineId, {
        engine: engineId,
        label,
        status: 'cooldown',
        count: 0,
        durationMs: 0,
        tier,
      });
      return;
    }

    const t0 = Date.now();
    try {
      const count = await fn();
      if (tier === 'keyed') usedKeyedProvenance = true;
      if (count > 0) recordSuccess(engineId, tier, apiKey);
      engineHealthMap.set(engineId, {
        engine: engineId,
        label,
        status: count > 0 ? 'ok' : 'empty',
        count,
        durationMs: Date.now() - t0,
        tier,
      });
      if (count > 0 && !enginesUsed.includes(engineId)) {
        enginesUsed.push(engineId);
      }
      if (count > 0) {
        emitBatch();
      }
    } catch (err) {
      const isQuota =
        err instanceof RateLimitQuotaError ||
        (err instanceof OpenAlexError && [402, 429].includes(err.status));
      if (isQuota) {
        recordCooldown(engineId, tier, QUOTA_429_MS, { apiKey });
      }
      const isTimeout = err instanceof Error && (err.name === 'AbortError' || err.name === 'TimeoutError');
      engineHealthMap.set(engineId, {
        engine: engineId,
        label,
        status: isQuota ? 'cooldown' : isTimeout ? 'timeout' : 'error',
        count: 0,
        durationMs: Date.now() - t0,
        tier,
      });
    }
  };

  const runAdapterWithPolicy = async (
    engineId: string,
    label: string,
    categoryForResult: SearchCategory,
    strategy = categoryStrategy,
    extraCtx: Partial<Omit<AdapterExecutionContext, 'tier' | 'apiKey'>> = {}
  ) => {
    const adapter = ALL_MODULAR_ADAPTERS.get(engineId);
    if (!adapter) return;
    const t0 = Date.now();
    const slotDeadlineMs = Math.max(0, Math.min(4_500, remainingBudgetMs()));
    const res = await executeWithKeylessFirst(
      [engineId],
      [engineId],
      strategy,
      {
        category: categoryForResult,
        timeRange,
        region: regionProfile.code,
        page,
        parsedQuery,
        ...extraCtx,
        signal: extraCtx.signal ?? deadlineController.signal,
      },
      async (id, attemptCtx) => {
        const target = ALL_MODULAR_ADAPTERS.get(id);
        if (!target) return { status: 'unsupported', data: [], tier: attemptCtx.tier };
        return target.run(effectiveQuery, attemptCtx);
      },
      {
        providerConfig: providers,
        maxTier1Attempts: 1,
        maxTier2Attempts: 1,
        slotDeadlineMs,
      }
    );
    if (res.usedKeyed) usedKeyedProvenance = true;
    const lastAttempt = res.attempts[res.attempts.length - 1];
    const resolvedTier = res.tier ?? lastAttempt?.tier ?? 'keyless';
    if (res.outcome?.status === 'ok' && res.outcome.data.length > 0) {
      for (const item of res.outcome.data) {
        aggregatedResults.push({ ...item, category: categoryForResult });
      }
      if (!enginesUsed.includes(engineId)) enginesUsed.push(engineId);
      engineHealthMap.set(engineId, {
        engine: engineId,
        label,
        status: 'ok',
        count: res.outcome.data.length,
        durationMs: Date.now() - t0,
        tier: resolvedTier,
      });
      emitBatch();
    } else {
      const st =
        res.attempts.length === 0 && isCooldownActive(engineId, 'keyless')
          ? 'cooldown'
          : lastAttempt?.status === 'cooldown'
          ? 'cooldown'
          : lastAttempt?.status === 'empty'
          ? 'empty'
          : 'error';
      engineHealthMap.set(engineId, {
        engine: engineId,
        label,
        status: st,
        count: 0,
        durationMs: Date.now() - t0,
        tier: resolvedTier,
      });
    }
  };

  const runAiPool = async (
    poolConfig: AiPoolConfig | undefined,
    categoryForResult: SearchCategory,
    extraCtx: Partial<Omit<AdapterExecutionContext, 'tier' | 'apiKey'>> = {},
    excludeProviderIds?: ReadonlySet<string>,
    slotDeadlineOverrideMs?: number
  ): Promise<{ providerId: string | null; count: number }> => {
    if (!poolConfig || poolConfig.slots <= 0) {
      return { providerId: null, count: 0 };
    }
    const effectiveSlotDeadlineMs = Math.max(
      0,
      Math.min(poolConfig.slotDeadlineMs, slotDeadlineOverrideMs ?? remainingBudgetMs())
    );
    if (effectiveSlotDeadlineMs <= 0) {
      return { providerId: null, count: 0 };
    }
    const t0 = Date.now();
    const res = await executeAiPoolSlot<SearchResult[]>(
      { ...poolConfig, slotDeadlineMs: effectiveSlotDeadlineMs },
      effectiveQuery,
      {
        category: categoryForResult,
        timeRange,
        region: regionProfile.code,
        page,
        parsedQuery,
        ...extraCtx,
        signal: extraCtx.signal ?? deadlineController.signal,
      },
      ALL_MODULAR_ADAPTERS,
      {
        providerConfig: providers,
        excludeProviderIds,
      }
    );
    if (res.usedKeyed) usedKeyedProvenance = true;
    for (const attempt of res.attempts) {
      if (attempt.providerId !== res.providerId) {
        engineHealthMap.set(attempt.providerId, {
          engine: attempt.providerId,
          label: getProviderSpec(attempt.providerId)?.label ?? attempt.providerId,
          status:
            attempt.status === 'cooldown'
              ? 'cooldown'
              : attempt.status === 'empty'
              ? 'empty'
              : 'error',
          count: 0,
          durationMs: attempt.durationMs,
          tier: attempt.tier,
        });
      }
    }
    if (res.providerId && res.outcome?.status === 'ok' && res.outcome.data.length > 0) {
      for (const item of res.outcome.data) {
        aggregatedResults.push({
          ...item,
          category: categoryForResult,
        });
      }
      if (!enginesUsed.includes(res.providerId)) enginesUsed.push(res.providerId);
      engineHealthMap.set(res.providerId, {
        engine: res.providerId,
        label: getProviderSpec(res.providerId)?.label ?? res.providerId,
        status: 'ok',
        count: res.outcome.data.length,
        durationMs: Date.now() - t0,
        tier: res.tier ?? undefined,
      });
      emitBatch();
      return { providerId: res.providerId, count: res.outcome.data.length };
    }
    if (res.providerId && res.outcome) {
      engineHealthMap.set(res.providerId, {
        engine: res.providerId,
        label: getProviderSpec(res.providerId)?.label ?? res.providerId,
        status:
          res.outcome.status === 'empty'
            ? 'empty'
            : res.outcome.status === 'cooldown'
            ? 'cooldown'
            : 'error',
        count: 0,
        durationMs: Date.now() - t0,
        tier: res.tier ?? undefined,
      });
    }
    return { providerId: res.providerId, count: 0 };
  };

  const buildSnapshot = (isFinal: boolean): SearchResponse => {
    let filtered = filterResultsBySyntax(aggregatedResults, parsedQuery, timeRange);
    if (
      aggregatedResults.length > 0 &&
      filtered.length === 0 &&
      parsedQuery.exactPhrases.length > 0
    ) {
      const relaxed = filterResultsBySyntax(
        aggregatedResults,
        { ...parsedQuery, exactPhrases: [] },
        timeRange
      );
      if (relaxed.length > 0) {
        filtered = relaxed;
        const relaxWarning =
          'Exact quoted phrase did not appear verbatim in engine snippets; showing closest matches.';
        if (!warnings.includes(relaxWarning)) {
          warnings.push(relaxWarning);
        }
      }
    }
    // In Science mode, strictly separate Encyclopedia/Wikipedia from ranked primary academic results
    const scoped =
      effectiveCategory === 'science'
        ? filtered.filter((r) => r.engine.toLowerCase() !== 'wikipedia')
        : filtered;

    const finalResults = fuseAndRankResults(
      scoped,
      cleanQ,
      {
        category: effectiveCategory,
        regionCode: regionProfile.code,
        timeRange,
      },
      profile.fusion
    );

    if (isFinal && finalResults.length === 0 && page === 1 && effectiveCategory === 'all') {
      if (options.includeSyntheticFallbacks === false) {
        const hasDegraded = Array.from(engineHealthMap.values()).some(
          (h) => h.status === 'cooldown' || h.status === 'error' || h.status === 'timeout'
        );
        const emptyWarning = hasDegraded
          ? 'No results returned; some search engines are degraded or cooling down. Try broadening your query.'
          : 'No results found. Try broadening your query with different keywords.';
        if (!warnings.includes(emptyWarning)) {
          warnings.push(emptyWarning);
        }
      } else {
        finalResults.push(
          {
            id: 'fallback-1',
            title: `${cleanQ} — Wikipedia Overview`,
            url: `https://${regionProfile.wikiLang}.wikipedia.org/wiki/${encodeURIComponent(cleanQ)}`,
            displayedUrl: `${regionProfile.wikiLang}.wikipedia.org › wiki › ${cleanQ}`,
            snippet: `Explore encyclopedia documentation and open knowledge references for ${cleanQ}.`,
            engine: 'wikipedia',
            category: 'all',
            score: 2,
          },
          {
            id: 'fallback-2',
            title: `${cleanQ} Open Source Repositories`,
            url: `https://github.com/search?q=${encodeURIComponent(cleanQ)}`,
            displayedUrl: `github.com › search`,
            snippet: `Browse open repositories, code examples, and developer tools matching ${cleanQ}.`,
            engine: 'github',
            category: 'code',
            score: 1.5,
          }
        );
        if (!enginesUsed.includes('searx-indexer')) enginesUsed.push('searx-indexer');
      }
    }

    let kb = knowledgeBox;
    if (isFinal && !kb && effectiveCategory === 'all' && finalResults.length > 0 && page === 1 && !instantUtility) {
      kb = {
        title: cleanQ.charAt(0).toUpperCase() + cleanQ.slice(1),
        subtitle: 'Top Indexed Overview',
        extract: finalResults[0].snippet,
        url: finalResults[0].url,
        source: finalResults[0].engine,
      };
    }

    const intentSections: IntentSectionStrip[] = [];
    if (effectiveCategory === 'all' && page === 1) {
      if (searchIntent.isCode) {
        const codeStripItems = finalResults
          .filter((r) => r.category === 'code' || Boolean(r.codeSection))
          .slice(0, 3);
        if (codeStripItems.length > 0) {
          intentSections.push({
            id: 'intent-code',
            title: 'Docs, Wikis & Repositories',
            subtitle: 'Developer Context',
            category: 'code',
            items: codeStripItems,
          });
        }
      }
      if (searchIntent.isScience) {
        const sciStripItems = finalResults
          .filter((r) => r.category === 'science' || r.scienceSection)
          .slice(0, 3);
        if (sciStripItems.length > 0) {
          intentSections.push({
            id: 'intent-science',
            title: 'Scholarly Literature',
            subtitle: 'Peer-Reviewed & Preprints',
            category: 'science',
            items: sciStripItems,
          });
        }
      }
    }

    const derivedRelated =
      relatedTopics.length > 0
        ? relatedTopics
        : isFinal && page === 1 && effectiveCategory === 'all' && !instantUtility
        ? buildRelatedQueries(cleanQ, finalResults, newsHighlights, regionProfile.lang)
        : [];

    return {
      query: rawQuery,
      parsedQuery,
      category: effectiveCategory,
      results: finalResults,
      totalResults: finalResults.length,
      timeTakenMs: Date.now() - startTime,
      knowledgeBox: kb,
      conceptOverview,
      intentSections: intentSections.length > 0 ? intentSections : undefined,
      instantAnswer,
      newsHighlights: newsHighlights.length > 0 ? newsHighlights : undefined,
      relatedTopics: derivedRelated.length > 0 ? derivedRelated : undefined,
      enginesUsed: [...enginesUsed],
      page,
      hasMore: finalResults.length >= 6 && page < 6,
      cacheHit: false,
      engineHealth: Array.from(engineHealthMap.values()),
      ...(warnings.length > 0 ? { warnings: Array.from(new Set(warnings)) } : {}),
    };
  };

  const emitBatch = (): void => {
    if (!options.onBatch || finalized || deadlineController.signal.aborted) return;
    options.onBatch(buildSnapshot(false));
  };

  if (instantUtility) {
    emitBatch();
  }

  // 1. Wikipedia Knowledge Box & Search Results (region-aware wiki language with English fallback)
  const wikiTask = async () => {
    if (!isEngineEnabled('wikipedia')) {
      engineHealthMap.set('wikipedia', { engine: 'wikipedia', label: 'Wikipedia', status: 'disabled', count: 0, durationMs: 0 });
      return;
    }
    await trackEngine('wikipedia', 'Wikipedia', async () => {
      let count = 0;
      const primaryLang = regionProfile.wikiLang || 'en';

      const tryWikiSummary = async (langCode: string, titleCandidate: string) => {
        const wikiSummaryUrl = `https://${langCode}.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(
          titleCandidate.replace(/ /g, '_')
        )}`;
        const res = await budgetFetch(
          wikiSummaryUrl,
          { headers: { 'User-Agent': 'Pharol/1.0 (metasearch)' } },
          2800
        );
        if (!res.ok) return null;
        const data = await res.json();
        if (data?.type === 'standard' && data.extract) {
          return { data, langCode };
        }
        return null;
      };

      const canonicalWikiMediaKey = (src: string): string => {
        try {
          const clean = src.split('?')[0].toLowerCase();
          const thumbMatch = clean.match(/\/\d+px-([^/]+)$/);
          if (thumbMatch) return decodeURIComponent(thumbMatch[1]);
          const parts = clean.split('/');
          return decodeURIComponent(parts[parts.length - 1] || clean);
        } catch {
          return src.toLowerCase();
        }
      };

      const fetchWikiGalleryImages = async (langCode: string, pageTitle: string, primaryThumb?: string): Promise<string[]> => {
        const imgs: string[] = [];
        const seenKeys = new Set<string>();
        if (primaryThumb) {
          imgs.push(primaryThumb);
          seenKeys.add(canonicalWikiMediaKey(primaryThumb));
        }
        try {
          const mediaUrl = `https://${langCode}.wikipedia.org/api/rest_v1/page/media-list/${encodeURIComponent(
            pageTitle.replace(/ /g, '_')
          )}`;
          const res = await budgetFetch(
            mediaUrl,
            { headers: { 'User-Agent': 'Pharol/1.0 (metasearch)' } },
            2000
          );
          if (res.ok) {
            const mediaJson = await res.json();
            const items = Array.isArray(mediaJson?.items) ? mediaJson.items : [];
            for (const item of items) {
              if (item?.type !== 'image' || !Array.isArray(item?.srcset)) continue;
              const src =
                item.srcset.find((s: any) => s?.src)?.src ||
                item.original?.source;
              if (!src) continue;
              const absSrc = src.startsWith('//') ? `https:${src}` : src;
              if (
                /commons-logo|wiki-logo|ambox|edit-clear|question_book|padlock|increase|decrease|steady|disambig|loudspeaker|speaker_icon|sound-icon|oojs_ui_icon/i.test(
                  absSrc
                )
              ) {
                continue;
              }
              const key = canonicalWikiMediaKey(absSrc);
              if (!seenKeys.has(key)) {
                seenKeys.add(key);
                imgs.push(absSrc);
              }
              if (imgs.length >= 4) break;
            }
          }
        } catch {
          // gallery enrichment is optional
        }
        return imgs;
      };

      const populateKnowledgeBoxFromHit = async (hit: { data: any; langCode: string }) => {
        const { data, langCode } = hit;
        const cleanExtract = String(data.extract)
          .replace(/\(\s*\/[^;()]*\/\s*;\s*/g, '')
          .replace(/\(\s*\/[^)]*\/\s*\)/g, '')
          .replace(/\(\s*;\s*/g, '')
          .replace(/\(\s*\)/g, '')
          .replace(/\s{2,}/g, ' ')
          .trim();
        let wikidataAttrs: Array<{ label: string; value: string }> = [];
        const galleryPromise = fetchWikiGalleryImages(
          langCode,
          data.title || cleanQ,
          data.thumbnail?.source || data.originalimage?.source
        );
        try {
          let qid: string | undefined = data.wikibase_item;
          if (!qid) {
            const wdSearchRes = await budgetFetch(
              `https://www.wikidata.org/w/api.php?action=wbsearchentities&search=${encodeURIComponent(
                data.title || cleanQ
              )}&language=${langCode}&limit=1&format=json`,
              { headers: { 'User-Agent': 'Pharol/1.0 (metasearch)' } },
              1800
            );
            if (wdSearchRes.ok) {
              const wdSearchData = await wdSearchRes.json();
              qid = wdSearchData.search?.[0]?.id;
            }
          }
          if (qid) {
            const wdEntRes = await budgetFetch(
              `https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${encodeURIComponent(
                qid
              )}&props=claims&format=json`,
              { headers: { 'User-Agent': 'Pharol/1.0 (metasearch)' } },
              1800
            );
            if (wdEntRes.ok) {
              const wdEntData = await wdEntRes.json();
              wikidataAttrs = extractWikidataAttributes(wdEntData.entities?.[qid]);
            }
          }
        } catch {
          // Wikidata enrichment is optional
        }

        const galleryImages = await galleryPromise;
        const primaryThumb = data.thumbnail?.source || data.originalimage?.source || galleryImages[0];

        knowledgeBox = {
          title: data.title || cleanQ,
          subtitle: data.description || 'Wikipedia Encyclopedia',
          extract: cleanExtract,
          url:
            data.content_urls?.desktop?.page ||
            `https://${langCode}.wikipedia.org/wiki/${encodeURIComponent((data.title || cleanQ).replace(/ /g, '_'))}`,
          thumbnail: primaryThumb,
          images: galleryImages.length > 0 ? galleryImages : undefined,
          source: wikidataAttrs.length > 0 ? 'Wikipedia · Wikidata' : 'Wikipedia',
          attributes: [
            ...(data.description ? [{ label: 'Topic', value: data.description }] : []),
            ...wikidataAttrs,
          ].slice(0, 6),
        };
        if (!instantAnswer) {
          instantAnswer = {
            source: 'Wikipedia',
            heading: data.title,
            text: cleanExtract,
            url: knowledgeBox.url,
          };
        }
      };

      const srOffset = (page - 1) * 5;
      const searchWikiLang = async (langCode: string) => {
        const searchApiUrl = `https://${langCode}.wikipedia.org/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(
          cleanQ
        )}&gsrlimit=5&gsroffset=${srOffset}&prop=extracts|pageimages|info&inprop=url&exintro=1&explaintext=1&exchars=260&pithumbsize=320&format=json&origin=*`;
        const srRes = await budgetFetch(
          searchApiUrl,
          { headers: { 'User-Agent': 'Pharol/1.0 (metasearch)' } },
          2600
        );
        if (!srRes.ok) return [] as any[];
        const srData = await srRes.json();
        const pagesObj = srData.query?.pages || {};
        return Object.values(pagesObj).sort((a: any, b: any) => (a.index ?? 99) - (b.index ?? 99)) as any[];
      };

      // Start exact-title summary fetch and normal Wikipedia search concurrently
      const exactSummaryPromise: Promise<{ data: any; langCode: string } | null> =
        page === 1
          ? (async () => {
              try {
                const primaryHit = await tryWikiSummary(primaryLang, cleanQ);
                if (primaryHit || primaryLang === 'en') return primaryHit;
                return await tryWikiSummary('en', cleanQ);
              } catch {
                return null;
              }
            })()
          : Promise.resolve(null);

      let wikiPages = await searchWikiLang(primaryLang);
      let usedLang = primaryLang;
      if (wikiPages.length === 0 && primaryLang !== 'en') {
        wikiPages = await searchWikiLang('en');
        usedLang = 'en';
      }

      for (let i = 0; i < wikiPages.length; i++) {
        const wp = wikiPages[i];
        const title = wp.title || cleanQ;
        const url =
          wp.fullurl ||
          `https://${usedLang}.wikipedia.org/wiki/${encodeURIComponent(title.replace(/ /g, '_'))}`;
        const rawSnippet = wp.extract ? String(wp.extract).replace(/\s+/g, ' ').trim() : '';
        aggregatedResults.push({
          id: `wiki-${wp.pageid || `${page}-${i}`}`,
          title: `${title} — Wikipedia`,
          url,
          displayedUrl: getDisplayUrl(url),
          snippet: rawSnippet || `Wikipedia encyclopedia article for ${title}.`,
          engine: 'wikipedia',
          category: 'all',
          thumbnail: wp.thumbnail?.source,
          rankPosition: i,
        });
        count++;
      }

      // Enrich the KnowledgeBox (Commons gallery + Wikidata) as non-gating supplemental work.
      if (page === 1 && remainingBudgetMs() > 0) {
        const kbEnrichment = (async () => {
          const hit = await exactSummaryPromise;
          if (hit) {
            await populateKnowledgeBoxFromHit(hit);
            if (knowledgeBox) emitBatch();
            return;
          }
          if (wikiPages.length > 0) {
            const topTitle = wikiPages[0].title;
            if (topTitle) {
              const resolvedHit = await tryWikiSummary(usedLang, topTitle);
              if (resolvedHit) {
                await populateKnowledgeBoxFromHit(resolvedHit);
                if (knowledgeBox) emitBatch();
              }
            }
          }
        })().catch(() => {});
        const kbBudgetMs = Math.min(1_800, remainingBudgetMs());
        if (kbBudgetMs > 0) {
          scheduleSupplemental(raceWithBudget(kbEnrichment, kbBudgetMs, deadlineController.signal));
        }
      }

      return count;
    });
  };

  // 2. Lightweight News Highlights Strip for `all` Page 1 (0 AI calls, 0 Fbv4je decodes)
  const newsHighlightsTask = async () => {
    if (effectiveCategory !== 'all' || page > 1) return;

    const newsQuery = buildUpstreamNewsQuery(cleanQ, 'TOP', regionProfile);
    const sportsIntent = isSportsQuery(cleanQ);
    const collectedHighlights: SearchResult[] = [];

    await Promise.allSettled([
      isEngineEnabled('bing-news')
        ? trackEngine('bing-news', 'Bing News', async () => {
            const res = await budgetFetch(
              `https://www.bing.com/news/search?q=${encodeURIComponent(
                newsQuery
              )}&format=rss&cc=${encodeURIComponent(regionProfile.bingCc)}&setlang=${encodeURIComponent(
                regionProfile.bingLang
              )}`,
              {
                headers: {
                  'User-Agent': BROWSER_UA,
                  'Accept-Language': `${regionProfile.bingLang},${regionProfile.lang};q=0.9,en;q=0.7`,
                },
              },
              2800
            );
            if (!res.ok) return 0;
            const xml = await res.text();
            const $ = cheerio.load(xml, { xmlMode: true });
            const items: SearchResult[] = [];
            $('item').each((i, el) => {
              if (i >= 10) return false;
              const title = decodeHtmlEntities($(el).find('title').text().trim());
              const directUrl = extractBingTargetUrl($(el).find('link').text().trim());
              const snippet = decodeHtmlEntities($(el).find('description').text().trim());
              const pubDate = $(el).find('pubDate').text().trim();
              const source = $(el).find('News\\:Source, source').text().trim();
              const newsImg =
                $(el).find('News\\:Image').text().trim() ||
                $(el).find('media\\:thumbnail, media\\:content').first().attr('url') ||
                undefined;
              if (title && directUrl && !directUrl.includes('bing.com/news/')) {
                const candidate: SearchResult = {
                  id: `bing-hl-${page}-${i}-${Date.now()}`,
                  title,
                  url: directUrl,
                  displayedUrl: source || extractDomain(directUrl),
                  snippet: snippet || title,
                  engine: 'bing-news',
                  category: 'news',
                  thumbnail: newsImg && newsImg.startsWith('http') ? newsImg : undefined,
                  publishedDate: pubDate
                    ? new Date(pubDate).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
                    : undefined,
                  author: source || extractDomain(directUrl),
                  sourceDomain: extractDomain(directUrl),
                  rankPosition: i,
                };
                if (sportsIntent || classifySportsNewsItem(candidate) === 'general') {
                  items.push(candidate);
                }
              }
            });
            collectedHighlights.push(...items);
            return items.length;
          })
        : Promise.resolve(),
      isEngineEnabled('google-news')
        ? trackEngine('google-news', 'Google News', async () => {
            const gItems = await fetchGoogleNewsRss({
              query: newsQuery,
              topic: 'TOP',
              region: regionProfile.code,
              decodeMode: 'off',
              maxDecodes: 0,
              maxItems: 8,
              timeoutMs: Math.max(1, Math.min(2800, remainingBudgetMs())),
              signal: deadlineController.signal,
            });
            const filtered = gItems.filter(
              (candidate) => sportsIntent || classifySportsNewsItem(candidate) === 'general'
            );
            collectedHighlights.push(...filtered);
            return filtered.length;
          })
        : Promise.resolve(),
    ]);

    if (collectedHighlights.length > 0) {
      newsHighlights = collectedHighlights.slice(0, 5);
    }
  };

  // 7. Code & Developer Sources (GitHub, DeepWiki, Google Code Wiki, Exa Code, Context7, GitMCP, MDN, Firecrawl Dev, Packages, Stack Overflow, Hacker News)
  const codeTask = async () => {
    const trustedOpenDeepWiki = sanitizeTrustedBaseUrl(providers.openDeepWikiUrl);
    const ghHeaders: Record<string, string> = {
      'User-Agent': 'Pharol-Metasearch/1.0',
      ...(ghToken ? { Authorization: `Bearer ${ghToken}` } : {}),
    };
    const subTasks: Promise<void>[] = [];
    const discoveredRepoSlugs: string[] = searchIntent.repoSlug ? [searchIntent.repoSlug] : [];
    const discoveredRepoStars = new Map<string, number>();
    const deepWikiStructureCache = new Map<string, string | null>();

    const probeDeepWikiStructure = async (slug: string): Promise<string | null> => {
      if (deepWikiStructureCache.has(slug)) {
        return deepWikiStructureCache.get(slug) ?? null;
      }
      try {
        const probeBudgetMs = Math.max(1, Math.min(2400, remainingBudgetMs()));
        const structureText = await callMcpSearchTool(
          'deepwiki',
          'https://mcp.deepwiki.com/mcp',
          {},
          'read_wiki_structure',
          { repoName: slug },
          probeBudgetMs,
          deadlineController.signal
        );
        const valid =
          structureText && !isDeepWikiErrorText(structureText) ? structureText : null;
        deepWikiStructureCache.set(slug, valid);
        return valid;
      } catch {
        deepWikiStructureCache.set(slug, null);
        return null;
      }
    };

    // 7A. GitHub Repositories (enriched with verified DeepWiki, star-gated Google Code Wiki, GitMCP, optional trusted OpenDeepWiki)
    const githubPromise = (async () => {
      if (!isEngineEnabled('github', 'code')) {
        engineHealthMap.set('github', { engine: 'github', label: 'GitHub', status: 'disabled', count: 0, durationMs: 0 });
        return;
      }
      await trackEngine('github', 'GitHub', async () => {
        const ghUrl = `https://api.github.com/search/repositories?q=${encodeURIComponent(cleanQ)}&per_page=8&page=${page}`;
        const ghRes = await budgetFetch(ghUrl, { headers: ghHeaders }, 2800);
        checkQuotaResponse('github', ghRes);
        if (!ghRes.ok) return 0;
        const ghData = await ghRes.json();
        const items = Array.isArray(ghData.items) ? ghData.items : [];

        for (let i = 0; i < items.length; i++) {
          const item = items[i];
          if (item.full_name) {
            if (!discoveredRepoSlugs.includes(item.full_name)) {
              discoveredRepoSlugs.push(item.full_name);
            }
            discoveredRepoStars.set(item.full_name, Number(item.stargazers_count || 0));
          }
          const verifiedDW = deepWikiStructureCache.has(item.full_name)
            ? Boolean(deepWikiStructureCache.get(item.full_name))
            : undefined;
          const wikiLinks = buildRepoWikiLinks(item.full_name, trustedOpenDeepWiki || undefined, {
            stars: item.stargazers_count,
            ...(verifiedDW !== undefined ? { deepWikiVerified: verifiedDW } : {}),
          });
          const wikiUrls =
            wikiLinks.deepwiki || wikiLinks.googleCodeWiki || wikiLinks.openDeepWiki
              ? {
                  ...(wikiLinks.deepwiki ? { deepwiki: wikiLinks.deepwiki } : {}),
                  ...(wikiLinks.googleCodeWiki ? { googleCodeWiki: wikiLinks.googleCodeWiki } : {}),
                  ...(wikiLinks.openDeepWiki ? { openDeepWiki: wikiLinks.openDeepWiki } : {}),
                }
              : undefined;

          aggregatedResults.push({
            id: `gh-${item.id}`,
            title: `${item.full_name}`,
            url: item.html_url,
            displayedUrl: `github.com › ${item.full_name}`,
            snippet: `${item.description || 'Open-source repository.'} (★ ${item.stargazers_count.toLocaleString()} · ${
              item.language || 'Code'
            })`,
            engine: 'github',
            category: 'code',
            codeSection: 'repos',
            publishedDate: item.pushed_at ? new Date(item.pushed_at).toLocaleDateString() : undefined,
            rankPosition: i,
            stars: item.stargazers_count,
            forks: item.forks_count,
            language: item.language,
            license:
              item.license?.spdx_id && item.license.spdx_id !== 'NOASSERTION'
                ? item.license.spdx_id
                : undefined,
            mcpUrl: wikiLinks.gitmcp,
            wikiUrls,
          });
        }
        return items.length;
      });
    })();
    subTasks.push(githubPromise);

    const codeSignalsActive = profile.categories.code.signalGating !== false && allowedEngines === null;

    // 7B. grep.app Literal Code Search
    if (isEngineEnabled('grep-app', 'code')) {
      subTasks.push(runAdapterWithPolicy('grep-app', 'grep.app', 'code', 'keyless-only'));
    }

    // 7B2. Keyless-first AI Code Pool (1 primary slot: Parallel -> Exa -> Keenable)
    if (allowedEngines) {
      if (isEngineEnabled('parallel', 'code')) {
        subTasks.push(runAdapterWithPolicy('parallel', 'Parallel AI', 'code'));
      }
      if (isEngineEnabled('exa', 'code') || isEngineEnabled('exa-code', 'code')) {
        subTasks.push(
          runAdapterWithPolicy('exa', 'Exa Code Context', 'code', categoryStrategy, {
            exaCategory: 'github',
          })
        );
      }
      if (isEngineEnabled('keenable', 'code')) {
        subTasks.push(runAdapterWithPolicy('keenable', 'Keenable', 'code'));
      }
      if (isEngineEnabled('firecrawl', 'code') || isEngineEnabled('firecrawl-dev', 'code')) {
        subTasks.push(runAdapterWithPolicy('firecrawl', 'Firecrawl Dev', 'code'));
      }
      if (isEngineEnabled('jina-search', 'code') && jinaKey) {
        subTasks.push(runAdapterWithPolicy('jina-search', 'Jina Code Search', 'code', 'keyed-only'));
      }
    } else if (
      effectiveCategory === 'code' &&
      page === 1 &&
      (profile.categories.code.aiPool?.slots ?? 0) > 0
    ) {
      subTasks.push(
        runAiPool(profile.categories.code.aiPool, 'code', { exaCategory: 'github' }).then(
          () => undefined
        )
      );
    }

    // 7C. Context7 Docs Retrieval (keyless baseline, enhanced with optional user Context7 key)
    if (isEngineEnabled('context7', 'code') && page === 1) {
      subTasks.push(
        trackEngine('context7', 'Context7 Docs', async () => {
          const c7Headers: Record<string, string> = c7Key ? { Authorization: `Bearer ${c7Key}` } : {};
          const libTerm = cleanQ.split(/\s+/).slice(0, 2).join(' ');
          const pairBudgetMs = Math.min(4_200, remainingBudgetMs());
          if (pairBudgetMs <= 0) return 0;
          const pairDeadlineAt = Date.now() + pairBudgetMs;
          const resolveTimeoutMs = Math.max(1, Math.min(3200, pairDeadlineAt - Date.now()));
          const resolveText = await callMcpSearchTool(
            'context7',
            'https://mcp.context7.com/mcp',
            c7Headers,
            'resolve-library-id',
            { libraryName: libTerm, query: cleanQ },
            resolveTimeoutMs,
            deadlineController.signal
          );
          const resolved = resolveText ? parseContext7ResolveResponse(resolveText) : null;
          if (!resolved) return 0;

          const docsRemainingMs = pairDeadlineAt - Date.now();
          if (docsRemainingMs < 800) return 0;
          const docsTimeoutMs = Math.max(1, Math.min(3600, docsRemainingMs));
          const docsText = await callMcpSearchTool(
            'context7',
            'https://mcp.context7.com/mcp',
            c7Headers,
            'query-docs',
            { libraryId: resolved.id, query: cleanQ },
            docsTimeoutMs,
            deadlineController.signal
          );
          if (!docsText) return 0;
          const fallbackUrl = `https://context7.com${resolved.id.startsWith('/') ? resolved.id : `/${resolved.id}`}`;
          const chunks = parseContext7DocsResponse(docsText, resolved.title, fallbackUrl);
          for (let i = 0; i < chunks.length; i++) {
            const c = chunks[i];
            aggregatedResults.push({
              id: `c7-${i}-${Date.now()}`,
              title: `${resolved.title}: ${c.title}`,
              url: c.url,
              displayedUrl: getDisplayUrl(c.url),
              snippet: c.snippet,
              engine: 'context7',
              category: 'code',
              codeSection: 'docs',
              tags: [resolved.id],
              rankPosition: i,
            });
          }
          return chunks.length;
        })
      );
    }

    // 7D. MDN Web Docs (Keyless Web/JS/CSS/HTTP reference, signal-gated)
    if (
      isEngineEnabled('mdn', 'code') &&
      (!codeSignalsActive || /\b(css|html|dom|fetch|web api|http)\b/i.test(cleanQ))
    ) {
      subTasks.push(
        trackEngine('mdn', 'MDN Web Docs', async () => {
          const mdnUrl = `https://developer.mozilla.org/api/v1/search?q=${encodeURIComponent(cleanQ)}&locale=en-US&page=${page}`;
          const res = await budgetFetch(mdnUrl, {}, 2600);
          if (!res.ok) return 0;
          const data = await res.json();
          const docs = Array.isArray(data.documents) ? data.documents.slice(0, 5) : [];
          for (let i = 0; i < docs.length; i++) {
            const d = docs[i];
            const fullUrl = d.mdn_url ? `https://developer.mozilla.org${d.mdn_url}` : null;
            if (!fullUrl || !d.title) continue;
            aggregatedResults.push({
              id: `mdn-${page}-${i}-${Date.now()}`,
              title: d.title,
              url: fullUrl,
              displayedUrl: `developer.mozilla.org › ${d.slug || 'docs'}`,
              snippet: cleanMarkdownSnippet(d.summary || d.title, 260),
              engine: 'mdn',
              category: 'code',
              codeSection: 'docs',
              rankPosition: i,
            });
          }
          return docs.length;
        })
      );
    }

    // 7F. Package Registries: npm, Crates.io, PyPI (signal-gated)
    if (
      isEngineEnabled('npm', 'code') &&
      (!codeSignalsActive || /\b(npm|node|react|next|typescript|ts|js)\b/i.test(cleanQ))
    ) {
      subTasks.push(
        trackEngine('npm', 'npm Registry', async () => {
          const npmUrl = `https://registry.npmjs.org/-/v1/search?text=${encodeURIComponent(cleanQ)}&size=4&from=${(page - 1) * 4}`;
          const res = await budgetFetch(npmUrl, {}, 2600);
          if (!res.ok) return 0;
          const data = await res.json();
          const objs = Array.isArray(data.objects) ? data.objects : [];
          let count = 0;
          for (let i = 0; i < objs.length; i++) {
            const pkg = objs[i]?.package;
            if (!pkg?.name) continue;
            const url = pkg.links?.npm || `https://www.npmjs.com/package/${pkg.name}`;
            aggregatedResults.push({
              id: `npm-${pkg.name}`,
              title: `${pkg.name} (v${pkg.version || 'latest'})`,
              url,
              displayedUrl: `npmjs.com › package › ${pkg.name}`,
              snippet: pkg.description || `npm package ${pkg.name}`,
              engine: 'npm',
              category: 'code',
              codeSection: 'packages',
              packageName: pkg.name,
              version: pkg.version,
              installCommand: `npm install ${pkg.name}`,
              publishedDate: pkg.date ? String(pkg.date).slice(0, 10) : undefined,
              tags: Array.isArray(pkg.keywords) ? pkg.keywords.slice(0, 4) : undefined,
              rankPosition: i,
            });
            count++;
          }
          return count;
        })
      );
    }

    if (
      isEngineEnabled('crates', 'code') &&
      (!codeSignalsActive || /\b(rust|cargo|crate|tokio)\b/i.test(cleanQ))
    ) {
      subTasks.push(
        trackEngine('crates', 'Crates.io', async () => {
          const cratesUrl = `https://crates.io/api/v1/crates?q=${encodeURIComponent(cleanQ)}&per_page=4&page=${page}`;
          const res = await budgetFetch(cratesUrl, { headers: { 'User-Agent': 'Pharol/1.0 (metasearch)' } }, 2600);
          if (!res.ok) return 0;
          const data = await res.json();
          const list = Array.isArray(data.crates) ? data.crates : [];
          let count = 0;
          for (let i = 0; i < list.length; i++) {
            const c = list[i];
            if (!c?.id) continue;
            aggregatedResults.push({
              id: `crate-${c.id}`,
              title: `${c.name} (${c.newest_version || c.max_version || 'crate'})`,
              url: `https://crates.io/crates/${c.id}`,
              displayedUrl: `crates.io › crates › ${c.id}`,
              snippet: `${c.description || 'Rust crate.'} · ${(c.downloads || 0).toLocaleString()} downloads`,
              engine: 'crates',
              category: 'code',
              codeSection: 'packages',
              packageName: c.name,
              version: c.newest_version || c.max_version,
              installCommand: `cargo add ${c.name}`,
              publishedDate: c.updated_at ? String(c.updated_at).slice(0, 10) : undefined,
              rankPosition: i,
            });
            count++;
          }
          return count;
        })
      );
    }

    if (
      isEngineEnabled('pypi', 'code') &&
      page === 1 &&
      (!codeSignalsActive || /\b(python|pip|pydantic|fastapi|torch)\b/i.test(cleanQ))
    ) {
      const firstToken = cleanQ.split(/\s+/)[0]?.toLowerCase().replace(/[^a-z0-9._-]/g, '');
      if (firstToken && firstToken.length >= 2) {
        subTasks.push(
          trackEngine('pypi', 'PyPI', async () => {
            const res = await budgetFetch(`https://pypi.org/pypi/${encodeURIComponent(firstToken)}/json`, {}, 2200);
            if (!res.ok) return 0;
            const data = await res.json();
            const info = data?.info;
            if (!info?.name) return 0;
            aggregatedResults.push({
              id: `pypi-${info.name}`,
              title: `${info.name} (v${info.version || 'latest'})`,
              url: info.package_url || `https://pypi.org/project/${info.name}/`,
              displayedUrl: `pypi.org › project › ${info.name}`,
              snippet: info.summary || `Python package ${info.name} on PyPI.`,
              engine: 'pypi',
              category: 'code',
              codeSection: 'packages',
              packageName: info.name,
              version: info.version,
              license: info.license ? String(info.license).slice(0, 32) : undefined,
              installCommand: `pip install ${info.name}`,
              rankPosition: 0,
            });
            return 1;
          })
        );
      }
    }

    // 7G. Stack Overflow & Hacker News (`qa`)
    if (isEngineEnabled('stackoverflow', 'code')) {
      subTasks.push(
        trackEngine('stackoverflow', 'Stack Overflow', async () => {
          const soUrl = `https://api.stackexchange.com/2.3/search/advanced?order=desc&sort=relevance&q=${encodeURIComponent(
            cleanQ
          )}&page=${page}&pagesize=8&site=stackoverflow`;
          const soRes = await budgetFetch(soUrl, { headers: { 'Accept-Encoding': 'gzip' } }, 2800);
          if (!soRes.ok) return 0;
          const soData = await soRes.json();
          const items = Array.isArray(soData.items) ? soData.items.slice(0, 8) : [];
          for (let i = 0; i < items.length; i++) {
            const item = items[i];
            aggregatedResults.push({
              id: `so-${item.question_id}`,
              title: decodeHtmlEntities(item.title),
              url: item.link,
              displayedUrl: 'stackoverflow.com › questions',
              snippet: `${item.score} votes · ${item.answer_count} answers${
                item.is_answered ? ' · Accepted' : ''
              } · ${(item.tags || []).slice(0, 3).join(', ')}`,
              engine: 'stackoverflow',
              category: 'code',
              codeSection: 'qa',
              author: item.owner?.display_name,
              publishedDate: item.last_activity_date
                ? new Date(item.last_activity_date * 1000).toLocaleDateString()
                : undefined,
              rankPosition: i,
              tags: item.tags,
            });
          }
          return items.length;
        })
      );
    } else {
      engineHealthMap.set('stackoverflow', { engine: 'stackoverflow', label: 'Stack Overflow', status: 'disabled', count: 0, durationMs: 0 });
    }

    if (
      isEngineEnabled('hackernews', 'code') &&
      (effectiveCategory === 'code' || Boolean(allowedEngines?.has('hackernews')))
    ) {
      subTasks.push(
        trackEngine('hackernews', 'Hacker News', async () => {
          let dateFilter = '';
          if (timeRange !== 'all') {
            const secs =
              timeRange === 'day'
                ? 86400
                : timeRange === 'week'
                ? 7 * 86400
                : timeRange === 'month'
                ? 30 * 86400
                : 365 * 86400;
            dateFilter = `&numericFilters=created_at_i>${Math.floor(Date.now() / 1000) - secs}`;
          }
          const hnUrl = `https://hn.algolia.com/api/v1/search?query=${encodeURIComponent(
            cleanQ
          )}&tags=story&hitsPerPage=8&page=${page - 1}${dateFilter}`;
          const hnRes = await budgetFetch(hnUrl, {}, 2800);
          if (!hnRes.ok) return 0;
          const hnData = await hnRes.json();
          const hits = Array.isArray(hnData.hits) ? hnData.hits : [];
          let count = 0;
          for (let i = 0; i < hits.length; i++) {
            const hit = hits[i];
            if (hit.title && (hit.url || hit.objectID)) {
              const url = hit.url || `https://news.ycombinator.com/item?id=${hit.objectID}`;
              aggregatedResults.push({
                id: `hn-${hit.objectID}`,
                title: hit.title,
                url,
                displayedUrl: getDisplayUrl(url),
                snippet: `${hit.points || 0} points · ${hit.num_comments || 0} comments on Hacker News`,
                engine: 'hackernews',
                category: 'code',
                codeSection: 'qa',
                publishedDate: hit.created_at ? new Date(hit.created_at).toLocaleDateString() : undefined,
                rankPosition: i,
              });
              count++;
            }
          }
          return count;
        })
      );
    } else {
      engineHealthMap.set('hackernews', { engine: 'hackernews', label: 'Hacker News', status: 'disabled', count: 0, durationMs: 0 });
    }

    // 7H. Repo-Aware DeepWiki, Google Code Wiki, GitMCP & Trusted Self-Hosted OpenDeepWiki
    const repoEnrichmentTask = (async () => {
      await githubPromise;
      if (remainingBudgetMs() <= 0) return;
      const targetSlug = discoveredRepoSlugs[0];
      const followUps: Promise<void>[] = [];

      if (isEngineEnabled('deepwiki', 'code') && page === 1 && targetSlug) {
        followUps.push(
          trackEngine('deepwiki', 'DeepWiki & Code Wiki', async () => {
            let count = 0;
            const structureText = await probeDeepWikiStructure(targetSlug);
            const targetStars = discoveredRepoStars.get(targetSlug);
            const links = buildRepoWikiLinks(targetSlug, trustedOpenDeepWiki || undefined, {
              stars: targetStars,
              deepWikiVerified: Boolean(structureText),
            });

            const wikiUrls =
              links.deepwiki || links.googleCodeWiki || links.openDeepWiki
                ? {
                    ...(links.deepwiki ? { deepwiki: links.deepwiki } : {}),
                    ...(links.googleCodeWiki ? { googleCodeWiki: links.googleCodeWiki } : {}),
                    ...(links.openDeepWiki ? { openDeepWiki: links.openDeepWiki } : {}),
                  }
                : undefined;

            if (links.deepwiki && structureText) {
              const topics = structureText
                .split('\n')
                .map((l) => l.replace(/^[\s\-*0-9.]+/, '').trim())
                .filter((l) => l.length > 3 && !l.startsWith('Available pages'))
                .slice(0, 6);
              const wikiSummary =
                topics.length > 0
                  ? `DeepWiki chapters: ${topics.join(' · ')}`
                  : `Architectural wiki, module breakdown, and interactive diagram index for ${targetSlug}.`;

              aggregatedResults.push({
                id: `deepwiki-${targetSlug}`,
                title: `${targetSlug} — DeepWiki Architecture`,
                url: links.deepwiki,
                displayedUrl: `deepwiki.com › ${targetSlug}`,
                snippet: wikiSummary,
                engine: 'deepwiki',
                category: 'code',
                codeSection: 'wikis',
                mcpUrl: links.gitmcp,
                wikiUrls,
                rankPosition: 0,
              });
              count++;
            }

            if (links.googleCodeWiki) {
              aggregatedResults.push({
                id: `gcodewiki-${targetSlug}`,
                title: `${targetSlug} — Google Code Wiki`,
                url: links.googleCodeWiki,
                displayedUrl: `codewiki.google › github.com › ${targetSlug}`,
                snippet: `Living AI-indexed codebase documentation, dependency diagrams, and symbol guide for ${targetSlug} on Google Code Wiki.`,
                engine: 'google-code-wiki',
                category: 'code',
                codeSection: 'wikis',
                mcpUrl: links.gitmcp,
                wikiUrls,
                rankPosition: 1,
              });
              count++;
            }

            if (links.openDeepWiki) {
              aggregatedResults.push({
                id: `opendeepwiki-${targetSlug}`,
                title: `${targetSlug} — Custom OpenDeepWiki`,
                url: links.openDeepWiki,
                displayedUrl: getDisplayUrl(links.openDeepWiki),
                snippet: `Your configured self-hosted OpenDeepWiki instance documentation for ${targetSlug}.`,
                engine: 'opendeepwiki',
                category: 'code',
                codeSection: 'wikis',
                mcpUrl: links.gitmcp,
                wikiUrls,
                rankPosition: 2,
              });
              count++;
            }

            return count;
          })
        );
      }

      if (followUps.length > 0) {
        await raceWithBudget(
          Promise.allSettled(followUps),
          remainingBudgetMs(),
          deadlineController.signal
        );
      }
    })();

    scheduleSupplemental(repoEnrichmentTask);
    await Promise.allSettled(subTasks);
  };

  // 8. Science Concept Overview (strictly separated from paper rankings)
  const academicConceptTask = async () => {
    if (page > 1) return;
    const primaryLang = regionProfile.wikiLang || 'en';
    const oaBudgetMs = Math.min(2800, remainingBudgetMs());
    const [oaTopicRes, wikiRes, sepRes] = await Promise.allSettled([
      isEngineEnabled('openalex', 'science') && oaBudgetMs > 0
        ? openAlexGet(
            'topics',
            { search: cleanQ, per_page: '2' },
            providers.openAlexApiKey,
            Math.max(200, oaBudgetMs),
            { strategy: profile.categories.science.aiPool?.strategy ?? 'keyless-first' }
          )
        : Promise.resolve(null),
      (async () => {
        const fetchExactSummary = async (lang: string, title: string) => {
          try {
            const sum = await budgetFetch(
              `https://${lang}.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title.replace(/ /g, '_'))}`,
              { headers: { 'User-Agent': 'Pharol/1.0 (metasearch)' } },
              2400
            );
            if (!sum.ok) return null;
            const data = await sum.json();
            return data?.type === 'standard' && data.extract ? { data, lang } : null;
          } catch {
            return null;
          }
        };
        const fetchSearchTitle = async (lang: string): Promise<string | null> => {
          try {
            const sr = await budgetFetch(
              `https://${lang}.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(cleanQ)}&srlimit=1&format=json`,
              { headers: { 'User-Agent': 'Pharol/1.0 (metasearch)' } },
              2200
            );
            if (!sr.ok) return null;
            const srJson = await sr.json();
            return srJson?.query?.search?.[0]?.title || cleanQ;
          } catch {
            return null;
          }
        };
        const tryLang = async (lang: string) => {
          if (remainingBudgetMs() <= 0) return null;
          const [searchTitle, exactSummary] = await Promise.all([
            fetchSearchTitle(lang),
            fetchExactSummary(lang, cleanQ),
          ]);
          const topTitle = searchTitle || cleanQ;
          if (topTitle.toLowerCase() === cleanQ.toLowerCase()) {
            return exactSummary;
          }
          return await fetchExactSummary(lang, topTitle);
        };
        const enResult = await tryLang('en');
        if (enResult || primaryLang === 'en') return enResult;
        const retryBudgetMs = Math.min(2_000, remainingBudgetMs());
        if (retryBudgetMs < 600) return null;
        return await raceWithBudget(
          tryLang(primaryLang),
          retryBudgetMs,
          deadlineController.signal
        );
      })(),
      budgetFetch(
        `https://plato.stanford.edu/search/searcher.py?query=${encodeURIComponent(cleanQ)}`,
        { headers: { 'User-Agent': BROWSER_UA } },
        2400
      ).then(async (r) => {
        if (!r.ok) return null;
        const html = await r.text();
        const $ = cheerio.load(html);
        const firstLink = $('.result_title a').first();
        const href = firstLink.attr('href');
        const title = firstLink.text().trim();
        const snippet = $('.result_snippet').first().text().replace(/\s+/g, ' ').trim();
        if (!href || !title) return null;
        const absUrl = href.startsWith('http') ? href : `https://plato.stanford.edu${href.startsWith('/') ? '' : '/'}${href}`;
        return { title, url: absUrl, snippet };
      }),
    ]);

    const topic = oaTopicRes.status === 'fulfilled' ? oaTopicRes.value?.results?.[0] : null;
    const wiki = wikiRes.status === 'fulfilled' ? wikiRes.value : null;
    const sep = sepRes.status === 'fulfilled' ? sepRes.value : null;

    if (!topic && !wiki && !sep) return;

    const taxonomy = [
      topic?.domain?.display_name,
      topic?.field?.display_name,
      topic?.subfield?.display_name,
    ].filter(Boolean) as string[];

    const wikiExtract = wiki?.data?.extract
      ? String(wiki.data.extract)
          .replace(/\(\s*\/[^;()]*\/\s*;\s*/g, '')
          .replace(/\(\s*\/[^)]*\/\s*\)/g, '')
          .replace(/\s{2,}/g, ' ')
          .trim()
      : '';

    const summary =
      wikiExtract ||
      topic?.description ||
      sep?.snippet ||
      `Academic topic overview for ${cleanQ}.`;

    const primaryUrl =
      wiki?.data?.content_urls?.desktop?.page ||
      (topic?.id ? `https://openalex.org/topics/${String(topic.id).split('/').pop()}` : undefined) ||
      sep?.url ||
      `https://openalex.org/works?search=${encodeURIComponent(cleanQ)}`;

    const attributes: Array<{ label: string; value: string }> = [];
    if (topic?.works_count) {
      attributes.push({ label: 'Indexed Works', value: Number(topic.works_count).toLocaleString() });
    }
    if (topic?.cited_by_count) {
      attributes.push({ label: 'Total Citations', value: Number(topic.cited_by_count).toLocaleString() });
    }
    if (wiki?.data?.description) {
      attributes.push({ label: 'Subject', value: String(wiki.data.description) });
    }

    const relatedConcepts = normalizeConceptKeywords(topic?.keywords, 6);

    conceptOverview = {
      title: String(topic?.display_name || wiki?.data?.title || cleanQ),
      subtitle: taxonomy.length > 0 ? taxonomy.join(' › ') : 'Background Concept Reference',
      summary: String(summary),
      url: primaryUrl,
      source: [topic ? 'OpenAlex Topics' : null, wiki ? 'Wikipedia' : null].filter(Boolean).join(' · ') || 'Concept Reference',
      taxonomy: taxonomy.length > 0 ? taxonomy.map(String) : undefined,
      relatedConcepts: relatedConcepts.length > 0 ? relatedConcepts : undefined,
      worksCount: typeof topic?.works_count === 'number' ? topic.works_count : undefined,
      attributes: attributes.length > 0 ? attributes : undefined,
      secondaryReference: sep
        ? {
            title: sep.title,
            source: 'Stanford Encyclopedia of Philosophy',
            url: sep.url,
            snippet: sep.snippet,
          }
        : undefined,
    };
  };

  // 9. PaperSearch Multi-Source Academic Suite
  const scienceTask = async () => {
    const paperTasks: Promise<void>[] = [];
    const sciAiPool = profile.categories.science.aiPool;
    const sciStrategy = sciAiPool?.strategy ?? 'keyless-first';
    const sciSignalsActive = profile.categories.science.signalGating !== false && allowedEngines === null;

    if (isEngineEnabled('openalex', 'science')) {
      const openAlexTier =
        sciStrategy === 'keyed-only' || (sciStrategy === 'keyed-first' && providers.openAlexApiKey)
          ? 'keyed'
          : 'keyless';
      paperTasks.push(
        trackEngine(
          'openalex',
          'OpenAlex',
          async () => {
            const openAlexBudgetMs = Math.min(3500, remainingBudgetMs());
            if (openAlexBudgetMs <= 0) return 0;
            const data = await openAlexGet(
              'works',
              {
                search: cleanQ,
                per_page: '10',
                page: String(page),
                ...(parsedQuery.bang?.sectionHint === 'datasets' ? { filter: 'type:dataset' } : {}),
              },
              providers.openAlexApiKey,
              Math.max(200, openAlexBudgetMs),
              { strategy: sciStrategy }
            );
            if (providers.openAlexApiKey && isCooldownActive('openalex', 'keyless')) {
              usedKeyedProvenance = true;
            }
            if (!Array.isArray(data.results)) throw new Error('Invalid OpenAlex search response');
            const works = data.results.map((work: any, rank: number) => mapOpenAlexWork(work, rank)).filter(Boolean);
            aggregatedResults.push(...works);
            return works.length;
          },
          openAlexTier,
          openAlexTier === 'keyed' ? providers.openAlexApiKey : undefined
        )
      );
    }

    if (
      isEngineEnabled('semanticscholar', 'science') &&
      (!sciSignalsActive ||
        isCooldownActive('openalex', 'keyless') ||
        /\b(llm|transformer|neural|benchmark)\b|cs\./i.test(cleanQ))
    ) {
      paperTasks.push(
        trackEngine('semanticscholar', 'Semantic Scholar', async () => {
          const offset = (page - 1) * 8;
          const s2Url = `https://api.semanticscholar.org/graph/v1/paper/search?query=${encodeURIComponent(
            cleanQ
          )}&limit=8&offset=${offset}&fields=title,url,abstract,year,citationCount,authors,venue,openAccessPdf,tldr,externalIds`;
          const res = await budgetFetch(
            s2Url,
            { headers: s2Key ? { 'x-api-key': s2Key } : {} },
            3200
          );
          checkQuotaResponse('semanticscholar', res);
          if (!res.ok) return 0;
          const data = await res.json();
          const list = Array.isArray(data.data) ? data.data : [];
          let count = 0;
          for (let i = 0; i < list.length; i++) {
            const p = list[i];
            if (!p?.title) continue;
            const doi = p.externalIds?.DOI;
            const targetUrl = doi ? `https://doi.org/${doi}` : p.url || `https://www.semanticscholar.org/paper/${p.paperId}`;
            const authors = (p.authors || []).slice(0, 4).map((a: any) => a.name).filter(Boolean);
            const tldr = p.tldr?.text ? String(p.tldr.text) : undefined;
            aggregatedResults.push({
              id: `s2-${p.paperId || `${page}-${i}`}`,
              title: decodeHtmlEntities(p.title),
              url: targetUrl,
              displayedUrl: getDisplayUrl(targetUrl),
              snippet: p.abstract || tldr || `${authors.join(', ')} · ${p.venue || 'Semantic Scholar'}`,
              tldr,
              engine: 'semanticscholar',
              category: 'science',
              scienceSection: 'papers',
              publishedDate: p.year ? String(p.year) : undefined,
              authors,
              doi,
              journal: p.venue || undefined,
              citations: typeof p.citationCount === 'number' ? p.citationCount : undefined,
              pdfUrl: p.openAccessPdf?.url || undefined,
              rankPosition: i,
            });
            count++;
          }
          return count;
        })
      );
    }

    if (allowedEngines !== null && isEngineEnabled('openaire', 'science')) {
      paperTasks.push(
        trackEngine('openaire', 'OpenAIRE Graph', async () => {
          const oaGraphUrl = `https://api.openaire.eu/graph/v1/researchProducts?search=${encodeURIComponent(
            cleanQ
          )}&pageSize=8&page=${page}`;
          const res = await budgetFetch(oaGraphUrl, {}, 3400);
          if (!res.ok) return 0;
          const data = await res.json();
          const list = Array.isArray(data.results) ? data.results : [];
          let count = 0;
          for (let i = 0; i < list.length; i++) {
            const r = list[i];
            if (!r?.mainTitle) continue;
            const pidDoi = (r.pids || []).find((pid: any) => pid?.scheme === 'doi')?.value;
            const instanceUrl = r.instances?.[0]?.urls?.[0];
            const url = pidDoi
              ? `https://doi.org/${pidDoi}`
              : instanceUrl || `https://explore.openaire.eu/search/publication?articleId=${encodeURIComponent(r.id || '')}`;
            const authors = (r.authors || []).slice(0, 4).map((a: any) => a.fullName).filter(Boolean);
            const rawDesc = Array.isArray(r.descriptions) && r.descriptions[0] ? String(r.descriptions[0]) : '';
            const cleanDesc = decodeHtmlEntities(rawDesc.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
            const isDataset = r.type === 'dataset' || r.type === 'software';

            aggregatedResults.push({
              id: `openaire-${r.id || `${page}-${i}`}`,
              title: decodeHtmlEntities(r.mainTitle),
              url,
              displayedUrl: getDisplayUrl(url),
              snippet: cleanDesc.slice(0, 300) || `${authors.join(', ')} · OpenAIRE ${r.type || 'publication'}`,
              engine: 'openaire',
              category: 'science',
              scienceSection: isDataset ? 'datasets' : 'papers',
              publishedDate: r.publicationDate ? String(r.publicationDate).slice(0, 4) : undefined,
              authors,
              doi: pidDoi,
              journal: r.container?.name || r.publisher || 'OpenAIRE',
              rankPosition: i,
            });
            count++;
          }
          return count;
        })
      );
    }

    if (isEngineEnabled('europepmc', 'science')) {
      paperTasks.push(
        trackEngine('europepmc', 'Europe PMC', async () => {
          const epmcUrl = `https://www.ebi.ac.uk/europepmc/webservices/rest/search?query=${encodeURIComponent(
            cleanQ
          )}&format=json&resultType=core&pageSize=8&page=${page}`;
          const res = await budgetFetch(epmcUrl, {}, 3500);
          if (!res.ok) return 0;
          const data = await res.json();
          const list = data.resultList?.result || [];
          for (let i = 0; i < list.length; i++) {
            const item = list[i];
            const doi = item.doi;
            const url = doi
              ? `https://doi.org/${doi}`
              : item.pmcid
              ? `https://europepmc.org/article/PMC/${item.pmcid.replace(/^PMC/, '')}`
              : `https://europepmc.org/article/MED/${item.pmid || item.id}`;
            const pdfEntry = (item.fullTextUrlList?.fullTextUrl || []).find(
              (u: any) => u.documentStyle === 'pdf'
            );

            aggregatedResults.push({
              id: `epmc-${item.id || `${page}-${i}`}`,
              title: decodeHtmlEntities(item.title || 'Europe PMC Article'),
              url,
              displayedUrl: getDisplayUrl(url),
              snippet: decodeHtmlEntities(
                item.abstractText ||
                  `${item.authorString ? `${item.authorString}. ` : ''}${item.journalTitle || ''}`
              )
                .replace(/\b(Introduction|Background|Methods|Results|Conclusion|Conclusions|Discussion|Objective|Purpose)([A-Z][a-z])/g, '$1: $2')
                .slice(0, 320),
              engine: 'europepmc',
              category: 'science',
              scienceSection: 'papers',
              publishedDate: item.pubYear ? String(item.pubYear) : undefined,
              authors: item.authorString ? item.authorString.split(',').slice(0, 4).map((s: string) => s.trim()) : undefined,
              doi,
              journal: item.journalTitle,
              citations: item.citedByCount,
              pdfUrl: pdfEntry?.url || undefined,
              rankPosition: i,
            });
          }
          return list.length;
        })
      );
    }

    if (allowedEngines !== null && isEngineEnabled('pubmed', 'science')) {
      paperTasks.push(
        trackEngine('pubmed', 'PubMed', async () => {
          const retstart = (page - 1) * 6;
          const esearchUrl = `https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi?db=pubmed&term=${encodeURIComponent(
            cleanQ
          )}&retmode=json&retmax=6&retstart=${retstart}&sort=relevance`;
          const sRes = await budgetFetch(esearchUrl, {}, 3000);
          if (!sRes.ok) return 0;
          const sData = await sRes.json();
          const ids: string[] = sData.esearchresult?.idlist || [];
          if (ids.length === 0) return 0;

          const sumUrl = `https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi?db=pubmed&id=${ids.join(
            ','
          )}&retmode=json`;
          const sumRes = await budgetFetch(sumUrl, {}, 3000);
          if (!sumRes.ok) return 0;
          const sumData = await sumRes.json();
          const resultObj = sumData.result || {};
          let count = 0;

          ids.forEach((pmid, idx) => {
            const doc = resultObj[pmid];
            if (!doc || !doc.title) return;
            const authors = (doc.authors || []).slice(0, 4).map((a: any) => a.name).filter(Boolean);
            const doiObj = (doc.articleids || []).find((aid: any) => aid.idtype === 'doi');
            const pmcObj = (doc.articleids || []).find((aid: any) => aid.idtype === 'pmc');
            const url = `https://pubmed.ncbi.nlm.nih.gov/${pmid}/`;

            aggregatedResults.push({
              id: `pubmed-${pmid}`,
              title: decodeHtmlEntities(doc.title),
              url,
              displayedUrl: `pubmed.ncbi.nlm.nih.gov › ${pmid}`,
              snippet: `${authors.length ? `${authors.join(', ')}. ` : ''}${
                doc.fulljournalname || doc.source || ''
              } (${doc.pubdate || 'n.d.'}).`,
              engine: 'pubmed',
              category: 'science',
              scienceSection: 'papers',
              publishedDate: doc.pubdate ? doc.pubdate.slice(0, 4) : undefined,
              authors,
              doi: doiObj?.value,
              journal: doc.fulljournalname || doc.source,
              pdfUrl: pmcObj?.value ? `https://pmc.ncbi.nlm.nih.gov/articles/${pmcObj.value}/pdf/` : undefined,
              rankPosition: idx + 1,
            });
            count++;
          });
          return count;
        })
      );
    }

    if (
      isEngineEnabled('hal', 'science') &&
      (!sciSignalsActive ||
        regionProfile.code === 'fr-FR' ||
        /[àâçéèêëîïôûùüÿœæ]/i.test(cleanQ) ||
        detectQueryRegionHint(cleanQ) === 'fr-FR')
    ) {
      paperTasks.push(
        trackEngine('hal', 'HAL Archive', async () => {
          const start = (page - 1) * 6;
          const halUrl = `https://api.archives-ouvertes.fr/search/?q=${encodeURIComponent(
            cleanQ
          )}&wt=json&rows=6&start=${start}&fl=docid,title_s,uri_s,abstract_s,authFullName_s,publicationDateY_i,doiId_s,journalTitle_s,fileMain_s`;
          const res = await budgetFetch(halUrl, {}, 3000);
          if (!res.ok) return 0;
          const data = await res.json();
          const docs = data.response?.docs || [];
          let count = 0;
          for (let i = 0; i < docs.length; i++) {
            const d = docs[i];
            const title = Array.isArray(d.title_s) ? d.title_s[0] : d.title_s;
            const abstract = Array.isArray(d.abstract_s) ? d.abstract_s[0] : d.abstract_s;
            const url = d.uri_s;
            if (!title || !url) continue;
            aggregatedResults.push({
              id: `hal-${d.docid || `${page}-${i}`}`,
              title: decodeHtmlEntities(title),
              url,
              displayedUrl: getDisplayUrl(url),
              snippet: abstract
                ? decodeHtmlEntities(abstract).slice(0, 300)
                : `${(d.authFullName_s || []).slice(0, 3).join(', ')} · HAL Open Archive`,
              engine: 'hal',
              category: 'science',
              scienceSection: 'preprints',
              publishedDate: d.publicationDateY_i ? String(d.publicationDateY_i) : undefined,
              authors: (d.authFullName_s || []).slice(0, 4),
              doi: d.doiId_s,
              journal: d.journalTitle_s,
              pdfUrl: d.fileMain_s || undefined,
              rankPosition: i + 1,
            });
            count++;
          }
          return count;
        })
      );
    }

    if (isEngineEnabled('crossref', 'science')) {
      paperTasks.push(
        trackEngine('crossref', 'CrossRef', async () => {
          const offset = (page - 1) * 8;
          const crUrl = `https://api.crossref.org/works?query=${encodeURIComponent(cleanQ)}&rows=8&offset=${offset}`;
          const crRes = await budgetFetch(
            crUrl,
            { headers: { 'User-Agent': 'Pharol/1.0 (mailto:research@pharol.search)' } },
            3200
          );
          if (!crRes.ok) return 0;
          const crData = await crRes.json();
          const items = crData.message?.items || [];
          for (let i = 0; i < items.length; i++) {
            const item = items[i];
            const title = Array.isArray(item.title) ? item.title[0] : item.title || 'Scholarly Paper';
            const authorList = (item.author || [])
              .slice(0, 4)
              .map((a: any) => `${a.given || ''} ${a.family || ''}`.trim())
              .filter(Boolean);
            const journal = Array.isArray(item['container-title'])
              ? item['container-title'][0]
              : item['container-title'];
            const year = item.published?.['date-parts']?.[0]?.[0] || item['created']?.['date-parts']?.[0]?.[0];
            const doi = item.DOI;
            const url = doi ? `https://doi.org/${doi}` : item.URL || '#';

            aggregatedResults.push({
              id: `cr-${doi || `${page}-${i}`}`,
              title: decodeHtmlEntities(title),
              url,
              displayedUrl: `doi.org › ${doi || 'paper'}`,
              snippet: `${authorList.length ? `${authorList.join(', ')}. ` : ''}${
                journal ? `${journal} ` : ''
              }${year ? `(${year}). ` : ''}Citations: ${item['is-referenced-by-count'] || 0}`,
              engine: 'crossref',
              category: 'science',
              scienceSection: 'papers',
              publishedDate: year ? String(year) : undefined,
              authors: authorList,
              doi,
              journal,
              citations: item['is-referenced-by-count'],
              rankPosition: i + 1,
            });
          }
          return items.length;
        })
      );
    }

    if (isEngineEnabled('arxiv', 'science')) {
      paperTasks.push(
        trackEngine('arxiv', 'arXiv', async () => {
          const start = (page - 1) * 8;
          const arxivUrl = `https://export.arxiv.org/api/query?search_query=all:${encodeURIComponent(
            cleanQ
          )}&start=${start}&max_results=8`;
          const res = await budgetFetch(arxivUrl, {}, 3500);
          if (res.status === 403 || res.status === 429) {
            recordCooldown('arxiv', 'keyless', ARXIV_403_MS);
            return 0;
          }
          if (!res.ok) return 0;
          const xml = await res.text();
          const $ = cheerio.load(xml, { xmlMode: true });
          let idx = 0;
          $('entry').each((_, el) => {
            if (idx >= 8) return false;
            const title = $(el).find('title').text().replace(/\s+/g, ' ').trim();
            const link = $(el).find('id').text().trim();
            const summary = $(el).find('summary').text().replace(/\s+/g, ' ').trim();
            const published = $(el).find('published').text().trim();
            const authors = $(el)
              .find('author > name')
              .map((__, a) => $(a).text().trim())
              .get()
              .slice(0, 4);

            if (title && link) {
              aggregatedResults.push({
                id: `arxiv-${page}-${idx}-${Date.now()}`,
                title,
                url: link,
                displayedUrl: getDisplayUrl(link),
                snippet: summary.slice(0, 280) + (summary.length > 280 ? '...' : ''),
                engine: 'arxiv',
                category: 'science',
                scienceSection: 'preprints',
                publishedDate: published ? new Date(published).getFullYear().toString() : undefined,
                authors,
                journal: 'arXiv Preprint',
                pdfUrl: link.replace('/abs/', '/pdf/'),
                rankPosition: idx,
              });
              idx++;
            }
          });
          return idx;
        })
      );
    }

    if (
      isEngineEnabled('inspire', 'science') &&
      (!sciSignalsActive ||
        /\b(quantum|hep|particle|cern|higgs|lagrangian)\b|arxiv:hep/i.test(cleanQ))
    ) {
      paperTasks.push(
        trackEngine('inspire', 'INSPIRE-HEP', async () => {
          const insUrl = `https://inspirehep.net/api/literature?q=${encodeURIComponent(cleanQ)}&size=6&page=${page}`;
          const res = await budgetFetch(insUrl, {}, 3200);
          if (!res.ok) return 0;
          const data = await res.json();
          const hits = Array.isArray(data?.hits?.hits) ? data.hits.hits : [];
          let count = 0;
          for (let i = 0; i < hits.length; i++) {
            const m = hits[i]?.metadata;
            const title = m?.titles?.[0]?.title;
            if (!title) continue;
            const doi = m.dois?.[0]?.value;
            const arxivId = m.arxiv_eprints?.[0]?.value;
            const url = doi
              ? `https://doi.org/${doi}`
              : arxivId
              ? `https://arxiv.org/abs/${arxivId}`
              : `https://inspirehep.net/literature/${hits[i].id}`;
            const authors = (m.authors || []).slice(0, 4).map((a: any) => a.full_name).filter(Boolean);
            const abs = m.abstracts?.[0]?.value || '';
            aggregatedResults.push({
              id: `inspire-${hits[i].id || `${page}-${i}`}`,
              title: decodeHtmlEntities(title),
              url,
              displayedUrl: getDisplayUrl(url),
              snippet: abs ? decodeHtmlEntities(abs).slice(0, 280) : `${authors.join(', ')} · INSPIRE-HEP`,
              engine: 'inspire',
              category: 'science',
              scienceSection: 'preprints',
              publishedDate: m.earliest_date ? String(m.earliest_date).slice(0, 4) : undefined,
              authors,
              doi,
              citations: typeof m.citation_count === 'number' ? m.citation_count : undefined,
              pdfUrl: arxivId ? `https://arxiv.org/pdf/${arxivId}.pdf` : undefined,
              rankPosition: i,
            });
            count++;
          }
          return count;
        })
      );
    }

    if (allowedEngines !== null && isEngineEnabled('datacite', 'science')) {
      paperTasks.push(
        trackEngine('datacite', 'DataCite', async () => {
          const dcTypeParam =
            parsedQuery.bang?.sectionHint === 'datasets' ? '&resource-type-id=dataset' : '';
          const dcUrl = `https://api.datacite.org/dois?query=${encodeURIComponent(cleanQ)}&page[size]=6&page[number]=${page}${dcTypeParam}`;
          const res = await budgetFetch(dcUrl, {}, 3200);
          if (!res.ok) return 0;
          const data = await res.json();
          const list = Array.isArray(data?.data) ? data.data : [];
          let count = 0;
          for (let i = 0; i < list.length; i++) {
            const attrs = list[i]?.attributes;
            const title = attrs?.titles?.[0]?.title;
            const doi = attrs?.doi;
            if (!title || !doi) continue;
            const url = `https://doi.org/${doi}`;
            const authors = (attrs.creators || []).slice(0, 4).map((c: any) => c.name).filter(Boolean);
            const desc = attrs.descriptions?.[0]?.description || '';
            const resType = attrs.types?.resourceTypeGeneral?.toLowerCase() || '';
            aggregatedResults.push({
              id: `dc-${doi}`,
              title: decodeHtmlEntities(title),
              url,
              displayedUrl: `doi.org › ${doi}`,
              snippet:
                cleanMarkdownSnippet(desc, 260) ||
                `${authors.join(', ')} · ${attrs.publisher || 'DataCite'} (${attrs.publicationYear || 'n.d.'})`,
              engine: 'datacite',
              category: 'science',
              scienceSection: resType === 'dataset' || resType === 'software' ? 'datasets' : 'papers',
              publishedDate: attrs.publicationYear ? String(attrs.publicationYear) : undefined,
              authors,
              doi,
              journal: attrs.publisher,
              citations: typeof attrs.citationCount === 'number' ? attrs.citationCount : undefined,
              rankPosition: i,
            });
            count++;
          }
          return count;
        })
      );
    }

    if (allowedEngines !== null && isEngineEnabled('core', 'science') && coreKey) {
      paperTasks.push(
        trackEngine('core', 'CORE Open Access', async () => {
          const offset = (page - 1) * 6;
          const res = await budgetFetch(
            `https://api.core.ac.uk/v3/search/works?q=${encodeURIComponent(cleanQ)}&limit=6&offset=${offset}`,
            { headers: { Authorization: `Bearer ${coreKey}` } },
            3400
          );
          checkQuotaResponse('core', res);
          if (!res.ok) return 0;
          const data = await res.json();
          const list = Array.isArray(data?.results) ? data.results : [];
          let count = 0;
          for (let i = 0; i < list.length; i++) {
            const r = list[i];
            const url = r.doi ? `https://doi.org/${r.doi}` : r.downloadUrl || r.sourceFulltextUrls?.[0];
            if (!r?.title || !url) continue;
            aggregatedResults.push({
              id: `core-${r.id || `${page}-${i}`}`,
              title: decodeHtmlEntities(r.title),
              url,
              displayedUrl: getDisplayUrl(url),
              snippet: cleanMarkdownSnippet(r.abstract || r.title, 280),
              engine: 'core',
              category: 'science',
              scienceSection: 'papers',
              publishedDate: r.yearPublished ? String(r.yearPublished) : undefined,
              authors: Array.isArray(r.authors) ? r.authors.slice(0, 4).map((a: any) => a.name).filter(Boolean) : undefined,
              doi: r.doi,
              journal: r.publisher || 'CORE Repository',
              pdfUrl: r.downloadUrl || undefined,
              rankPosition: i,
            });
            count++;
          }
          return count;
        })
      );
    }

    if (allowedEngines !== null) {
      if (isEngineEnabled('exa', 'science')) {
        paperTasks.push(
          runAdapterWithPolicy('exa', 'Exa Science', 'science', sciStrategy, {
            exaCategory: 'publication',
          })
        );
      }
      if (isEngineEnabled('keenable', 'science')) {
        paperTasks.push(runAdapterWithPolicy('keenable', 'Keenable', 'science', sciStrategy));
      }
      if (isEngineEnabled('parallel', 'science')) {
        paperTasks.push(runAdapterWithPolicy('parallel', 'Parallel AI', 'science', sciStrategy));
      }
      if (isEngineEnabled('jina-search', 'science') && jinaKey) {
        paperTasks.push(runAdapterWithPolicy('jina-search', 'Jina Science Search', 'science', 'keyed-only'));
      }
    } else if (effectiveCategory === 'science' && page === 1) {
      if ((sciAiPool?.slots ?? 0) > 0) {
        paperTasks.push(
          runAiPool(sciAiPool, 'science', { exaCategory: 'publication' }).then(() => undefined)
        );
      }
      if (jinaKey && sciStrategy !== 'keyless-only') {
        const jinaMode = /\b(finance|ssrn|policy|economics)\b/i.test(cleanQ)
          ? 'ssrn'
          : /\.pdf\b/i.test(cleanQ)
          ? 'pdf'
          : isCooldownActive('arxiv', 'keyless')
          ? 'arxiv'
          : undefined;
        if (jinaMode) {
          paperTasks.push(
            runAdapterWithPolicy('jina-search', 'Jina Science Search', 'science', 'keyed-only', {
              jinaMode,
            })
          );
        }
      }
    }

    await Promise.allSettled(paperTasks);
  };

  // 9. Images (Openverse, Wikimedia Commons & Keyless-first AI Image Pool)
  const imagesTask = async () => {
    const imgTasks: Promise<void>[] = [];

    if (isEngineEnabled('openverse', 'images')) {
      imgTasks.push(
        trackEngine('openverse', 'Openverse', async () => {
          const ovUrl = `https://api.openverse.org/v1/images/?q=${encodeURIComponent(cleanQ)}&page_size=18&page=${page}`;
          const ovRes = await budgetFetch(
            ovUrl,
            { headers: { 'User-Agent': 'SearXMinimal-Metasearch' } },
            3500
          );
          if (!ovRes.ok) return 0;
          const ovData = await ovRes.json();
          const results = Array.isArray(ovData.results) ? ovData.results : [];
          let count = 0;
          results.forEach((item: any, idx: number) => {
            if (item.thumbnail || item.url) {
              aggregatedResults.push({
                id: `ov-${item.id}`,
                title: item.title || cleanQ,
                url: item.foreign_landing_url || item.url,
                displayedUrl: getDisplayUrl(item.foreign_landing_url || item.url),
                snippet: `${item.creator ? `By ${item.creator} · ` : ''}${
                  item.license?.toUpperCase() || 'CC'
                } · ${item.width || 0}×${item.height || 0}`,
                engine: 'openverse',
                category: 'images',
                thumbnail: item.thumbnail || item.url,
                imageWidth: item.width,
                imageHeight: item.height,
                rankPosition: idx,
              });
              count++;
            }
          });
          return count;
        })
      );
    }

    if (isEngineEnabled('wikimedia', 'images')) {
      imgTasks.push(
        trackEngine('wikimedia', 'Wikimedia', async () => {
          const gsrOffset = (page - 1) * 10;
          const wmUrl = `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(
            cleanQ
          )}&gsrnamespace=6&gsroffset=${gsrOffset}&prop=imageinfo&iiprop=url|size|mime&iiurlwidth=600&format=json&origin=*`;
          const wmRes = await budgetFetch(wmUrl, {}, 2800);
          if (!wmRes.ok) return 0;
          const wmData = await wmRes.json();
          const pages = wmData.query?.pages || {};
          let count = 0;
          Object.keys(pages).forEach((pid, idx) => {
            const p = pages[pid];
            const info = p.imageinfo?.[0];
            if (info && (info.thumburl || info.url)) {
              const cleanTitle = (p.title || '').replace(/^File:/, '').replace(/\.[^.]+$/, '');
              aggregatedResults.push({
                id: `wm-${pid}`,
                title: cleanTitle || cleanQ,
                url: info.descriptionurl || info.url,
                displayedUrl: 'commons.wikimedia.org',
                snippet: `${info.width || 0}×${info.height || 0} px · Wikimedia Commons`,
                engine: 'wikimedia',
                category: 'images',
                thumbnail: info.thumburl || info.url,
                imageWidth: info.width,
                imageHeight: info.height,
                rankPosition: idx,
              });
              count++;
            }
          });
          return count;
        })
      );
    }

    const imgAiPool = profile.categories.images.aiPool;
    const imgStrategy = imgAiPool?.strategy ?? 'keyless-first';
    if (allowedEngines !== null) {
      if (isEngineEnabled('firecrawl', 'images')) {
        imgTasks.push(runAdapterWithPolicy('firecrawl', 'Firecrawl Images', 'images', imgStrategy));
      }
      if (isEngineEnabled('parallel', 'images')) {
        imgTasks.push(runAdapterWithPolicy('parallel', 'Parallel Images', 'images', imgStrategy));
      }
      if (isEngineEnabled('jina-search', 'images') && jinaKey) {
        imgTasks.push(
          runAdapterWithPolicy('jina-search', 'Jina Image Search', 'images', 'keyed-only', {
            jinaMode: 'images',
          })
        );
      }
    } else if (page === 1 && (imgAiPool?.slots ?? 0) > 0) {
      imgTasks.push(
        runAiPool(imgAiPool, 'images', { jinaMode: 'images' }).then(() => undefined)
      );
    }

    await Promise.allSettled(imgTasks);
  };

  // 10. Videos (YouTube + Internet Archive, 0 AI calls)
  const videosTask = async () => {
    const videoTasks: Promise<void>[] = [];
    if (isEngineEnabled('internet-archive', 'videos')) {
      videoTasks.push(
        trackEngine('internet-archive', 'Internet Archive', async () => {
          const iaUrl = `https://archive.org/advancedsearch.php?q=${encodeURIComponent(
            cleanQ
          )}+AND+mediatype:movies&fl[]=identifier,title,description,downloads,date&output=json&rows=10&page=${page}`;
          const iaRes = await budgetFetch(iaUrl, {}, 3000);
          if (!iaRes.ok) return 0;
          const iaData = await iaRes.json();
          const docs = iaData.response?.docs || [];
          docs.forEach((doc: any, idx: number) => {
            const videoId = doc.identifier;
            aggregatedResults.push({
              id: `ia-${videoId}`,
              title: doc.title || cleanQ,
              url: `https://archive.org/details/${videoId}`,
              displayedUrl: `archive.org › ${videoId}`,
              snippet: doc.description
                ? decodeHtmlEntities(String(doc.description).slice(0, 180))
                : 'Public video stream from Internet Archive',
              engine: 'internet-archive',
              category: 'videos',
              thumbnail: `https://archive.org/services/img/${videoId}`,
              embedUrl: `https://archive.org/embed/${videoId}`,
              publishedDate: doc.date ? new Date(doc.date).toLocaleDateString() : undefined,
              views: doc.downloads ? `${Number(doc.downloads).toLocaleString()} views` : undefined,
              rankPosition: idx + 1,
            });
          });
          return docs.length;
        })
      );
    }

    if (isEngineEnabled('youtube', 'videos')) {
      videoTasks.push(
        trackEngine('youtube', 'YouTube', async () => {
          if (page > 1) return 0;
          const ytUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(cleanQ)}`;
          const ytRes = await budgetFetch(
            ytUrl,
            { headers: { 'User-Agent': BROWSER_UA, 'Accept-Language': 'en-US,en;q=0.9' } },
            3200
          );
          if (!ytRes.ok) return 0;
          const html = await ytRes.text();
          const rendererMatches = Array.from(
            html.matchAll(/"videoRenderer":\{"videoId":"([a-zA-Z0-9_-]{11})"[\s\S]{0,600}?"title":\{"runs":\[\{"text":"([^"]+)"\}/g)
          );
          const seenIds = new Set<string>();
          let idx = 0;

          for (const m of rendererMatches) {
            const vid = m[1];
            const vidTitle = m[2]?.replace(/\\u0026/g, '&').replace(/\\"/g, '"');
            if (!seenIds.has(vid)) {
              seenIds.add(vid);
              aggregatedResults.push({
                id: `yt-${vid}`,
                title: vidTitle || `${cleanQ} — Video`,
                url: `https://www.youtube.com/watch?v=${vid}`,
                displayedUrl: `youtube.com › watch`,
                snippet: `Watch ${vidTitle || cleanQ} on YouTube (privacy-enhanced embed ready).`,
                engine: 'youtube',
                category: 'videos',
                thumbnail: `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`,
                embedUrl: `https://www.youtube-nocookie.com/embed/${vid}`,
                duration: 'Video',
                rankPosition: idx++,
              });
              if (seenIds.size >= 10) break;
            }
          }
          return seenIds.size;
        })
      );
    }

    await Promise.allSettled(videoTasks);
  };

  // Run tasks for the effective category
  if (effectiveCategory === 'images') {
    coreTasks.push(imagesTask());
  } else if (effectiveCategory === 'videos') {
    coreTasks.push(videosTask());
  } else if (effectiveCategory === 'code') {
    coreTasks.push(codeTask());
  } else if (effectiveCategory === 'science') {
    coreTasks.push(scienceTask());
    if (options.includeConceptOverview !== false) {
      scheduleSupplemental(academicConceptTask());
    }
  } else if (allowedEngines !== null) {
    if (isEngineEnabled('wikipedia', 'all')) {
      coreTasks.push(wikiTask());
    }
    for (const [id] of ALL_MODULAR_ADAPTERS) {
      if (id === 'grep-app') continue;
      if (isEngineEnabled(id, 'all')) {
        const label = getProviderSpec(id)?.label ?? id;
        const strat = id === 'duckduckgo' ? 'keyless-only' : categoryStrategy;
        coreTasks.push(runAdapterWithPolicy(id, label, 'all', strat));
      }
    }
    if (isEngineEnabled('bing-news', 'all') || isEngineEnabled('google-news', 'all')) {
      scheduleSupplemental(newsHighlightsTask());
    }
    const codeEngineIds = [
      'github',
      'grep-app',
      'context7',
      'mdn',
      'npm',
      'crates',
      'pypi',
      'stackoverflow',
      'hackernews',
      'deepwiki',
      'exa-code',
      'firecrawl-dev',
    ];
    if (codeEngineIds.some((id) => allowedEngines.has(id))) {
      coreTasks.push(codeTask());
    }
    const scienceEngineIds = [
      'openalex',
      'semanticscholar',
      'openaire',
      'europepmc',
      'pubmed',
      'hal',
      'crossref',
      'arxiv',
      'inspire',
      'datacite',
      'core',
    ];
    if (scienceEngineIds.some((id) => allowedEngines.has(id))) {
      coreTasks.push(scienceTask());
    }
    if (allowedEngines.has('openverse') || allowedEngines.has('wikimedia')) {
      coreTasks.push(imagesTask());
    }
    if (allowedEngines.has('youtube') || allowedEngines.has('internet-archive')) {
      coreTasks.push(videosTask());
    }
  } else {
    const allAiPool = profile.categories.all.aiPool;
    const slot1Promise =
      page === 1 && (allAiPool?.slots ?? 0) > 0
        ? runAiPool(allAiPool, 'all')
        : Promise.resolve({ providerId: null, count: 0 });

    const ddgWasCoolingAtStart = isCooldownActive('duckduckgo', 'keyless');
    const ddgWithSubstituteTask = (async () => {
      let ddgCount = 0;
      if (isEngineEnabled('duckduckgo', 'all')) {
        await runAdapterWithPolicy('duckduckgo', 'DuckDuckGo', 'all', 'keyless-only');
        ddgCount = engineHealthMap.get('duckduckgo')?.count ?? 0;
      }
      const ddgFailed =
        !isEngineEnabled('duckduckgo', 'all') ||
        ddgCount < 3 ||
        engineHealthMap.get('duckduckgo')?.status === 'cooldown';

      if (
        !ddgWasCoolingAtStart &&
        ddgFailed &&
        page === 1 &&
        (allAiPool?.slots ?? 0) > 0 &&
        allAiPool?.expandOnCoreFailure &&
        allAiPool.coreFailureSubstitute &&
        remainingBudgetMs() >= 1_500
      ) {
        const slot1Res = await slot1Promise;
        const exclude = new Set<string>(slot1Res.providerId ? [slot1Res.providerId] : []);
        if (!exclude.has(allAiPool.coreFailureSubstitute)) {
          const subChain = [allAiPool.coreFailureSubstitute];
          await runAiPool(
            {
              ...allAiPool,
              tier1Chain: subChain,
              tier2Chain: subChain,
              selectionMode: 'priority',
              maxTier1Attempts: 1,
              maxTier2Attempts: 1,
            },
            'all',
            {},
            exclude,
            Math.min(allAiPool.slotDeadlineMs, remainingBudgetMs())
          );
        }
      }
    })();

    const immediateSubstituteTask =
      ddgWasCoolingAtStart &&
      page === 1 &&
      (allAiPool?.slots ?? 0) > 0 &&
      allAiPool?.expandOnCoreFailure &&
      allAiPool.coreFailureSubstitute
        ? (async () => {
            const slot1Primary = allAiPool.tier1Chain[0];
            const exclude = new Set<string>(slot1Primary ? [slot1Primary] : []);
            if (exclude.has(allAiPool.coreFailureSubstitute!)) return;
            const subChain = [allAiPool.coreFailureSubstitute!];
            await runAiPool(
              {
                ...allAiPool,
                tier1Chain: subChain,
                tier2Chain: subChain,
                selectionMode: 'priority',
                maxTier1Attempts: 1,
                maxTier2Attempts: 1,
              },
              'all',
              {},
              exclude,
              Math.min(allAiPool.slotDeadlineMs, remainingBudgetMs())
            );
          })()
        : Promise.resolve();

    if (isEngineEnabled('wikipedia', 'all')) {
      coreTasks.push(wikiTask());
    }
    coreTasks.push(ddgWithSubstituteTask, immediateSubstituteTask);
    if (isEngineEnabled('marginalia', 'all')) {
      coreTasks.push(runAdapterWithPolicy('marginalia', 'Marginalia', 'all', categoryStrategy));
    }
    coreTasks.push(slot1Promise.then(() => undefined));
    if (page === 1) {
      scheduleSupplemental(newsHighlightsTask());
    }
    if (Boolean(profile.categories.all.intentGating) && searchIntent.isCode) {
      coreTasks.push(codeTask());
    }
    if (searchIntent.isScience) {
      coreTasks.push(scienceTask());
    }
  }

  try {
    // Core queries are bounded by the request deadline; supplemental work gets only a brief grace window.
    await raceWithBudget(
      Promise.allSettled(coreTasks),
      remainingBudgetMs(),
      deadlineController.signal
    );
    if (supplementalTasks.length > 0 && !deadlineController.signal.aborted) {
      const graceMs = Math.min(300, remainingBudgetMs());
      if (graceMs > 0) {
        await raceWithBudget(
          Promise.allSettled(supplementalTasks),
          graceMs,
          deadlineController.signal
        );
      }
    }

    finalized = true;
    const finalResponse = buildSnapshot(true);
    const writeKey = usedKeyedProvenance && keyedCacheKey ? keyedCacheKey : keylessCacheKey;
    if (!options.signal?.aborted) {
      setCachedSearchResponse(writeKey, finalResponse);
    }
    return finalResponse;
  } finally {
    finalized = true;
    cleanupDeadline();
  }
}
