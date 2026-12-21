import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test, { type TestContext } from 'node:test';
import { NextRequest } from 'next/server';
import { POST as mcpPOST } from '../app/api/mcp/route';
import { GET as newsGET } from '../app/api/news/route';
import { GET as readerGET } from '../app/api/reader/route';
import { GET as searchGET } from '../app/api/search/route';
import { GET as streamGET } from '../app/api/search/stream/route';
import { readOperatorProviders, resolveProviderConfig } from './provider-config';
import { PROVIDER_COOKIE, sealProviders } from './provider-credentials';
import { exaAdapter } from './providers/ai/exa';
import { firecrawlAdapter } from './providers/ai/firecrawl';
import { jinaSearchAdapter } from './providers/ai/jina';
import { keenableAdapter } from './providers/ai/keenable';
import { parallelAdapter } from './providers/ai/parallel';
import { tavilyAdapter } from './providers/ai/tavily';
import { tinyfishAdapter } from './providers/ai/tinyfish';
import { youAdapter } from './providers/ai/you';
import { saveSearchProfile } from './search/profile';
import { DEFAULT_SEARCH_PROFILE } from './search/profile-schema';
import { AI_PAGE1_FETCH_COUNT, executeWithKeylessFirst } from './search/runtime';
import { clearSearchCache, isCooldownActive } from './server-cache';
import { runMetasearch } from './server-search';

const origin = 'https://pharol.example';
const articleUrl = 'https://example.org/report';
const readerPath = `/api/reader?url=${encodeURIComponent(articleUrl)}`;
const newsPath = '/api/news?q=fixture&region=global';
const operatorKeys = {
  EXA_API_KEY: 'operator-exa', FIRECRAWL_API_KEY: 'operator-firecrawl',
  TAVILY_API_KEY: 'operator-tavily', PARALLEL_API_KEY: 'operator-parallel',
  KEENABLE_API_KEY: 'operator-keenable', TINYFISH_API_KEY: 'operator-tinyfish',
  OPENALEX_API_KEY: 'operator-openalex',
};
const browserKeys = Object.fromEntries(Object.entries(readOperatorProviders(operatorKeys))
  .map(([field, value]) => [field, value.replace('operator-', 'browser-')]));

async function fixture(t: TestContext, env: Partial<Record<keyof typeof operatorKeys, string>> = operatorKeys) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pharol-pa-test-'));
  const prevDataDir = process.env.PHAROL_DATA_DIR;
  const prevConfigPath = process.env.PHAROL_CONFIG_PATH;
  process.env.PHAROL_DATA_DIR = tmpDir;
  process.env.PHAROL_CONFIG_PATH = path.join(tmpDir, 'config.json');
  t.after(() => {
    if (prevDataDir === undefined) delete process.env.PHAROL_DATA_DIR;
    else process.env.PHAROL_DATA_DIR = prevDataDir;
    if (prevConfigPath === undefined) delete process.env.PHAROL_CONFIG_PATH;
    else process.env.PHAROL_CONFIG_PATH = prevConfigPath;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });
  await saveSearchProfile(DEFAULT_SEARCH_PROFILE);

  const settings = { ...Object.fromEntries(Object.keys(operatorKeys).map((key) => [key, undefined])), ...env,
    PHAROL_CREDENTIAL_SECRET: randomBytes(32).toString('hex'), PHAROL_ORIGIN: origin, PHAROL_WEB_TRANSPORT: 'fetch' };
  for (const [key, value] of Object.entries(settings)) {
    const oldValue = process.env[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
    t.after(() => {
      if (oldValue === undefined) delete process.env[key];
      else process.env[key] = oldValue;
    });
  }
  clearSearchCache();
  t.after(clearSearchCache);
  const cookie = `${PROVIDER_COOKIE}=${sealProviders(browserKeys)}`;
  const calls = new Map<string, Headers>();
  t.mock.method(globalThis, 'fetch', async (input: string | URL, init?: RequestInit) => {
    const url = new URL(input);
    calls.set(`${url.host}${url.pathname}`, new Headers(init?.headers));
    if (url.host === 'api.openalex.org' && url.pathname === '/rate-limit') return Response.json({ daily: { remaining: 5 } });
    return new Response(null, { status: 503 });
  });
  const header = (target: string, name: string) => {
    assert.ok(calls.has(target), `Expected a request to ${target}`);
    return calls.get(target)?.get(name);
  };
  return { calls, cookie, header };
}

