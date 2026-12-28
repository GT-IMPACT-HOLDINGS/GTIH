/**
 * GT3 Usage tab aggregation: billable tokens (prompt + completion) and estimated USD
 * per repository owner / repository / user for one UTC calendar month.
 * Pure functions + a small file reader with an mtime cache (read only when the tab asks).
 */
import fs from 'fs';
import path from 'path';
import { priceAt } from './gt3UsagePrices.js';
import { USAGE_FILENAME, usagePersistDir } from './gt3UsageLog.js';

/** Usage & Cost tab went live on this date; earlier events are never counted. Override: GT3_USAGE_START (ISO). */
export const DEFAULT_USAGE_START = '2026-12-24T00:00:00.000Z';

export function usageStartIso() {
  const raw = String(process.env.GT3_USAGE_START || '').trim();
  const t = raw ? Date.parse(raw) : NaN;
  return Number.isFinite(t) ? new Date(t).toISOString() : DEFAULT_USAGE_START;
}

export const UNATTRIBUTED = '__unattributed__';
export const ANONYMOUS = 'anonymous';
const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
const LABOR_ACTIONS = new Set([
  'propose_intent',
  'propose_codebase',
  'edit_osng',
  'lineage_readonly',
  'expand_osn',
  'build_prepare',
  'build_run'
]);

export function isValidMonth(month) {
  return MONTH_RE.test(String(month || ''));
}

export function currentMonth(now = new Date()) {
  return now.toISOString().slice(0, 7);
}

