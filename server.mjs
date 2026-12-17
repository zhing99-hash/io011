// ORBITAL ATLAS / io011.com — server entry point.
// Usage: node server.mjs [port]
// Static showcase (dist/) + API (/api/v1) + visit geo counting + GitHub sync.

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createAtlasServer } from './server/app.mjs';

const root = path.dirname(fileURLToPath(import.meta.url));
const portArg = process.argv[2] ? Number(process.argv[2]) : null;
const app = createAtlasServer(portArg && Number.isFinite(portArg) ? { root, config: { port: portArg } } : { root });
const started = await app.listen();
const { config, registry } = app;

console.log(`io011.com · 第三结点 / 城市光链 running at ${started.url}`);
console.log(`  API:        ${started.url}/api/v1`);
console.log(`  Integration doc: ${started.url}/docs/INTEGRATION.md`);
console.log(`  Push API:   ${config.pushToken ? 'enabled (ATLAS_PUSH_TOKEN set)' : 'disabled (set ATLAS_PUSH_TOKEN in .env)'}`);
console.log(`  Projects:   ${registry.list({ includeHidden: true }).meta.total} (github source: ${registry.githubSource})`);
console.log(`  Geo:        provider=${config.geoProvider}${config.trustGeoHeaders ? ' + edge headers' : ''}`);
console.log(`  Data dir:   ${config.dataDir}`);

let closing = false;
async function shutdown(signal) {
  if (closing) return;
  closing = true;
  console.log(`\n[atlas] ${signal} received, shutting down…`);
  try {
    await app.close();
  } finally {
    process.exit(0);
  }
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