function mcpCall(name: string, args: Record<string, unknown>, headers: Record<string, string> = {}) {
  return mcpPOST(new NextRequest(`${origin}/api/mcp`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
  }));
}

test('provider configuration resolves user keys, then defaults, and omits unset keys', () => {
  const providerDefaults = readOperatorProviders({ FIRECRAWL_API_KEY: ' operator ', EXA_API_KEY: ' default-exa ', OPENALEX_API_KEY: ' ' });
  assert.deepEqual(resolveProviderConfig({ providerDefaults, userConfig: { firecrawlApiKey: ' user ', exaApiKey: ' ' } }), {
    exaApiKey: 'default-exa', firecrawlApiKey: 'user',
  });
  assert.deepEqual(resolveProviderConfig(), {});
});

test('search, streaming and the metasearch news category use the same key precedence', async (t) => {
  const { cookie, header, calls } = await fixture(t);
  const base = `${origin}/api/search`;
  const params = '?q=provider%20fixture&region=global&engines=exa,firecrawl,tavily,parallel,keenable,tinyfish';
  const selected = [
    ['mcp.exa.ai/mcp', 'x-api-key', 'exa'], ['api.firecrawl.dev/v2/search', 'authorization', 'firecrawl'],
    ['api.tavily.com/search', 'authorization', 'tavily'], ['search.parallel.ai/mcp', 'x-api-key', 'parallel'],
    ['api.keenable.ai/mcp', 'x-api-key', 'keenable'], ['agent.tinyfish.ai/mcp', 'x-api-key', 'tinyfish'],
  ];
  const response = await searchGET(new NextRequest(base + params, { headers: { cookie } }));
  assert.equal(response.status, 200);
  assert.doesNotMatch(await response.text(), /browser-|operator-/);
  for (const [target, name, provider] of selected) {
    assert.equal(header(target, name), `${name === 'authorization' ? 'Bearer ' : ''}browser-${provider}`);
  }
  calls.clear();
  const stream = await streamGET(new NextRequest(`${base}/stream${params}`));
  assert.match(await stream.text(), /event: done/);
  for (const [target, name, provider] of selected) {
    assert.equal(header(target, name), `${name === 'authorization' ? 'Bearer ' : ''}operator-${provider}`);
  }
  calls.clear();
  clearSearchCache();
  await searchGET(new NextRequest(`${base}${params}&category=news`, { headers: { cookie } }));
  assert.equal(header('agent.tinyfish.ai/mcp', 'x-api-key'), 'browser-tinyfish');
});

test('news and reader share HTTP/MCP credential handling and keep browser keys same-origin', async (t) => {
  const { cookie, header, calls } = await fixture(t);
  const news = await newsGET(new NextRequest(origin + newsPath));
  assert.match(news.headers.get('cache-control') ?? '', /no-store/);
  assert.equal(header('agent.tinyfish.ai/mcp', 'x-api-key'), 'operator-tinyfish');
  calls.clear();
  const reader = await readerGET(new NextRequest(origin + readerPath));
  assert.match(reader.headers.get('cache-control') ?? '', /no-store/);
  assert.equal(header('api.firecrawl.dev/v2/scrape', 'authorization'), 'Bearer operator-firecrawl');
  assert.equal(header('api.keenable.ai/mcp', 'x-api-key'), 'operator-keenable');
  assert.equal(header('example.org/report', 'authorization'), null);
  calls.clear();
  const mcpReader = await mcpCall('pharol_read', { url: articleUrl, format: 'json' }, { origin, cookie, 'x-pharol-firecrawl-key': 'explicit-firecrawl' });
  assert.equal(mcpReader.status, 200);
  assert.doesNotMatch(await mcpReader.text(), /explicit-firecrawl|browser-keenable/);
  assert.equal(header('api.firecrawl.dev/v2/scrape', 'authorization'), 'Bearer explicit-firecrawl');
  assert.equal(header('api.keenable.ai/mcp', 'x-api-key'), 'browser-keenable');
  calls.clear();
  await mcpCall('pharol_search', { query: 'fixture', category: 'news' }, { origin, cookie });
  assert.equal(header('agent.tinyfish.ai/mcp', 'x-api-key'), 'browser-tinyfish');
  calls.clear();
  clearSearchCache();
  await mcpCall('pharol_search', { query: 'fixture', category: 'news' }, { origin: 'https://other.example', cookie });
  assert.equal(header('agent.tinyfish.ai/mcp', 'x-api-key'), 'operator-tinyfish');
  const badUrl = await readerGET(new NextRequest(origin + '/api/reader'));
  assert.equal(badUrl.status, 400);
  assert.deepEqual(await badUrl.json(), { error: 'Missing target URL' });
});

