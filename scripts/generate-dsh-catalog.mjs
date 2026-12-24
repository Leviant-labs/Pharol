/**
 * Generate the browser-safe provider catalog shipped with the DSH bundle.
 *
 * The manifest lives in TypeScript for the web app; the DSH host and client
 * halves are plain ESM/CommonJS and read this checked-in JSON projection.
 * `packages/dsh-plugin/plugin.test.ts` fails when this file drifts from lib/.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PROVIDER_MANIFEST, getEnvKeyMap, getUserConfigFields } from '../lib/providers/manifest.ts';
import {
  EXECUTION_STRATEGIES,
  FUSION_METHODS,
  SELECTION_MODES,
  DEFAULT_SEARCH_PROFILE,
} from '../lib/search/profile-schema.ts';
import { SEARX_MCP_TOOLS } from '../lib/mcp-tools.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const output = path.join(root, 'packages', 'dsh-plugin', 'provider-catalog.json');

export function buildCatalog() {
  const providers = PROVIDER_MANIFEST.map((spec) => ({
    id: spec.id,
    label: spec.label,
    kind: spec.kind,
    categories: [...spec.categories],
    ...(spec.envKey ? { envKey: spec.envKey } : {}),
    ...(spec.userConfigField ? { userConfigField: spec.userConfigField } : {}),
    ...(spec.capabilityKey ? { capabilityKey: spec.capabilityKey } : {}),
    supportsKeyless: spec.supportsKeyless,
    supportsKeyed: spec.supportsKeyed,
    engineFamily: spec.engineFamily,
    defaultWeight: spec.defaultWeight,
    rateMeta: { ...spec.rateMeta },
  }));
  return {
    version: 1,
    source: 'lib/providers/manifest.ts + lib/search/profile-schema.ts',
    providers,
    envFields: getUserConfigFields(),
    envKeyMap: getEnvKeyMap(),
    defaultProfile: DEFAULT_SEARCH_PROFILE,
    tools: SEARX_MCP_TOOLS.map(({ name, title, description, inputSchema }) => ({
      name,
      title,
      description,
      inputSchema,
    })),
    options: {
      fusionMethods: [...FUSION_METHODS],
      strategies: [...EXECUTION_STRATEGIES],
      selectionModes: [...SELECTION_MODES],
      categories: Object.keys(DEFAULT_SEARCH_PROFILE.categories),
    },
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  fs.mkdirSync(path.dirname(output), { recursive: true });
  fs.writeFileSync(output, `${JSON.stringify(buildCatalog(), null, 2)}\n`);
  process.stdout.write(`Wrote ${path.relative(root, output)}\n`);
}
