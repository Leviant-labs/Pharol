const {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
} = require('node:fs');
const { dirname, relative, resolve } = require('node:path');

const root = resolve(__dirname, '..');
const packageDir = resolve(root, 'packages/cli');
const sourceRoot = resolve(packageDir, 'source');

const rootSources = [
  'browser-transport',
  'cli',
  'instant-tools',
  'mcp-server',
  'mcp-stdio',
  'mcp-tools',
  'news-service',
  'openalex',
  'paper-tools',
  'provider-config',
  'reader-service',
  'search-engine',
  'search-types',
  'server-cache',
  'server-search',
  'suggest-service',
  'ui-launcher',
  'weather-service',
];

const recursiveDirs = ['providers', 'search'];

const FORBIDDEN_MODULES = new Set([
  'web-engines',
  'utils',
  'local-storage',
  'provider-credentials',
  'user-provider-headers',
]);

function copy(source, destination) {
  const target = resolve(packageDir, destination);
  mkdirSync(dirname(target), { recursive: true });
  copyFileSync(resolve(root, source), target);
}

function copyTree(srcDir, destDir) {
  for (const entry of readdirSync(srcDir, { withFileTypes: true })) {
    const srcPath = resolve(srcDir, entry.name);
    const destPath = resolve(destDir, entry.name);
    if (entry.isDirectory()) {
      copyTree(srcPath, destPath);
    } else if (entry.name.endsWith('.ts') && !entry.name.endsWith('.test.ts')) {
      mkdirSync(dirname(destPath), { recursive: true });
      copyFileSync(srcPath, destPath);
    }
  }
}

function collectTsFiles(dir) {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = resolve(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...collectTsFiles(full));
    } else if (entry.name.endsWith('.ts')) {
      out.push(full);
    }
  }
  return out;
}

function verifyStagedImports(libDir) {
  const importRegex = /(?:from\s+|import\s*\(\s*|import\s+)['"]([^'"]+)['"]/g;
  const violations = [];

  for (const filePath of collectTsFiles(libDir)) {
    const content = readFileSync(filePath, 'utf8');
    let match;
    while ((match = importRegex.exec(content)) !== null) {
      const spec = match[1];
      if (spec.startsWith('@/')) {
        violations.push(`${relative(packageDir, filePath)}: disallowed path alias "${spec}"`);
        continue;
      }
      if (spec.startsWith('.')) {
        const cleaned = spec.replace(/\.(?:[cm]?js|tsx?)$/i, '');
        const resolved = resolve(dirname(filePath), cleaned);
        const relFromLib = relative(libDir, resolved).replace(/\\/g, '/');
        if (!relFromLib.includes('/') && FORBIDDEN_MODULES.has(relFromLib)) {
          violations.push(`${relative(packageDir, filePath)}: forbidden CLI import "${spec}"`);
        }
      }
    }
  }

  if (violations.length > 0) {
    throw new Error(`CLI staging import verification failed:\n${violations.join('\n')}`);
  }
}

// Wipe previous staged sources so removed modules cannot persist across builds.
rmSync(sourceRoot, { recursive: true, force: true });

// Stage allowlisted root TypeScript modules plus recursive provider/search modules (excluding tests).
// Newer modules (mcp-server/mcp-stdio/suggest-service/weather-service) land in companion slices;
// skip absent sources so this branch still stages cleanly before integration.
for (const name of rootSources) {
  const sourcePath = resolve(root, `lib/${name}.ts`);
  if (!existsSync(sourcePath)) {
    console.warn(`stage-cli: skipping missing optional source lib/${name}.ts`);
    continue;
  }
  copy(`lib/${name}.ts`, `source/lib/${name}.ts`);
}
for (const dir of recursiveDirs) {
  copyTree(resolve(root, 'lib', dir), resolve(sourceRoot, 'lib', dir));
}

verifyStagedImports(resolve(sourceRoot, 'lib'));

for (const project of ['searxng', 'paper-search']) {
  for (const name of ['LICENSE', 'NOTICE.md']) {
    const file = `third_party/${project}/${name}`;
    copy(file, file);
  }
}

if (existsSync(resolve(root, 'LICENSE'))) {
  copy('LICENSE', 'LICENSE');
}

// Stage the plugin bundle shipped inside the npm tarball (`pharol plugin install`).
// Wipe previous staged copies so removed assets cannot persist across builds.
const pluginDest = resolve(packageDir, 'plugin');
rmSync(pluginDest, { recursive: true, force: true });

const pluginFiles = [
  'plugin.json',
  'mcp_config.json',
  'README.md',
  'rules/AGENTS.md',
  'skills/pharol/SKILL.md',
  'skills/pharol/references/operators-and-engines.md',
];

for (const file of pluginFiles) {
  copy(`packages/plugin/${file}`, `plugin/${file}`);
}

// DSH installs its bundle from an unpacked folder, not from an MCP JSON block.
const dshFiles = [
  'package.json', 'index.js', 'client.js', 'menu.js', 'cordis.patch.yml', 'provider-catalog.json',
  'icon.svg', 'README.md', 'docs/DETAIL.md', 'locale/en.json', 'locale/zh.json',
  'skills/pharol/SKILL.md', 'skills/pharol/references/operators-and-engines.md',
];
for (const rel of dshFiles) {
  copy(`packages/dsh-plugin/${rel}`, `plugin/dsh/${rel}`);
}
