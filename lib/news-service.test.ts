import { after, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { searchNews } from './news-service';
import { getRegionalWireFeeds } from './providers/news/regional-wires';
import { clearSearchCache } from './server-cache';
import { saveSearchProfile } from './search/profile';
import { DEFAULT_SEARCH_PROFILE } from './search/profile-schema';
import { GNewsUrlCache } from './search/storage';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pharol-news-test-'));
const prevDataDir = process.env.PHAROL_DATA_DIR;
const prevConfigPath = process.env.PHAROL_CONFIG_PATH;
process.env.PHAROL_DATA_DIR = tmpDir;
process.env.PHAROL_CONFIG_PATH = path.join(tmpDir, 'config.json');

after(() => {
  if (prevDataDir === undefined) delete process.env.PHAROL_DATA_DIR;
  else process.env.PHAROL_DATA_DIR = prevDataDir;
  if (prevConfigPath === undefined) delete process.env.PHAROL_CONFIG_PATH;
  else process.env.PHAROL_CONFIG_PATH = prevConfigPath;
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

beforeEach(async () => {
  clearSearchCache();
  await saveSearchProfile(DEFAULT_SEARCH_PROFILE);
});

describe('news-service (Phase 3 keyless-first, logical domains & custom feed caps)', () => {
  it('fires 0 AI calls on passive browsing and uses TinyFish AI slot when ?q= is provided', async () => {
    const requestedUrls: string[] = [];
    const origFetch = globalThis.fetch;

    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const u = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      requestedUrls.push(u);

      if (u.startsWith('https://agent.tinyfish.ai/mcp')) {
        const body = typeof init?.body === 'string' ? init.body : '';
        if (body.includes('semiconductor export rules')) {
          return new Response(
            JSON.stringify({
              jsonrpc: '2.0',
              id: 1,
              result: {
                content: [
                  {
                    type: 'text',
                    text: JSON.stringify({
                      results: [
                        {
                          title: 'Semiconductor Export Controls Update',
                          url: 'https://www.reuters.com/technology/semiconductor-export-controls-2026/',
                          snippet: 'New semiconductor export controls announced this week.',
                          date: '2026-04-12',
                        },
                      ],
                    }),
                  },
                ],
              },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
      }

      if (u.includes('feeds.bbci.co.uk') || u.includes('rss')) {
        return new Response(
          `<rss version="2.0"><channel><item>
            <title>Global Trade &amp; Semiconductor Export Rules Update</title>
            <link>https://www.bbc.com/news/business-123</link>
            <description>Brief summary of export rules.</description>
            <pubDate>${new Date().toUTCString()}</pubDate>
          </item></channel></rss>`,
          { status: 200, headers: { 'Content-Type': 'application/rss+xml' } }
        );
      }

      return new Response('<rss version="2.0"><channel></channel></rss>', { status: 200 });
    }) as unknown as typeof fetch;

    try {
      // Passive browsing (`query` empty)
      const passive = await searchNews({ topic: 'TOP', region: 'en-US' });
      assert.ok(passive.items.length >= 1);
      assert.ok(
        !requestedUrls.some(
          (u) =>
            u.includes('tinyfish.ai') ||
            u.includes('mcp.exa.ai') ||
            u.includes('keenable.ai') ||
            u.includes('tavily.com') ||
            u.includes('firecrawl.dev')
        ),
        'Passive browsing must fire 0 AI calls'
      );

      // Explicit ?q= query
      requestedUrls.length = 0;
      const queried = await searchNews({
        query: 'semiconductor export rules',
        topic: 'TOP',
        region: 'en-US',
      });
      assert.ok(
        requestedUrls.some((u) => u.includes('agent.tinyfish.ai/mcp')),
        'Explicit ?q= should invoke TinyFish primary AI news slot'
      );
      assert.ok(queried.items.some((it) => it.engine === 'tinyfish'));
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('uses Google News <source url> logical domain for sports and paywall filtering', async () => {
    const origFetch = globalThis.fetch;

    const gnewsXml = `<rss version="2.0"><channel>
      <item>
        <title>Championship transfer saga escalates in final matchweek</title>
        <link>https://news.google.com/rss/articles/CBMiK2h0dHBzOi8vd3d3LmVzcG4uY29tL3Nwb3J0cy1hcnRpY2xl0gEA?oc=5</link>
        <source url="https://www.espn.com">ESPN</source>
        <pubDate>${new Date().toUTCString()}</pubDate>
      </item>
      <item>
        <title>Central bank liquidity outlook amid tariff shifts</title>
        <link>https://news.google.com/rss/articles/CBMiK2h0dHBzOi8vd3d3LmZ0LmNvbS9jb250ZW50L2FiY9IBAA?oc=5</link>
        <source url="https://www.ft.com">Financial Times</source>
        <pubDate>${new Date().toUTCString()}</pubDate>
      </item>
      <item>
        <title>Grid battery storage deployment reaches record quarter</title>
        <link>https://news.google.com/rss/articles/CBMiK2h0dHBzOi8vd3d3LnJldXRlcnMuY29tL2VuZXJneS9ncmlk0gEA?oc=5</link>
        <source url="https://www.reuters.com">Reuters</source>
        <pubDate>${new Date().toUTCString()}</pubDate>
      </item>
      <item>
        <title>European parliamentary panel reviews AI compute standards</title>
        <link>https://news.google.com/rss/articles/CBMiK2h0dHBzOi8vd3d3LmJiYy5jb20vbmV3cy90ZWNo0gEA?oc=5</link>
        <source url="https://www.bbc.com">BBC</source>
        <pubDate>${new Date().toUTCString()}</pubDate>
      </item>
      <item>
        <title>Maritime shipping insurers update Red Sea routing premiums</title>
        <link>https://news.google.com/rss/articles/CBMiK2h0dHBzOi8vd3d3LmFwbmV3cy5jb20vYXJ0aWNsZS8x0gEA?oc=5</link>
        <source url="https://apnews.com">AP News</source>
        <pubDate>${new Date().toUTCString()}</pubDate>
      </item>
      <item>
        <title>Municipal transit agencies expand night rail electrification</title>
        <link>https://news.google.com/rss/articles/CBMiK2h0dHBzOi8vd3d3Lm5wci5vcmcvdHJhbnNpdC8y0gEA?oc=5</link>
        <source url="https://www.npr.org">NPR</source>
        <pubDate>${new Date().toUTCString()}</pubDate>
      </item>
      <item>
        <title>Antarctic ice shelf telemetry array resumes winter sampling</title>
        <link>https://news.google.com/rss/articles/CBMiK2h0dHBzOi8vd3d3LnRoZWd1YXJkaWFuLmNvbS9zY2llbmNlLzPSAQ?oc=5</link>
        <source url="https://www.theguardian.com">The Guardian</source>
        <pubDate>${new Date().toUTCString()}</pubDate>
      </item>
      <item>
        <title>Industrial heat pump adoption rises across Nordic districts</title>
        <link>https://news.google.com/rss/articles/CBMiK2h0dHBzOi8vd3d3LmR3LmNvbS9lbi9oZWF0LXB1bXBz0gEA?oc=5</link>
        <source url="https://www.dw.com">DW</source>
        <pubDate>${new Date().toUTCString()}</pubDate>
      </item>
    </channel></rss>`;

    globalThis.fetch = (async (input: string | URL | Request) => {
      const u = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (u.startsWith('https://news.google.com/rss')) {
        return new Response(gnewsXml, { status: 200, headers: { 'Content-Type': 'application/rss+xml' } });
      }
      return new Response('', { status: 404 });
    }) as unknown as typeof fetch;

    try {
      const freeRes = await searchNews({
        topic: 'TOP',
        access: 'free',
        region: 'en-US',
        policyOverrides: {
          engines: ['google-news'],
        },
      });
      const titles = freeRes.items.map((it) => it.title);
      assert.ok(titles.some((t) => t.includes('Grid battery storage')));
      assert.ok(!titles.some((t) => t.includes('Championship transfer saga')), 'Sports wire espn.com should be filtered out');
      assert.ok(!titles.some((t) => t.includes('Central bank liquidity')), 'Paywalled ft.com should be filtered under access=free');

      const allRes = await searchNews({
        topic: 'TOP',
        access: 'all',
        region: 'en-US',
        policyOverrides: { engines: ['google-news'] },
      });
      assert.ok(allRes.items.some((it) => it.title.includes('Central bank liquidity')));
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('respects ?region= vs profile.news.region precedence and custom feed redirect/byte caps', async () => {
    await assert.rejects(() =>
      saveSearchProfile({
        ...DEFAULT_SEARCH_PROFILE,
        news: {
          ...DEFAULT_SEARCH_PROFILE.news,
          customFeeds: [
            { name: 'SSRF Blocked', url: 'http://127.0.0.1/private.xml', enabled: true },
          ],
        },
      })
    );

    await saveSearchProfile({
      ...DEFAULT_SEARCH_PROFILE,
      news: {
        ...DEFAULT_SEARCH_PROFILE.news,
        region: 'pt-PT',
        customFeeds: [
          { name: 'Oversized Feed', url: 'https://feeds.example.com/big.xml', enabled: true },
        ],
      },
    });

    const seenFetchInits: Array<{ url: string; redirect?: RequestRedirect }> = [];
    const origFetch = globalThis.fetch;

    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const u = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      seenFetchInits.push({ url: u, redirect: init?.redirect });

      if (u === 'https://feeds.example.com/big.xml') {
        // Create a >2MB streaming response that stops reading at 2MB cap without matching
        const chunk = new Uint8Array(600 * 1024).fill(65); // 'A'
        const stream = new ReadableStream<Uint8Array>({
          start(controller) {
            for (let i = 0; i < 5; i++) controller.enqueue(chunk); // 3MB total
            controller.close();
          },
        });
        return new Response(stream, { status: 200 });
      }
      return new Response('<rss version="2.0"><channel></channel></rss>', { status: 200 });
    }) as unknown as typeof fetch;

    try {
      // `?region=auto` yields to profile.news.region (`pt-PT`)
      const autoResp = await searchNews({
        topic: 'TOP',
        region: 'auto',
        acceptLanguage: 'de-DE,de;q=0.9',
        policyOverrides: { engines: ['google-news'] },
      });
      assert.equal(autoResp.region, 'pt-PT');

      // Explicit non-'auto' `?region=en-GB` overrides `profile.news.region`
      const explicitResp = await searchNews({
        topic: 'TOP',
        region: 'en-GB',
        policyOverrides: { engines: ['google-news'] },
      });
      assert.equal(explicitResp.region, 'en-GB');

      // Custom feed enforces `redirect: 'error'` and never hits loopback IP
      const customReq = seenFetchInits.find((r) => r.url === 'https://feeds.example.com/big.xml');
      assert.ok(customReq);
      assert.equal(customReq.redirect, 'error');
      assert.ok(!seenFetchInits.some((r) => r.url.includes('127.0.0.1')));
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('default profile uses lazy-only GNews decode (0 Fbv4je RPCs), preserves sourceDomain, and applies GNewsUrlCache hits', async () => {
    assert.equal(DEFAULT_SEARCH_PROFILE.news.googleNewsDecode, 'lazy-only');

    const cache = new GNewsUrlCache();
    await cache.setMany({ CBMiLazyCached: 'https://cached.example.org/lazy-story' }, Date.now());

    const gnewsXml = `<rss version="2.0"><channel>
      <item>
        <title>Grid battery storage deployment reaches record quarter</title>
        <link>https://news.google.com/rss/articles/CBMiLazyFresh?oc=5</link>
        <source url="https://www.reuters.com">Reuters</source>
        <pubDate>${new Date().toUTCString()}</pubDate>
      </item>
      <item>
        <title>European parliamentary panel reviews AI compute standards</title>
        <link>https://news.google.com/rss/articles/CBMiLazyCached?oc=5</link>
        <source url="https://www.bbc.com">BBC</source>
        <pubDate>${new Date().toUTCString()}</pubDate>
      </item>
    </channel></rss>`;

    const origFetch = globalThis.fetch;
    let decodePageCalls = 0;
    let rpcCalls = 0;

    globalThis.fetch = (async (input: string | URL | Request) => {
      const u = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (u.startsWith('https://news.google.com/rss')) {
        return new Response(gnewsXml, { status: 200, headers: { 'Content-Type': 'application/rss+xml' } });
      }
      if (u.startsWith('https://news.google.com/articles/')) {
        decodePageCalls++;
        return new Response('', { status: 500 });
      }
      if (u.includes('/_/DotsSplashUi/data/batchexecute')) {
        rpcCalls++;
        return new Response('', { status: 500 });
      }
      return new Response('<rss version="2.0"><channel></channel></rss>', { status: 200 });
    }) as unknown as typeof fetch;

    try {
      const res = await searchNews({
        topic: 'TOP',
        region: 'en-US',
        policyOverrides: { engines: ['google-news'] },
      });

      assert.equal(decodePageCalls, 0);
      assert.equal(rpcCalls, 0);

      const fresh = res.items.find((it) => it.title.includes('Grid battery storage'));
      const cached = res.items.find((it) => it.title.includes('European parliamentary panel'));
      assert.ok(fresh);
      assert.ok(cached);
      assert.equal(fresh.url, 'https://news.google.com/rss/articles/CBMiLazyFresh?oc=5');
      assert.equal(fresh.sourceDomain, 'reuters.com');
      assert.equal(cached.url, 'https://cached.example.org/lazy-story');
      assert.equal(cached.sourceDomain, 'bbc.com');
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('coalesces 5 concurrent identical searchNews calls into 1 upstream batch, caches non-empty results, and isolates cache keys by tinyfishApiKey', async () => {
    const wireFeedCount = getRegionalWireFeeds('en-US', 'TOP').length;
    const expectedBatchSize = 1 + wireFeedCount;
    const gnewsXml = `<rss version="2.0"><channel>
      <item>
        <title>Grid battery storage deployment reaches record quarter</title>
        <link>https://news.google.com/rss/articles/CBMiSFresh?oc=5</link>
        <source url="https://www.reuters.com">Reuters</source>
        <pubDate>${new Date().toUTCString()}</pubDate>
      </item>
      <item>
        <title>European parliamentary panel reviews AI compute standards</title>
        <link>https://news.google.com/rss/articles/CBMiSCached?oc=5</link>
        <source url="https://www.bbc.com">BBC</source>
        <pubDate>${new Date().toUTCString()}</pubDate>
      </item>
    </channel></rss>`;

    const origFetch = globalThis.fetch;
    const fetchedUrls: string[] = [];
    globalThis.fetch = (async (input: string | URL | Request) => {
      const u = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      fetchedUrls.push(u);
      if (u.startsWith('https://news.google.com/rss')) {
        return new Response(gnewsXml, { status: 200, headers: { 'Content-Type': 'application/rss+xml' } });
      }
      return new Response('<rss version="2.0"><channel></channel></rss>', { status: 200 });
    }) as unknown as typeof fetch;

    const baseOptions = {
      query: 'europe',
      topic: 'TOP',
      region: 'en-US' as const,
      policyOverrides: { engines: ['google-news'], noAi: true },
    };

    try {
      const batchA = await Promise.all(
        Array.from({ length: 5 }, () =>
          searchNews({ ...baseOptions, userConfig: { tinyfishApiKey: 'key-A' } })
        )
      );
      assert.equal(
        fetchedUrls.length,
        expectedBatchSize,
        '5 concurrent identical calls must coalesce into 1 upstream fetch batch'
      );
      assert.equal(
        fetchedUrls.filter((u) => u.startsWith('https://news.google.com/rss')).length,
        1
      );
      assert.ok(batchA.every((r) => r.items.length > 0));

      const cachedHit = await searchNews({
        ...baseOptions,
        userConfig: { tinyfishApiKey: 'key-A' },
      });
      assert.ok(cachedHit.items.length > 0);
      assert.equal(fetchedUrls.length, expectedBatchSize, 'subsequent call must hit newsCache');

      const batchB = await searchNews({
        ...baseOptions,
        userConfig: { tinyfishApiKey: 'key-B' },
      });
      assert.ok(batchB.items.length > 0);
      assert.equal(
        fetchedUrls.length,
        expectedBatchSize * 2,
        'different tinyfishApiKey callers must use isolated cache keys'
      );
      assert.equal(
        fetchedUrls.filter((u) => u.startsWith('https://news.google.com/rss')).length,
        2
      );

      await searchNews({ ...baseOptions, userConfig: { tinyfishApiKey: 'key-A' } });
      assert.equal(fetchedUrls.length, expectedBatchSize * 2);
    } finally {
      globalThis.fetch = origFetch;
    }
  });
});
