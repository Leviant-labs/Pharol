import test from 'node:test';
import assert from 'node:assert/strict';
import type { SearchResult } from '../search-types';
import {
  clearSearchCache,
  computeCategoryKeyHash,
  isCooldownActive,
  recordCooldown,
  snapshotKeylessStatus,
  snapshotRedactedCooldowns,
} from '../server-cache';
import { DEFAULT_SEARCH_PROFILE } from './profile-schema';
import {
  acquirePacerSlot,
  executeAiPoolSlot,
  executeWithKeylessFirst,
  MIN_FAILOVER_REMAINING_MS,
  msUntilNextUtcMidnight,
  resolveSelectionChain,
} from './runtime';

function sampleHit(engine: string, tier: 'keyless' | 'keyed'): SearchResult {
  return {
    id: `${engine}-${tier}`,
    title: `Result from ${engine}`,
    url: `https://example.org/${engine}`,
    displayedUrl: 'example.org',
    snippet: 'Sample snippet',
    engine,
    category: 'all',
  };
}

test('executeAiPoolSlot enforces keyless-first key preservation, Tier 1 <= 2 failover -> Tier 2 <= 1', async () => {
  clearSearchCache();
  const called: Array<{ id: string; tier: string; key?: string }> = [];

  const adapters = new Map([
    [
      'keenable',
      {
        async run(_q: string, ctx: { tier: 'keyless' | 'keyed'; apiKey?: string }) {
          called.push({ id: 'keenable', tier: ctx.tier, key: ctx.apiKey });
          return { status: 'cooldown' as const, data: [], tier: ctx.tier, retryAfterMs: 60_000 };
        },
      },
    ],
    [
      'tavily',
      {
        async run(_q: string, ctx: { tier: 'keyless' | 'keyed'; apiKey?: string }) {
          called.push({ id: 'tavily', tier: ctx.tier, key: ctx.apiKey });
          return { status: 'ok' as const, data: [sampleHit('tavily', ctx.tier)], tier: ctx.tier };
        },
      },
    ],
  ]);

  const pool = DEFAULT_SEARCH_PROFILE.categories.all.aiPool!;
  const res1 = await executeAiPoolSlot(
    pool,
    'test query',
    { category: 'all', timeRange: 'all', region: 'global', page: 1 },
    adapters,
    { providerConfig: { keenableApiKey: 'user-keenable-secret', tavilyApiKey: 'user-tavily-secret' } }
  );

  // Even when keys are configured, Tier 1 runs first and succeeds on Tavily without spending user keys
  assert.equal(res1.providerId, 'tavily');
  assert.equal(res1.tier, 'keyless');
  assert.equal(res1.usedKeyed, false);
  assert.deepEqual(
    called.map((c) => `${c.id}:${c.tier}`),
    ['keenable:keyless', 'tavily:keyless']
  );

  // Now put tavily & you on keyless cooldown -> 0 Tier 1 peers remain -> overflow to Tier 2 Keenable key
  called.length = 0;
  recordCooldown('tavily', 'keyless', 60_000);
  recordCooldown('you', 'keyless', 60_000);

  const adapters2 = new Map([
    [
      'keenable',
      {
        async run(_q: string, ctx: { tier: 'keyless' | 'keyed'; apiKey?: string }) {
          called.push({ id: 'keenable', tier: ctx.tier, key: ctx.apiKey });
          return { status: 'ok' as const, data: [sampleHit('keenable', ctx.tier)], tier: ctx.tier };
        },
      },
    ],
  ]);

  const res2 = await executeAiPoolSlot(
    pool,
    'test query',
    { category: 'all', timeRange: 'all', region: 'global', page: 1 },
    adapters2,
    { providerConfig: { keenableApiKey: 'user-keenable-secret' } }
  );

  assert.equal(res2.providerId, 'keenable');
  assert.equal(res2.tier, 'keyed');
  assert.equal(res2.usedKeyed, true);
  assert.deepEqual(called, [{ id: 'keenable', tier: 'keyed', key: 'user-keenable-secret' }]);
});

test('split cooldown isolation, snapshotKeylessStatus vs snapshotRedactedCooldowns, and excludeProviderIds', async () => {
  clearSearchCache();
  recordCooldown('exa', 'keyless', 30_000, { reason: '429', remainingUsd: 0 });
  recordCooldown('exa', 'keyed', 30_000, { apiKey: 'secret-key-a', reason: '429' });

  assert.equal(isCooldownActive('exa', 'keyless'), true);
  assert.equal(isCooldownActive('exa', 'keyed', 'secret-key-a'), true);
  assert.equal(isCooldownActive('exa', 'keyed', 'secret-key-b'), false);

  const pub = snapshotKeylessStatus();
  assert.equal(pub.length, 1);
  assert.equal(pub[0].tier, 'keyless');

  const redacted = snapshotRedactedCooldowns();
  assert.equal(redacted.length, 2);
  assert.equal('apiKey' in (redacted[1] as unknown as Record<string, unknown>), false);

  const hashA = computeCategoryKeyHash('science', { openAlexApiKey: 'secret-1' });
  const hashB = computeCategoryKeyHash('science', { openAlexApiKey: 'secret-2' });
  assert.notEqual(hashA, hashB);

  // Timed-out attempt never chains into the next peer
  const calls: string[] = [];
  let fakeNow = 1_000;
  const adapters = new Map([
    [
      'keenable',
      {
        async run() {
          calls.push('keenable');
          fakeNow += 5_000;
          throw new DOMException('Timed out', 'TimeoutError');
        },
      },
    ],
    [
      'tavily',
      {
        async run(_q: string, ctx: { tier: 'keyless' | 'keyed' }) {
          calls.push('tavily');
          return { status: 'ok' as const, data: [], tier: ctx.tier };
        },
      },
    ],
  ]);

  const pool = DEFAULT_SEARCH_PROFILE.categories.all.aiPool!;
  const timedOut = await executeAiPoolSlot(
    pool,
    'timeout query',
    { category: 'all', timeRange: 'all', region: 'global', page: 1 },
    adapters,
    {
      excludeProviderIds: new Set(['you']),
      nowMs: () => fakeNow,
    }
  );

  assert.equal(timedOut.providerId, null);
  assert.deepEqual(calls, ['keenable']);
});