test('unconfigured providers keep keyless behavior and hosted OpenAlex receives explicit defaults', async (t) => {
  const { header } = await fixture(t, { OPENALEX_API_KEY: 'operator-openalex' });
  await newsGET(new NextRequest(origin + newsPath));
  assert.equal(header('agent.tinyfish.ai/mcp', 'x-tinyfish-access-mode'), 'keyless');
  await readerGET(new NextRequest(origin + readerPath));
  assert.equal(header('r.jina.ai/https://example.org/report', 'authorization'), null);
  assert.equal(header('api.firecrawl.dev/v2/scrape', 'authorization'), null);
  assert.equal((await mcpCall('pharol_paper', { action: 'status' })).status, 200);
  assert.equal(header('api.openalex.org/rate-limit', 'authorization'), 'Bearer operator-openalex');
});

test('embedded callers with different operator defaults do not share search results under keyed mode', async (t) => {
  await fixture(t, {});
  let count = 0;
  t.mock.method(globalThis, 'fetch', async (input: string | URL) => {
    if (new URL(input).host !== 'api.tavily.com') return new Response(null, { status: 503 });
    return Response.json({ results: [{ title: 'Cache scope fixture', url: `https://example.org/result-${++count}` }] });
  });
  const options = {
    rawQuery: 'cache scope fixture',
    category: 'all' as const,
    enginesParam: 'tavily',
    policyOverrides: { strategy: 'keyed-only' as const },
  };
  const search = (tavilyApiKey: string) => runMetasearch({ ...options, providerDefaults: { tavilyApiKey } });
  assert.equal((await search('first')).results[0]?.url, 'https://example.org/result-1');
  assert.equal((await search('second')).results[0]?.url, 'https://example.org/result-2');
  assert.equal((await search('first')).cacheHit, true);
  assert.equal(count, 2);
});

