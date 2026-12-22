import { getProviderSpec } from '../providers/manifest';
import type { AdapterExecutionContext, OutcomeStatus, ProviderOutcome } from '../providers/types';
import type { UserProviderConfig } from '../search-types';
import {
  getRuntimeStores,
  isCooldownActive,
  recordCooldown,
  recordSuccess,
} from '../server-cache';
import type { AiPoolConfig, ExecutionStrategy, SelectionMode } from './profile-schema';

export const DDG_202_MS = 10 * 60_000;
export const QUOTA_429_MS = 5 * 60_000;
export const TAVILY_CAP_MS = 6 * 60 * 60_000;
export const ARXIV_403_MS = 15 * 60_000;
export const UPSTREAM_5XX_MS = 2 * 60_000;
export const GNEWS_CONSENT_MS = 15 * 60_000;
export const AI_PAGE1_FETCH_COUNT = 12;
export const MAX_PACER_WAIT_MS = 1_500;
export const MIN_FAILOVER_REMAINING_MS = 1_200;
// Absorbs timer/abort-dispatch jitter after a budget-capped attempt so the reserved
// MIN_FAILOVER_REMAINING_MS fallback window still gets its chance to run.
const FAILOVER_ABORT_SLACK_MS = 100;

export function msUntilNextUtcMidnight(nowMs: number = Date.now()): number {
  const d = new Date(nowMs);
  const nextMidnight = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1, 0, 0, 0, 0);
  return Math.max(1_000, nextMidnight - nowMs);
}

export type PacerId = 'ddg' | 'exa' | 'parallel';

interface PacerSpec {
  minSpacingMs: number;
  rpmLimit?: number;
}

const PACER_SPECS: Record<PacerId, PacerSpec> = {
  ddg: { minSpacingMs: 1_500, rpmLimit: 20 },
  exa: { minSpacingMs: 500 },
  parallel: { minSpacingMs: 1_500 },
};

function sleepMs(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal?.reason ?? new Error('Aborted while waiting on pacer'));
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    if (signal) {
      if (signal.aborted) {
        clearTimeout(timer);
        reject(signal.reason ?? new Error('Aborted while waiting on pacer'));
        return;
      }
      signal.addEventListener('abort', onAbort, { once: true });
    }
  });
}

/**
 * Reserves a slot in a global per-process token/spacing bucket.
 * Fails fast without sleeping if required wait exceeds `maxWaitMs` or remaining budget.
 */
export async function acquirePacerSlot(
  pacerId: PacerId,
  remainingBudgetMs: number,
  options: { maxWaitMs?: number; signal?: AbortSignal; nowMs?: () => number } = {}
): Promise<{ allowed: boolean; waitedMs: number }> {
  const spec = PACER_SPECS[pacerId];
  const maxWaitMs = Math.min(options.maxWaitMs ?? MAX_PACER_WAIT_MS, remainingBudgetMs);
  const clock = options.nowMs ?? Date.now;
  const now = clock();
  const { globalPacers } = getRuntimeStores();

  let state = globalPacers.get(pacerId);
  if (!state) {
    state = { nextAvailableAt: 0, windowTimestamps: [] };
    globalPacers.set(pacerId, state);
  }

  let earliest = Math.max(now, state.nextAvailableAt);

  if (spec.rpmLimit) {
    const cutoff = now - 60_000;
    state.windowTimestamps = state.windowTimestamps.filter((ts) => ts > cutoff);
    if (state.windowTimestamps.length >= spec.rpmLimit) {
      const oldestInWindow = state.windowTimestamps[0];
      earliest = Math.max(earliest, oldestInWindow + 60_000);
    }
  }

  const waitMs = Math.max(0, earliest - now);
  if (waitMs > maxWaitMs || options.signal?.aborted) {
    return { allowed: false, waitedMs: waitMs };
  }

  // Reserve slot before sleeping so concurrent callers do not collide on the same timestamp
  const grantAt = now + waitMs;
  state.nextAvailableAt = grantAt + spec.minSpacingMs;
  if (spec.rpmLimit) {
    state.windowTimestamps.push(grantAt);
  }

  if (waitMs > 0) {
    try {
      await sleepMs(waitMs, options.signal);
    } catch {
      return { allowed: false, waitedMs: waitMs };
    }
  }

  return { allowed: true, waitedMs: waitMs };
}

