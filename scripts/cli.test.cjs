const assert = require('node:assert/strict');
const { execFile } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { promisify } = require('node:util');

const execute = promisify(execFile);
const cli = path.resolve(process.env.PHAROL_TEST_CLI || path.resolve(__dirname, '../packages/cli/dist/cli.js'));
const fixture = path.resolve(__dirname, 'fixtures/cli-fetch.cjs');

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pharol-cli-test-'));
const configPath = path.join(tempDir, 'config.json');

test.after(() => {
  fs.rmSync(tempDir, { recursive: true, force: true });
});

function runWithEnv(extraEnv, ...args) {
  return execute(process.execPath, ['--require', fixture, cli, ...args], {
    env: {
      ...process.env,
      TAVILY_API_KEY: 'fake-fixture-key',
      FIRECRAWL_API_KEY: 'fake-firecrawl-key',
      PHAROL_WEB_TRANSPORT: 'fetch',
      PHAROL_DATA_DIR: tempDir,
      PHAROL_CONFIG_PATH: configPath,
      ...extraEnv,
    },
    timeout: 30_000,
  });
}

function run(...args) {
  return runWithEnv({}, ...args);
}

test('CLI help describes search, config, and machine-readable output', async () => {
  const { stdout, stderr } = await run('--help');
  assert.match(stdout, /pharol search/);
  assert.match(stdout, /pharol read/);
  assert.match(stdout, /pharol config/);
  assert.match(stdout, /--fusion/);
  assert.match(stdout, /--no-ai/);
  assert.match(stdout, /--json/);
  assert.doesNotMatch(stdout, /--engines bing/);
  assert.equal(stderr, '');
});

test('CLI usage errors write only to stderr and exit 2', async () => {
  const invalidCases = [
    ['search', '--json'],
    ['search', '--page', '0', 'fixture'],
    ['search', '--category', 'unknown', 'fixture'],
    ['search', '--fusion', 'bogus', 'fixture'],
    ['search', '--strategy', 'bogus', 'fixture'],
    ['search', '--profile', path.join(tempDir, 'missing.json'), 'fixture'],
    ['config'],
    ['config', 'unknown'],
    ['config', 'set', 'fusion.method'],
  ];

  for (const args of invalidCases) {
    await assert.rejects(run(...args), (error) => {
      assert.equal(error.code, 2);
      assert.equal(error.stdout, '');
      assert.match(error.stderr, /^pharol: /);
      return true;
    });
  }
});

test('parallel CLI processes return one JSON document each', async () => {
  await Promise.all(Array.from({ length: 5 }, async (_, i) => {
    const query = `pharol fixture ${i}`;
    const { stdout, stderr } = await run('search', '--json', '--engines', 'tavily', '--region', 'global', query);
    const result = JSON.parse(stdout);
    assert.equal(result.query, query);
    assert.equal(result.results[0]?.url, 'https://example.org/fixture');
    assert.equal(result.engineHealth.find(({ engine }) => engine === 'tavily')?.status, 'ok');
    assert.equal(stderr, '');
    assert.doesNotMatch(stdout, /fake-fixture-key/);
  }));
});

test('CLI supports --fusion rrf --no-ai offline core search and keyless Tier 1 MCP search', async () => {
  const noAi = await run('search', '--json', '--fusion', 'rrf', '--no-ai', 'offline core fixture');
  const noAiRes = JSON.parse(noAi.stdout);
  assert.equal(noAi.stderr, '');
  assert.ok(noAiRes.results.length >= 2);
  const aiEngines = ['keenable', 'tavily', 'parallel', 'exa', 'you', 'firecrawl', 'tinyfish', 'jina-search'];
  for (const ai of aiEngines) {
    assert.equal(noAiRes.enginesUsed.includes(ai), false, `${ai} must not run with --no-ai`);
    assert.equal(
      noAiRes.engineHealth.some((h) => h.engine === ai),
      false,
      `${ai} must not report health with --no-ai`
    );
  }

  const keyless = await runWithEnv(
    { KEENABLE_API_KEY: '' },
    'search',
    '--json',
    '--engines',
    'keenable',
    '--region',
    'global',
    'keyless mcp fixture'
  );
  const keylessRes = JSON.parse(keyless.stdout);
  assert.equal(keyless.stderr, '');
  assert.equal(keylessRes.results[0]?.url, 'https://example.org/keenable-fixture');
});

