/**
 * Host-side contract tests with fake DSH services and fake provider keys.
 * Uses the bundled artifact (the code DSH actually imports), never live
 * credentials or the user's real profile/config directory.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { apply, Config } from './index.js';

const bundle = path.dirname(fileURLToPath(import.meta.url));
const fakeKey = 'not-a-real-provider-key-for-this-test';
const localCli = path.resolve(bundle, '..', '..', 'packages', 'cli', 'dist', 'cli.js');

function harness({ credentials = {}, resolveError = false } = {}) {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'pharol-dsh-host-test-'));
  const previousHome = process.env.PHAROL_DSH_HOME;
  process.env.PHAROL_DSH_HOME = temp;
  const defaults = Config({});
  const config = { profile: { get: () => JSON.parse(JSON.stringify(defaults.profile.get())) }, cliEntry: localCli };
  const handlers = new Map();
  const tools = { register() { throw new Error('unused'); } };
  let skill;
  const mounts = [];
  const effectDisposers = [];
  const ctx = {
    mcpClientHost: {
      validate(input, where) {
        assert.deepEqual(where, ['pharol']);
        assert.equal(input.expandTemplates, true);
        assert.equal(input.serverName, 'pharol');
        return input;
      },
      mount(input) {
        let settle;
        let disposed = false;
        mounts.push({ input, get disposed() { return disposed; } });
        const ready = new Promise((ok, err) => { settle = { ok, err }; });
        queueMicrotask(() => settle.ok({ status: () => ({ state: 'connected' }) }));
        return { ready, dispose: async () => { disposed = true; }, settle };
      },
    },
    credentials: {
      async resolve(ref) {
        if (resolveError) throw new Error('credential store unavailable');
        return credentials[ref] ? { value: credentials[ref], source: 'file' } : undefined;
      },
    },
    get(name) { return name === 'credentials' ? this.credentials : name === 'mcpClientHost' ? this.mcpClientHost : undefined; },
    logger: { warn() { throw new Error('host warning path should not run'); } },
    inject(names, factory) {
      if (names.includes('skills')) factory({ skills: { register(value) { skill = value; } } });
      else if (names.includes('settings')) factory({ effect(fn) { return fn(); }, settings: { configure() { return () => {}; } } });
    },
    effect(fn) { const d = fn(); if (typeof d === 'function') effectDisposers.push(d); return d; },
    on(event, fn) { if (!handlers.has(event)) handlers.set(event, []); handlers.get(event).push(fn); return () => {}; },
  };
  return { ctx, config, temp, skill: () => skill, mounts, handlers, effectDisposers, cleanup() { for (const d of [...effectDisposers].reverse()) d(); fs.rmSync(temp, { recursive: true, force: true }); if (previousHome === undefined) delete process.env.PHAROL_DSH_HOME; else process.env.PHAROL_DSH_HOME = previousHome; } };
}

test('DSH trial values inherited as templates only; secrets absent from config, output and logs', async () => {
  const inherited = {
    KEENABLE_API_KEY: fakeKey,
    JINA_API_KEY: `${fakeKey}-jina`,
    GITHUB_TOKEN: `${fakeKey}-github`,
  };
  const h = harness({ credentials: inherited });
  try {
    await apply(h.ctx, h.config);
    const first = h.mounts[0];
    assert.equal(first.input.transport, 'stdio');
    assert.equal(first.input.command, process.execPath);
    assert.deepEqual(first.input.args.slice(-1), ['mcp']);
    assert.equal(path.basename(first.input.args[0]), 'cli.js');
    const env = first.input.env;
    for (const name of Object.keys(inherited)) assert.equal(env[name], `\${credential:${name}}`, `${name} must be a template, not a literal`);
    assert.equal(JSON.stringify(first.input).includes(fakeKey), false);
    assert.equal(JSON.stringify(h.config).includes(fakeKey), false);
    assert.equal(fs.readFileSync(path.join(h.temp, 'pharol', 'config.json'), 'utf8').includes(fakeKey), false);
    assert.equal(h.mounts.length, 1, 'only providers with inherited values are passed');
    assert.ok(!Object.hasOwn(env, 'TAVILY_API_KEY'), 'unconfigured provider keys must not block the MCP startup');
    assert.equal(typeof env.PHAROL_CONFIG_PATH, 'string');
    assert.equal(path.dirname(env.PHAROL_CONFIG_PATH), path.join(h.temp, 'pharol'));
    assert.equal(env.ELECTRON_RUN_AS_NODE, process.versions.electron ? '1' : undefined);
    assert.ok(h.skill());
    assert.equal(h.skill().name, 'pharol');
    assert.equal(h.skill().source, 'bundled');
    assert.match(h.skill().description, /pharol_search/);
    assert.ok(h.skill().content.includes('mcp__pharol__pharol_search'));
    assert.equal(h.skill().content.includes('description:'), false);
    assert.ok(fs.existsSync(h.skill().resourceBase.path));

    // A real status handle is not needed for checking reconnect/credential fan-out.
    await h.handlers.get('credentials/reference-updated')[0]('KEENABLE_API_KEY');
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(h.mounts[0].disposed, true, 'rotation disposes old stdio instance');
    assert.equal(h.mounts.length, 2, 'rotation mounts fresh stdio instance');
    assert.deepEqual(h.mounts[1].input.env.KEENABLE_API_KEY, first.input.env.KEENABLE_API_KEY);
  } finally {
    h.cleanup();
  }
});

test('unrelated credential events do not restart Pharol and credential read failures do not expose secrets', async () => {
  const h = harness({ credentials: { TAVILY_API_KEY: fakeKey }, resolveError: true });
  try {
    await apply(h.ctx, h.config);
    assert.equal(h.mounts.length, 1);
    assert.ok(!Object.hasOwn(h.mounts[0].input.env, 'TAVILY_API_KEY'));
    await h.handlers.get('credentials/reference-updated')[0]('DEEPSEEK_API_KEY', 'NEW_VALUE');
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(h.mounts.length, 1);
    assert.equal(h.mounts[0].disposed, false);
    assert.equal(JSON.stringify(h.mounts[0].input).includes(fakeKey), false);
  } finally {
    h.cleanup();
  }
});

test('host reloads schema config without touching real DSH profile state', async () => {
  const h = harness();
  try {
    await apply(h.ctx, h.config);
    h.config.profile = { get: () => ({ ...Config({}).profile.get(), fusion: { ...Config({}).profile.get().fusion, method: 'weighted' } }) };
    h.handlers.get('settings/document-updated')[0]();
    const written = JSON.parse(fs.readFileSync(path.join(h.temp, 'pharol', 'config.json'), 'utf8'));
    assert.equal(written.fusion.method, 'weighted');
    assert.ok(fs.existsSync(localCli), 'tests assume the built CLI entry exists');
  } finally {
    h.cleanup();
  }
});
