import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openAlexGet } from '../../openalex';
import { clearStorageStatCache, GNewsUrlCache } from '../../search/storage';
import { clearSearchCache, isCooldownActive } from '../../server-cache';
import { fetchJinaMarkdown } from '../ai/jina';
import { searchParallel } from '../ai/parallel';
import { searchTavily } from '../ai/tavily';
import { searchYou } from '../ai/you';
import { searchDuckDuckGo } from '../web/duckduckgo';
import { searchMarginalia } from '../web/marginalia';
import {
  buildFbv4jeFormBody,
  decodeGoogleNewsUrl,
  extractGoogleNewsToken,
  fetchGoogleNewsRss,
  MAX_HYBRID_GNEWS_DECODES,
  parseFbv4jeResponse,
  parseGoogleNewsRssItems,
} from './gnews-decoder';

function mockFetch(fn: (input: string | URL, init?: RequestInit) => Promise<Response>): void {
  globalThis.fetch = fn as unknown as typeof fetch;
}

function makeTempDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pharol-p2-test-'));
  const prevDataDir = process.env.PHAROL_DATA_DIR;
  process.env.PHAROL_DATA_DIR = dir;
  clearStorageStatCache();
  clearSearchCache();
  return {
    dir,
    cleanup() {
      clearStorageStatCache();
      clearSearchCache();
      if (prevDataDir === undefined) delete process.env.PHAROL_DATA_DIR;
      else process.env.PHAROL_DATA_DIR = prevDataDir;
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}

test('extractGoogleNewsToken, parseGoogleNewsRssItems, and Fbv4je encoding/decoding', () => {
  assert.equal(
    extractGoogleNewsToken('https://news.google.com/rss/articles/CBMiTestToken1?oc=5'),
    'CBMiTestToken1'
  );
  assert.equal(
    extractGoogleNewsToken('https://news.google.com/articles/CBMiTestToken2'),
    'CBMiTestToken2'
  );
  assert.equal(extractGoogleNewsToken('https://example.com/news'), null);

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0"><channel>
  <item>
    <title>Lisbon transit expansion approved - Público</title>
    <link>https://news.google.com/rss/articles/CBMiLisbon1?oc=5</link>
    <pubDate>Tue, 02 Dec 2026 10:00:00 GMT</pubDate>
    <source url="https://www.publico.pt">Público</source>
  </item>
</channel></rss>`;

  const parsed = parseGoogleNewsRssItems(xml);
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].publisherUrl, 'https://www.publico.pt');
  assert.equal(parsed[0].sourceDomain, 'publico.pt');

  const form = buildFbv4jeFormBody('CBMiLisbon1', 'SG-VAL', '1733133600');
  assert.match(decodeURIComponent(form), /Fbv4je/);
  assert.match(decodeURIComponent(form), /CBMiLisbon1/);

  const batchResp = `)]}'\n\n[["wrb.fr","Fbv4je","[\\"garturlres\\",\\"https://www.publico.pt/story-1\\"]",null,null,null,"generic"]]`;
  assert.equal(parseFbv4jeResponse(batchResp), 'https://www.publico.pt/story-1');
});

