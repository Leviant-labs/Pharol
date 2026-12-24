import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { DEFAULT_SEARCH_PROFILE, validateProfileForWrite } from '../../lib/search/profile-schema.ts';
import { SEARX_MCP_TOOLS } from '../../lib/mcp-tools.ts';
import { applyProfileAction } from './menu.js';
import { buildCatalog } from '../../scripts/generate-dsh-catalog.mjs';

const dir = path.dirname(fileURLToPath(import.meta.url));
const read = (name: string) => fs.readFileSync(path.join(dir, name), 'utf8');
const manifest = JSON.parse(read('package.json'));
const catalog = JSON.parse(read('provider-catalog.json'));
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value));

test('DSH bundle manifest is a native client+host bundle with no DSH runtime dependency', () => {
  assert.equal(manifest.name, '@leviant-labs/pharol-dsh');
  assert.equal(manifest.private, undefined);
  assert.equal(manifest.exports['.'], './index.js');
  assert.equal(manifest.exports['./client'], './client.js');
  assert.equal(manifest.dsh.bundle.patch, './cordis.patch.yml');
  assert.equal(manifest.dsh.client.platform, 'web');
  assert.ok(manifest.dsh.client.inject.includes('@deepseek-ai/dsh-client-locale'));
  assert.ok(manifest.dsh.client.inject.includes('@deepseek-ai/dsh-api-remotes'));
  assert.match(manifest.engines.dsh, /0\.3\.0-rc\.5/);
  assert.equal(read('cordis.patch.yml'), "- insert:\n    - id: pharol\n      name: '@leviant-labs/pharol-dsh'\n");
  const host = read('index.js');
  assert.doesNotMatch(host, /from\s+['"]@deepseek-ai\//);
  assert.doesNotMatch(host, /require\(['"]@deepseek-ai\//);
  for (const file of ['index.js', 'client.js', 'menu.js', 'icon.svg', 'README.md', 'docs/DETAIL.md', 'locale/en.json', 'locale/zh.json', 'skills/pharol/SKILL.md', 'skills/pharol/references/operators-and-engines.md']) {
    assert.ok(fs.existsSync(path.join(dir, file)), `missing packaged asset ${file}`);
  }
});

test('DSH provider catalog stays in lockstep with manifest, profile defaults and public tool schemas', () => {
  assert.deepEqual(catalog, buildCatalog());
  assert.equal(catalog.defaultProfile.categories.all.aiPool.strategy, 'keyless-first');
  assert.equal(catalog.tools.length, 4);
  assert.deepEqual(catalog.tools.map((t: { name: string }) => t.name), SEARX_MCP_TOOLS.map((t) => t.name));
  assert.deepEqual(catalog.tools.map((t: { description: string }) => t.description), SEARX_MCP_TOOLS.map((t) => t.description));
  assert.deepEqual(catalog.envKeyMap, {
    keenableApiKey: 'KEENABLE_API_KEY', jinaApiKey: 'JINA_API_KEY', tavilyApiKey: 'TAVILY_API_KEY',
    firecrawlApiKey: 'FIRECRAWL_API_KEY', exaApiKey: 'EXA_API_KEY', youApiKey: 'YOU_API_KEY',
    parallelApiKey: 'PARALLEL_API_KEY', tinyfishApiKey: 'TINYFISH_API_KEY', marginaliaApiKey: 'MARGINALIA_API_KEY',
    githubToken: 'GITHUB_TOKEN', context7ApiKey: 'CONTEXT7_API_KEY', openAlexApiKey: 'OPENALEX_API_KEY',
    semanticScholarApiKey: 'SEMANTIC_SCHOLAR_API_KEY', coreApiKey: 'CORE_API_KEY',
  });
});

test('DSH browser bundle uses only baseline React and its module-loader wrapper', () => {
  const client = read('client.js');
  assert.match(client, /^window\.__ModuleLoader__\.load\(\{\s*id: "@leviant-labs\/pharol-dsh"/);
  assert.match(client, /require\("react"\)/);
  assert.match(client, /require\("react"\)/);
  assert.doesNotMatch(client, /require\("react-dom/);
  assert.doesNotMatch(client, /require\(["']@deepseek-ai\//);
  assert.doesNotMatch(client, /require\(["']node:/);
  // The reader chips are chain edits: they must use setChain, not the scalar
  // setField action, which deliberately rejects provider lists.
  assert.match(client, /setChain\("standardChain", toggleInList/);
  assert.doesNotMatch(client, /setField\("reader\.standardChain"/);
  for (const label of ['Confirm category restore', 'Confirm reader restore', 'Confirm full restore']) {
    assert.ok(client.includes(label), `reset confirmation is missing ${label}`);
  }
  for (const label of ['settings.section', 'settings.section.icon', 'include:pharol', 'credentials']) {
    assert.ok(client.includes(label), `client registration is missing ${label}`);
  }
  assert.doesNotMatch(read('src/index.js'), /configTool\(|pharol.config-tool/);
});

test('DSH bundled skill is synced with the shared skill and teaches prefixed tools', () => {
  const shared = fs.readFileSync(path.join(dir, '..', 'plugin', 'skills', 'pharol', 'SKILL.md'), 'utf8');
  assert.equal(read('skills/pharol/SKILL.md'), shared);
  assert.equal(
    read('skills/pharol/references/operators-and-engines.md'),
    fs.readFileSync(path.join(dir, '..', 'plugin', 'skills', 'pharol', 'references', 'operators-and-engines.md'), 'utf8'),
  );
  for (const name of ['pharol_search', 'pharol_read', 'pharol_paper', 'pharol_config']) {
    assert.ok(shared.includes(name));
  }
  const host = read('src/index.js');
  for (const name of ['mcp__pharol__pharol_search', 'mcp__pharol__pharol_read', 'mcp__pharol__pharol_paper', 'mcp__pharol__pharol_config']) {
    assert.ok(host.includes(name), `skill wrapper does not map ${name}`);
  }
  assert.match(read('locale/en.json'), /Settings → Pharol/);
  assert.ok(read('locale/zh.json').includes('Pharol'));
});

test('settings actions round-trip a valid merge-safe profile and reject unsafe or unknown edits', () => {
  const base = clone(catalog.defaultProfile);
  let profile = applyProfileAction(base, { action: 'setField', path: 'fusion.method', value: 'consensus' }, catalog);
  assert.equal(profile.fusion.method, 'consensus');
  assert.equal(DEFAULT_SEARCH_PROFILE.fusion.method, 'rrf', 'defaults must not be mutated');
  profile = applyProfileAction(profile, { action: 'setField', path: 'categories.code.aiPool.slots', value: 2 }, catalog);
  assert.equal(profile.categories.code.aiPool.slots, 2);
  assert.deepEqual(validateProfileForWrite(profile), profile);
  profile = applyProfileAction(profile, { action: 'setProviderEnabled', category: 'code', provider: 'gitmcp', enabled: true }, catalog);
  assert.ok(profile.categories.code.activeEngines.includes('gitmcp'));
  profile = applyProfileAction(profile, { action: 'setProviderEnabled', category: 'code', provider: 'gitmcp', enabled: false }, catalog);
  assert.ok(!profile.categories.code.activeEngines.includes('gitmcp'));
  profile = applyProfileAction(profile, { action: 'setChain', category: 'code', field: 'tier1Chain', value: ['Exa', 'exa', 'parallel'] }, catalog);
  assert.deepEqual(profile.categories.code.aiPool.tier1Chain, ['exa', 'parallel']);
  profile = applyProfileAction(profile, { action: 'setChain', field: 'standardChain', value: ['tavily', 'exa'] }, catalog);
  assert.deepEqual(profile.reader.standardChain, ['tavily', 'exa']);
  profile = applyProfileAction(profile, { action: 'setField', path: 'news.googleNewsDecode', value: 'off' }, catalog);
  assert.equal(profile.news.googleNewsDecode, 'off');
  assert.deepEqual(validateProfileForWrite(profile), profile);
  for (const action of [
    { action: 'setField', path: 'fusion.method', value: 'bogus' },
    { action: 'setField', path: 'categories.all.unknown', value: 1 },
    { action: 'setField', path: 'categories.all.activeEngines', value: 'all' },
    { action: 'setField', path: 'categories.code.aiPool.slots', value: 9 },
    { action: 'setField', path: 'fusion.engineWeights.exa', value: 2 },
    { action: 'setField', path: '__proto__.polluted', value: 'yes' },
    { action: 'setProviderEnabled', category: 'code', provider: 'not-real', enabled: true },
    { action: 'setProviderEnabled', category: 'code', provider: 'exa', enabled: true },
    { action: 'setProviderEnabled', category: 'videos', provider: 'exa', enabled: true },
    { action: 'setProviderEnabled', category: 'videos', provider: 'github', enabled: true },
    { action: 'setField', path: 'news.maxGoogleNewsDecodes', value: 300 },
    { action: 'setChain', category: 'code', field: 'tier1Chain', value: ['not-real'] },
    { action: 'setChain', category: 'code', field: 'tier1Chain', value: ['gitmcp'] },
    { action: 'setChain', category: 'code', field: 'tier1Chain', value: ['jina-search'] },
    { action: 'setChain', category: 'code', field: 'activeEngines', value: ['exa'] },
    { action: 'setChain', category: 'code', field: 'activeEngines', value: ['exa'] },
    { action: 'setChain', field: 'standardChain', value: ['gitmcp'] },
    { action: 'setChain', field: 'standardChain', value: ['unknown-reader'] },
    { action: 'setChain', category: 'videos', field: 'tier1Chain', value: ['exa'] },
    { action: 'setField', path: 'categories.code.aiPool.coreFailureSubstitute', value: 'not-real' },
    { action: 'setField', path: 'reader.strategy', value: 'random' },
    { action: 'setField', path: 'news.region', value: 'xx' },
    { action: 'resetSomethingElse' },
  ]) {
    assert.throws(() => applyProfileAction(profile, action, catalog), /Unknown|Out-of-range|Unsupported|Invalid|Must be|Category|Profile|Use the list actions|has no AI pool|not a direct engine/);
  }
  assert.equal(profile.fusion.method, 'consensus');
  assert.equal(Object.prototype.hasOwnProperty.call(Object.prototype, 'polluted'), false);
  const media = applyProfileAction(profile, { action: 'setProviderEnabled', category: 'videos', provider: 'youtube', enabled: false }, catalog);
  assert.ok(!media.categories.videos.activeEngines.includes('youtube'));
  const reset = applyProfileAction(profile, { action: 'resetProfile' }, catalog);
  assert.deepEqual(reset, catalog.defaultProfile);
  const one = applyProfileAction(profile, { action: 'resetCategory', category: 'images' }, catalog);
  assert.deepEqual(one.categories.images, catalog.defaultProfile.categories.images);
  assert.equal(one.fusion.method, 'consensus');
  assert.deepEqual(applyProfileAction(profile, { action: 'resetReader' }, catalog).reader, catalog.defaultProfile.reader);
  assert.deepEqual(applyProfileAction(profile, { action: 'resetFusion' }, catalog).fusion, catalog.defaultProfile.fusion);
});

test('DSH bundle has no key literals and its settings form never shows a stored value', () => {
  for (const file of ['index.js', 'src/index.js', 'client.js', 'client.jsx', 'menu.js', 'README.md', 'provider-catalog.json', 'docs/DETAIL.md', 'docs/preview.svg', 'icon.svg', 'locale/en.json', 'locale/zh.json', 'skills/pharol/SKILL.md']) {
    const source = read(file);
    assert.doesNotMatch(source, /\b(?:sk-|tvly-|ghp_|AIza)[A-Za-z0-9_-]{8,}/, `${file} contains a possible credential`);
  }
  assert.doesNotMatch(read('client.jsx'), /\.value\b[^\n]*statuses|info\.masked|draft\s*=\s*info/);
  assert.match(read('client.jsx'), /type="password"/);
  // A local config path test must not read or write the real user's keys.
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'pharol-dsh-test-'));
  try {
    assert.ok(path.isAbsolute(temp) && temp.startsWith(os.tmpdir()));
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
});
