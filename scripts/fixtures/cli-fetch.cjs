const assert = require('node:assert/strict');
const { createRequire } = require('node:module');

const fromCli = createRequire(process.argv[1]);
if (process.env.PHAROL_TEST_ISOLATED === '1') {
  for (const name of ['next', 'react', 'react-dom']) {
    assert.throws(() => fromCli.resolve(name), { code: 'MODULE_NOT_FOUND' });
  }
}

globalThis.fetch = async (input, init) => {
  const rawUrl = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  const url = new URL(rawUrl);

  if (url.href === 'https://example.org/reader-fixture') {
    const opening = 'The reading preview should show the article itself, rather than showing a summary from a search-results page. ';
    const closing = 'The shared reader preserves the order of the text and produces structured blocks that both the application and CLI can display. ';
    return new Response(`<article><h1>Fixture article</h1><p>${opening.repeat(3)}</p><p>${closing.repeat(3)}</p></article>`, {
      headers: { 'Content-Type': 'text/html' },
    });
  }

  if (url.href === 'https://api.firecrawl.dev/v2/scrape') {
    if (
      new Headers(init?.headers).get('authorization') !== 'Bearer fake-firecrawl-key' ||
      JSON.parse(init.body).url !== 'https://example.org/reader-fallback'
    ) {
      return new Response(null, { status: 401 });
    }
    const md = 'This article came from the configured fallback provider, using the same extraction chain as the web preview. '.repeat(4);
    return Response.json({ data: { markdown: md, metadata: { title: 'Fixture fallback article' } } });
  }

  if (url.href === 'https://api.tavily.com/search') {
    const headers = new Headers(init?.headers);
    const hasKeyless = headers.get('x-tavily-access-mode') === 'keyless';
    const hasKeyed = headers.get('authorization') === 'Bearer fake-fixture-key';
    if (!hasKeyless && !hasKeyed) {
      return new Response(null, { status: 401 });
    }
    const { query } = JSON.parse(init.body);
    return Response.json({
      results: [{ title: query, url: 'https://example.org/fixture', content: 'Fixture result.' }],
    });
  }

  if (url.href === 'https://api.keenable.ai/mcp-public') {
    const payload = JSON.parse(init?.body || '{}');
    const query = payload?.params?.arguments?.query || 'fixture';
    return Response.json({
      jsonrpc: '2.0',
      id: payload.id ?? 1,
      result: {
        content: [
          {
            type: 'text',
            text: JSON.stringify({
              results: [
                {
                  title: `Keenable: ${query}`,
                  url: 'https://example.org/keenable-fixture',
                  snippet: 'Keenable keyless MCP fixture result.',
                },
              ],
            }),
          },
        ],
      },
    });
  }

  if (url.origin === 'https://html.duckduckgo.com' && url.pathname === '/html/') {
    const html = `<!doctype html><html><body>
      <div id="links">
        <div class="web-result">
          <h2><a href="https://example.org/ddg-fixture">DDG Fixture Result</a></h2>
          <a class="result__snippet">DuckDuckGo fixture snippet for offline CLI testing.</a>
        </div>
      </div>
      <input type="hidden" name="vqd" value="fixture-vqd" />
    </body></html>`;
    return new Response(html, { status: 200, headers: { 'Content-Type': 'text/html' } });
  }

  if (url.origin === 'https://api2.marginalia-search.com' && url.pathname === '/search') {
    const apiKey = new Headers(init?.headers).get('api-key');
    if (!apiKey) return new Response(null, { status: 401 });
    return Response.json({
      results: [
        {
          url: 'https://example.org/marginalia-fixture',
          title: 'Marginalia Fixture Result',
          description: 'Marginalia fixture snippet for offline CLI testing.',
        },
      ],
    });
  }

  if (url.origin === 'https://en.wikipedia.org' && url.pathname === '/w/api.php') {
    return Response.json({
      query: {
        search: [
          {
            pageid: 42,
            title: 'Fixture Topic',
            snippet: 'Wikipedia fixture snippet.',
          },
        ],
      },
    });
  }

  return new Response(null, { status: 503 });
};