const DEFAULT_WEIGHTED_ROTATION: Record<string, number> = {
  keenable: 0.7,
  tavily: 0.3,
};

export function resolveSelectionChain(
  chain: readonly string[],
  selectionMode: SelectionMode,
  cursorKey: string,
  rng: () => number = Math.random
): string[] {
  const unique = Array.from(new Set(chain.map((id) => id.trim().toLowerCase()).filter(Boolean)));
  if (unique.length <= 1 || selectionMode === 'priority') {
    return unique;
  }

  if (selectionMode === 'round-robin') {
    const { roundRobinCursors } = getRuntimeStores();
    const cursor = roundRobinCursors.get(cursorKey) ?? 0;
    const startIdx = cursor % unique.length;
    roundRobinCursors.set(cursorKey, (startIdx + 1) % unique.length);
    return [...unique.slice(startIdx), ...unique.slice(0, startIdx)];
  }

  // weighted-rotation: normalized [Keenable 0.7 / Tavily 0.3] or equal weights for user chains
  const weights = unique.map((id) => DEFAULT_WEIGHTED_ROTATION[id] ?? 1 / unique.length);
  const total = weights.reduce((acc, w) => acc + w, 0) || unique.length;
  const target = rng() * total;
  let cumulative = 0;
  let pickIdx = 0;
  for (let i = 0; i < unique.length; i++) {
    cumulative += weights[i];
    if (target <= cumulative) {
      pickIdx = i;
      break;
    }
  }

  return [unique[pickIdx], ...unique.filter((_, idx) => idx !== pickIdx)];
}

export interface ExecutionAttemptTrace {
  providerId: string;
  tier: 'keyless' | 'keyed';
  status: OutcomeStatus;
  durationMs: number;
  retryAfterMs?: number;
  error?: string;
}

export interface KeylessFirstExecutionResult<T> {
  outcome: ProviderOutcome<T> | null;
  providerId: string | null;
  tier: 'keyless' | 'keyed' | null;
  usedKeyed: boolean;
  attempts: ExecutionAttemptTrace[];
}

function getProviderApiKey(
  providerId: string,
  providerConfig?: Readonly<UserProviderConfig>
): string | undefined {
  if (!providerConfig) return undefined;
  const spec = getProviderSpec(providerId);
  if (!spec?.userConfigField) return undefined;
  const val = providerConfig[spec.userConfigField];
  return typeof val === 'string' && val.trim() ? val.trim() : undefined;
}

function defaultCooldownMsForStatus(status: OutcomeStatus): number {
  if (status === 'cooldown') return QUOTA_429_MS;
  if (status === 'auth_required') return QUOTA_429_MS;
  if (status === 'error') return UPSTREAM_5XX_MS;
  return QUOTA_429_MS;
}

function isTimeoutError(err: unknown, deadlineAt: number, nowMs: number): boolean {
  if (nowMs >= deadlineAt) return true;
  if (err && typeof err === 'object') {
    const name = (err as { name?: string }).name;
    if (name === 'AbortError' || name === 'TimeoutError') return true;
  }
  return false;
}

/**
 * Shared execution engine for both multi-provider AI pool slots and linear keyless-first
 * chains (`code`, `science`, `news`, `images`, `reader`). Never chains after a full timeout.
 */
