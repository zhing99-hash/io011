// Runtime configuration. Reads `.env` (never committed) and process env.

import fs from 'node:fs';
import path from 'node:path';

export function loadConfig(root) {
  try {
    process.loadEnvFile(path.join(root, '.env'));
  } catch {
    // .env is optional.
  }
  const env = process.env;
  const dataDir = env.ATLAS_DATA_DIR ? path.resolve(env.ATLAS_DATA_DIR) : path.join(root, 'data');
  fs.mkdirSync(dataDir, { recursive: true });

  return {
    root,
    distDir: path.join(root, 'dist'),
    docsDir: path.join(root, 'docs'),
    dataDir,
    host: env.HOST || '127.0.0.1',
    port: Number(env.PORT || 4173),
    pushToken: env.ATLAS_PUSH_TOKEN || '',
    githubUser: env.GITHUB_USER || 'zhing99-hash',
    githubToken: env.GITHUB_TOKEN || env.GH_TOKEN || '',
    githubSyncMinutes: env.GITHUB_SYNC_MINUTES === undefined ? 30 : Number(env.GITHUB_SYNC_MINUTES),
    geoProvider: (env.GEO_PROVIDER || 'auto').toLowerCase(),
    trustGeoHeaders: env.TRUST_GEO_HEADERS === '1',
    trustProxy: env.TRUST_PROXY === '1' || env.TRUST_GEO_HEADERS === '1',
    hashSalt: env.ATLAS_HASH_SALT || '',
    corsOrigins: (env.CORS_ORIGINS || '')
      .split(',').map((s) => s.trim()).filter(Boolean),
    visitRateLimitPerHour: Number(env.VISIT_RATE_LIMIT_PER_HOUR || 120),
    pushRateLimitPerHour: Number(env.PUSH_RATE_LIMIT_PER_HOUR || 600),
    timezone: 'Asia/Shanghai',
  };
}
