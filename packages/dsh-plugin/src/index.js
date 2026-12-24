/**
 * Pharol for DeepSeek Harness.
 *
 * The DSH bundle owns the native integration: it mounts the published Pharol
 * stdio server, registers the shared skill, and publishes provider settings.
 * The public MCP tools remain unchanged; DSH's MCP namespace adds its prefix.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import z from '@deepseek-ai/schemastery';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const BUNDLE_ROOT = fs.existsSync(path.join(HERE, 'provider-catalog.json')) ? HERE : path.resolve(HERE, '..');
const CATALOG = JSON.parse(fs.readFileSync(path.join(BUNDLE_ROOT, 'provider-catalog.json'), 'utf8'));
const T = (value) => (typeof value?.get === 'function' ? value.get() : value);
const CREDENTIAL_REFS = new Set(Object.values(CATALOG.envKeyMap));

export const name = 'pharol-dsh';
export const inject = ['tools'];

export const Config = z.object({
  profile: z.any().default(CATALOG.defaultProfile).volatile(),
  command: z.string().default('npx'),
  args: z.array(String).default(['-y', '@leviant-labs/pharol-cli', 'mcp']),
  /** Optional path to a locally installed dist/cli.js; overrides command/args. */
  cliEntry: z.string().default(''),
  startupTimeoutMs: z.number().min(100).max(120_000).default(30_000),
});

function dshHome() {
  return process.env.PHAROL_DSH_HOME?.trim() || process.env.DSH_HOME?.trim() || path.join(os.homedir(), '.dsh');
}

function profileFile() {
  return path.join(dshHome(), 'pharol', 'config.json');
}

/** A locally installed CLI avoids a network download and can be overridden for development. */
function installedCliEntry() {
  const candidates = [process.env.PHAROL_CLI_ENTRY?.trim()].filter(Boolean);
  const globalRoots = [
    process.env.APPDATA ? path.join(process.env.APPDATA, 'npm', 'node_modules') : '',
    path.join(os.homedir(), '.npm-global', 'lib', 'node_modules'),
    '/usr/local/lib/node_modules',
    '/opt/homebrew/lib/node_modules',
  ].filter(Boolean);
  for (const globalRoot of globalRoots) {
    const pkgRoot = path.join(globalRoot, '@leviant-labs', 'pharol-cli');
    try {
      const pkg = JSON.parse(fs.readFileSync(path.join(pkgRoot, 'package.json'), 'utf8'));
      const [major, minor] = String(pkg.version).split('.').map(Number);
      if (major > 0 || (major === 0 && minor >= 3)) candidates.push(path.join(pkgRoot, 'dist', 'cli.js'));
    } catch {
      // Not installed in this global prefix.
    }
  }
  for (const candidate of candidates) {
    try {
      if (fs.statSync(candidate).isFile()) return candidate;
    } catch {
      // Try the next location.
    }
  }
  return '';
}

function launchSpec(config) {
  const explicit = String(T(config.cliEntry) ?? '').trim() || installedCliEntry();
  if (explicit) {
    return {
      command: process.execPath,
      args: [path.resolve(explicit), 'mcp'],
      // When DSH runs as Electron, its executable is also a Node runtime.
      extraEnv: process.versions.electron ? { ELECTRON_RUN_AS_NODE: '1' } : {},
    };
  }
  return {
    command: String(T(config.command) || 'npx'),
    args: [...(T(config.args) ?? ['-y', '@leviant-labs/pharol-cli', 'mcp'])],
    extraEnv: {},
  };
}

function readProfile(config) {
  const profile = T(config.profile) ?? CATALOG.defaultProfile;
  return JSON.parse(JSON.stringify(profile));
}

