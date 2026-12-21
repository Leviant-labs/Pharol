'use strict';

/**
 * Pharol CLI pack smoke test.
 *
 * Builds the CLI, packs `packages/cli`, installs the tarball into a scratch
 * prefix, then exercises the *installed* binary with isolated state:
 *   1. `--version` matches `packages/cli/package.json`
 *   2. `--help` lists search/read/paper/keys/config/mcp
 *   3. `keys list --json` is valid JSON with no raw secrets
 *   4. `config show` exposes `fusion.method`
 *   5. stdio MCP handshake: initialize → silent notifications/initialized →
 *      tools/list (exact 4 tools) → tools/call pharol_config show → exit 0
 *   6. `impit` native binary loads from the installed tree
 *
 * The temp directory is always removed in `finally`.
 */

const assert = require('node:assert/strict');
const { execFileSync, spawn } = require('node:child_process');
const fs = require('node:fs');
const { createRequire } = require('node:module');
const os = require('node:os');
const path = require('node:path');

const repoRoot = path.resolve(__dirname, '..');
const cliPackageJsonPath = path.join(repoRoot, 'packages', 'cli', 'package.json');
const isWindows = process.platform === 'win32';

function log(message) {
  process.stdout.write(`[cli-pack-smoke] ${message}\n`);
}

function resolveNpmCliJs() {
  const candidates = [
    process.env.npm_execpath,
    path.join(path.dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js'),
    path.join(path.dirname(process.execPath), '..', 'lib', 'node_modules', 'npm', 'bin', 'npm-cli.js'),
  ];
  return candidates.find((p) => p && fs.existsSync(p)) || null;
}

/** Invoke npm cleanly without shell interpolation warnings or path-space fragility. */
function runNpm(args, options = {}) {
  const npmCliJs = resolveNpmCliJs();
  if (npmCliJs) {
    return execFileSync(process.execPath, [npmCliJs, ...args], {
      stdio: 'inherit',
      timeout: 600_000,
      ...options,
    });
  }
  return execFileSync(isWindows ? 'npm.cmd' : 'npm', args, {
    stdio: 'inherit',
    timeout: 600_000,
    ...options,
  });
}

function runInstalledCli(cliBin, args, env) {
  return execFileSync(process.execPath, [cliBin, ...args], {
    encoding: 'utf8',
    env,
    timeout: 60_000,
  });
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Minimal NDJSON MCP stdio client: buffers reply lines, resolves waiters by
 * JSON-RPC `id`, and records every raw line so the "no reply to
 * notifications/initialized" assertion can count lines.
 */
function createMcpClient(child) {
  const waiters = [];
  const lines = [];
  let buffer = '';
  let stderrText = '';

  child.stdout.setEncoding('utf8');
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', (chunk) => {
    stderrText += chunk;
  });
  child.stdout.on('data', (chunk) => {
    buffer += chunk;
    let newlineIndex = buffer.indexOf('\n');
    while (newlineIndex !== -1) {
      const rawLine = buffer.slice(0, newlineIndex).trim();
      buffer = buffer.slice(newlineIndex + 1);
      newlineIndex = buffer.indexOf('\n');
      if (!rawLine) continue;
      lines.push(rawLine);
      let message;
      try {
        message = JSON.parse(rawLine);
      } catch {
        continue;
      }
      for (let i = waiters.length - 1; i >= 0; i -= 1) {
        if (waiters[i].id === message.id) {
          const [waiter] = waiters.splice(i, 1);
          waiter.resolve(message);
        }
      }
    }
  });

  return {
    get lineCount() {
      return lines.length;
    },
    get stderrText() {
      return stderrText;
    },
    send(message) {
      child.stdin.write(`${JSON.stringify(message)}\n`);
    },
    waitForId(id, timeoutMs = 15_000) {
      // Already-buffered replies (lines received before the waiter attached).
      for (const rawLine of lines) {
        try {
          const parsed = JSON.parse(rawLine);
          if (parsed && parsed.id === id) return Promise.resolve(parsed);
        } catch {
          // Non-JSON line: keep waiting for a matching reply.
        }
      }
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          reject(new Error(`timed out waiting for MCP reply id=${id}; stderr: ${stderrText}`));
        }, timeoutMs);
        waiters.push({
          id,
          resolve: (message) => {
            clearTimeout(timer);
            resolve(message);
          },
        });
      });
    },
  };
}

