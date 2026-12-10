/**
 * Host-side helpers retained for a fixed workspace-root smoke.mjs.
 * The software realize gate does not call runSmoke; Hanuman is told not to write or run it.
 */
import { spawn } from 'child_process';
import fsp from 'fs/promises';
import path from 'path';

export const SMOKE_ENTRY = 'smoke.mjs';
export const RUN_TRACE_FILENAME = 'RUN_TRACE.md';
export const FILE_PLAN_FILENAME = 'FILE_PLAN.md';

const DEFAULT_TIMEOUT_MS = 30_000;

/**
 * Resolve smoke entry paths for a build directory (v1: fixed smoke.mjs only).
 * @returns {Promise<string[]>} relative paths from outDir
 */
export async function resolveSmokeEntries(outDir) {
  const entry = path.join(outDir, SMOKE_ENTRY);
  try {
    await fsp.access(entry);
    return [SMOKE_ENTRY];
  } catch {
    return [];
  }
}

/**
 * Run node on each smoke entry. Requires exit 0 from every entry.
 * @param {string} outDir
 * @param {{ timeoutMs?: number }} [opts]
 * @returns {Promise<{ ok: boolean, reason?: string, detail?: string, results?: object[] }>}
 */
export async function runSmoke(outDir, opts = {}) {
  const timeoutMs = Math.max(100, Math.min(120_000, opts.timeoutMs || DEFAULT_TIMEOUT_MS));
  const entries = await resolveSmokeEntries(outDir);
  if (!entries.length) {
    return {
      ok: false,
      reason: 'smoke_missing',
      detail: `Required ${SMOKE_ENTRY} missing from build output`
    };
  }

  const results = [];
  for (const rel of entries) {
    const abs = path.join(outDir, rel);
    const result = await spawnNode(abs, outDir, timeoutMs);
    results.push({ entry: rel, ...result });
    if (!result.ok) {
      return {
        ok: false,
        reason: result.timed_out ? 'smoke_timeout' : 'smoke_failed',
        detail: `${rel} exited ${result.exit_code}${result.timed_out ? ' (timeout)' : ''}: ${clip(result.stdout || result.stderr || '')}`,
        results
      };
    }
  }
  return { ok: true, results };
}

function spawnNode(scriptAbs, cwd, timeoutMs) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [scriptAbs], {
      cwd,
      env: { ...process.env, NODE_NO_WARNINGS: '1' },
      windowsHide: true
    });
    let stdout = '';
    let stderr = '';
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      try {
        child.kill('SIGKILL');
      } catch {
        /* ignore */
      }
    }, timeoutMs);
    child.stdout?.on('data', (chunk) => {
      if (stdout.length < 8000) stdout += String(chunk).slice(0, 8000 - stdout.length);
    });
    child.stderr?.on('data', (chunk) => {
      if (stderr.length < 8000) stderr += String(chunk).slice(0, 8000 - stderr.length);
    });
    child.on('error', (err) => {
      clearTimeout(timer);
      resolve({
        ok: false,
        exit_code: -1,
        timed_out: false,
        stdout,
        stderr: stderr || (err && err.message) || String(err)
      });
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      const exitCode = timedOut ? -1 : code == null ? -1 : code;
      resolve({
        ok: !timedOut && exitCode === 0,
        exit_code: exitCode,
        timed_out: timedOut,
        stdout,
        stderr
      });
    });
  });
}

function clip(text) {
  const s = String(text || '').trim().replace(/\s+/g, ' ');
  return s.length > 400 ? `${s.slice(0, 400)}…` : s;
}