test('fetchGoogleNewsRss bounds hybrid Fbv4je decodes to 6 and flushes GNewsUrlCache once', async () => {
  const env = makeTempDir();
  const prevFetch = globalThis.fetch;

  const itemsXml = Array.from({ length: 8 }, (_, i) => `
    <item>
      <title>Headline ${i} - Wire</title>
      <link>https://news.google.com/rss/articles/TOK_${i}?oc=5</link>
      <source url="https://wire${i}.example.org">Wire ${i}</source>
    </item>
  `).join('\n');
  const rssXml = `<?xml version="1.0"?><rss version="2.0"><channel>${itemsXml}</channel></rss>`;

  let decodePageCalls = 0;
  let rpcCalls = 0;

  mockFetch(async (input: string | URL) => {
    const urlStr = String(input);
    if (urlStr.startsWith('https://news.google.com/rss')) {
      return new Response(rssXml, { status: 200, headers: { 'Content-Type': 'application/xml' } });
    }
    if (urlStr.startsWith('https://news.google.com/articles/TOK_')) {
      decodePageCalls++;
      return new Response(
        '<div data-n-a-sg="SG123" data-n-a-ts="1733133600">ok</div>',
        { status: 200 }
      );
    }
    if (urlStr.includes('/_/DotsSplashUi/data/batchexecute')) {
      const idx = rpcCalls++;
      const payload = `)]}'\n\n[["wrb.fr","Fbv4je","[\\"garturlres\\",\\"https://wire${idx}.example.org/decoded-${idx}\\"]"]]`;
      return new Response(payload, { status: 200 });
    }
    return new Response('not found', { status: 404 });
  });

  const prevTransport = process.env.PHAROL_WEB_TRANSPORT;
  process.env.PHAROL_WEB_TRANSPORT = 'fetch';

  try {
    const results = await fetchGoogleNewsRss({
      query: 'europe',
      region: 'en-US',
      decodeMode: 'hybrid',
      maxDecodes: 10, // should still clamp to MAX_HYBRID_GNEWS_DECODES = 6
    });

    assert.equal(results.length, 8);
    assert.equal(decodePageCalls, MAX_HYBRID_GNEWS_DECODES);
    assert.equal(rpcCalls, MAX_HYBRID_GNEWS_DECODES);

    const cache = new GNewsUrlCache();
    const cachedMap = await cache.getMany(['TOK_0', 'TOK_5', 'TOK_7']);
    assert.equal(cachedMap.size, 2);
    assert.equal(cachedMap.has('TOK_7'), false);
  } finally {
    globalThis.fetch = prevFetch;
    if (prevTransport === undefined) delete process.env.PHAROL_WEB_TRANSPORT;
    else process.env.PHAROL_WEB_TRANSPORT = prevTransport;
    env.cleanup();
  }
});

test('fetchGoogleNewsRss lazy-only performs 0 Fbv4je decodes, preserves sourceDomain, and applies GNewsUrlCache hits', async () => {
  const env = makeTempDir();
  const prevFetch = globalThis.fetch;
  const prevTransport = process.env.PHAROL_WEB_TRANSPORT;
  process.env.PHAROL_WEB_TRANSPORT = 'fetch';

  try {
    const cache = new GNewsUrlCache();
    await cache.setMany({ TOK_CACHED: 'https://cached.example.org/story-1' }, 1733133600);

    const rssXml = `<?xml version="1.0"?><rss version="2.0"><channel>
      <item>
        <title>Grid battery storage reaches record quarter - Wire Zero</title>
        <link>https://news.google.com/rss/articles/TOK_FRESH?oc=5</link>
        <source url="https://wire0.example.org">Wire Zero</source>
      </item>
      <item>
        <title>European panel reviews AI compute standards - Wire One</title>
        <link>https://news.google.com/rss/articles/TOK_CACHED?oc=5</link>
        <source url="https://wire1.example.org">Wire One</source>
      </item>
    </channel></rss>`;

    let decodePageCalls = 0;
    let rpcCalls = 0;
    mockFetch(async (input: string | URL) => {
      const urlStr = String(input);
      if (urlStr.startsWith('https://news.google.com/rss')) {
        return new Response(rssXml, { status: 200, headers: { 'Content-Type': 'application/xml' } });
      }
      if (urlStr.startsWith('https://news.google.com/articles/')) {
        decodePageCalls++;
        return new Response('', { status: 500 });
      }
      if (urlStr.includes('/_/DotsSplashUi/data/batchexecute')) {
        rpcCalls++;
        return new Response('', { status: 500 });
      }
      return new Response('not found', { status: 404 });
    });

    const results = await fetchGoogleNewsRss({
      query: 'europe',
      region: 'en-US',
      decodeMode: 'lazy-only',
      maxDecodes: 6,
    });

    assert.equal(results.length, 2);
    assert.equal(decodePageCalls, 0);
    assert.equal(rpcCalls, 0);

    assert.equal(results[0].url, 'https://news.google.com/rss/articles/TOK_FRESH?oc=5');
    assert.equal(results[0].sourceDomain, 'wire0.example.org');

    assert.equal(results[1].url, 'https://cached.example.org/story-1');
    assert.equal(results[1].sourceDomain, 'wire1.example.org');
    assert.equal(results[1].displayedUrl, 'cached.example.org › story-1');
  } finally {
    globalThis.fetch = prevFetch;
    if (prevTransport === undefined) delete process.env.PHAROL_WEB_TRANSPORT;
    else process.env.PHAROL_WEB_TRANSPORT = prevTransport;
    env.cleanup();
  }
});

