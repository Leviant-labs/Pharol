import { after, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { readWebpage } from './reader-service';
import { clearSearchCache, isCooldownActive } from './server-cache';
import { saveSearchProfile } from './search/profile';
import { DEFAULT_SEARCH_PROFILE } from './search/profile-schema';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pharol-reader-test-'));
const prevDataDir = process.env.PHAROL_DATA_DIR;
const prevConfigPath = process.env.PHAROL_CONFIG_PATH;
const prevWebTransport = process.env.PHAROL_WEB_TRANSPORT;
process.env.PHAROL_DATA_DIR = tmpDir;
process.env.PHAROL_CONFIG_PATH = path.join(tmpDir, 'config.json');
process.env.PHAROL_WEB_TRANSPORT = 'fetch';

after(() => {
  if (prevDataDir === undefined) delete process.env.PHAROL_DATA_DIR;
  else process.env.PHAROL_DATA_DIR = prevDataDir;
  if (prevConfigPath === undefined) delete process.env.PHAROL_CONFIG_PATH;
  else process.env.PHAROL_CONFIG_PATH = prevConfigPath;
  if (prevWebTransport === undefined) delete process.env.PHAROL_WEB_TRANSPORT;
  else process.env.PHAROL_WEB_TRANSPORT = prevWebTransport;
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

beforeEach(async () => {
  clearSearchCache();
  await saveSearchProfile(DEFAULT_SEARCH_PROFILE);
});

describe('reader-service (Phase 3 keyless-first & classification)', () => {
  it('short-circuits subscription paywalls on 200 JSON-LD and 403 without external AI/Jina calls', async () => {
    const calledUrls: string[] = [];
    const origFetch = globalThis.fetch;

    // Case A: HTTP 200 with schema.org isAccessibleForFree=false and short teaser
    globalThis.fetch = (async (input: string | URL | Request) => {
      const u = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      calledUrls.push(u);
      return new Response(
        `<html><head><title>Subscriber Only Analysis</title>
        <script type="application/ld+json">{"@type":"NewsArticle","isAccessibleForFree":false}</script>
        <meta name="description" content="Short subscriber preview."></head>
        <body><article><p>Subscribe to continue reading this piece.</p></article></body></html>`,
        { status: 200, headers: { 'Content-Type': 'text/html' } }
      );
    }) as unknown as typeof fetch;

    try {
      const res200 = await readWebpage('https://example.com/premium-piece');
      assert.equal(res200.accessType, 'subscription');
      assert.equal(res200.accessBlocked, true);
      assert.equal(res200.extractor, 'fallback');
      assert.equal(calledUrls.length, 1);
      assert.ok(!calledUrls.some((u) => u.includes('r.jina.ai') || u.includes('keenable') || u.includes('firecrawl')));

      // Case B: HTTP 403 on known subscription domain (ft.com)
      calledUrls.length = 0;
      globalThis.fetch = (async (input: string | URL | Request) => {
        const u = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
        calledUrls.push(u);
        return new Response('Forbidden', { status: 403, headers: { 'Content-Type': 'text/html' } });
      }) as unknown as typeof fetch;

      const res403 = await readWebpage('https://www.ft.com/content/123456');
      assert.equal(res403.accessType, 'subscription');
      assert.equal(res403.accessBlocked, true);
      assert.equal(res403.extractor, 'fallback');
      assert.equal(calledUrls.length, 1);
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('routes raw pre-strip <noscript> SPA shells and cf-mitigated 403 via jsCloudflareChain (skipping keenable)', async () => {
    const calledUrls: string[] = [];
    const origFetch = globalThis.fetch;

    globalThis.fetch = (async (input: string | URL | Request) => {
      const u = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      calledUrls.push(u);

      if (u === 'https://spa.example.org/post') {
        return new Response(
          `<html><head><title>SPA Article</title></head><body><div id="root"></div><noscript>Please enable JavaScript to view.</noscript></body></html>`,
          { status: 200, headers: { 'Content-Type': 'text/html' } }
        );
      }
      if (u.startsWith('https://r.jina.ai/')) {
        return new Response('Rate limited', {
          status: 429,
          headers: { 'x-ratelimit-remaining': '0' },
        });
      }
      if (u.includes('api.firecrawl.dev')) {
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              markdown:
                '# Rendered SPA Headline\n\nFirst full paragraph extracted reliably after JS execution with plenty of informative detail for readers.\n\nSecond paragraph confirming clean Firecrawl extraction without calling Keenable.',
              metadata: { title: 'Rendered SPA Headline' },
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response('Unexpected', { status: 500 });
    }) as unknown as typeof fetch;

    try {
      const spaRes = await readWebpage('https://spa.example.org/post');
      assert.equal(spaRes.extractor, 'firecrawl');
      assert.equal(spaRes.title, 'Rendered SPA Headline');
      assert.ok(calledUrls.some((u) => u.startsWith('https://r.jina.ai/')));
      assert.ok(calledUrls.some((u) => u.includes('api.firecrawl.dev')));
      assert.ok(!calledUrls.some((u) => u.includes('keenable.ai')), 'keenable must be skipped on SPA/Cloudflare chain');
      assert.equal(isCooldownActive('jina-reader', 'keyless'), true);

      // Now test Cloudflare 403 with cf-mitigated: challenge when jina-reader is already on cooldown
      calledUrls.length = 0;
      globalThis.fetch = (async (input: string | URL | Request) => {
        const u = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
        calledUrls.push(u);
        if (u === 'https://cf.example.org/article') {
          return new Response('<html><title>Just a moment...</title></html>', {
            status: 403,
            headers: { 'Content-Type': 'text/html', 'cf-mitigated': 'challenge' },
          });
        }
        if (u.includes('api.firecrawl.dev')) {
          return new Response(
            JSON.stringify({
              success: true,
              data: {
                markdown:
                  '# Bypassed CF Challenge\n\nReadable article body recovered cleanly via keyless Firecrawl fallback with complete journalistic reporting and detailed analysis.\n\nSecond substantial paragraph exceeding the minimum reader content threshold so direct normalization returns a clean article.',
                metadata: { title: 'Bypassed CF Challenge' },
              },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        return new Response('Unexpected', { status: 500 });
      }) as unknown as typeof fetch;

      const cfRes = await readWebpage('https://cf.example.org/article');
      assert.equal(cfRes.extractor, 'firecrawl');
      assert.ok(!calledUrls.some((u) => u.startsWith('https://r.jina.ai/')), 'cooling jina-reader should be skipped');
      assert.ok(!calledUrls.some((u) => u.includes('keenable.ai')), 'keenable must be skipped on cf-mitigated challenge');
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('decodes Google News wrapper URLs via batchexecute Fbv4je in resolveTargetUrl', async () => {
    const sampleToken =
      'CBMiWWh0dHBzOi8vd3d3LnJldXRlcnMuY29tL3dvcmxkL3NhbXBsZS1hcnRpY2xlLTIwMjYtMDQtMTIv0gEA';
    const gnewsUrl = `https://news.google.com/rss/articles/${sampleToken}?oc=5`;
    const decodedUrl = 'https://www.reuters.com/world/europe/decoded-story-2026/';
    const origFetch = globalThis.fetch;

    globalThis.fetch = (async (input: string | URL | Request) => {
      const u = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (u.includes('news.google.com/articles/')) {
        return new Response(`<div data-n-a-sg="sig-xyz" data-n-a-ts="1712900000"></div>`, {
          status: 200,
          headers: { 'Content-Type': 'text/html' },
        });
      }
      if (u.includes('news.google.com/_/DotsSplashUi/data/batchexecute')) {
        const inner = JSON.stringify(['garturlres', decodedUrl, 1]);
        const outer = JSON.stringify([['wrb.fr', 'Fbv4je', inner, null, null, null, 'generic']]);
        return new Response(`)]}'\n\n${outer}`, { status: 200 });
      }
      if (u === decodedUrl) {
        return new Response(
          `<html><head><title>Decoded Publisher Story</title></head><body><article>
          <p>${'Long informative journalistic paragraph explaining the decoded publisher article in full detail. '.repeat(6)}</p>
          <p>${'Second rich journalistic paragraph ensuring direct extractor succeeds immediately without external fallback. '.repeat(4)}</p>
          </article></body></html>`,
          { status: 200, headers: { 'Content-Type': 'text/html' } }
        );
      }
      return new Response('Not found', { status: 404 });
    }) as unknown as typeof fetch;

    try {
      const res = await readWebpage(gnewsUrl);
      assert.equal(res.url, gnewsUrl);
      assert.equal(res.resolvedUrl, decodedUrl);
      assert.equal(res.title, 'Decoded Publisher Story');
      assert.equal(res.extractor, 'direct');
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('rejects non-public/SSRF URLs and embedded credentials with ReaderError invalid_url', async () => {
    for (const badUrl of [
      'http://127.0.0.1:8080/admin',
      'http://localhost:3000/api/config',
      'http://169.254.169.254/latest/meta-data/',
      'https://user:pass@example.org/private',
      'file:///etc/passwd',
    ]) {
      await assert.rejects(
        () => readWebpage(badUrl),
        (err: unknown) =>
          err instanceof Error &&
          err.name === 'ReaderError' &&
          (err as { code?: string }).code === 'invalid_url'
      );
    }
  });

  it('blocks HTTP redirects to private/loopback targets with ReaderError invalid_url', async () => {
    const origFetch = globalThis.fetch;
    globalThis.fetch = (async () =>
      new Response(null, {
        status: 302,
        headers: { Location: 'http://127.0.0.1:8080/internal' },
      })) as unknown as typeof fetch;
    try {
      await assert.rejects(
        () => readWebpage('https://example.org/redirect-to-internal'),
        (err: unknown) =>
          err instanceof Error &&
          err.name === 'ReaderError' &&
          (err as { code?: string }).code === 'invalid_url'
      );
    } finally {
      globalThis.fetch = origFetch;
    }
  });
});
