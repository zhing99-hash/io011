// Refresh the GitHub repository snapshot used by the showcase.
//   node scripts/sync-github.mjs          -> writes data/github-cache.json (runtime cache)
//   node scripts/sync-github.mjs --seed   -> writes data/github-projects.json (committed offline seed)

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fetchGithubRepos } from '../server/github.mjs';

const root = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
try { process.loadEnvFile(path.join(root, '.env')); } catch { /* optional */ }
const user = process.env.GITHUB_USER || 'zhing99-hash';
const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN || '';
const seed = process.argv.includes('--seed');
const target = seed ? path.join(root, 'data', 'github-projects.json') : path.join(process.env.ATLAS_DATA_DIR || path.join(root, 'data'), 'github-cache.json');

const repos = await fetchGithubRepos({ user, token });
const snapshot = { version: 1, syncedAt: new Date().toISOString(), user, repos };
fs.mkdirSync(path.dirname(target), { recursive: true });
fs.writeFileSync(target, `${JSON.stringify(snapshot, null, 2)}\n`, 'utf8');
console.log(`Synced ${repos.length} repositories for ${user} -> ${target}`);
for (const repo of repos) {
  console.log(`  - ${repo.name}${repo.fork ? ' (fork)' : ''}${repo.language ? ` · ${repo.language}` : ''} · ★${repo.stars}`);
}
