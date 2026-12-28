/**
 * Tegria usage rows (append-only JSONL) + optional persistent mirror.
 * Local file is always written; GT3_USAGE_PERSIST_DIR (e.g. a Render disk) gets the same row.
 * Writes never throw into request handlers.
 */
import fsp from 'fs/promises';
import path from 'path';

export const USAGE_FILENAME = 'tegria_usage.jsonl';

export function usagePersistDir() {
  return String(process.env.GT3_USAGE_PERSIST_DIR || '').trim();
}

/**
 * Append one JSONL line to `${GT3_USAGE_PERSIST_DIR}/${filename}` when configured.
 * @param {string} filename
 * @param {string} line — already newline-terminated
 */
export async function appendPersistMirror(filename, line) {
  const dir = usagePersistDir();
  if (!dir) return;
  try {
    await fsp.mkdir(dir, { recursive: true });
    await fsp.appendFile(path.join(dir, filename), line, 'utf-8');
  } catch (e) {
    console.error('usage_persist_mirror_error', e);
  }
}

export function createUsageLog(logDir) {
  const localPath = path.join(logDir, USAGE_FILENAME);

  /**
   * @param {{ action: string, actor: object, run_id?: string|null, ok: boolean, latency_ms: number, status?: number, detail?: string|null }} row
   */
  async function appendUsage(row) {
    const ts = new Date().toISOString();
    const actor = row.actor || {};
    const record = {
      ts,
      ts_iso: ts,
      schema: 'gt3_tegria_usage.v1',
      action: row.action,
      run_id: row.run_id || null,
      github_user_id: actor.github_user_id ?? null,
      github_login: actor.github_login || 'anonymous',
      repo_url: actor.repo_url || '',
      source: actor.source || null,
      ok: !!row.ok,
      http_status: typeof row.status === 'number' ? row.status : null,
      latency_ms: typeof row.latency_ms === 'number' ? row.latency_ms : null,
      detail: row.detail ? String(row.detail).slice(0, 300) : null
    };
    const line = JSON.stringify(record) + '\n';
    try {
      await fsp.mkdir(logDir, { recursive: true });
      await fsp.appendFile(localPath, line, 'utf-8');
    } catch (e) {
      console.error('usage_log_error', e);
    }
    await appendPersistMirror(USAGE_FILENAME, line);
  }

  return { appendUsage, localPath };
}