async function runMcpSmoke(cliBin, env) {
  const child = spawn(process.execPath, [cliBin, 'mcp'], {
    env,
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  const client = createMcpClient(child);

  const exitPromise = new Promise((resolve) => {
    child.once('exit', (code, signal) => resolve({ code, signal }));
  });

  try {
    client.send({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: {
        protocolVersion: '2024-11-05',
        capabilities: {},
        clientInfo: { name: 'cli-pack-smoke', version: '0.2.0' },
      },
    });
    const initializeReply = await client.waitForId(1);
    assert.equal(initializeReply.jsonrpc, '2.0', 'initialize reply must be JSON-RPC 2.0');
    assert.ok(initializeReply.result, 'initialize reply must carry a result');

    client.send({ jsonrpc: '2.0', method: 'notifications/initialized', params: {} });
    const linesBeforeNotificationWindow = client.lineCount;
    await delay(300);
    assert.equal(
      client.lineCount,
      linesBeforeNotificationWindow,
      'notifications/initialized must not produce a reply line',
    );

    client.send({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} });
    const toolsReply = await client.waitForId(2);
    assert.ok(toolsReply.result, 'tools/list reply must carry a result');
    const toolNames = (toolsReply.result.tools ?? []).map((tool) => tool.name);
    assert.deepEqual(
      [...toolNames].sort(),
      ['pharol_config', 'pharol_paper', 'pharol_read', 'pharol_search'],
      `tools/list must expose exactly the 4 compact tools, got: ${toolNames.join(', ')}`,
    );

    client.send({
      jsonrpc: '2.0',
      id: 3,
      method: 'tools/call',
      params: { name: 'pharol_config', arguments: { action: 'show' } },
    });
    const callReply = await client.waitForId(3);
    assert.equal(callReply.error, undefined, 'pharol_config show must not return an RPC error');
    assert.ok(callReply.result, 'pharol_config show reply must carry a result');
  } finally {
    child.stdin.end();
  }

  const exit = await Promise.race([
    exitPromise,
    delay(10_000).then(() => {
      child.kill('SIGKILL');
      throw new Error(`MCP server did not exit after stdin close; stderr: ${client.stderrText}`);
    }),
  ]);
  assert.equal(exit.code, 0, `MCP server must exit 0 on stdin close, got code=${exit.code} signal=${exit.signal}`);
}

async function main() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pharol-cli-pack-smoke-'));
  try {
    const installDir = path.join(tmp, 'install');
    const dataDir = path.join(tmp, 'data');
    const configPath = path.join(dataDir, 'config.json');
    fs.mkdirSync(dataDir, { recursive: true });

    log('building CLI (npm run build:cli)');
    runNpm(['run', 'build:cli'], { cwd: repoRoot });

    log(`packing packages/cli into ${tmp}`);
    runNpm(['pack', './packages/cli', '--pack-destination', tmp], { cwd: repoRoot });
    const tarballName = fs
      .readdirSync(tmp)
      .filter((name) => name.endsWith('.tgz'))
      .sort()
      .pop();
    assert.ok(tarballName, 'npm pack must produce a .tgz in the temp directory');
    const tarballPath = path.join(tmp, tarballName);

    log(`installing ${tarballName} into ${installDir}`);
    runNpm(['install', '--prefix', installDir, '--no-audit', '--no-fund', tarballPath], {
      cwd: repoRoot,
    });

    const cliBin = path.join(
      installDir,
      'node_modules',
      '@leviant-labs',
      'pharol-cli',
      'dist',
      'cli.js',
    );
    assert.ok(fs.existsSync(cliBin), `installed CLI bin missing: ${cliBin}`);

    const cliEnv = {
      ...process.env,
      PHAROL_DATA_DIR: dataDir,
      PHAROL_CONFIG_PATH: configPath,
    };

    const cliPackage = JSON.parse(fs.readFileSync(cliPackageJsonPath, 'utf8'));

    log('checking --version');
    const versionOut = runInstalledCli(cliBin, ['--version'], cliEnv).trim();
    assert.ok(
      versionOut === cliPackage.version || versionOut.includes(cliPackage.version),
      `--version output "${versionOut}" must match packages/cli/package.json version ${cliPackage.version}`,
    );

    log('checking --help');
    const helpOut = runInstalledCli(cliBin, ['--help'], cliEnv);
    for (const command of ['search', 'read', 'paper', 'keys', 'config', 'mcp']) {
      assert.ok(helpOut.includes(command), `--help must list the "${command}" command`);
    }

    log('checking keys list --json');
    const keysOut = runInstalledCli(cliBin, ['keys', 'list', '--json'], cliEnv);
    const keysParsed = JSON.parse(keysOut);
    assert.ok(keysParsed !== null && typeof keysParsed === 'object', 'keys list --json must emit a JSON object/array');
    assert.doesNotMatch(keysOut, /sk-[A-Za-z0-9_-]{8,}/, 'keys list must not print raw secrets');
    assert.doesNotMatch(keysOut, /ghp_[A-Za-z0-9]{8,}/, 'keys list must not print raw secrets');
    assert.doesNotMatch(keysOut, /Bearer\s+\S+/, 'keys list must not print raw secrets');

    log('checking config show');
    const configOut = runInstalledCli(cliBin, ['config', 'show'], cliEnv);
    const profile = JSON.parse(configOut);
    assert.ok(
      profile && profile.fusion && typeof profile.fusion.method === 'string' && profile.fusion.method.length > 0,
      'config show must expose fusion.method',
    );

    log('checking plugin print-config --json');
    const pluginOut = runInstalledCli(cliBin, ['plugin', 'print-config', '--json'], cliEnv);
    const pluginCfg = JSON.parse(pluginOut);
    assert.ok(pluginCfg.mcpServers && pluginCfg.mcpServers.pharol, 'plugin print-config must emit mcpServers.pharol');

    log('checking stdio MCP handshake and 4-tool surface');
    await runMcpSmoke(cliBin, cliEnv);

    log('checking installed impit native binary');
    const impitProbe = [
      'const { createRequire } = require("node:module");',
      'const assert = require("node:assert/strict");',
      'const req = createRequire(process.argv[1]);',
      'const impitModule = req("impit");',
      'const Impit = impitModule.Impit || impitModule.default || impitModule;',
      'assert.equal(typeof Impit, "function", "impit must export the Impit constructor");',
      'const client = new Impit({ browser: "chrome142", timeout: 1000 });',
      'assert.ok(client, "new Impit({ browser: \\"chrome142\\", timeout: 1000 }) must succeed");',
    ].join(' ');
    execFileSync(process.execPath, ['-e', impitProbe, path.join(installDir, 'package.json')], {
      stdio: 'inherit',
    });

    log(`checking platform installer (${isWindows ? 'install.ps1' : 'install.sh'})`);
    const installerInstallDir = path.join(tmp, 'installer-prefix');
    const installerBinDir = path.join(tmp, 'installer-bin');
    const installerEnv = {
      ...cliEnv,
      PHAROL_TARBALL_PATH: tarballPath,
      PHAROL_INSTALL_DIR: installerInstallDir,
      PHAROL_BIN_DIR: installerBinDir,
      PHAROL_NO_MODIFY_PATH: '1',
    };
    if (isWindows) {
      const psExe = (() => {
        for (const candidate of ['pwsh.exe', 'powershell.exe']) {
          try {
            execFileSync(candidate, ['-NoProfile', '-Command', 'exit 0'], { stdio: 'ignore' });
            return candidate;
          } catch {
            // try next
          }
        }
        throw new Error('Neither pwsh.exe nor powershell.exe found for install.ps1 smoke test');
      })();
      execFileSync(
        psExe,
        ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(repoRoot, 'install.ps1')],
        { env: installerEnv, stdio: 'inherit', timeout: 180_000 },
      );
      const shimCmd = path.join(installerBinDir, 'pharol.cmd');
      assert.ok(fs.existsSync(shimCmd), `install.ps1 must create shim: ${shimCmd}`);
      const instVer = execFileSync('cmd.exe', ['/d', '/s', '/c', shimCmd, '--version'], {
        encoding: 'utf8',
        env: installerEnv,
        timeout: 60_000,
      }).trim();
      assert.equal(instVer, cliPackage.version, 'install.ps1 shim --version must match package version');
      const instPlugin = JSON.parse(
        execFileSync('cmd.exe', ['/d', '/s', '/c', shimCmd, 'plugin', 'print-config', '--json'], {
          encoding: 'utf8',
          env: installerEnv,
          timeout: 60_000,
        }),
      );
      assert.ok(
        instPlugin.mcpServers && instPlugin.mcpServers.pharol,
        'install.ps1 shim plugin print-config must emit mcpServers.pharol',
      );
    } else {
      const installShPath = path.join(repoRoot, 'install.sh');
      const rawSh = fs.readFileSync(installShPath);
      assert.ok(!rawSh.includes(13), 'install.sh must use LF line endings (no CR bytes)');
      execFileSync('sh', ['-n', installShPath], { stdio: 'inherit' });
      execFileSync('sh', [installShPath], { env: installerEnv, stdio: 'inherit', timeout: 180_000 });
      const shimBin = path.join(installerBinDir, 'pharol');
      assert.ok(fs.existsSync(shimBin), `install.sh must create shim: ${shimBin}`);
      const instVer = execFileSync(shimBin, ['--version'], {
        encoding: 'utf8',
        env: installerEnv,
        timeout: 60_000,
      }).trim();
      assert.equal(instVer, cliPackage.version, 'install.sh shim --version must match package version');
      const instPlugin = JSON.parse(
        execFileSync(shimBin, ['plugin', 'print-config', '--json'], {
          encoding: 'utf8',
          env: installerEnv,
          timeout: 60_000,
        }),
      );
      assert.ok(
        instPlugin.mcpServers && instPlugin.mcpServers.pharol,
        'install.sh shim plugin print-config must emit mcpServers.pharol',
      );
    }

    log('all smoke checks passed');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
}

main().catch((error) => {
  process.stderr.write(`[cli-pack-smoke] failed: ${error instanceof Error ? error.stack || error.message : String(error)}\n`);
  process.exitCode = 1;
});
