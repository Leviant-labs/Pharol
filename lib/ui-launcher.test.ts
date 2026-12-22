import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  findStandaloneServer,
  formatUiUrl,
  isPharolWebCheckout,
  probePharolCapabilities,
  resolveUiAppDir,
  syncStandaloneAssets,
} from './ui-launcher';

function createFakeCheckout(root: string, name = 'pharol') {
  fs.mkdirSync(path.join(root, 'app'), { recursive: true });
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name }), 'utf8');
  fs.writeFileSync(path.join(root, 'app', 'page.tsx'), 'export default function Page() { return null; }\n', 'utf8');
}

test('isPharolWebCheckout validates package name and app/page.tsx', (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pharol-ui-checkout-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

  assert.equal(isPharolWebCheckout(tmp), false);

  const wrongName = path.join(tmp, 'wrong');
  createFakeCheckout(wrongName, 'other-app');
  assert.equal(isPharolWebCheckout(wrongName), false);

  const valid = path.join(tmp, 'valid');
  createFakeCheckout(valid, 'pharol');
  assert.equal(isPharolWebCheckout(valid), true);
});

test('resolveUiAppDir follows explicit, env, cwd walk-up, and managed PHAROL_DATA_DIR precedence', (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pharol-ui-resolve-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

  const explicitDir = path.join(tmp, 'explicit');
  const envDir = path.join(tmp, 'env');
  const cwdRoot = path.join(tmp, 'cwd-root');
  const cwdNested = path.join(cwdRoot, 'packages', 'cli');
  const unrelated = path.join(tmp, 'unrelated');
  const dataDir = path.join(tmp, 'data');

  createFakeCheckout(explicitDir);
  createFakeCheckout(envDir);
  createFakeCheckout(cwdRoot);
  fs.mkdirSync(cwdNested, { recursive: true });
  fs.mkdirSync(unrelated, { recursive: true });

  assert.deepEqual(
    resolveUiAppDir({ explicitDir, cwd: cwdNested, cliDir: unrelated, env: { PHAROL_WEB_DIR: envDir } }),
    { appDir: path.resolve(explicitDir), source: 'explicit', exists: true }
  );

  assert.throws(
    () => resolveUiAppDir({ explicitDir: unrelated, cwd: unrelated, cliDir: unrelated, env: {} }),
    /--dir does not point to a Pharol web app checkout/
  );

  assert.deepEqual(
    resolveUiAppDir({ cwd: cwdNested, cliDir: unrelated, env: { PHAROL_WEB_DIR: envDir } }),
    { appDir: path.resolve(envDir), source: 'env', exists: true }
  );

  assert.deepEqual(
    resolveUiAppDir({ cwd: cwdNested, cliDir: unrelated, env: {} }),
    { appDir: path.resolve(cwdRoot), source: 'cwd', exists: true }
  );

  assert.deepEqual(
    resolveUiAppDir({ cwd: unrelated, cliDir: unrelated, env: { PHAROL_DATA_DIR: dataDir } }),
    { appDir: path.join(dataDir, 'web'), source: 'managed', exists: false }
  );
});

test('findStandaloneServer detects flat and nested server.js and syncStandaloneAssets copies static files', (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pharol-ui-standalone-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

  const flatApp = path.join(tmp, 'flat');
  const flatServer = path.join(flatApp, '.next', 'standalone', 'server.js');
  fs.mkdirSync(path.dirname(flatServer), { recursive: true });
  fs.writeFileSync(flatServer, '// flat', 'utf8');
  fs.mkdirSync(path.join(flatApp, '.next', 'static', 'css'), { recursive: true });
  fs.writeFileSync(path.join(flatApp, '.next', 'static', 'css', 'app.css'), 'body{}', 'utf8');
  fs.mkdirSync(path.join(flatApp, 'public'), { recursive: true });
  fs.writeFileSync(path.join(flatApp, 'public', 'robots.txt'), 'User-agent: *', 'utf8');

  assert.equal(findStandaloneServer(flatApp), flatServer);
  syncStandaloneAssets(flatApp, flatServer);
  assert.ok(fs.existsSync(path.join(flatApp, '.next', 'standalone', '.next', 'static', 'css', 'app.css')));
  assert.ok(fs.existsSync(path.join(flatApp, '.next', 'standalone', 'public', 'robots.txt')));

  const nestedApp = path.join(tmp, 'nested');
  const nestedServer = path.join(nestedApp, '.next', 'standalone', 'org', 'pharol', 'server.js');
  fs.mkdirSync(path.dirname(nestedServer), { recursive: true });
  fs.writeFileSync(nestedServer, '// nested', 'utf8');
  assert.equal(findStandaloneServer(nestedApp), nestedServer);
});

test('formatUiUrl wraps IPv6 hosts in brackets', () => {
  assert.equal(formatUiUrl('localhost', 3000), 'http://localhost:3000');
  assert.equal(formatUiUrl('127.0.0.1', 3001), 'http://127.0.0.1:3001');
  assert.equal(formatUiUrl('::1', 3002), 'http://[::1]:3002');
  assert.equal(formatUiUrl('[::1]', 3002), 'http://[::1]:3002');
});

test('probePharolCapabilities accepts only valid Pharol capabilities JSON', async (t) => {
  const mock = t.mock.method(globalThis, 'fetch', async () =>
    new Response(JSON.stringify({ mcpEndpoint: '/api/mcp', envKeysActive: { gemini: false } }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    })
  );
  assert.equal(await probePharolCapabilities('http://localhost:3000'), true);

  mock.mock.mockImplementationOnce(async () =>
    new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    })
  );
  assert.equal(await probePharolCapabilities('http://localhost:3000'), false);

  mock.mock.mockImplementationOnce(async () => {
    throw new Error('ECONNREFUSED');
  });
  assert.equal(await probePharolCapabilities('http://localhost:3000'), false);
});