test('executeWithKeylessFirst reserves failover budget so a hanging primary aborts and fails over within slotDeadlineMs', async () => {
  clearSearchCache();
  const slotDeadlineMs = 2_500;
  const startedAt = Date.now();
  const expectedPrimaryBudgetMs = slotDeadlineMs - MIN_FAILOVER_REMAINING_MS;
  const invoked: Array<{ id: string; timeoutMs?: number; abortedAtMs?: number }> = [];

  const result = await executeWithKeylessFirst<SearchResult[]>(
    ['keenable', 'tavily'],
    [],
    'keyless-first',
    { category: 'all', timeRange: 'all', region: 'global', page: 1 },
    async (providerId, ctx) => {
      if (providerId === 'keenable') {
        return await new Promise((resolve) => {
          const keepAlive = setTimeout(() => {
            resolve({ status: 'error', data: [], tier: 'keyless', error: 'mock-ceiling' });
          }, slotDeadlineMs + 2_000);
          const onAbort = () => {
            clearTimeout(keepAlive);
            invoked.push({
              id: providerId,
              timeoutMs: ctx.timeoutMs,
              abortedAtMs: Date.now() - startedAt,
            });
            resolve({ status: 'error', data: [], tier: 'keyless', error: 'timeout' });
          };
          if (ctx.signal?.aborted) {
            onAbort();
            return;
          }
          ctx.signal?.addEventListener('abort', onAbort, { once: true });
        });
      }
      invoked.push({ id: providerId, timeoutMs: ctx.timeoutMs });
      return { status: 'ok' as const, data: [sampleHit(providerId, ctx.tier)], tier: ctx.tier };
    },
    { slotDeadlineMs, maxTier1Attempts: 2, maxTier2Attempts: 0 }
  );

  const elapsed = Date.now() - startedAt;
  assert.equal(result.outcome?.status, 'ok');
  assert.equal(result.providerId, 'tavily');
  assert.equal(result.tier, 'keyless');
  assert.deepEqual(
    result.attempts.map((a) => `${a.providerId}:${a.status}`),
    ['keenable:error', 'tavily:ok']
  );

  assert.equal(invoked[0]?.id, 'keenable');
  assert.equal(invoked[0]?.timeoutMs, expectedPrimaryBudgetMs);
  const abortedAtMs = invoked[0]?.abortedAtMs ?? 0;
  assert.ok(
    abortedAtMs >= expectedPrimaryBudgetMs - 50,
    `primary candidate aborted too early at ${abortedAtMs}ms`
  );
  assert.ok(
    abortedAtMs < slotDeadlineMs,
    `primary candidate should abort before slotDeadlineMs, got ${abortedAtMs}ms`
  );
  assert.equal(invoked[1]?.id, 'tavily');
  assert.ok(elapsed < slotDeadlineMs, `failover should finish within slotDeadlineMs (${elapsed}ms)`);
});

test('selection modes (round-robin, weighted-rotation), pacers, and msUntilNextUtcMidnight', async () => {
  clearSearchCache();
  assert.deepEqual(resolveSelectionChain(['keenable', 'tavily', 'you'], 'round-robin', 'k1'), [
    'keenable',
    'tavily',
    'you',
  ]);
  assert.deepEqual(resolveSelectionChain(['keenable', 'tavily', 'you'], 'round-robin', 'k1'), [
    'tavily',
    'you',
    'keenable',
  ]);

  // rng 0.8 selects tavily (0.3 tail) in [keenable 0.7 / tavily 0.3]
  const weighted = resolveSelectionChain(['keenable', 'tavily'], 'weighted-rotation', 'w1', () => 0.8);
  assert.deepEqual(weighted, ['tavily', 'keenable']);

  // Pacer fails fast when required spacing exceeds maxWaitMs / remainingBudgetMs
  let t = 10_000;
  const slot1 = await acquirePacerSlot('ddg', 5_000, { nowMs: () => t });
  assert.equal(slot1.allowed, true);
  assert.equal(slot1.waitedMs, 0);

  t = 10_100; // requires 1,400 ms wait
  const slot2Blocked = await acquirePacerSlot('ddg', 800, { nowMs: () => t });
  assert.equal(slot2Blocked.allowed, false);
  assert.equal(slot2Blocked.waitedMs, 1_400);

  const ms = msUntilNextUtcMidnight(Date.UTC(2026, 11, 3, 23, 59, 30));
  assert.equal(ms, 30_000);
});
