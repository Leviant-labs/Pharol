import { after, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openAlexGet, OpenAlexError } from './openalex';
import { clearSearchCache, isCooldownActive } from './server-cache';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pharol-openalex-test-'));
const prevDataDir = process.env.PHAROL_DATA_DIR;
process.env.PHAROL_DATA_DIR = tmpDir;

after(() => {
  if (prevDataDir === undefined) delete process.env.PHAROL_DATA_DIR;
  else process.env.PHAROL_DATA_DIR = prevDataDir;
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

beforeEach(() => {
  clearSearchCache();
});

describe('openalex (Phase 3 USD midnight cooldown & rate-limit contract)', () => {
  it('records keyless cooldown until UTC midnight on finite exhausted x-ratelimit-remaining-usd and overflows to keyed', async () => {
    const authHeadersSeen: Array<string | null> = [];
    const origFetch = globalThis.fetch;

    globalThis.fetch = (async (_input: string | URL | Request, init?: RequestInit) => {
      const headers = new Headers(init?.headers);
      const auth = headers.get('Authorization');
      authHeadersSeen.push(auth);

      if (!auth) {
        return new Response(
          JSON.stringify({ results: [{ id: 'W1', title: 'Keyless Budget Tail Hit' }] }),
          {
            status: 200,
            headers: {
              'Content-Type': 'application/json',
              'x-ratelimit-remaining-usd': '0.0002',
            },
          }
        );
      }

      return new Response(
        JSON.stringify({ results: [{ id: 'W2', title: 'Keyed Overflow Hit' }] }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }) as unknown as typeof fetch;

    try {
      // Non-numeric header must not falsely cool down
      const res1 = await openAlexGet(
        'works',
        { search: 'fusion' },
        'oa-key-123',
        3000,
        { strategy: 'keyless-first' }
      );
      assert.equal(res1.results[0].id, 'W1');
      assert.equal(authHeadersSeen[0], null);
      assert.equal(isCooldownActive('openalex', 'keyless'), true);

      // Next call sees keyless cooldown and automatically overflows to apiKey
      const res2 = await openAlexGet(
        'works',
        { search: 'superconductors' },
        'oa-key-123',
        3000,
        { strategy: 'keyless-first' }
      );
      assert.equal(res2.results[0].id, 'W2');
      assert.equal(authHeadersSeen[1], 'Bearer oa-key-123');
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('keeps rate-limit checks strictly keyed even under transient 429', async () => {
    const authHeadersSeen: Array<string | null> = [];
    const origFetch = globalThis.fetch;

    globalThis.fetch = (async (_input: string | URL | Request, init?: RequestInit) => {
      const headers = new Headers(init?.headers);
      authHeadersSeen.push(headers.get('Authorization'));
      return new Response(JSON.stringify({ error: 'too fast' }), {
        status: 429,
        headers: {
          'Content-Type': 'application/json',
          'Retry-After': '7',
        },
      });
    }) as unknown as typeof fetch;

    try {
      await assert.rejects(
        () => openAlexGet('rate-limit', {}, 'oa-rate-key', 3000, { strategy: 'keyless-first' }),
        (err: unknown) =>
          err instanceof OpenAlexError && err.status === 429 && err.retryAfter === 7
      );
      assert.deepEqual(authHeadersSeen, ['Bearer oa-rate-key']);
      assert.equal(isCooldownActive('openalex', 'keyless'), false);
    } finally {
      globalThis.fetch = origFetch;
    }
  });
});