test('AI_PAGE1_FETCH_COUNT is 12 and modular AI adapters enforce tier, Mcp-Session-Id retry, and isError handling', async (t) => {
  assert.equal(AI_PAGE1_FETCH_COUNT, 12);
  clearSearchCache();
  t.after(clearSearchCache);

  const origFetch = globalThis.fetch;
  let parallelCalls = 0;

  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const u = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const headers = new Headers(init?.headers);
    const body = typeof init?.body === 'string' ? init.body : '';

    if (u.startsWith('https://api.keenable.ai/mcp')) {
      return new Response(
        JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          result: {
            content: [
              {
                type: 'text',
                text: JSON.stringify({
                  results: [{ title: 'Keenable Hit', url: 'https://keenable.example/1', snippet: 'Clean result' }],
                }),
              },
            ],
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (u.startsWith('https://api.tavily.com/search')) {
      return new Response(
        JSON.stringify({
          results: [{ title: 'Tavily Hit', url: 'https://tavily.example/1', content: 'Snippet' }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (u.startsWith('https://search.parallel.ai/mcp')) {
      if (body.includes('"method":"initialize"')) {
        parallelCalls++;
        return new Response(JSON.stringify({ jsonrpc: '2.0', id: 1, result: {} }), {
          status: 200,
          headers: { 'Content-Type': 'application/json', 'Mcp-Session-Id': `sess-${parallelCalls}` },
        });
      }
      if (headers.get('Mcp-Session-Id') === 'sess-1') {
        return new Response('Session expired', { status: 404 });
      }
      return new Response(
        JSON.stringify({
          jsonrpc: '2.0',
          id: 2,
          result: {
            content: [
              {
                type: 'text',
                text: JSON.stringify({
                  results: [{ title: 'Parallel Hit', url: 'https://parallel.example/1', excerpts: ['Recovered after 404 reinit'] }],
                }),
              },
            ],
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (u.startsWith('https://mcp.exa.ai/mcp')) {
      return new Response(
        JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          result: { content: [{ type: 'text', text: 'Title: Exa Hit\nURL: https://exa.example/1\nText: Pinned Exa' }] },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (u.startsWith('https://agent.tinyfish.ai/mcp')) {
      return new Response(
        JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          result: {
            content: [
              {
                type: 'text',
                text: JSON.stringify({
                  results: [{ title: 'TinyFish Hit', url: 'https://tinyfish.example/1', snippet: 'Live result' }],
                }),
              },
            ],
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (u.startsWith('https://api.you.com/mcp')) {
      return new Response(
        JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          result: { isError: true, content: [{ type: 'text', text: 'Quota limit reached' }] },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (u.startsWith('https://api.firecrawl.dev/v2/search')) {
      return new Response(
        JSON.stringify({
          data: { web: [{ title: 'Firecrawl Hit', url: 'https://firecrawl.example/1', description: 'Clean fc hit' }] },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (u.startsWith('https://s.jina.ai/')) {
      return new Response(
        JSON.stringify({
          data: [
            {
              url: 'https://jina.example/1',
              title: 'Jina Search Hit',
              description: 'Jina hit summary.',
            },
          ],
        }),
        {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }
      );
    }

    return new Response('Not found', { status: 404 });
  }) as unknown as typeof fetch;

  const baseCtx = {
    tier: 'keyless' as const,
    category: 'all' as const,
    timeRange: 'all' as const,
    region: 'global' as const,
    page: 1,
  };

  try {
    const [k, tRes, p, e, tf, y, fc, jKeyless, jKeyed] = await Promise.all([
      keenableAdapter.run('test query', baseCtx),
      tavilyAdapter.run('test query', baseCtx),
      parallelAdapter.run('test query', baseCtx),
      exaAdapter.run('test query', baseCtx),
      tinyfishAdapter.run('test query', baseCtx),
      youAdapter.run('test query', baseCtx),
      firecrawlAdapter.run('test query', baseCtx),
      jinaSearchAdapter.run('test query', baseCtx),
      jinaSearchAdapter.run('test query', { ...baseCtx, tier: 'keyed', apiKey: 'jina-secret' }),
    ]);

    assert.equal(k.status, 'ok');
    assert.equal(tRes.status, 'ok');
    assert.equal(p.status, 'ok');
    assert.equal(parallelCalls, 2, 'Parallel adapter should re-initialize once after stale 404 session');
    assert.equal(e.status, 'ok');
    assert.equal(tf.status, 'ok');
    assert.equal(y.status, 'cooldown', 'You adapter should enter cooldown when MCP result has isError: true');
    assert.ok((y.retryAfterMs ?? 0) > 0);
    await executeWithKeylessFirst(
      ['you'],
      [],
      'keyless-only',
      { category: 'all', timeRange: 'all', region: 'global', page: 1 },
      (_id, ctx) => youAdapter.run('test query', ctx)
    );
    assert.equal(isCooldownActive('you', 'keyless'), true);
    assert.equal(fc.status, 'ok');
    assert.equal(jKeyless.status, 'auth_required', 'Jina search requires keyed tier');
    assert.equal(jKeyed.status, 'ok');
  } finally {
    globalThis.fetch = origFetch;
  }
});