/** `https://github.com/<owner>/<repo>` → { owner, repo_url }; anything else → unattributed. */
export function ownerFromRepoUrl(url) {
  const m = /^https:\/\/github\.com\/([A-Za-z0-9-]{1,39})\/([A-Za-z0-9._-]+?)(?:\.git)?\/*$/i.exec(
    String(url || '').trim()
  );
  if (!m) return { owner: null, repo_url: '' };
  const owner = m[1].toLowerCase();
  return { owner, repo_url: `https://github.com/${owner}/${m[2].toLowerCase()}` };
}

function num(v) {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

/**
 * v0.1 counts only calls paid with a GT3 OpenRouter key. Rows with key_source 'header'
 * (the caller's own key) are excluded; rows without key_source (before it was recorded)
 * are kept.
 */
export function isUserKeyRow(rec) {
  return !!rec && rec.key_source === 'header';
}

/** OpenRouter's own USD cost: ledger field first, then the saved usage block (older rows). */
export function openRouterCostOfRow(rec) {
  if (!rec) return null;
  const direct = num(rec.openrouter_cost_usd);
  if (direct !== null) return direct;
  return rec.usage ? num(Number(rec.usage.cost)) : null;
}

/** Ledger rows that carry billable usage. `agent_broker_request` never does (no double count). */
export function billableRow(rec) {
  if (!rec || (rec.event !== 'agent_broker_complete' && rec.event !== 'agent_broker_error')) {
    return false;
  }
  return num(rec.prompt_tokens) !== null || num(rec.completion_tokens) !== null;
}

function missingTokensRow(rec) {
  return !!rec && rec.event === 'agent_broker_complete' && !billableRow(rec);
}

function rowTs(rec) {
  return String(rec.ts_iso || rec.ts || '');
}

function userKeyOf(rec) {
  return rec.github_user_id != null ? String(rec.github_user_id) : ANONYMOUS;
}

/** Normalize a billable ledger row to the fields the tab needs. */
export function usageRowFromLedger(rec, prices) {
  const ts = rowTs(rec);
  const { owner, repo_url } = ownerFromRepoUrl(rec.repo_url);
  const prompt = num(rec.prompt_tokens) || 0;
  const completion = num(rec.completion_tokens) || 0;
  const tokens = prompt + completion;
  return {
    ts,
    call_id: rec.id || null,
    run_id: rec.run_id || null,
    owner: owner || UNATTRIBUTED,
    repo_url: repo_url || '',
    user: userKeyOf(rec),
    login: rec.github_login || (rec.github_user_id != null ? '' : ANONYMOUS),
    prompt_tokens: prompt,
    completion_tokens: completion,
    tokens,
    cost_usd: tokens * priceAt(prices, owner, ts),
    openrouter_cost_usd: openRouterCostOfRow(rec)
  };
}

function inMonth(ts, month) {
  return ts.startsWith(month);
}

/**
 * @param {object[]} ledgerRecs — parsed ledger records
 * @param {object} prices
 * @param {string} month — YYYY-MM (UTC)
 */
export function aggregateMonth(ledgerRecs, prices, month) {
  const cells = new Map();
  const months = new Set([currentMonth()]);
  let rowsMissingTokens = 0;
  let rowsExcludedUserKey = 0;
  let rowsMissingOpenRouterCost = 0;
  const totals = {
    calls: 0,
    prompt_tokens: 0,
    completion_tokens: 0,
    tokens: 0,
    cost_usd: 0,
    openrouter_cost_usd: 0
  };
  const runs = new Set();
  const users = new Set();

  for (const rec of ledgerRecs) {
    const ts = rowTs(rec);
    if (ts.length >= 7) {
      if (billableRow(rec) || missingTokensRow(rec)) months.add(ts.slice(0, 7));
    }
    if (!inMonth(ts, month)) continue;
    if (isUserKeyRow(rec)) {
      if (billableRow(rec)) rowsExcludedUserKey += 1;
      continue;
    }
    if (missingTokensRow(rec)) {
      rowsMissingTokens += 1;
      continue;
    }
    if (!billableRow(rec)) continue;
    const row = usageRowFromLedger(rec, prices);
    const key = `${row.owner}\u0000${row.repo_url}\u0000${row.user}`;
    let cell = cells.get(key);
    if (!cell) {
      cell = {
        owner: row.owner,
        repo_url: row.repo_url,
        user: row.user,
        login: row.login,
        calls: 0,
        run_ids: new Set(),
        prompt_tokens: 0,
        completion_tokens: 0,
        tokens: 0,
        cost_usd: 0,
        openrouter_cost_usd: 0
      };
      cells.set(key, cell);
    }
    if (row.login) cell.login = row.login;
    cell.calls += 1;
    if (row.run_id) cell.run_ids.add(row.run_id);
    cell.prompt_tokens += row.prompt_tokens;
    cell.completion_tokens += row.completion_tokens;
    cell.tokens += row.tokens;
    cell.cost_usd += row.cost_usd;
    cell.openrouter_cost_usd += row.openrouter_cost_usd || 0;

    totals.calls += 1;
    totals.prompt_tokens += row.prompt_tokens;
    totals.completion_tokens += row.completion_tokens;
    totals.tokens += row.tokens;
    totals.cost_usd += row.cost_usd;
    totals.openrouter_cost_usd += row.openrouter_cost_usd || 0;
    if (row.openrouter_cost_usd === null) rowsMissingOpenRouterCost += 1;
    if (row.run_id) runs.add(row.run_id);
    users.add(row.user);
  }

  return {
    month,
    months_available: [...months].sort().reverse(),
    totals: {
      ...totals,
      margin_usd: totals.cost_usd - totals.openrouter_cost_usd,
      runs: runs.size,
      unique_users: users.size
    },
    rows_missing_tokens: rowsMissingTokens,
    rows_excluded_user_key: rowsExcludedUserKey,
    rows_missing_openrouter_cost: rowsMissingOpenRouterCost,
    cells: [...cells.values()].map(({ run_ids, ...c }) => ({
      ...c,
      login: c.login || (c.user === ANONYMOUS ? ANONYMOUS : ''),
      runs: run_ids.size,
      margin_usd: c.cost_usd - c.openrouter_cost_usd
    }))
  };
}

/**
 * Runs for a filter within a month. Action comes from the Tegria usage log (first labor action).
 * @param {{ owner?: string, repo_url?: string, user?: string }} filter
 */
export function runsFor(ledgerRecs, usageRecs, prices, month, filter = {}, limit = 500) {
  const actionByRun = new Map();
  for (const u of usageRecs) {
    if (u && u.run_id && LABOR_ACTIONS.has(u.action) && !actionByRun.has(u.run_id)) {
      actionByRun.set(u.run_id, u.action);
    }
  }
  const byRun = new Map();
  for (const rec of ledgerRecs) {
    if (!billableRow(rec) || isUserKeyRow(rec)) continue;
    const ts = rowTs(rec);
    if (!inMonth(ts, month)) continue;
    const row = usageRowFromLedger(rec, prices);
    if (filter.owner && row.owner !== filter.owner) continue;
    if (filter.repo_url != null && filter.repo_url !== '' && row.repo_url !== filter.repo_url) {
      continue;
    }
    if (filter.user && row.user !== filter.user) continue;
    const runKey = row.run_id || '(no run)';
    let run = byRun.get(runKey);
    if (!run) {
      run = {
        run_id: row.run_id,
        first_ts: ts,
        last_ts: ts,
        owner: row.owner,
        repo_url: row.repo_url,
        user: row.user,
        login: row.login,
        action: (row.run_id && actionByRun.get(row.run_id)) || 'unknown',
        calls: 0,
        prompt_tokens: 0,
        completion_tokens: 0,
        tokens: 0,
        cost_usd: 0,
        openrouter_cost_usd: 0
      };
      byRun.set(runKey, run);
    }
    if (ts < run.first_ts) run.first_ts = ts;
    if (ts > run.last_ts) run.last_ts = ts;
    run.calls += 1;
    run.prompt_tokens += row.prompt_tokens;
    run.completion_tokens += row.completion_tokens;
    run.tokens += row.tokens;
    run.cost_usd += row.cost_usd;
    run.openrouter_cost_usd += row.openrouter_cost_usd || 0;
  }
  return [...byRun.values()]
    .sort((a, b) => (a.last_ts < b.last_ts ? 1 : a.last_ts > b.last_ts ? -1 : 0))
    .slice(0, limit);
}

/** Every billable call in a month (same inclusion rules as aggregateMonth), oldest first. */
export function callsFor(ledgerRecs, prices, month) {
  const out = [];
  for (const rec of ledgerRecs) {
    if (!billableRow(rec) || isUserKeyRow(rec)) continue;
    const ts = rowTs(rec);
    if (!inMonth(ts, month)) continue;
    const row = usageRowFromLedger(rec, prices);
    out.push({
      ...row,
      pass: rec.pass || null,
      plugin_id: rec.plugin_id || null,
      model: rec.model || null,
      status: rec.event === 'agent_broker_error' ? 'error' : 'ok',
      usd_per_token: priceAt(prices, row.owner === UNATTRIBUTED ? null : row.owner, ts)
    });
  }
  return out.sort((a, b) => (a.ts < b.ts ? -1 : a.ts > b.ts ? 1 : 0));
}

function parseJsonl(text, keep) {
  const out = [];
  for (const line of text.split('\n')) {
    if (!line) continue;
    try {
      const rec = JSON.parse(line);
      if (!keep || keep(rec)) out.push(rec);
    } catch {
      /* skip malformed line */
    }
  }
  return out;
}

const keepLedger = (rec) => billableRow(rec) || missingTokensRow(rec);

/** Timestamp comparison as instants (ledger rows are ISO UTC; tolerate other offsets). */
export function onOrAfter(rec, startIso) {
  const t = Date.parse(rowTs(rec || {}));
  return Number.isFinite(t) && t >= Date.parse(startIso);
}

/**
 * Reads ledger + usage JSONL (persist mirror preferred), cached by path/mtime/size.
 * @param {{ ledgerPath: string, logDir: string }} opts
 */
export function createUsageSource({ ledgerPath, logDir }) {
  const cache = new Map();

  function pick(persistName, localPath) {
    const dir = usagePersistDir();
    if (dir) {
      const p = path.join(dir, persistName);
      if (fs.existsSync(p)) return p;
    }
    return localPath;
  }

  function readCached(p, keep) {
    let stat;
    try {
      stat = fs.statSync(p);
    } catch {
      return [];
    }
    const start = usageStartIso();
    const sig = `${stat.mtimeMs}:${stat.size}:${start}`;
    const hit = cache.get(p);
    if (hit && hit.sig === sig) return hit.recs;
    const recs = parseJsonl(
      fs.readFileSync(p, 'utf-8'),
      (rec) => onOrAfter(rec, start) && (!keep || keep(rec))
    );
    cache.set(p, { sig, recs });
    return recs;
  }

  return {
    ledger() {
      return readCached(pick('ledger.jsonl', ledgerPath), keepLedger);
    },
    usage() {
      return readCached(pick(USAGE_FILENAME, path.join(logDir, USAGE_FILENAME)), (r) => !!r.run_id);
    }
  };
}
