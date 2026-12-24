/**
 * Produce the self-contained Host artifact for `plugin_manager install_bundle`.
 * A linked local bundle resolves bare imports from the source workspace, not
 * from DSH's runtime. Bundle the schema library there for consistent behavior.
 * Run with DSH's Electron-as-Node executable when DSH is packaged in app.asar:
 *   ELECTRON_RUN_AS_NODE=1 "<DSH executable>" scripts/build-dsh-host.mjs
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const bundleDir = path.join(root, 'packages', 'dsh-plugin');
const esbuild = await import('esbuild');
const dshRoot = process.env.DSH_INSTALL_DIR ? path.dirname(process.env.DSH_INSTALL_DIR) : '';

const virtual = {
  name: 'dsh-runtime-schema',
  setup(build) {
    build.onResolve({ filter: /^@deepseek-ai\/(schemastery|cosmokit)$/ }, (args) => ({ path: args.path, namespace: 'dsh-runtime' }));
    build.onLoad({ filter: /.*/, namespace: 'dsh-runtime' }, (args) => {
      if (!dshRoot) throw new Error('Set DSH_INSTALL_DIR to the running DSH package directory');
      const name = args.path.split('/').pop();
      const entry = name === 'cosmokit' ? 'lib/index.js' : 'lib/index.mjs';
      return { contents: fs.readFileSync(path.join(dshRoot, name, entry), 'utf8'), loader: 'js', resolveDir: path.join(dshRoot, name) };
    });
  },
};

const out = path.join(bundleDir, 'index.js');
await esbuild.build({
  entryPoints: [path.join(bundleDir, 'src', 'index.js')],
  bundle: true,
  outfile: out,
  format: 'esm',
  platform: 'node',
  target: 'node20',
  external: ['node:*'],
  plugins: [virtual],
  legalComments: 'none',
  banner: { js: '/* Built by scripts/build-dsh-host.mjs from index.js; do not edit directly. */' },
});
process.stdout.write(`Built ${path.relative(root, out)} (${fs.statSync(out).size} bytes)\n`);
