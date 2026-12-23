import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { BANG_SHORTCUTS } from '../../lib/search-engine';
import { PROVIDER_MANIFEST } from '../../lib/providers/manifest';

/** Antigravity discards unknown plugin.json fields, so the manifest is allowlisted. */
const ALLOWED_PLUGIN_KEYS = new Set([
  'name',
  'displayName',
  'version',
  'description',
  'logo',
  'suggestedPrompts',
  'author',
  'homepage',
  'repository',
  'disabled',
]);

const MCP_TOOL_NAMES = ['pharol_search', 'pharol_read', 'pharol_paper', 'pharol_config'] as const;

const pluginDir = path.dirname(fileURLToPath(import.meta.url));

function readPluginFile(relativePath: string): string {
  return fs.readFileSync(path.join(pluginDir, relativePath), 'utf8');
}

test('plugin.json parses cleanly with only allowed Antigravity top-level keys', () => {
  const manifest: unknown = JSON.parse(readPluginFile('plugin.json'));
  assert.equal(typeof manifest, 'object');
  assert.notEqual(manifest, null);

  const keys = Object.keys(manifest as Record<string, unknown>);
  for (const key of keys) {
    assert.ok(ALLOWED_PLUGIN_KEYS.has(key), `plugin.json contains disallowed key "${key}"`);
  }

  const record = manifest as Record<string, unknown>;
  assert.equal(record.name, 'pharol');
  assert.equal(record.displayName, 'Pharol Search');
  assert.equal(record.version, '0.2.3');
  assert.equal(typeof record.description, 'string');
  assert.ok(((record.description as string).trim().length > 0));
});

test('plugin.json suggestedPrompts has exactly 3 prompts', () => {
  const manifest = JSON.parse(readPluginFile('plugin.json')) as { suggestedPrompts?: unknown };
  assert.ok(Array.isArray(manifest.suggestedPrompts), 'suggestedPrompts must be an array');
  assert.equal(manifest.suggestedPrompts.length, 3);
  for (const prompt of manifest.suggestedPrompts) {
    assert.equal(typeof prompt, 'string');
    assert.ok((prompt as string).trim().length > 0);
  }
});

test('mcp_config.json parses cleanly and configures the pharol stdio MCP server', () => {
  const config: unknown = JSON.parse(readPluginFile('mcp_config.json'));
  const servers = (config as { mcpServers?: Record<string, unknown> }).mcpServers;
  assert.ok(servers, 'mcpServers is required');
  const pharol = servers.pharol as { command?: unknown; args?: unknown } | undefined;
  assert.ok(pharol, 'mcpServers.pharol is required');
  assert.equal(pharol.command, 'npx');
  assert.deepEqual(pharol.args, ['-y', '@leviant-labs/pharol-cli', 'mcp']);
});

test('SKILL.md has valid YAML frontmatter and mentions all 4 MCP tool names', () => {
  const skill = readPluginFile('skills/pharol/SKILL.md');
  const frontmatter = skill.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/);
  assert.ok(frontmatter, 'SKILL.md must start with a YAML frontmatter block');

  const block = frontmatter[1];
  assert.match(block, /^name:\s*pharol\s*$/m);
  assert.match(block, /^description:\s*\S.*$/m);

  for (const toolName of MCP_TOOL_NAMES) {
    assert.ok(skill.includes(toolName), `SKILL.md must mention MCP tool ${toolName}`);
  }

  // Secrets must never be documented as a command-line argument (argv leaks
  // into shell history / process lists): only `pharol keys set <provider>`
  // via hidden prompt or `--stdin` is safe to teach.
  const unsafeKeysUsage = 'pharol keys set <provider> ' + '<value>';
  assert.ok(
    !skill.includes(unsafeKeysUsage),
    'SKILL.md must not document `pharol keys set <provider>` with a value argument (secret in argv); document the bare provider form instead',
  );
});

test('drift check: every BANG_SHORTCUTS bang appears in SKILL.md or the operators reference', () => {
  const corpus = `${readPluginFile('skills/pharol/SKILL.md')}\n${readPluginFile('skills/pharol/references/operators-and-engines.md')}`;
  assert.ok(BANG_SHORTCUTS.length > 0, 'BANG_SHORTCUTS must not be empty');
  for (const definition of BANG_SHORTCUTS) {
    assert.ok(
      corpus.includes(definition.bang),
      `bang ${definition.bang} is missing from SKILL.md / operators-and-engines.md`,
    );
  }
});

test('drift check: every PROVIDER_MANIFEST id appears in SKILL.md or the operators reference', () => {
  const corpus = `${readPluginFile('skills/pharol/SKILL.md')}\n${readPluginFile('skills/pharol/references/operators-and-engines.md')}`;
  assert.ok(PROVIDER_MANIFEST.length > 0, 'PROVIDER_MANIFEST must not be empty');
  for (const spec of PROVIDER_MANIFEST) {
    assert.ok(
      corpus.includes(spec.id),
      `provider id ${spec.id} is missing from SKILL.md / operators-and-engines.md`,
    );
  }
});
