// Export the merged showcase list (GitHub snapshot + curated overrides) as a
// static fallback for the frontend and for static hosting (GitHub Pages, etc.).
// Usage: node scripts/export-static.mjs
// Output: public/data/projects.json  (served at /data/projects.json, also copied to dist/)

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ProjectRegistry, staticProjects } from '../server/projects.mjs';

const root = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-export-'));
const registry = new ProjectRegistry({
  root,
  dataDir,
  githubUser: process.env.GITHUB_USER || 'zhing99-hash',
});
registry.init();
const payload = { ...staticProjects(registry), source: 'static-fallback' };
const target = path.join(root, 'public', 'data', 'projects.json');
fs.mkdirSync(path.dirname(target), { recursive: true });
fs.writeFileSync(target, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
fs.rmSync(dataDir, { recursive: true, force: true });
console.log(`Exported ${payload.projects.length} projects -> ${target}`);
for (const p of payload.projects) console.log(`  ${String(p.order).padStart(3)}  ${p.id}  ${p.name}`);