test('CLI config show, set, export, import, edit, and reset manage isolated profile state', async () => {
  const initialShow = await run('config', 'show');
  assert.equal(initialShow.stderr, '');
  const initialProfile = JSON.parse(initialShow.stdout);
  assert.equal(initialProfile.fusion.method, 'rrf');

  const setOut = await run('config', 'set', 'fusion.method', 'consensus');
  assert.equal(setOut.stderr, '');
  assert.match(setOut.stdout, /Updated fusion\.method/);

  const afterSet = JSON.parse((await run('config', 'show')).stdout);
  assert.equal(afterSet.fusion.method, 'consensus');

  const exported = (await run('config', 'export')).stdout;
  assert.deepEqual(JSON.parse(exported), afterSet);

  const importPath = path.join(tempDir, 'import-profile.json');
  const customProfile = structuredClone(afterSet);
  customProfile.fusion.method = 'recency';
  fs.writeFileSync(importPath, JSON.stringify(customProfile, null, 2));
  await run('config', 'import', importPath);
  assert.equal(JSON.parse((await run('config', 'show')).stdout).fusion.method, 'recency');

  const badImportPath = path.join(tempDir, 'bad-import.json');
  fs.writeFileSync(badImportPath, JSON.stringify({ fusion: { method: 'not-a-method' } }));
  await assert.rejects(run('config', 'import', badImportPath), (error) => {
    assert.equal(error.code, 1);
    assert.match(error.stderr, /Invalid fusion\.method/);
    return true;
  });
  assert.equal(JSON.parse((await run('config', 'show')).stdout).fusion.method, 'recency');

  const validEditor = path.join(tempDir, 'editor-valid.cjs');
  fs.writeFileSync(
    validEditor,
    `const fs = require('node:fs');
const file = process.argv[2];
const data = JSON.parse(fs.readFileSync(file, 'utf8'));
data.fusion.method = 'weighted';
fs.writeFileSync(file, JSON.stringify(data, null, 2));
`
  );
  await runWithEnv({ VISUAL: '', EDITOR: `"${process.execPath}" "${validEditor}"` }, 'config', 'edit');
  assert.equal(JSON.parse((await run('config', 'show')).stdout).fusion.method, 'weighted');

  const badEditor = path.join(tempDir, 'editor-invalid.cjs');
  fs.writeFileSync(
    badEditor,
    `const fs = require('node:fs');
fs.writeFileSync(process.argv[2], '{ not valid json');
`
  );
  await assert.rejects(
    runWithEnv({ VISUAL: '', EDITOR: `"${process.execPath}" "${badEditor}"` }, 'config', 'edit'),
    (error) => {
      assert.equal(error.code, 1);
      assert.match(error.stderr, /original profile preserved/);
      return true;
    }
  );
  assert.equal(JSON.parse((await run('config', 'show')).stdout).fusion.method, 'weighted');

  const resetOut = await run('config', 'reset');
  assert.equal(resetOut.stderr, '');
  assert.equal(JSON.parse((await run('config', 'show')).stdout).fusion.method, 'rrf');
});

test('read returns the structured preview and can print plain text', async () => {
  const url = 'https://example.org/reader-fixture';
  const json = await run('read', '--json', url);
  const preview = JSON.parse(json.stdout);
  assert.equal(preview.url, url);
  assert.equal(preview.title, 'Fixture article');
  assert.equal(preview.extractor, 'direct');
  assert.equal(preview.blocks.length, 2);
  assert.match(preview.paragraphs[0], /article itself/);
  assert.equal(json.stderr, '');
  const text = await run('read', url);
  assert.match(text.stdout, /^Fixture article\n\nThe reading preview/);
  assert.equal(text.stderr, '');
});

test('read uses configured fallback provider keys without printing them', async () => {
  const url = 'https://example.org/reader-fallback';
  const { stdout, stderr } = await run('read', '--json', url);
  const preview = JSON.parse(stdout);
  assert.equal(preview.title, 'Fixture fallback article');
  assert.equal(preview.extractor, 'firecrawl');
  assert.match(preview.paragraphs[0], /configured fallback provider/);
  assert.doesNotMatch(stdout, /fake-firecrawl-key/);
  assert.equal(stderr, '');
});

test('read rejects missing URLs, non-web schemes and embedded credentials', async () => {
  for (const args of [[], ['file:///article.html'], ['https://user:private-fixture@example.org/']]) {
    await assert.rejects(run('read', '--json', ...args), (error) => {
      assert.equal(error.code, 2);
      assert.equal(error.stdout, '');
      assert.match(error.stderr, /read requires/);
      assert.doesNotMatch(error.stderr, /private-fixture/);
      return true;
    });
  }
});
