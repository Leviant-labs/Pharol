import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { resolveDataDir } from './search/storage';

const DEFAULT_REPO_URL = 'https://github.com/Leviant-labs/Pharol.git';
const READY_TIMEOUT_MS = 45_000;
const READY_POLL_INTERVAL_MS = 250;

export type UiSourceKind = 'explicit' | 'env' | 'cwd' | 'repo' | 'managed';

export interface ResolvedUiApp {
  appDir: string;
  source: UiSourceKind;
  exists: boolean;
}

export interface UiCommandOptions {
  port: number;
  host: string;
  dir?: string;
  dev: boolean;
  rebuild: boolean;
  update: boolean;
  open: boolean;
  dryRun: boolean;
  json: boolean;
  cliVersion: string;
}

export function isPharolWebCheckout(dir: string): boolean {
  try {
    const pkgPath = path.join(dir, 'package.json');
    const pagePath = path.join(dir, 'app', 'page.tsx');
    if (!fs.existsSync(pkgPath) || !fs.existsSync(pagePath)) return false;
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8')) as { name?: unknown };
    return pkg.name === 'pharol';
  } catch {
    return false;
  }
}

export function resolveUiAppDir(options?: {
  explicitDir?: string;
  cwd?: string;
  cliDir?: string;
  env?: Record<string, string | undefined>;
}): ResolvedUiApp {
  const env = options?.env ?? process.env;
  const cwd = options?.cwd ?? process.cwd();
  const cliDir = options?.cliDir ?? __dirname;

  if (options?.explicitDir !== undefined) {
    const resolved = path.resolve(cwd, options.explicitDir);
    if (!isPharolWebCheckout(resolved)) {
      throw new Error(`--dir does not point to a Pharol web app checkout: ${resolved}`);
    }
    return { appDir: resolved, source: 'explicit', exists: true };
  }

  const envDir = env.PHAROL_WEB_DIR?.trim();
  if (envDir) {
    const resolved = path.resolve(cwd, envDir);
    if (!isPharolWebCheckout(resolved)) {
      throw new Error(`PHAROL_WEB_DIR does not point to a Pharol web app checkout: ${resolved}`);
    }
    return { appDir: resolved, source: 'env', exists: true };
  }

  let cursor = path.resolve(cwd);
  for (;;) {
    if (isPharolWebCheckout(cursor)) {
      return { appDir: cursor, source: 'cwd', exists: true };
    }
    const parent = path.dirname(cursor);
    if (parent === cursor) break;
    cursor = parent;
  }

  const repoCandidates = [
    path.resolve(cliDir, '..'),
    path.resolve(cliDir, '../..'),
    path.resolve(cliDir, '../../..'),
  ];
  for (const candidate of repoCandidates) {
    if (isPharolWebCheckout(candidate)) {
      return { appDir: candidate, source: 'repo', exists: true };
    }
  }

  const dataDir = env.PHAROL_DATA_DIR?.trim() || resolveDataDir();
  const managedDir = path.join(dataDir, 'web');
  return {
    appDir: managedDir,
    source: 'managed',
    exists: isPharolWebCheckout(managedDir),
  };
}

function scanForStandaloneServer(dir: string, depth: number): string | null {
  if (depth < 0) return null;
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return null;
  }

  for (const entry of entries) {
    if (entry.isFile() && entry.name === 'server.js') {
      return path.join(dir, entry.name);
    }
  }

  for (const entry of entries) {
    if (!entry.isDirectory() || entry.name === 'node_modules' || entry.name === '.next') {
      continue;
    }
    const nested = scanForStandaloneServer(path.join(dir, entry.name), depth - 1);
    if (nested) return nested;
  }

  return null;
}

export function findStandaloneServer(appDir: string): string | null {
  const standaloneDir = path.join(appDir, '.next', 'standalone');
  const direct = path.join(standaloneDir, 'server.js');
  if (fs.existsSync(direct)) return direct;
  return scanForStandaloneServer(standaloneDir, 4);
}

