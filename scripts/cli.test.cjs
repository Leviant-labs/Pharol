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
  const env = {
    ...process.env,
    TAVILY_API_KEY: 'fake-fixture-key',
    FIRECRAWL_API_KEY: 'fake-firecrawl-key',
    PHAROL_WEB_TRANSPORT: 'fetch',
    PHAROL_DATA_DIR: tempDir,
    PHAROL_CONFIG_PATH: configPath,
    ...extraEnv,
  };
  for (const [k, v] of Object.entries(extraEnv)) {
    if (v === undefined) delete env[k];
  }
  return execute(process.execPath, ['--require', fixture, cli, ...args], {
    env,
    timeout: 30_000,
  });
}

function run(...args) {
  return runWithEnv({}, ...args);
}

test('CLI help describes search, read, paper, keys, config, ui, mcp, and machine-readable output', async () => {
  const { stdout, stderr } = await run('--help');
  assert.match(stdout, /pharol search/);
  assert.match(stdout, /pharol ui/);
  assert.match(stdout, /pharol read/);
  assert.match(stdout, /pharol paper/);
  assert.match(stdout, /pharol keys/);
  assert.match(stdout, /pharol config/);
  assert.match(stdout, /pharol mcp/);
  assert.match(stdout, /--fusion/);
  assert.match(stdout, /--no-ai/);
  assert.match(stdout, /--json/);
  assert.doesNotMatch(stdout, /--engines bing/);
  assert.equal(stderr, '');
});

test('CLI --version prints packages/cli version cleanly', async () => {
  const pkg = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../packages/cli/package.json'), 'utf8'));
  const { stdout, stderr } = await run('--version');
  assert.equal(stdout.trim(), pkg.version);
  assert.equal(stderr, '');
});

test('CLI keys set/list/remove/clear share vault state without exposing secrets', async () => {
  const secretValue = 'secret-vault-key-123456';
  await new Promise((resolve, reject) => {
    const { spawn } = require('node:child_process');
    const child = spawn(process.execPath, ['--require', fixture, cli, 'keys', 'set', 'tavily', '--stdin', '--json'], {
      env: {
        ...process.env,
        TAVILY_API_KEY: '',
        PHAROL_WEB_TRANSPORT: 'fetch',
        PHAROL_DATA_DIR: tempDir,
        PHAROL_CONFIG_PATH: configPath,
      },
    });
    let out = '';
    let err = '';
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { err += d; });
    child.on('close', (code) => {
      if (code !== 0) reject(new Error(`keys set failed (${code}): ${err}`));
      else {
        assert.doesNotMatch(out, new RegExp(secretValue));
        assert.equal(JSON.parse(out).configured, true);
        resolve();
      }
    });
    child.stdin.write(`${secretValue}\n`);
    child.stdin.end();
  });

  const listed = JSON.parse((await runWithEnv({ TAVILY_API_KEY: undefined }, 'keys', 'list', '--json')).stdout);
  assert.equal(listed.configured.tavilyApiKey, true);
  assert.equal(listed.sources.tavilyApiKey, 'vault');
  assert.doesNotMatch(JSON.stringify(listed), new RegExp(secretValue));

  const suppressed = JSON.parse((await runWithEnv({ TAVILY_API_KEY: '' }, 'keys', 'list', '--json')).stdout);
  assert.equal(suppressed.configured.tavilyApiKey, false);
  assert.equal(suppressed.sources.tavilyApiKey, 'none');

  await run('keys', 'remove', 'tavily');
  const afterRemove = JSON.parse((await runWithEnv({ TAVILY_API_KEY: undefined }, 'keys', 'list', '--json')).stdout);
  assert.equal(afterRemove.configured.tavilyApiKey, false);

  await run('keys', 'clear');
});

test('CLI strictly rejects unknown --engines and malformed --profile JSON files', async () => {
  await assert.rejects(run('search', '--engines', 'definitely-not-an-engine', 'fixture'), (error) => {
    assert.equal(error.code, 2);
    assert.match(error.stderr, /unknown engine ID/);
    return true;
  });

  const badProfilePath = path.join(tempDir, 'malformed-profile.json');
  fs.writeFileSync(badProfilePath, '{ not valid json');
  await assert.rejects(run('search', '--profile', badProfilePath, 'fixture'), (error) => {
    assert.equal(error.code, 1);
    assert.match(error.stderr, /search failed/);
    return true;
  });
});

