/**
 * Usage attribution (Tegria v0.1): self-asserted actor headers → per-run binding.
 * GT3 trusts the claim; no PAT ever reaches GT3. Missing headers = anonymous, never blocking.
 */
import fs from 'fs';
import fsp from 'fs/promises';
import path from 'path';

export const ACTOR_HEADERS = [
  'X-GT3-Actor-GitHub-Id',
  'X-GT3-Actor-GitHub-Login',
  'X-GT3-Repo-Url',
  'X-GT3-Actor-Source'
];

const RUN_ID_RE = /^[A-Za-z0-9._-]{1,128}$/;
const MAX_CACHE = 2000;

function clip(value, max) {
  return String(value == null ? '' : value)
    .replace(/[^\x20-\x7e]/g, '')
    .trim()
    .slice(0, max);
}

/**
 * @param {import('express').Request} req
 * @returns {{ github_user_id: number|null, github_login: string, repo_url: string, source: string|null, claimed: boolean }}
 */
export function actorFromRequest(req) {
  const get = (name) => (req && typeof req.get === 'function' ? req.get(name) : '');
  const idRaw = clip(get('X-GT3-Actor-GitHub-Id'), 32);
  const login = clip(get('X-GT3-Actor-GitHub-Login'), 64);
  const repo = clip(get('X-GT3-Repo-Url'), 300);
  const source = clip(get('X-GT3-Actor-Source'), 32);
  const id = /^\d+$/.test(idRaw) ? Number(idRaw) : null;
  return {
    github_user_id: Number.isSafeInteger(id) ? id : null,
    github_login: login || 'anonymous',
    repo_url: /^https:\/\/github\.com\/[^\s]+$/i.test(repo) ? repo : '',
    source: source || null,
    claimed: !!(idRaw || login || repo || source)
  };
}

export function createRunActorRegistry(logDir) {
  const dir = path.join(logDir, 'run_actors');
  const cache = new Map();

  function fileFor(runId) {
    return path.join(dir, `${runId}.json`);
  }

  function remember(runId, actor) {
    if (cache.size >= MAX_CACHE) {
      const oldest = cache.keys().next().value;
      cache.delete(oldest);
    }
    cache.set(runId, actor);
  }

  async function bindRunActor(runId, actor) {
    const id = String(runId || '').trim();
    if (!RUN_ID_RE.test(id) || !actor) return;
    const record = {
      run_id: id,
      github_user_id: actor.github_user_id ?? null,
      github_login: actor.github_login || 'anonymous',
      repo_url: actor.repo_url || '',
      source: actor.source || null,
      bound_at: new Date().toISOString()
    };
    remember(id, record);
    try {
      await fsp.mkdir(dir, { recursive: true });
      await fsp.writeFile(fileFor(id), JSON.stringify(record) + '\n', 'utf-8');
    } catch (e) {
      console.error('run_actor_bind_error', e);
    }
  }

  /** Sync on purpose: called per broker request, cache-first. */
  function actorForRun(runId) {
    const id = String(runId || '').trim();
    if (!RUN_ID_RE.test(id)) return null;
    if (cache.has(id)) return cache.get(id);
    try {
      const record = JSON.parse(fs.readFileSync(fileFor(id), 'utf-8'));
      remember(id, record);
      return record;
    } catch {
      return null;
    }
  }

  return { bindRunActor, actorForRun };
}
