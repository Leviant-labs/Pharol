/**
 * Build the browser bundle with local Node and the Host bundle using DSH's
 * Electron-as-Node runtime when its packaged schema package is otherwise unreadable.
 */
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const client = spawnSync(process.execPath, [path.join(root, 'scripts', 'build-dsh-client.mjs')], { cwd: root, stdio: 'inherit' });
if (client.status !== 0) process.exit(client.status ?? 1);
const hostRuntime = process.env.DSH_NODE_EXECUTABLE || process.execPath;
const host = spawnSync(hostRuntime, [path.join(root, 'scripts', 'build-dsh-host.mjs')], {
  cwd: root, stdio: 'inherit', env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
});
process.exit(host.status ?? 1);
