/** Build the single browser artifact served through DSH's lazy module loader. */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const bundleDir = path.join(root, 'packages', 'dsh-plugin');
const result = await build({
  entryPoints: [path.join(bundleDir, 'client.jsx')],
  bundle: true,
  write: false,
  format: 'cjs',
  platform: 'browser',
  target: 'es2020',
  external: ['react', 'react/jsx-runtime'],
  legalComments: 'none',
});
const code = result.outputFiles[0].text;
const wrapped = [
  'window.__ModuleLoader__.load({',
  '  id: "@leviant-labs/pharol-dsh",',
  '  factory(require) {',
  '    var module = { exports: {} };',
  '    var exports = module.exports;',
  code,
  '    return module.exports;',
  '  },',
  '});',
  '',
].join('\n');
fs.writeFileSync(path.join(bundleDir, 'client.js'), wrapped);
process.stdout.write('Built packages/dsh-plugin/client.js\n');