export function syncStandaloneAssets(appDir: string, serverJsPath: string): void {
  const serverDir = path.dirname(serverJsPath);
  const srcStatic = path.join(appDir, '.next', 'static');
  if (fs.existsSync(srcStatic)) {
    const destStatic = path.join(serverDir, '.next', 'static');
    fs.mkdirSync(path.dirname(destStatic), { recursive: true });
    fs.cpSync(srcStatic, destStatic, { recursive: true, force: true });
  }

  const srcPublic = path.join(appDir, 'public');
  if (fs.existsSync(srcPublic)) {
    const destPublic = path.join(serverDir, 'public');
    fs.cpSync(srcPublic, destPublic, { recursive: true, force: true });
  }
}

export function formatUiUrl(host: string, port: number): string {
  const normalizedHost = host.includes(':') && !host.startsWith('[') ? `[${host}]` : host;
  return `http://${normalizedHost}:${port}`;
}

export async function probePharolCapabilities(baseUrl: string, timeoutMs = 500): Promise<boolean> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${baseUrl}/api/capabilities`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
    if (!res.ok) return false;
    const data = (await res.json()) as { mcpEndpoint?: unknown; envKeysActive?: unknown };
    return (
      data !== null &&
      typeof data === 'object' &&
      data.mcpEndpoint === '/api/mcp' &&
      data.envKeysActive !== null &&
      typeof data.envKeysActive === 'object'
    );
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

export async function isPortBusy(host: string, port: number, timeoutMs = 300): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    const socket = net.createConnection({ host, port });
    let settled = false;
    const finish = (busy: boolean) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve(busy);
    };
    socket.setTimeout(timeoutMs);
    socket.once('connect', () => finish(true));
    socket.once('timeout', () => finish(false));
    socket.once('error', () => finish(false));
  });
}

export function openBrowserUrl(url: string): boolean {
  try {
    let child;
    if (process.platform === 'win32') {
      const comspec = process.env.ComSpec || 'cmd.exe';
      child = spawn(comspec, ['/d', '/s', '/c', 'start', '', url], {
        detached: true,
        stdio: 'ignore',
        windowsHide: true,
      });
    } else if (process.platform === 'darwin') {
      child = spawn('open', [url], { detached: true, stdio: 'ignore' });
    } else {
      child = spawn('xdg-open', [url], { detached: true, stdio: 'ignore' });
    }
    child.on('error', () => {
      // non-fatal if browser launcher is unavailable
    });
    child.unref();
    return true;
  } catch {
    return false;
  }
}

function resolveNpmCliJs(): string | null {
  const candidates = [
    process.env.npm_execpath,
    path.join(path.dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js'),
    path.join(path.dirname(process.execPath), '..', 'lib', 'node_modules', 'npm', 'bin', 'npm-cli.js'),
  ];
  return candidates.find((p) => p && fs.existsSync(p)) || null;
}

function runNpmSync(args: string[], cwd: string, extraEnv?: Record<string, string | undefined>): void {
  const env = { ...process.env, ...extraEnv };
  const npmCliJs = resolveNpmCliJs();
  const result = npmCliJs
    ? spawnSync(process.execPath, [npmCliJs, ...args], { cwd, env, stdio: 'inherit' })
    : spawnSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', args, { cwd, env, stdio: 'inherit' });
  if (result.error) {
    throw result.error;
  }
  if (result.status !== 0) {
    throw new Error(`npm ${args.join(' ')} exited with status ${String(result.status)}`);
  }
}

function ensureGitAvailable(): void {
  const res = spawnSync('git', ['--version'], { stdio: 'ignore' });
  if (res.error || res.status !== 0) {
    throw new Error('Git is required to bootstrap the Pharol web UI into ~/.pharol/web. Install Git or pass --dir <path>.');
  }
}

function runGitSync(args: string[], cwd?: string): number {
  const res = spawnSync('git', args, { cwd, stdio: 'inherit' });
  if (res.error) throw res.error;
  return res.status ?? 1;
}

function installWebDeps(appDir: string): void {
  const hasLockfile = fs.existsSync(path.join(appDir, 'package-lock.json'));
  process.stderr.write(`Installing web UI dependencies in ${appDir}...\n`);
  runNpmSync([hasLockfile ? 'ci' : 'install', '--no-audit', '--no-fund'], appDir);
}

export function bootstrapManagedWebApp(
  appDir: string,
  options: { update?: boolean; version?: string; repoUrl?: string } = {}
): void {
  ensureGitAvailable();
  const repoUrl = options.repoUrl || DEFAULT_REPO_URL;
  const tagRef = options.version ? `v${options.version.replace(/^v/, '')}` : undefined;

  if (!isPharolWebCheckout(appDir)) {
    fs.mkdirSync(path.dirname(appDir), { recursive: true });
    process.stderr.write(`Downloading Pharol web UI into ${appDir}...\n`);
    let cloned = false;
    if (tagRef) {
      cloned = runGitSync(['clone', '--depth', '1', '--branch', tagRef, repoUrl, appDir]) === 0;
      if (!cloned) {
        fs.rmSync(appDir, { recursive: true, force: true });
      }
    }
    if (!cloned) {
      const mainStatus = runGitSync(['clone', '--depth', '1', '--branch', 'main', repoUrl, appDir]);
      if (mainStatus !== 0) {
        throw new Error(`Failed to clone Pharol web UI from ${repoUrl}`);
      }
    }
  } else if (options.update) {
    process.stderr.write(`Updating Pharol web UI in ${appDir}...\n`);
    if (runGitSync(['-C', appDir, 'fetch', '--depth', '1', 'origin', 'main']) !== 0) {
      throw new Error(`Failed to fetch updates in ${appDir}`);
    }
    if (runGitSync(['-C', appDir, 'reset', '--hard', 'origin/main']) !== 0) {
      throw new Error(`Failed to reset ${appDir} to origin/main`);
    }
  }

  if (!fs.existsSync(path.join(appDir, 'node_modules')) || options.update) {
    installWebDeps(appDir);
  }
}

async function waitForUiReady(
  url: string,
  childExited: () => boolean,
  timeoutMs = READY_TIMEOUT_MS
): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (childExited()) return false;
    if (await probePharolCapabilities(url, 800)) return true;
    await new Promise((resolve) => setTimeout(resolve, READY_POLL_INTERVAL_MS));
  }
  return false;
}

export async function runUiCommand(options: UiCommandOptions): Promise<number> {
  const resolved = resolveUiAppDir({ explicitDir: options.dir });
  const url = formatUiUrl(options.host, options.port);
  const mode = options.dev ? 'dev' : 'prod';
  const needsBootstrap = !resolved.exists;
  const needsBuild =
    !options.dev &&
    (needsBootstrap ||
      options.rebuild ||
      options.update ||
      !fs.existsSync(path.join(resolved.appDir, '.next', 'BUILD_ID')) ||
      !findStandaloneServer(resolved.appDir));

  if (options.dryRun) {
    const summary = {
      appDir: resolved.appDir,
      source: resolved.source,
      exists: resolved.exists,
      mode,
      host: options.host,
      port: options.port,
      url,
      needsBootstrap,
      needsBuild,
    };
    if (options.json) {
      process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`);
    } else {
      process.stdout.write(
        `App dir: ${summary.appDir} (${summary.source}, exists: ${summary.exists})\n` +
          `Mode:    ${summary.mode}\n` +
          `URL:     ${summary.url}\n` +
          `Actions: bootstrap=${summary.needsBootstrap}, build=${summary.needsBuild}\n`
      );
    }
    return 0;
  }

  if (await probePharolCapabilities(url, 500)) {
    if (options.json) {
      process.stdout.write(`${JSON.stringify({ status: 'already-running', url, appDir: resolved.appDir })}\n`);
    } else {
      process.stdout.write(`Pharol Web UI is already running at ${url}\n`);
    }
    if (options.open) openBrowserUrl(url);
    return 0;
  }

  if (await isPortBusy(options.host, options.port)) {
    process.stderr.write(
      `pharol: port ${options.port} on ${options.host} is already in use; try pharol ui --port ${options.port + 1}\n`
    );
    return 1;
  }

  if (needsBootstrap || (options.update && resolved.source === 'managed')) {
    bootstrapManagedWebApp(resolved.appDir, {
      update: options.update,
      version: options.cliVersion,
    });
  }

  const nextDir = path.join(resolved.appDir, '.next');
  let child;

  if (options.dev) {
    const nextBin = path.join(resolved.appDir, 'node_modules', 'next', 'dist', 'bin', 'next');
    if (!fs.existsSync(nextBin)) {
      installWebDeps(resolved.appDir);
    }
    if (!fs.existsSync(nextBin)) {
      throw new Error(`Next.js binary not found at ${nextBin}`);
    }
    if (fs.existsSync(path.join(nextDir, 'BUILD_ID'))) {
      fs.rmSync(nextDir, { recursive: true, force: true });
    }
    child = spawn(
      process.execPath,
      [nextBin, 'dev', '-p', String(options.port), '-H', options.host],
      {
        cwd: resolved.appDir,
        env: { ...process.env, NEXT_TELEMETRY_DISABLED: '1' },
        stdio: 'inherit',
      }
    );
  } else {
    const shouldBuild =
      needsBuild ||
      !findStandaloneServer(resolved.appDir) ||
      !fs.existsSync(path.join(nextDir, 'static'));
    if (shouldBuild) {
      if (!fs.existsSync(path.join(resolved.appDir, 'node_modules'))) {
        installWebDeps(resolved.appDir);
      }
      if (fs.existsSync(nextDir)) {
        fs.rmSync(nextDir, { recursive: true, force: true });
      }
      process.stderr.write(`Building Pharol web UI in ${resolved.appDir}...\n`);
      runNpmSync(['run', 'build'], resolved.appDir, { NEXT_TELEMETRY_DISABLED: '1' });
    }
    const serverJs = findStandaloneServer(resolved.appDir);
    if (!serverJs) {
      throw new Error(
        `Standalone server not found under ${path.join(nextDir, 'standalone')}. Verify next.config.ts sets output: 'standalone'.`
      );
    }
    syncStandaloneAssets(resolved.appDir, serverJs);
    child = spawn(process.execPath, [serverJs], {
      cwd: path.dirname(serverJs),
      env: {
        ...process.env,
        PORT: String(options.port),
        HOSTNAME: options.host,
        NEXT_TELEMETRY_DISABLED: '1',
      },
      stdio: 'inherit',
    });
  }

  let exited = false;
  let intentionalStop = false;
  const exitPromise = new Promise<number>((resolve) => {
    child.once('error', (err) => {
      exited = true;
      process.stderr.write(`pharol: ui failed to start: ${err.message}\n`);
      resolve(1);
    });
    child.once('exit', (code, signal) => {
      exited = true;
      if (intentionalStop || signal === 'SIGINT' || signal === 'SIGTERM') {
        resolve(0);
      } else {
        resolve(code ?? 1);
      }
    });
  });

  const forwardSignal = (sig: NodeJS.Signals) => {
    intentionalStop = true;
    if (!exited && child.pid) {
      try {
        child.kill(sig);
      } catch {
        // already exited
      }
    }
  };
  process.once('SIGINT', () => forwardSignal('SIGINT'));
  process.once('SIGTERM', () => forwardSignal('SIGTERM'));

  const ready = await waitForUiReady(url, () => exited);
  if (ready) {
    if (options.json) {
      process.stdout.write(`${JSON.stringify({ status: 'ready', url, mode, appDir: resolved.appDir })}\n`);
    } else {
      process.stdout.write(`Pharol Web UI ready at ${url}\n`);
    }
    if (options.open) {
      openBrowserUrl(url);
    }
  } else if (!exited) {
    process.stderr.write(`pharol: timed out waiting for Pharol Web UI at ${url}\n`);
  }

  return exitPromise;
}
