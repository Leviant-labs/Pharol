import { after, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { formatReaderOutput, readWebpage } from './reader-service';
import { markdownToReaderContent, stripProviderPreamble } from './providers/ai/reader-helper';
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

  it('strips Keenable session/id preambles, Jina header blocks, and boilerplate lines', () => {
    const raw = [
      'session_id: ks_abc123def456',
      'id: fch_sample-token-here',
      'Title: Clean Headline',
      'URL Source: https://example.org/story',
      'Final URL: https://example.org/story',
      'Published Time: 2026-08-01T12:00:00Z',
      'Markdown Content:',
      'Share on Make us preferred on Google',
      'Subscribe to Daily News newsletter for analysis you will not find anywhere else.',
      'A subscription is required to read this story.',
      'Actual investigative reporting paragraph with plenty of real detail and context so that normalization retains the true body cleanly without leaking wrapper metadata.',
      'Second substantive paragraph verifying clean body extraction with zero preamble duplication and accurate subscription detection.',
    ].join('\n\n');

    const stripped = stripProviderPreamble(raw);
    assert.equal(stripped.extractedTitle, 'Clean Headline');
    assert.equal(stripped.extractedPublishedTime, '2026-08-01T12:00:00Z');
    assert.equal(stripped.subscriptionDetected, true);
    assert.doesNotMatch(stripped.cleaned, /session_id:|fch_|URL Source:|Final URL:/i);

    const content = markdownToReaderContent(raw, 'https://example.org/story', 'keenable');
    assert.ok(content);
    assert.equal(content.title, 'Clean Headline');
    assert.equal(content.publishedTime, '2026-08-01T12:00:00Z');
    assert.equal(content.accessType, 'subscription');
    const joined = content.paragraphs.join('\n');
    assert.doesNotMatch(joined, /session_id:|fch_|URL Source:|Final URL:|Share on Make us preferred|Subscribe to Daily News/i);
    assert.match(joined, /Actual investigative reporting paragraph/);
  });

  it('formatReaderOutput paginates with maxChars/offset and emits YAML frontmatter metadata', () => {
    const sample = {
      url: 'https://example.org/long',
      resolvedUrl: 'https://example.org/long',
      title: 'Long Piece',
      paragraphs: ['A'.repeat(200), 'B'.repeat(200)],
      readingTimeMinutes: 2,
      type: 'article' as const,
      extractor: 'direct' as const,
      accessType: 'open' as const,
      accessBlocked: false,
    };

    const page1 = formatReaderOutput(sample, {
      format: 'markdown',
      maxChars: 120,
      offset: 0,
      includeMetaHeader: true,
    });
    assert.equal(page1.truncated, true);
    assert.equal(page1.nextOffset, 120);
    assert.match(page1.text, /^---\nurl: https:\/\/example\.org\/long\nextractor: direct\naccess: open\naccessBlocked: false\nchars: \d+\ntruncated: true\nnextOffset: 120\n---/);

    const page2 = formatReaderOutput(sample, {
      format: 'markdown',
      maxChars: 500,
      offset: 120,
      includeMetaHeader: true,
    });
    assert.equal(page2.truncated, false);
    assert.equal(page2.nextOffset, undefined);
    assert.match(page2.text, /truncated: false/);
  });

  it('bounds multi-hop slow redirect chains under the unified timeoutMs deadline', async () => {
    const origFetch = globalThis.fetch;
    const base = 'https://redirect-chain.example';
    let hops = 0;

    globalThis.fetch = (async (input: string | URL | Request) => {
      const u = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (u.startsWith(`${base}/r`)) {
        hops++;
        await new Promise((resolve) => setTimeout(resolve, 250));
        const next = u.endsWith('/r5')
          ? `${base}/final`
          : u.replace(/\/r(\d+)$/, (_, n) => `/r${Number(n) + 1}`);
        return new Response(null, {
          status: 302,
          headers: { Location: next },
        });
      }
      return new Response(
        `<html><head><title>Final</title></head><body><article><p>${'Final destination content '.repeat(20)}</p></article></body></html>`,
        { status: 200, headers: { 'Content-Type': 'text/html' } }
      );
    }) as unknown as typeof fetch;

    try {
      const startedAt = Date.now();
      const res = await readWebpage(`${base}/r0`, { timeoutMs: 450 });
      const elapsedMs = Date.now() - startedAt;
      assert.ok(
        elapsedMs < 900,
        `expected bounded redirect resolution < 900ms, took ${elapsedMs}ms`
      );
      assert.ok(hops <= 5, `expected redirect chain to stop early, visited ${hops} hops`);
      assert.equal(res.isFallback, true);
      assert.equal(res.accessBlocked, true);
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('coalesces concurrent identical readWebpage calls and serves subsequent calls from readerCache', async () => {
    const origFetch = globalThis.fetch;
    const targetUrl = 'https://cache-test.example/story';
    let htmlFetches = 0;
    const bodyHtml = `<html><head><title>Cached Story</title></head><body><article>
      <p>${'First detailed paragraph for the cached reader story with plenty of informative text. '.repeat(5)}</p>
      <p>${'Second detailed paragraph confirming direct extraction from cached HTML response. '.repeat(5)}</p>
    </article></body></html>`;

    globalThis.fetch = (async (input: string | URL | Request) => {
      const u = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (u === targetUrl) {
        htmlFetches++;
        await new Promise((resolve) => setTimeout(resolve, 60));
        return new Response(bodyHtml, {
          status: 200,
          headers: { 'Content-Type': 'text/html' },
        });
      }
      return new Response('Unexpected', { status: 500 });
    }) as unknown as typeof fetch;

    try {
      const [a, b, c] = await Promise.all([
        readWebpage(targetUrl),
        readWebpage(targetUrl),
        readWebpage(targetUrl),
      ]);
      assert.equal(htmlFetches, 1, 'concurrent identical calls should share one upstream fetch');
      assert.equal(a.title, 'Cached Story');
      assert.equal(b.title, 'Cached Story');
      assert.equal(c.title, 'Cached Story');

      const cached = await readWebpage(targetUrl);
      assert.equal(htmlFetches, 1, 'subsequent call should hit readerCache without a new fetch');
      assert.equal(cached.title, 'Cached Story');
      assert.equal(cached.extractor, 'direct');
      assert.notEqual(cached.isFallback, true);
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('extracts a large 1,500-nested-div HTML document within the bounded DOM scoring budget', async () => {
    const origFetch = globalThis.fetch;
    const targetUrl = 'https://large-dom.example/article';
    const depth = 1500;
    const html = `<html><head><title>Deep DOM Story</title></head><body>${'<div>'.repeat(depth)}<div><p>${'Deep nested article paragraph with substantial content for testing bounded DOM candidate scoring. '.repeat(4)}</p><p>${'Second deep nested paragraph verifying real content extraction from pathological markup. '.repeat(4)}</p></div>${'</div>'.repeat(depth)}</body></html>`;

    globalThis.fetch = (async () =>
      new Response(html, {
        status: 200,
        headers: { 'Content-Type': 'text/html' },
      })) as unknown as typeof fetch;

    try {
      const startedAt = performance.now();
      const res = await readWebpage(targetUrl);
      const elapsedMs = performance.now() - startedAt;
      assert.ok(
        elapsedMs < 150,
        `expected large nested-div extraction < 150ms, took ${elapsedMs.toFixed(1)}ms`
      );
      assert.equal(res.title, 'Deep DOM Story');
      assert.ok(res.paragraphs.length >= 1);
      assert.match(res.paragraphs.join(' '), /Deep nested article paragraph/);
    } finally {
      globalThis.fetch = origFetch;
    }
  });
});
