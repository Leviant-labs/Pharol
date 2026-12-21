'use strict';

const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const repoRoot = path.resolve(__dirname, '..');
const isWindows = process.platform === 'win32';

function log(message) {
  process.stdout.write(`[install-cli] ${message}\n`);
}

function resolveNpmCliJs() {
  const candidates = [
    process.env.npm_execpath,
    path.join(path.dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js'),
    path.join(path.dirname(process.execPath), '..', 'lib', 'node_modules', 'npm', 'bin', 'npm-cli.js'),
  ];
  return candidates.find((p) => p && fs.existsSync(p)) || null;
}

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

function getNpmOutput(args) {
  const npmCliJs = resolveNpmCliJs();
  if (npmCliJs) {
    return execFileSync(process.execPath, [npmCliJs, ...args], {
      encoding: 'utf8',
      timeout: 60_000,
    }).trim();
  }
  return execFileSync(isWindows ? 'npm.cmd' : 'npm', args, {
    encoding: 'utf8',
    timeout: 60_000,
  }).trim();
}

function isDirInPath(dir) {
  const norm = (p) => path.resolve(p).replace(/[\\/]+$/, '');
  const target = isWindows ? norm(dir).toLowerCase() : norm(dir);
  const sep = isWindows ? ';' : ':';
  return (process.env.PATH || '')
    .split(sep)
    .filter(Boolean)
    .some((entry) => {
      const candidate = isWindows ? norm(entry).toLowerCase() : norm(entry);
      return candidate === target;
    });
}

function main() {
  log('staging CLI sources and plugin bundle');
  execFileSync(process.execPath, [path.join(repoRoot, 'scripts', 'stage-cli.cjs')], {
    cwd: repoRoot,
    stdio: 'inherit',
  });

  log('compiling CLI TypeScript');
  const tscBin = path.join(repoRoot, 'node_modules', 'typescript', 'bin', 'tsc');
  execFileSync(process.execPath, [tscBin, '-p', path.join(repoRoot, 'packages', 'cli', 'tsconfig.build.json')], {
    cwd: repoRoot,
    stdio: 'inherit',
  });

  if (!isWindows) {
    const cliEntry = path.join(repoRoot, 'packages', 'cli', 'dist', 'cli.js');
    fs.chmodSync(cliEntry, 0o755);
  }

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pharol-install-local-'));
  try {
    log('packing packages/cli');
    runNpm(['pack', './packages/cli', '--pack-destination', tmp], { cwd: repoRoot });
    const tarballName = fs
      .readdirSync(tmp)
      .filter((name) => name.endsWith('.tgz'))
      .sort()
      .pop();
    if (!tarballName) {
      throw new Error('npm pack did not produce a .tgz tarball');
    }
    const tarballPath = path.join(tmp, tarballName);

    log(`installing ${tarballName} globally`);
    runNpm(['install', '-g', '--no-audit', '--no-fund', tarballPath], { cwd: repoRoot });

    const prefix = getNpmOutput(['prefix', '-g']);
    const globalBinDir = isWindows ? prefix : path.join(prefix, 'bin');
    let binPath = path.join(globalBinDir, isWindows ? 'pharol.cmd' : 'pharol');

    if (!isDirInPath(globalBinDir)) {
      const localBin = path.join(os.homedir(), '.local', 'bin');
      if (!isWindows && fs.existsSync(localBin) && isDirInPath(localBin)) {
        const symlinkPath = path.join(localBin, 'pharol');
        fs.rmSync(symlinkPath, { force: true });
        fs.symlinkSync(binPath, symlinkPath);
        log(`linked ${symlinkPath} -> ${binPath} (already on PATH)`);
        binPath = symlinkPath;
      } else {
        log(`note: ${globalBinDir} is not currently on PATH.`);
        if (isWindows) {
          log(`Add it with PowerShell: [Environment]::SetEnvironmentVariable('Path', [Environment]::GetEnvironmentVariable('Path','User') + ';${globalBinDir}', 'User')`);
        } else {
          log(`Add it to your shell profile: export PATH="${globalBinDir}:$PATH"`);
        }
      }
    }

    const version = execFileSync(
      isWindows ? 'cmd.exe' : binPath,
      isWindows ? ['/d', '/s', '/c', binPath, '--version'] : ['--version'],
      { encoding: 'utf8', timeout: 30_000 },
    ).trim();

    log(`installed pharol ${version} at ${binPath}`);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
}

try {
  main();
} catch (error) {
  process.stderr.write(`[install-cli] failed: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
}
