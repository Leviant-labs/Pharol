import crypto from 'node:crypto';
import type { SearchCategory, SearchResponse, UserProviderConfig } from './search-types';
import { getProvidersByCategory, getProviderSpec } from './providers/manifest';

interface CacheEntry {
  value: SearchResponse;
  expiresAt: number;
}

export interface GenericCacheEntry<T = unknown> {
  value: T;
  expiresAt: number;
}

export interface CooldownRecord {
  until: number;
  providerId: string;
  tier: 'keyless' | 'keyed';
  reason?: string;
  remainingUsd?: number;
}

export interface KeylessStatusSnapshot {
  providerId: string;
  tier: 'keyless';
  retryAt: number;
  reason?: string;
  remainingUsd?: number;
}

export interface RedactedCooldownSnapshot {
  providerId: string;
  tier: 'keyless' | 'keyed';
  retryAt: number;
  reason?: string;
  remainingUsd?: number;
}

export interface PacerBucketState {
  nextAvailableAt: number;
  windowTimestamps: number[];
}

export interface ParallelSessionState {
  sessionId: string | null;
  inFlightInit: Promise<string | null> | null;
  updatedAt: number;
}

export interface RuntimeGlobalStores {
  searchCache: Map<string, CacheEntry>;
  newsCache: Map<string, GenericCacheEntry>;
  readerCache: Map<string, GenericCacheEntry>;
  inFlightRequests: Map<string, Promise<unknown>>;
  keylessCooldowns: Map<string, CooldownRecord>;
  keyedCooldowns: Map<string, CooldownRecord>;
  globalPacers: Map<string, PacerBucketState>;
  parallelSessions: Map<string, ParallelSessionState>;
  ddgVqdCache: Map<string, { vqd: string; updatedAt: number }>;
  roundRobinCursors: Map<string, number>;
}

const MAX_CACHE_ENTRIES = 100;
const MAX_KEYED_COOLDOWN_ENTRIES = 256;
const RUNTIME_STORES_GLOBAL_KEY = '__pharolRuntimeStores__';

export function getRuntimeStores(): RuntimeGlobalStores {
  const g = globalThis as typeof globalThis & { [RUNTIME_STORES_GLOBAL_KEY]?: RuntimeGlobalStores };
  if (!g[RUNTIME_STORES_GLOBAL_KEY]) {
    g[RUNTIME_STORES_GLOBAL_KEY] = {
      searchCache: new Map<string, CacheEntry>(),
      newsCache: new Map<string, GenericCacheEntry>(),
      readerCache: new Map<string, GenericCacheEntry>(),
      inFlightRequests: new Map<string, Promise<unknown>>(),
      keylessCooldowns: new Map<string, CooldownRecord>(),
      keyedCooldowns: new Map<string, CooldownRecord>(),
      globalPacers: new Map<string, PacerBucketState>(),
      parallelSessions: new Map<string, ParallelSessionState>(),
      ddgVqdCache: new Map<string, { vqd: string; updatedAt: number }>(),
      roundRobinCursors: new Map<string, number>(),
    };
  } else {
    const stores = g[RUNTIME_STORES_GLOBAL_KEY];
    if (!stores.newsCache) stores.newsCache = new Map<string, GenericCacheEntry>();
    if (!stores.readerCache) stores.readerCache = new Map<string, GenericCacheEntry>();
    if (!stores.inFlightRequests) stores.inFlightRequests = new Map<string, Promise<unknown>>();
  }
  return g[RUNTIME_STORES_GLOBAL_KEY];
}

export function sha256Prefix12(secret: string): string {
  return crypto.createHash('sha256').update(secret).digest('hex').slice(0, 12);
}

/**
 * Computes a deterministic 12-char hex digest of all active credentials belonging to
 * providers in `category` so keyed cache partitions never cross-contaminate callers.
 */
export function computeCategoryKeyHash(
  category: SearchCategory,
  resolvedProviders: Readonly<UserProviderConfig>
): string {
  const specs = getProvidersByCategory(category);
  const parts: string[] = [];
  const seenFields = new Set<string>();

  for (const spec of specs) {
    const field = spec.userConfigField;
    if (!field || seenFields.has(field)) continue;
    const val = resolvedProviders[field];
    if (typeof val === 'string' && val.trim()) {
      seenFields.add(field);
      parts.push(`${field}=${sha256Prefix12(val.trim())}`);
    }
  }

  parts.sort();
  if (parts.length === 0) return 'nokey';
  return sha256Prefix12(parts.join('&'));
}