test('fetchGoogleNewsRss decodeMode off returns items without reading GNewsUrlCache', async () => {
  const env = makeTempDir();
  const prevFetch = globalThis.fetch;
  const origGetMany = GNewsUrlCache.prototype.getMany;
  let getManyCalls = 0;
  GNewsUrlCache.prototype.getMany = async function (
    this: GNewsUrlCache,
    tokens: readonly string[]
  ) {
    getManyCalls++;
    return origGetMany.call(this, tokens);
  };

  try {
    const cache = new GNewsUrlCache();
    await cache.setMany({ TOK_OFF: 'https://cached.example.org/should-not-apply' }, 1733133600);

    const rssXml = `<?xml version="1.0"?><rss version="2.0"><channel>
      <item>
        <title>Maritime shipping insurers update routing premiums - Wire Off</title>
        <link>https://news.google.com/rss/articles/TOK_OFF?oc=5</link>
        <source url="https://wire.example.org">Wire Off</source>
      </item>
    </channel></rss>`;

    mockFetch(async (input: string | URL) => {
      if (String(input).startsWith('https://news.google.com/rss')) {
        return new Response(rssXml, { status: 200, headers: { 'Content-Type': 'application/xml' } });
      }
      return new Response('', { status: 404 });
    });

    const results = await fetchGoogleNewsRss({
      query: 'europe',
      region: 'en-US',
      decodeMode: 'off',
    });

    assert.equal(results.length, 1);
    assert.equal(getManyCalls, 0);
    assert.equal(results[0].url, 'https://news.google.com/rss/articles/TOK_OFF?oc=5');
    assert.equal(results[0].sourceDomain, 'wire.example.org');
  } finally {
    GNewsUrlCache.prototype.getMany = origGetMany;
    globalThis.fetch = prevFetch;
    env.cleanup();
  }
});

test('GNewsUrlCache memoizes sanitized entries and reflects setMany updates immediately', async () => {
  const env = makeTempDir();
  try {
    const cache = new GNewsUrlCache();
    await cache.setMany({ TOK_A: 'https://a.example.org/1' }, 1000);
    const first = await cache.getMany(['TOK_A']);
    assert.equal(first.get('TOK_A'), 'https://a.example.org/1');

    await cache.setMany({ TOK_B: 'https://b.example.org/2' }, 2000);
    const second = await cache.getMany(['TOK_A', 'TOK_B', 'TOK_MISSING']);
    assert.equal(second.get('TOK_A'), 'https://a.example.org/1');
    assert.equal(second.get('TOK_B'), 'https://b.example.org/2');
    assert.equal(second.has('TOK_MISSING'), false);
  } finally {
    env.cleanup();
  }
});

