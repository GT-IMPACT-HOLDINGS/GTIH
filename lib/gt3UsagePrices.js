/**
 * GT3 usage price history (per repository owner, dated, append-only).
 * Past calls keep the price in effect at their timestamp; edits apply from "now".
 * Stored in GT3_USAGE_PERSIST_DIR when set (survives Render restarts) and always in logs/.
 */
import fs from 'fs';
import fsp from 'fs/promises';
import path from 'path';
import { usagePersistDir } from './gt3UsageLog.js';

export const PRICES_FILENAME = 'usage_prices.json';
export const DEFAULT_USD_PER_TOKEN = 0.00001;
const OWNER_RE = /^[a-z0-9-]{1,39}$/;
const EPOCH = '1970-01-01T00:00:00.000Z';

export function seedPrices() {
  return {
    schema: 'gt3_usage_prices.v1',
    default: [
      {
        effective_from: EPOCH,
        usd_per_token: DEFAULT_USD_PER_TOKEN,
        changed_at: EPOCH,
        note: 'seed'
      }
    ],
    owners: {}
  };
}

function isEntry(e) {
  return (
    e &&
    typeof e.effective_from === 'string' &&
    (e.usd_per_token === null || (typeof e.usd_per_token === 'number' && e.usd_per_token >= 0))
  );
}

/** Repair-on-read: anything malformed falls back to the seed (never throws). */
export function normalizePrices(raw) {
  const seed = seedPrices();
  if (!raw || typeof raw !== 'object') return seed;
  const def = Array.isArray(raw.default)
    ? raw.default.filter((e) => isEntry(e) && e.usd_per_token !== null)
    : [];
  const owners = {};
  if (raw.owners && typeof raw.owners === 'object') {
    for (const [owner, list] of Object.entries(raw.owners)) {
      if (!OWNER_RE.test(owner) || !Array.isArray(list)) continue;
      const clean = list.filter(isEntry);
      if (clean.length) owners[owner] = clean;
    }
  }
  return {
    schema: 'gt3_usage_prices.v1',
    default: def.length ? def : seed.default,
    owners
  };
}

function latestAt(list, tsIso) {
  let best = null;
  for (const e of list || []) {
    if (e.effective_from <= tsIso && (!best || e.effective_from >= best.effective_from)) {
      best = e;
    }
  }
  return best;
}

/**
 * USD per billable token for `owner` at `tsIso`.
 * An owner entry with usd_per_token === null means "default from then on".
 */
export function priceAt(prices, owner, tsIso) {
  const ts = String(tsIso || '');
  const ownerEntry = owner ? latestAt(prices.owners[owner], ts) : null;
  if (ownerEntry && ownerEntry.usd_per_token !== null) return ownerEntry.usd_per_token;
  const def = latestAt(prices.default, ts) || prices.default[0];
  return def ? def.usd_per_token : DEFAULT_USD_PER_TOKEN;
}

export function createPriceStore(logDir) {
  const localPath = path.join(logDir, PRICES_FILENAME);

  function paths() {
    const dir = usagePersistDir();
    return dir ? [path.join(dir, PRICES_FILENAME), localPath] : [localPath];
  }

  /** Persist copy preferred; returns { prices, path, mtimeMs }. */
  function load() {
    for (const p of paths()) {
      try {
        const stat = fs.statSync(p);
        const prices = normalizePrices(JSON.parse(fs.readFileSync(p, 'utf-8')));
        return { prices, path: p, mtimeMs: stat.mtimeMs };
      } catch {
        /* try next */
      }
    }
    return { prices: seedPrices(), path: null, mtimeMs: 0 };
  }

  async function writeAtomic(p, text) {
    await fsp.mkdir(path.dirname(p), { recursive: true });
    const tmp = `${p}.${process.pid}.${Date.now()}.tmp`;
    await fsp.writeFile(tmp, text, 'utf-8');
    await fsp.rename(tmp, p);
  }

  /**
   * @param {{ owner?: string|null, usd_per_token: number|null, note?: string }} input
   * @returns {Promise<object>} updated price history
   */
  async function addPrice(input) {
    const body = input || {};
    const ownerRaw = body.owner == null ? '' : String(body.owner).trim().toLowerCase();
    const owner = ownerRaw || null;
    if (owner && !OWNER_RE.test(owner)) {
      throw Object.assign(new Error('owner must be a GitHub owner name (a-z, 0-9, -)'), {
        statusCode: 400
      });
    }
    const price = body.usd_per_token;
    if (price === null) {
      if (!owner) {
        throw Object.assign(new Error('The default price cannot be removed'), { statusCode: 400 });
      }
    } else if (!(typeof price === 'number' && Number.isFinite(price) && price > 0 && price < 1)) {
      throw Object.assign(new Error('usd_per_token must be a number between 0 and 1'), {
        statusCode: 400
      });
    }
    const now = new Date().toISOString();
    const entry = {
      effective_from: now,
      usd_per_token: price,
      changed_at: now,
      note: String(body.note || '').slice(0, 200)
    };
    const { prices } = load();
    if (owner) {
      prices.owners[owner] = [...(prices.owners[owner] || []), entry];
    } else {
      prices.default = [...prices.default, entry];
    }
    const text = JSON.stringify(prices, null, 2) + '\n';
    for (const p of paths()) {
      await writeAtomic(p, text);
    }
    return prices;
  }

  return { load, addPrice };
}