export function buildSearchCacheKey(params: {
  query: string;
  category: string;
  region: string;
  timeRange: string;
  page: number;
  engines?: string;
  providerScope?: string;
  includeConceptOverview?: boolean;
  effectiveProfileHash?: string;
  effectiveTier?: string;
}): string {
  const base = [
    params.query.trim().toLowerCase(),
    params.category,
    params.region,
    params.timeRange,
    params.page,
    params.engines ?? '',
    params.providerScope ?? '',
  ];

  if (
    params.includeConceptOverview === undefined &&
    params.effectiveProfileHash === undefined &&
    params.effectiveTier === undefined
  ) {
    return JSON.stringify(base);
  }

  return JSON.stringify([
    ...base,
    Boolean(params.includeConceptOverview),
    params.effectiveProfileHash ?? '',
    params.effectiveTier ?? 'keyless',
  ]);
}

export function getCachedSearchResponse(
  key: string,
  nowMs: number = Date.now()
): SearchResponse | null {
  const { searchCache } = getRuntimeStores();
  const entry = searchCache.get(key);
  if (!entry) return null;
  if (entry.expiresAt <= nowMs) {
    searchCache.delete(key);
    return null;
  }
  // Refresh LRU order
  searchCache.delete(key);
  searchCache.set(key, entry);
  return {
    ...entry.value,
    cacheHit: true,
    timeTakenMs: 1,
  };
}

export function setCachedSearchResponse(
  key: string,
  value: SearchResponse,
  ttlMs: number = 180_000,
  nowMs: number = Date.now()
): void {
  if (!value.results || value.results.length === 0) return;
  const { searchCache } = getRuntimeStores();
  if (searchCache.has(key)) {
    searchCache.delete(key);
  }
  searchCache.set(key, {
    value: {
      ...value,
      cacheHit: false,
    },
    expiresAt: nowMs + ttlMs,
  });

  if (searchCache.size > MAX_CACHE_ENTRIES) {
    const oldestKey = searchCache.keys().next().value;
    if (oldestKey !== undefined) {
      searchCache.delete(oldestKey);
    }
  }
}

export function getCachedTtlValue<T>(
  store: Map<string, GenericCacheEntry>,
  key: string,
  nowMs: number = Date.now()
): T | null {
  const entry = store.get(key);
  if (!entry) return null;
  if (entry.expiresAt <= nowMs) {
    store.delete(key);
    return null;
  }
  store.delete(key);
  store.set(key, entry);
  return entry.value as T;
}

export function setCachedTtlValue<T>(
  store: Map<string, GenericCacheEntry>,
  key: string,
  value: T,
  ttlMs: number,
  maxEntries: number = MAX_CACHE_ENTRIES,
  nowMs: number = Date.now()
): void {
  if (store.has(key)) {
    store.delete(key);
  }
  store.set(key, { value, expiresAt: nowMs + ttlMs });
  while (store.size > maxEntries) {
    const oldestKey = store.keys().next().value;
    if (oldestKey === undefined) break;
    store.delete(oldestKey);
  }
}

export function runSingleFlight<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const { inFlightRequests } = getRuntimeStores();
  const existing = inFlightRequests.get(key);
  if (existing) {
    return existing as Promise<T>;
  }
  const promise = fn().finally(() => {
    if (inFlightRequests.get(key) === promise) {
      inFlightRequests.delete(key);
    }
  });
  inFlightRequests.set(key, promise);
  return promise;
}

export function clearSearchCache(): void {
  const stores = getRuntimeStores();
  stores.searchCache.clear();
  stores.newsCache.clear();
  stores.readerCache.clear();
  stores.inFlightRequests.clear();
  stores.keylessCooldowns.clear();
  stores.keyedCooldowns.clear();
  stores.globalPacers.clear();
  stores.parallelSessions.clear();
  stores.ddgVqdCache.clear();
  stores.roundRobinCursors.clear();
}

function buildCooldownKey(
  providerId: string,
  tier: 'keyless' | 'keyed',
  apiKey?: string
): string {
  const normId = providerId.trim().toLowerCase();
  if (tier === 'keyed') {
    const keyHash = apiKey ? sha256Prefix12(apiKey.trim()) : 'default';
    return `${normId}:keyed:${keyHash}`;
  }
  return `${normId}:keyless`;
}

