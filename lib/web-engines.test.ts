import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import {
  WEB_ENGINES,
  WebEngineError,
  buildWebRequest,
  parseWebResponse,
  searchWebEngine,
} from './web-engines';
import { duckduckgoAdapter } from './providers/web/duckduckgo';
import { marginaliaAdapter } from './providers/web/marginalia';
import { executeWithKeylessFirst } from './search/runtime';
import { clearSearchCache, isCooldownActive } from './server-cache';

const prevWebTransport = process.env.PHAROL_WEB_TRANSPORT;
process.env.PHAROL_WEB_TRANSPORT = 'fetch';

after(() => {
  if (prevWebTransport === undefined) delete process.env.PHAROL_WEB_TRANSPORT;
  else process.env.PHAROL_WEB_TRANSPORT = prevWebTransport;
});

test('WEB_ENGINES exposes only DuckDuckGo and Marginalia after Google/Bing scraper removal', () => {
  assert.deepEqual(Object.keys(WEB_ENGINES).sort(), ['duckduckgo', 'marginalia']);
});

test('buildWebRequest builds a stateless DuckDuckGo POST form request with kl, df, and vqd', () => {
  const req = buildWebRequest(
    'duckduckgo',
    { query: 'open weights models', page: 2, region: 'pt-PT', timeRange: 'week' },
    'vqd-token-42'
  );
  assert.ok(req);
  assert.equal(req.url, 'https://html.duckduckgo.com/html/');
  assert.equal(req.init.method, 'POST');
  const bodyStr = String(req.init.body);
  assert.match(bodyStr, /q=open\+weights\+models/);
  assert.match(bodyStr, /kl=pt-pt/);
  assert.match(bodyStr, /df=w/);
  assert.match(bodyStr, /s=10/);
  assert.match(bodyStr, /vqd=vqd-token-42/);
  assert.equal(buildWebRequest('marginalia', { query: 'test', page: 1, region: 'global', timeRange: 'all' }), null);
});

test('parseWebResponse extracts DuckDuckGo organic results, skips ads, and throws cooldown on anomaly challenge', () => {
  const html = `
    <div id="links">
      <div class="result web-result result--ad">
        <h2><a class="result__a" href="https://duckduckgo.com/y.js?ad=1">Sponsored</a></h2>
      </div>
      <div class="result web-result">
        <h2 class="result__title">
          <a class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fdocs.rs%2Ftokio&rut=abc">Tokio Docs</a>
        </h2>
        <a class="result__snippet">Async runtime for Rust.</a>
      </div>
    </div>
    <input name="vqd" value="4-999123-abc" />
  `;

  const parsed = parseWebResponse('duckduckgo', html, 'https://html.duckduckgo.com/html/', 1);
  assert.equal(parsed.vqd, '4-999123-abc');
  assert.equal(parsed.results.length, 1);
  assert.equal(parsed.results[0].url, 'https://docs.rs/tokio');
  assert.equal(parsed.results[0].engine, 'duckduckgo');

  const anomalyHtml = `<div class="anomaly-modal">Please complete bot challenge</div>`;
  assert.throws(
    () => parseWebResponse('duckduckgo', anomalyHtml, 'https://html.duckduckgo.com/html/', 1),
    (err: unknown) => err instanceof WebEngineError && err.status === 'cooldown'
  );
});

test('searchWebEngine duckduckgo falls back from POST 202/303 to GET and cools down on challenge form', async () => {
  clearSearchCache();
  const seenRequests: Array<{ url: string; method?: string }> = [];
  const origFetch = globalThis.fetch;

  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    seenRequests.push({ url, method: init?.method });

    if ((init?.method || 'GET').toUpperCase() === 'POST') {
      return new Response('', { status: 202 });
    }
    return new Response(
      `<div id="links"><div class="result web-result"><h2><a class="result__a" href="https://example.org/get-fallback">Fallback Hit</a></h2><a class="result__snippet">Works after POST 202</a></div></div>`,
      { status: 200, headers: { 'Content-Type': 'text/html' } }
    );
  }) as unknown as typeof fetch;

  try {
    const results = await searchWebEngine('duckduckgo', {
      query: 'rust tokio',
      page: 1,
      region: 'global',
      timeRange: 'all',
    });
    assert.equal(results.length, 1);
    assert.equal(results[0].url, 'https://example.org/get-fallback');
    assert.equal(seenRequests[0].method, 'POST');
    assert.equal(seenRequests[1].method, 'GET');
    assert.match(seenRequests[1].url, /html\.duckduckgo\.com\/html\/\?q=rust(%20|\+)tokio/);
  } finally {
    globalThis.fetch = origFetch;
  }

  // Challenge form triggers WebEngineError cooldown and marks keyless cooldown ledger
  clearSearchCache();
  globalThis.fetch = (async () =>
    new Response(`<form id="challenge-form">Verify you are human</form>`, {
      status: 200,
      headers: { 'Content-Type': 'text/html' },
    })) as unknown as typeof fetch;

  try {
    await assert.rejects(
      () =>
        searchWebEngine('duckduckgo', {
          query: 'blocked query',
          page: 1,
          region: 'global',
          timeRange: 'all',
        }),
      (err: unknown) => err instanceof WebEngineError && err.status === 'cooldown'
    );
    await executeWithKeylessFirst(
      ['duckduckgo'],
      [],
      'keyless-only',
      { category: 'all', timeRange: 'all', region: 'global', page: 1 },
      (_id, ctx) => duckduckgoAdapter.run('blocked query', ctx)
    );
    assert.equal(isCooldownActive('duckduckgo', 'keyless'), true);
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('marginalia v2 adapter uses api2.marginalia-search.com with public vs keyed API-Key header', async () => {
  clearSearchCache();
  const seen: Array<{ url: string; apiKey: string | null }> = [];
  const origFetch = globalThis.fetch;

  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const apiKey = new Headers(init?.headers).get('API-Key');
    seen.push({ url, apiKey });
    return new Response(
      JSON.stringify({
        results: [
          {
            url: 'https://indieweb.example.net/post',
            title: 'Indie Web Post',
            description: 'Small web essay.',
          },
        ],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  }) as unknown as typeof fetch;

  try {
    const keylessRes = await searchWebEngine('marginalia', {
      query: 'small web',
      page: 1,
      region: 'global',
      timeRange: 'all',
    });
    assert.equal(keylessRes.length, 1);
    assert.match(seen[0].url, /^https:\/\/api2\.marginalia-search\.com\/search/);
    assert.equal(seen[0].apiKey, 'public');

    const keyedOutcome = await marginaliaAdapter.run('small web', {
      tier: 'keyed',
      apiKey: 'marg-secret-99',
      category: 'all',
      timeRange: 'all',
      region: 'global',
      page: 1,
    });
    assert.equal(keyedOutcome.status, 'ok');
    assert.equal(seen[1].apiKey, 'marg-secret-99');
  } finally {
    globalThis.fetch = origFetch;
  }
});