test('gnews-decoder trips 15m circuit breaker on consent.google.com, HTTP 429, and parse failure', async () => {
  const env = makeTempDir();
  const prevFetch = globalThis.fetch;
  const prevTransport = process.env.PHAROL_WEB_TRANSPORT;
  process.env.PHAROL_WEB_TRANSPORT = 'fetch';

  try {
    // 1. consent.google.com wall
    mockFetch(async () =>
      new Response('Before you continue to Google https://consent.google.com', { status: 200 }));
    assert.equal(await decodeGoogleNewsUrl('https://news.google.com/articles/TOK_CONSENT'), null);
    assert.equal(isCooldownActive('gnews-decoder', 'keyless'), true);

    // 2. HTTP 429
    clearSearchCache();
    mockFetch(async () => new Response('Too Many Requests', { status: 429 }));
    assert.equal(await decodeGoogleNewsUrl('https://news.google.com/articles/TOK_429'), null);
    assert.equal(isCooldownActive('gnews-decoder', 'keyless'), true);

    // 3. Parse failure
    clearSearchCache();
    mockFetch(async (input: string | URL) => {
      if (String(input).includes('/articles/')) {
        return new Response('<div data-n-a-sg="SG1" data-n-a-ts="100"></div>', { status: 200 });
      }
      return new Response(')]}\'\nnot valid rpc payload', { status: 200 });
    });
    assert.equal(await decodeGoogleNewsUrl('https://news.google.com/articles/TOK_PARSE'), null);
    assert.equal(isCooldownActive('gnews-decoder', 'keyless'), true);
  } finally {
    globalThis.fetch = prevFetch;
    if (prevTransport === undefined) delete process.env.PHAROL_WEB_TRANSPORT;
    else process.env.PHAROL_WEB_TRANSPORT = prevTransport;
    env.cleanup();
  }
});