export function isCooldownActive(
  providerId: string,
  tier: 'keyless' | 'keyed' = 'keyless',
  apiKey?: string,
  nowMs: number = Date.now()
): boolean {
  const stores = getRuntimeStores();
  const key = buildCooldownKey(providerId, tier, apiKey);
  const bucket = tier === 'keyed' ? stores.keyedCooldowns : stores.keylessCooldowns;
  const record = bucket.get(key);
  if (!record) return false;
  if (record.until <= nowMs) {
    bucket.delete(key);
    return false;
  }
  return true;
}

export function recordCooldown(
  providerId: string,
  tier: 'keyless' | 'keyed' = 'keyless',
  cooldownMs: number = 180_000,
  options: {
    apiKey?: string;
    reason?: string;
    remainingUsd?: number;
    nowMs?: number;
  } = {}
): void {
  const stores = getRuntimeStores();
  const nowMs = options.nowMs ?? Date.now();
  const normId = providerId.trim().toLowerCase();
  const key = buildCooldownKey(normId, tier, options.apiKey);
  const bucket = tier === 'keyed' ? stores.keyedCooldowns : stores.keylessCooldowns;

  if (bucket.has(key)) {
    bucket.delete(key);
  }
  bucket.set(key, {
    until: nowMs + cooldownMs,
    providerId: normId,
    tier,
    ...(options.reason ? { reason: options.reason } : {}),
    ...(typeof options.remainingUsd === 'number' ? { remainingUsd: options.remainingUsd } : {}),
  });

  if (tier === 'keyed' && bucket.size > MAX_KEYED_COOLDOWN_ENTRIES) {
    const oldestKey = bucket.keys().next().value;
    if (oldestKey !== undefined) {
      bucket.delete(oldestKey);
    }
  }
}

export function recordSuccess(
  providerId: string,
  tier: 'keyless' | 'keyed' = 'keyless',
  apiKey?: string
): void {
  const stores = getRuntimeStores();
  const key = buildCooldownKey(providerId, tier, apiKey);
  const bucket = tier === 'keyed' ? stores.keyedCooldowns : stores.keylessCooldowns;
  bucket.delete(key);
}

/**
 * Public keyless-only status snapshot safe for `GET /api/capabilities`.
 */
export function snapshotKeylessStatus(nowMs: number = Date.now()): KeylessStatusSnapshot[] {
  const { keylessCooldowns } = getRuntimeStores();
  const list: KeylessStatusSnapshot[] = [];

  for (const [key, record] of keylessCooldowns.entries()) {
    if (record.until <= nowMs) {
      keylessCooldowns.delete(key);
      continue;
    }
    list.push({
      providerId: record.providerId,
      tier: 'keyless',
      retryAt: record.until,
      ...(record.reason ? { reason: record.reason } : {}),
      ...(typeof record.remainingUsd === 'number' ? { remainingUsd: record.remainingUsd } : {}),
    });
  }

  return list;
}

/**
 * Same-origin redacted snapshot combining active keyless and keyed cooldowns
 * without exposing API key hashes, used by `GET /api/config`.
 */
export function snapshotRedactedCooldowns(
  nowMs: number = Date.now()
): RedactedCooldownSnapshot[] {
  const stores = getRuntimeStores();
  const list: RedactedCooldownSnapshot[] = [...snapshotKeylessStatus(nowMs)];

  for (const [key, record] of stores.keyedCooldowns.entries()) {
    if (record.until <= nowMs) {
      stores.keyedCooldowns.delete(key);
      continue;
    }
    list.push({
      providerId: record.providerId,
      tier: 'keyed',
      retryAt: record.until,
      ...(record.reason ? { reason: record.reason } : {}),
      ...(typeof record.remainingUsd === 'number' ? { remainingUsd: record.remainingUsd } : {}),
    });
  }

  return list;
}

// Backward-compatible legacy wrappers retained through Phases 1-2 until Phase 3 migration.
export function isEngineCoolingDown(engineId: string, nowMs: number = Date.now()): boolean {
  return isCooldownActive(engineId, 'keyless', undefined, nowMs);
}

export function recordEngineRateLimit(
  engineId: string,
  cooldownMs: number = 180_000,
  nowMs: number = Date.now()
): void {
  recordCooldown(engineId, 'keyless', cooldownMs, { nowMs });
}

export function recordEngineSuccess(engineId: string): void {
  recordSuccess(engineId, 'keyless');
}

export function resolveProviderKeyField(providerId: string): keyof UserProviderConfig | undefined {
  return getProviderSpec(providerId)?.userConfigField;
}