export async function executeWithKeylessFirst<T>(
  tier1Chain: readonly string[],
  tier2Chain: readonly string[],
  strategy: ExecutionStrategy,
  ctxBase: Omit<AdapterExecutionContext, 'tier' | 'apiKey'>,
  invoke: (providerId: string, ctx: AdapterExecutionContext) => Promise<ProviderOutcome<T>>,
  options: {
    providerConfig?: Readonly<UserProviderConfig>;
    slotDeadlineMs?: number;
    maxTier1Attempts?: number;
    maxTier2Attempts?: number;
    selectionMode?: SelectionMode;
    cursorKey?: string;
    excludeProviderIds?: ReadonlySet<string>;
    nowMs?: () => number;
    rng?: () => number;
  } = {}
): Promise<KeylessFirstExecutionResult<T>> {
  const clock = options.nowMs ?? Date.now;
  const startMs = clock();
  const slotDeadlineMs = options.slotDeadlineMs ?? 4_500;
  const deadlineAt = startMs + slotDeadlineMs;
  const maxTier1Attempts = options.maxTier1Attempts ?? 2;
  const maxTier2Attempts = options.maxTier2Attempts ?? 1;
  const excluded = options.excludeProviderIds;

  const orderedTier1 = resolveSelectionChain(
    tier1Chain,
    options.selectionMode ?? 'priority',
    options.cursorKey ?? `tier1:${ctxBase.category}`,
    options.rng
  ).filter((id) => !excluded?.has(id));

  const orderedTier2 = Array.from(
    new Set(tier2Chain.map((id) => id.trim().toLowerCase()).filter(Boolean))
  ).filter((id) => !excluded?.has(id));

  const attempts: ExecutionAttemptTrace[] = [];

  const isEligibleCandidate = (
    providerId: string,
    tier: 'keyless' | 'keyed',
    nowMs: number
  ): boolean => {
    const spec = getProviderSpec(providerId);
    if (tier === 'keyless' && spec && !spec.supportsKeyless) return false;
    const apiKey = tier === 'keyed' ? getProviderApiKey(providerId, options.providerConfig) : undefined;
    if (tier === 'keyed' && !apiKey) return false;
    if (isCooldownActive(providerId, tier, apiKey, nowMs)) return false;
    return true;
  };

  const runTier = async (
    candidates: readonly string[],
    tier: 'keyless' | 'keyed',
    maxAttempts: number
  ): Promise<KeylessFirstExecutionResult<T> | null> => {
    if (maxAttempts <= 0 || candidates.length === 0) return null;
    let tried = 0;

    for (let candidateIdx = 0; candidateIdx < candidates.length; candidateIdx++) {
      const providerId = candidates[candidateIdx];
      if (tried >= maxAttempts) break;
      const now = clock();
      const remaining = deadlineAt - now;
      if (tried > 0 && remaining < MIN_FAILOVER_REMAINING_MS - FAILOVER_ABORT_SLACK_MS) break;
      if (remaining <= 0 || ctxBase.signal?.aborted) break;

      const spec = getProviderSpec(providerId);
      if (tier === 'keyless' && spec && !spec.supportsKeyless) continue;

      const apiKey = tier === 'keyed' ? getProviderApiKey(providerId, options.providerConfig) : undefined;
      if (tier === 'keyed' && !apiKey) continue;

      if (isCooldownActive(providerId, tier, apiKey, now)) {
        continue;
      }

      // Reserve enough budget for a slow/hanging primary candidate to leave room for failover
      // (either a later candidate in this tier or an eligible cross-tier fallback).
      const hasLaterCandidate =
        tried + 1 < maxAttempts &&
        candidates
          .slice(candidateIdx + 1)
          .some((nextId) => isEligibleCandidate(nextId, tier, now));

      const hasCrossTierFallback =
        (strategy === 'keyless-first' &&
          tier === 'keyless' &&
          maxTier2Attempts > 0 &&
          orderedTier2.some((id) => isEligibleCandidate(id, 'keyed', now))) ||
        (strategy === 'keyed-first' &&
          tier === 'keyed' &&
          maxTier1Attempts > 0 &&
          orderedTier1.some((id) => isEligibleCandidate(id, 'keyless', now)));

      const hasEligibleFallback = hasLaterCandidate || hasCrossTierFallback;
      const attemptBudgetMs =
        hasEligibleFallback && remaining > 2 * MIN_FAILOVER_REMAINING_MS
          ? remaining - MIN_FAILOVER_REMAINING_MS
          : remaining;

      tried++;
      const attemptStart = clock();
      const timeoutSignal = AbortSignal.timeout(Math.max(100, attemptBudgetMs));
      const signal = ctxBase.signal
        ? AbortSignal.any([ctxBase.signal, timeoutSignal])
        : timeoutSignal;

      const attemptCtx: AdapterExecutionContext = {
        ...ctxBase,
        tier,
        ...(apiKey ? { apiKey } : {}),
        timeoutMs: Math.min(ctxBase.timeoutMs ?? slotDeadlineMs, attemptBudgetMs),
        signal,
      };

      try {
        const outcome = await invoke(providerId, attemptCtx);
        const durationMs = Math.max(0, clock() - attemptStart);
        attempts.push({
          providerId,
          tier,
          status: outcome.status,
          durationMs,
          ...(outcome.retryAfterMs !== undefined ? { retryAfterMs: outcome.retryAfterMs } : {}),
          ...(outcome.error ? { error: outcome.error } : {}),
        });

        if (outcome.status === 'ok') {
          recordSuccess(providerId, tier, apiKey);
          return {
            outcome,
            providerId,
            tier,
            usedKeyed: tier === 'keyed',
            attempts,
          };
        }

        if (
          outcome.status === 'cooldown' ||
          outcome.status === 'auth_required' ||
          outcome.status === 'error'
        ) {
          recordCooldown(
            providerId,
            tier,
            outcome.retryAfterMs ?? defaultCooldownMsForStatus(outcome.status),
            {
              apiKey,
              reason: outcome.error ?? outcome.status,
              nowMs: clock(),
            }
          );
        }
      } catch (err) {
        const endNow = clock();
        const durationMs = Math.max(0, endNow - attemptStart);
        const timedOut = isTimeoutError(err, deadlineAt, endNow);
        const message = err instanceof Error ? err.message : String(err);

        attempts.push({
          providerId,
          tier,
          status: 'error',
          durationMs,
          error: message,
        });

        recordCooldown(providerId, tier, UPSTREAM_5XX_MS, {
          apiKey,
          reason: message,
          nowMs: endNow,
        });

        // Never chain after a full timeout or parent abort
        if (timedOut || ctxBase.signal?.aborted) {
          break;
        }
      }
    }

    return null;
  };

  if (strategy === 'keyless-only') {
    const r1 = await runTier(orderedTier1, 'keyless', maxTier1Attempts);
    if (r1) return r1;
  } else if (strategy === 'keyed-only') {
    const r2 = await runTier(orderedTier2, 'keyed', maxTier2Attempts);
    if (r2) return r2;
  } else if (strategy === 'keyed-first') {
    const r2 = await runTier(orderedTier2, 'keyed', maxTier2Attempts);
    if (r2) return r2;
    const r1 = await runTier(orderedTier1, 'keyless', maxTier1Attempts);
    if (r1) return r1;
  } else {
    // keyless-first (default)
    const r1 = await runTier(orderedTier1, 'keyless', maxTier1Attempts);
    if (r1) return r1;
    const r2 = await runTier(orderedTier2, 'keyed', maxTier2Attempts);
    if (r2) return r2;
  }

  return {
    outcome: null,
    providerId: null,
    tier: null,
    usedKeyed: attempts.some((a) => a.tier === 'keyed'),
    attempts,
  };
}