/** Plugin-owned CLI profile, kept out of DSH's user profile patch. */
function syncProfile(profile) {
  const target = profileFile();
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const temporary = `${target}.${process.pid}.tmp`;
  fs.writeFileSync(temporary, `${JSON.stringify(profile, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 });
  try {
    fs.renameSync(temporary, target);
  } catch (error) {
    fs.rmSync(temporary, { force: true });
    throw error;
  }
}

/** Values stay inside the Host process and MCP transport; never in raw plugin config or logs. */
async function credentialEnvironment(ctx) {
  const credentials = ctx.get('credentials');
  const env = {};
  for (const [field, envName] of Object.entries(CATALOG.envKeyMap)) {
    if (!CATALOG.envFields.some((item) => item.userConfigField === field)) continue;
    let resolved;
    if (credentials !== undefined) {
      try {
        resolved = await credentials.resolve(envName);
      } catch {
        resolved = undefined;
      }
    } else {
      const value = process.env[envName]?.trim();
      if (value) resolved = { value };
    }
    if (resolved?.value) {
      // DSH's MCP client resolves the reference at each connection and redacts
      // its value from diagnostics. The template, not the secret, is configured.
      env[envName] = credentials === undefined ? resolved.value : `\${credential:${envName}}`;
    }
  }
  return env;
}

function registerSkill(ctx) {
  const skillPath = path.join(BUNDLE_ROOT, 'skills', 'pharol', 'SKILL.md');
  const source = fs.readFileSync(skillPath, 'utf8');
  const frontmatter = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/u.exec(source);
  if (frontmatter === null) throw new Error('pharol-dsh: bundled skill has no frontmatter');
  const description = /^description:\s*(.*)$/m.exec(frontmatter[1])?.[1]?.trim();
  if (!description) throw new Error('pharol-dsh: bundled skill has no description');
  const body = source.slice(frontmatter[0].length).trim();
  const note = [
    '## DeepSeek Harness tool names',
    '',
    'In this client the server namespace is `pharol`, so the four tools appear as',
    '`mcp__pharol__pharol_search`, `mcp__pharol__pharol_read`, `mcp__pharol__pharol_paper`,',
    'and `mcp__pharol__pharol_config`. References to `pharol_search`, `pharol_read`,',
    '`pharol_paper`, and `pharol_config` below mean those tools. Provider keys and',
    'search policy are managed in Settings → Pharol; never place a key in a query or tool argument.',
    '',
  ].join('\n');
  ctx.skills.register({
    name: 'pharol',
    description,
    source: 'bundled',
    provider: 'pharol-dsh',
    path: skillPath,
    resourceBase: { kind: 'directory', path: path.dirname(skillPath) },
    content: `${note}${body}`,
  });
}

/**
 * Mount the MCP server below DSH's official client host. DSH owns the tools,
 * reconnect policy, stdio transport, validation, and their disposal with this
 * plugin. Credential rotations replace the instance so its environment is fresh.
 */
export async function apply(ctx, config) {
  const host = ctx.get('mcpClientHost');
  if (host === undefined) throw new Error('pharol-dsh: DeepSeek Harness MCP client is not mounted in this profile');
  ctx.inject(['settings'], (inner) => {
    inner.effect(() => inner.settings.configure({ auto: false }, ctx.fiber), 'pharol.settings-presentation');
  });
  ctx.inject(['skills'], (inner) => { registerSkill(inner); });

  const read = () => readProfile(config);
  syncProfile(read());
  ctx.on('settings/document-updated', () => {
    syncProfile(read());
  });
  let instance;
  let stopped = false;
  let generation = 0;
  let lastSignature = '';
  let serial = Promise.resolve();

  async function mount() {
    const env = await credentialEnvironment(ctx);
    const signature = JSON.stringify(Object.entries(env).sort());
    if (signature === lastSignature && instance !== undefined) return;
    const launch = launchSpec(config);
    const startupTimeoutMs = Number(T(config.startupTimeoutMs)) || 30_000;
    const mcpConfig = host.validate({
      transport: 'stdio',
      serverName: 'pharol',
      command: launch.command,
      args: launch.args,
      env: {
        ...env,
        PHAROL_CONFIG_PATH: profileFile(),
        ...launch.extraEnv,
      },
      expandTemplates: true,
      failOnStartupError: true,
      startupTimeoutMs,
      toolLoading: 'eager',
    }, ['pharol']);

    if (instance !== undefined) await instance.dispose();
    instance = undefined;
    if (stopped) return;
    lastSignature = signature;
    const currentGeneration = ++generation;
    const next = host.mount(mcpConfig);
    instance = next;
    try {
      await next.ready;
    } catch (error) {
      if (instance === next) {
        instance = undefined;
        lastSignature = '';
      }
      if (currentGeneration === generation && !stopped) throw error;
    }
  }

  function enqueue() {
    serial = serial.then(async () => {
      if (stopped) return;
      try {
        await mount();
      } catch (error) {
        ctx.logger.warn('pharol-dsh: MCP provider reload failed; the next credential change retries');
      }
    });
    return serial;
  }

  ctx.on('credentials/reference-updated', (ref) => {
    if (typeof ref === 'string' && CREDENTIAL_REFS.has(ref)) {
      lastSignature = '';
      void enqueue();
    }
  });
  ctx.effect(() => async () => {
    stopped = true;
    generation += 1;
    const current = instance;
    instance = undefined;
    return current?.dispose();
  }, 'pharol.mcp-runtime');

  await mount();
}
