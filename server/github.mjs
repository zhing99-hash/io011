// GitHub repository sync (public, read-only). The showcase uses the repo list
// as its base layer; pushed overrides are merged on top by ProjectRegistry.

import fs from 'node:fs';
import path from 'node:path';
import { atomicWriteJson } from './util.mjs';

export async function fetchGithubRepos({ user, token = '', fetchImpl = fetch }) {
  const url = `https://api.github.com/users/${encodeURIComponent(user)}/repos?per_page=100&sort=pushed&direction=desc&type=owner`;
  const headers = {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'io011-atlas/1.0',
    'X-GitHub-Api-Version': '2022-11-28',
  };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetchImpl(url, { headers, signal: AbortSignal.timeout(9000) });
  if (!res.ok) {
    const remaining = res.headers.get('x-ratelimit-remaining');
    throw new Error(`GitHub API HTTP ${res.status}${remaining !== null ? ` (rate limit remaining: ${remaining})` : ''}`);
  }
  const data = await res.json();
  if (!Array.isArray(data)) throw new Error('GitHub API returned an unexpected payload');
  return data.map((repo) => ({
    name: repo.name,
    fullName: repo.full_name || `${user}/${repo.name}`,
    description: repo.description || '',
    htmlUrl: repo.html_url || `https://github.com/${user}/${repo.name}`,
    homepage: repo.homepage || '',
    language: repo.language || '',
    stars: Number(repo.stargazers_count) || 0,
    forks: Number(repo.forks_count) || 0,
    fork: !!repo.fork,
    archived: !!repo.archived,
    pushedAt: repo.pushed_at || '',
    topics: Array.isArray(repo.topics) ? repo.topics.slice(0, 8) : [],
  }));
}

/** Load the committed offline snapshot (or a runtime cache), never throws. */
export function readGithubSnapshot(file) {
  try {
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!data || !Array.isArray(data.repos)) return null;
    return { syncedAt: data.syncedAt || null, user: data.user || '', repos: data.repos };
  } catch {
    return null;
  }
}

export function writeGithubSnapshot(file, snapshot) {
  atomicWriteJson(file, { version: 1, ...snapshot });
}

export function runtimeCachePath(dataDir) {
  return path.join(dataDir, 'github-cache.json');
}

export function seedSnapshotPath(root) {
  return path.join(root, 'data', 'github-projects.json');
}
