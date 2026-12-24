/**
 * Stage the shared Pharol skill and rule inside the self-contained DSH bundle.
 * The copies are checked in so a linked or packed bundle needs no sibling repo.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = path.join(root, 'packages', 'plugin');
const destination = path.join(root, 'packages', 'dsh-plugin', 'skills');
const files = [
  'skills/pharol/SKILL.md',
  'skills/pharol/references/operators-and-engines.md',
];

for (const relativePath of files) {
  const target = path.join(destination, relativePath.replace(/^skills\//, ''));
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.copyFileSync(path.join(source, relativePath), target);
}
process.stdout.write('Synced the shared Pharol skill into packages/dsh-plugin/skills.\n');