test('Phase 2 adapters: DDG 202->GET fallback, Marginalia v2, Tavily, You.com, Parallel, Jina & OpenAlex', async () => {
  const env = makeTempDir();
  const prevFetch = globalThis.fetch;
  const prevTransport = process.env.PHAROL_WEB_TRANSPORT;
  process.env.PHAROL_WEB_TRANSPORT = 'fetch';

  const baseCtx = {
    tier: 'keyless' as const,
    category: 'all' as const,
    timeRange: 'all' as const,
    region: 'en-US' as const,
    page: 1,
  };

  try {
    // 1. DuckDuckGo POST 202 -> single GET fallback returning .anomaly-modal => cooldown
    const ddgMethods: string[] = [];
    mockFetch(async (_input: string | URL, init?: RequestInit) => {
      ddgMethods.push(init?.method || 'GET');
      if (init?.method === 'POST') return new Response('', { status: 202 });
      return new Response('<div class="anomaly-modal">Challenge</div>', { status: 200 });
    });
    const ddgRes = await searchDuckDuckGo('test query', baseCtx);
    assert.deepEqual(ddgMethods, ['POST', 'GET']);
    assert.equal(ddgRes.status, 'cooldown');

    // 2. Marginalia v2 public -> keyed ctx.apiKey (zero process.env reads)
    const sentApiKeys: string[] = [];
    mockFetch(async (_input: string | URL, init?: RequestInit) => {
      const h = new Headers(init?.headers);
      sentApiKeys.push(h.get('API-Key') || '');
      return new Response(
        JSON.stringify({ results: [{ url: 'https://m.example.org', title: 'Marginalia Hit', description: 'Desc' }] }),
        { status: 200 }
      );
    });
    await searchMarginalia('rust', baseCtx);
    await searchMarginalia('rust', { ...baseCtx, tier: 'keyed', apiKey: 'personal-marg-key' });
    assert.deepEqual(sentApiKeys, ['public', 'personal-marg-key']);

    // 3. Tavily HTTP 200 JSON code detection (monthly_cap_reached* vs unsupported_endpoint)
    mockFetch(async () =>
      new Response(JSON.stringify({ code: 'monthly_cap_reached_bonus_eligible' }), { status: 200 }));
    const tavCap = await searchTavily('ai news', baseCtx);
    assert.equal(tavCap.status, 'cooldown');

    mockFetch(async () =>
      new Response(JSON.stringify({ code: 'unsupported_endpoint' }), { status: 200 }));
    const tavUnsup = await searchTavily('ai news', baseCtx);
    assert.equal(tavUnsup.status, 'unsupported');

    // 4. You.com HTTP 200 MCP isError: true => cooldown
    mockFetch(async () =>
      new Response(
        JSON.stringify({ jsonrpc: '2.0', id: 1, result: { content: [{ type: 'text', text: 'Rate limited' }], isError: true } }),
        { status: 200 }
      ));
    const youRes = await searchYou('test', baseCtx);
    assert.equal(youRes.status, 'cooldown');

    // 5. Parallel single-flight Mcp-Session-Id + 404 1x re-init retry
    let initCalls = 0;
    let toolCalls = 0;
    mockFetch(async (_input: string | URL, init?: RequestInit) => {
      const parsedBody = JSON.parse(String(init?.body || '{}'));
      if (parsedBody.method === 'initialize') {
        initCalls++;
        return new Response(JSON.stringify({ jsonrpc: '2.0', id: 1, result: {} }), {
          status: 200,
          headers: { 'mcp-session-id': `sid-${initCalls}` },
        });
      }
      toolCalls++;
      if (toolCalls === 1) {
        return new Response('Session expired', { status: 404 });
      }
      return new Response(
        JSON.stringify({
          jsonrpc: '2.0',
          id: 2,
          result: {
            content: [{ type: 'text', text: JSON.stringify({ results: [{ url: 'https://p.example.org', title: 'Parallel Hit' }] }) }],
          },
        }),
        { status: 200 }
      );
    });
    const parRes = await searchParallel('tokio spawn', { ...baseCtx, timeoutMs: 8_000 });
    assert.equal(parRes.status, 'ok');
    assert.equal(initCalls, 2);
    assert.equal(toolCalls, 2);

    // 6. Jina x-ratelimit-remaining: 0 marks jina-reader cooling down in CooldownLedger
    mockFetch(async () =>
      new Response('ok', { status: 200, headers: { 'x-ratelimit-remaining': '0' } }));
    const jinaRes = await fetchJinaMarkdown('https://example.org/doc', { tier: 'keyless' });
    assert.equal(jinaRes.status, 'cooldown');
    assert.equal(isCooldownActive('jina-reader', 'keyless'), true);

    // 7. OpenAlex keyless-first remaining-USD < 0.001 fails over to Bearer key on next call; rate-limit stays keyed
    const oaAuthHeaders: Array<string | null> = [];
    mockFetch(async (_input: string | URL, init?: RequestInit) => {
      const h = new Headers(init?.headers);
      oaAuthHeaders.push(h.get('authorization'));
      return new Response(JSON.stringify({ results: [] }), {
        status: 200,
        headers: { 'x-ratelimit-remaining-usd': '0' },
      });
    });

    await openAlexGet('works', { search: 'crispr' }, 'oa-user-key', 3500, { strategy: 'keyless-first' });
    assert.equal(isCooldownActive('openalex', 'keyless'), true);
    await openAlexGet('works', { search: 'crispr2' }, 'oa-user-key', 3500, { strategy: 'keyless-first' });
    await openAlexGet('rate-limit', {}, 'oa-rate-key', 3500, { strategy: 'keyless-first' });
    assert.deepEqual(oaAuthHeaders, [null, 'Bearer oa-user-key', 'Bearer oa-rate-key']);
  } finally {
    globalThis.fetch = prevFetch;
    if (prevTransport === undefined) delete process.env.PHAROL_WEB_TRANSPORT;
    else process.env.PHAROL_WEB_TRANSPORT = prevTransport;
    env.cleanup();
  }
});