test('CLI mcp speaks stdio NDJSON with exactly 4 tools and ignores notifications', async () => {
  const { spawn } = require('node:child_process');
  const stdoutLines = await new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['--require', fixture, cli, 'mcp'], {
      env: {
        ...process.env,
        PHAROL_WEB_TRANSPORT: 'fetch',
        PHAROL_DATA_DIR: tempDir,
        PHAROL_CONFIG_PATH: configPath,
      },
    });
    let out = '';
    let err = '';
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { err += d; });
    child.on('close', (code) => {
      if (code !== 0) reject(new Error(`mcp exited ${code}: ${err}`));
      else resolve(out.trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)));
    });
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26' } })}\n`);
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })}\n`);
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' })}\n`);
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'pharol_config', arguments: { action: 'show' } } })}\n`);
    child.stdin.end();
  });

  assert.equal(stdoutLines.length, 3);
  assert.deepEqual(
    stdoutLines[1].result.tools.map((t) => t.name),
    ['pharol_search', 'pharol_read', 'pharol_paper', 'pharol_config']
  );
  assert.equal(stdoutLines[2].id, 3);
  assert.match(stdoutLines[2].result.content[0].text, /"fusion"/);
});

test('CLI plugin print-config and install antigravity stage complete plugin bundle cleanly', async () => {
  const printed = JSON.parse((await run('plugin', 'print-config', '--json')).stdout);
  assert.ok(printed.mcpServers && printed.mcpServers.pharol);
  assert.equal(printed.mcpServers.pharol.args[printed.mcpServers.pharol.args.length - 1], 'mcp');

  const printedNpx = JSON.parse((await run('plugin', 'print-config', 'claude', '--npx', '--json')).stdout);
  assert.equal(printedNpx.mcpServers.pharol.command, 'npx');

  const pluginTarget = path.join(tempDir, 'installed-plugin');
  const installed = JSON.parse((await run('plugin', 'install', 'antigravity', '--target', pluginTarget, '--json')).stdout);
  assert.equal(installed.client, 'antigravity');
  assert.equal(installed.targetDir, pluginTarget);
  for (const rel of ['plugin.json', 'mcp_config.json', 'rules/AGENTS.md', 'skills/pharol/SKILL.md', 'skills/pharol/references/operators-and-engines.md']) {
    assert.ok(fs.existsSync(path.join(pluginTarget, rel)), `missing ${rel}`);
  }
  const mcpCfg = JSON.parse(fs.readFileSync(path.join(pluginTarget, 'mcp_config.json'), 'utf8'));
  assert.ok(mcpCfg.mcpServers?.pharol?.args?.includes('mcp'));

  const dshTarget = path.join(tempDir, 'pharol-dsh-bundle');
  const dsh = JSON.parse((await run('plugin', 'install', 'dsh', '--target', dshTarget, '--json')).stdout);
  assert.equal(dsh.client, 'dsh');
  assert.equal(dsh.targetDir, dshTarget);
  for (const rel of ['package.json', 'index.js', 'client.js', 'menu.js', 'cordis.patch.yml', 'provider-catalog.json', 'icon.svg', 'README.md', 'docs/DETAIL.md', 'locale/en.json', 'locale/zh.json', 'skills/pharol/SKILL.md', 'skills/pharol/references/operators-and-engines.md']) {
    assert.ok(fs.existsSync(path.join(dshTarget, rel)), `missing DSH bundle asset ${rel}`);
  }
  const dshManifest = JSON.parse(fs.readFileSync(path.join(dshTarget, 'package.json'), 'utf8'));
  assert.equal(dshManifest.dsh.bundle.patch, './cordis.patch.yml');
  assert.equal(dshManifest.exports['.'], './index.js');
  assert.equal(dshManifest.exports['./client'], './client.js');
  // The staged folder stands alone: no workspace node_modules is copied.
  assert.equal(fs.existsSync(path.join(dshTarget, 'node_modules')), false);
  await assert.rejects(run('plugin', 'print-config', 'dsh'), (error) => {
    assert.equal(error.code, 2);
    assert.match(error.stderr, /dsh has no print-config/);
    return true;
  });
});

test('CLI read supports --max-chars and --offset pagination', async () => {
  const url = 'https://example.org/reader-fixture';
  const { stdout } = await run('read', '--format', 'markdown', '--max-chars', '60', '--offset', '0', url);
  assert.ok(stdout.trim().length <= 65);
});

test('CLI ui --dry-run --json reports resolved checkout and rejects invalid port', async () => {
  const { stdout, stderr } = await run('ui', '--dry-run', '--json', '--port', '3099');
  assert.equal(stderr, '');
  const summary = JSON.parse(stdout);
  assert.equal(summary.url, 'http://localhost:3099');
  assert.equal(summary.mode, 'prod');
  assert.equal(summary.exists, true);

  await assert.rejects(run('ui', '--port', '99999'), (error) => {
    assert.equal(error.code, 2);
    assert.match(error.stderr, /--port must be an integer from 1 to 65535/);
    return true;
  });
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