/**
 * Executes a configured AI pool slot (`categories[cat].aiPool`) against an adapter map.
 */
export async function executeAiPoolSlot<T>(
  poolConfig: AiPoolConfig,
  query: string,
  ctxBase: Omit<AdapterExecutionContext, 'tier' | 'apiKey'>,
  adapters: ReadonlyMap<
    string,
    { run(query: string, ctx: AdapterExecutionContext): Promise<ProviderOutcome<T>> }
  >,
  options: {
    providerConfig?: Readonly<UserProviderConfig>;
    excludeProviderIds?: ReadonlySet<string>;
    cursorKey?: string;
    nowMs?: () => number;
    rng?: () => number;
  } = {}
): Promise<KeylessFirstExecutionResult<T>> {
  if (poolConfig.slots <= 0) {
    return {
      outcome: null,
      providerId: null,
      tier: null,
      usedKeyed: false,
      attempts: [],
    };
  }

  return executeWithKeylessFirst<T>(
    poolConfig.tier1Chain,
    poolConfig.tier2Chain,
    poolConfig.strategy,
    ctxBase,
    async (providerId, attemptCtx) => {
      const adapter = adapters.get(providerId);
      if (!adapter) {
        return {
          status: 'unsupported',
          data: [] as unknown as T,
          tier: attemptCtx.tier,
          error: `Adapter not registered: ${providerId}`,
        };
      }
      return adapter.run(query, attemptCtx);
    },
    {
      providerConfig: options.providerConfig,
      slotDeadlineMs: poolConfig.slotDeadlineMs,
      maxTier1Attempts: poolConfig.maxTier1Attempts,
      maxTier2Attempts: poolConfig.maxTier2Attempts,
      selectionMode: poolConfig.selectionMode,
      cursorKey: options.cursorKey ?? `pool:${ctxBase.category}`,
      excludeProviderIds: options.excludeProviderIds,
      nowMs: options.nowMs,
      rng: options.rng,
    }
  );
}
