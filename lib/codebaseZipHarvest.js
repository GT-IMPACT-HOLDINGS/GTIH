/**
 * Decode a zip and harvest text sources into a CA-readable codebase/ tree.
 * CA workspace sync is utf8-only, so binaries are skipped (listed in the manifest).
 */

import fsp from 'fs/promises';
import path from 'path';
import zlib from 'zlib';
import { promisify } from 'util';

const inflateRaw = promisify(zlib.inflateRaw);

export const CODEBASE_DIR = 'codebase';
export const CODEBASE_MANIFEST = 'CODEBASE_MANIFEST.md';
export const CODEBASE_BRIEF = 'CODEBASE_BRIEF.json';

/** Raw zip decode cap (bytes). */
export const MAX_ZIP_BYTES = 5 * 1024 * 1024;
/** Total harvested text written under codebase/. */
export const MAX_EXTRACTED_TEXT_BYTES = 400 * 1024;
/** Per-file harvest cap. */
export const MAX_FILE_BYTES = 80 * 1024;

const SKIP_DIR_PARTS = new Set([
  'node_modules',
  '.git',
  '.svn',
  '.hg',
  'dist',
  'build',
  'coverage',
  '.next',
  '.turbo',
  '__pycache__',
  '.venv',
  'venv',
  'target',
  'vendor'
]);

const TEXT_EXT = new Set([
  '.md',
  '.txt',
  '.json',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
  '.ts',
  '.tsx',
  '.css',
  '.scss',
  '.sass',
  '.less',
  '.html',
  '.htm',
  '.xml',
  '.yaml',
  '.yml',
  '.toml',
  '.ini',
  '.cfg',
  '.conf',
  '.py',
  '.rb',
  '.go',
  '.rs',
  '.java',
  '.kt',
  '.cs',
  '.php',
  '.sh',
  '.bash',
  '.zsh',
  '.ps1',
  '.bat',
  '.cmd',
  '.sql',
  '.graphql',
  '.gql',
  '.vue',
  '.svelte',
  '.astro',
  '.svg',
  '.csv',
  '.env',
  '.gitignore',
  '.dockerignore',
  '.editorconfig',
  '.npmrc',
  '.prettierrc',
  '.eslintrc'
]);

const TEXT_BASENAMES = new Set([
  'dockerfile',
  'makefile',
  'readme',
  'license',
  'licence',
  'authors',
  'changelog',
  'procfile',
  'gemfile',
  'rakefile'
]);

function httpError(statusCode, message, debug) {
  const err = new Error(message);
  err.statusCode = statusCode;
  if (debug && typeof debug === 'object') err.debug = debug;
  return err;
}

/**
 * @param {string} b64
 * @returns {Buffer}
 */
export function decodeZipBase64(b64) {
  const raw = String(b64 || '').trim();
  if (!raw) {
    throw httpError(400, 'zip_base64 must be non-empty', {
      phase: 'validate',
      reason: 'empty_zip_base64'
    });
  }
  let buf;
  try {
    buf = Buffer.from(raw.replace(/\s+/g, ''), 'base64');
  } catch (e) {
    throw httpError(400, 'zip_base64 is not valid base64', {
      phase: 'validate',
      reason: 'bad_zip_base64',
      error_message: e && e.message ? e.message : String(e)
    });
  }
  if (!buf.length) {
    throw httpError(400, 'zip_base64 decoded to empty buffer', {
      phase: 'validate',
      reason: 'empty_zip'
    });
  }
  if (buf.length > MAX_ZIP_BYTES) {
    throw httpError(413, `zip exceeds ${MAX_ZIP_BYTES} bytes`, {
      phase: 'validate',
      reason: 'zip_too_large',
      zip_bytes: buf.length,
      max_zip_bytes: MAX_ZIP_BYTES
    });
  }
  if (buf.length < 4 || buf.readUInt32LE(0) !== 0x04034b50) {
    // Some zips start with local file header; empty/archive-only may differ — still reject non-zip PE/PDF.
    const sig = buf.length >= 4 ? buf.readUInt32LE(0) : 0;
    if (sig !== 0x04034b50 && sig !== 0x08074b50 && sig !== 0x02014b50) {
      throw httpError(400, 'zip_base64 does not look like a zip archive', {
        phase: 'validate',
        reason: 'not_a_zip',
        signature: sig >>> 0
      });
    }
  }
  return buf;
}

/**
 * Minimal ZIP reader (store + deflate). Skips encrypted / unsupported methods.
 * @param {Buffer} buf
 * @returns {Promise<{ path: string, data: Buffer }[]>}
 */
export async function readZipEntries(buf) {
  const entries = [];
  let offset = 0;
  while (offset + 30 <= buf.length) {
    const sig = buf.readUInt32LE(offset);
    if (sig !== 0x04034b50) break;
    const flags = buf.readUInt16LE(offset + 6);
    const method = buf.readUInt16LE(offset + 8);
    const compSize = buf.readUInt32LE(offset + 18);
    const uncompSize = buf.readUInt32LE(offset + 22);
    const nameLen = buf.readUInt16LE(offset + 26);
    const extraLen = buf.readUInt16LE(offset + 28);
    const nameStart = offset + 30;
    const nameEnd = nameStart + nameLen;
    if (nameEnd + extraLen > buf.length) break;
    const name = buf.slice(nameStart, nameEnd).toString('utf8').replace(/\\/g, '/');
    let dataStart = nameEnd + extraLen;
    let dataEnd = dataStart + compSize;
    let sizeKnown = !(flags & 0x08);

    if (!sizeKnown) {
      // Data descriptor after payload — scan for next local/central signature (best-effort).
      let scan = dataStart;
      let found = -1;
      while (scan + 16 <= buf.length) {
        const s = buf.readUInt32LE(scan);
        if (s === 0x08074b50) {
          const csize = buf.readUInt32LE(scan + 8);
          dataEnd = dataStart + csize;
          found = scan;
          break;
        }
        if (s === 0x04034b50 || s === 0x02014b50) {
          found = scan;
          dataEnd = scan;
          break;
        }
        scan += 1;
      }
      if (found < 0) break;
      sizeKnown = false;
    }

    if (dataEnd > buf.length) break;
    const compressed = buf.slice(dataStart, dataEnd);
    offset = dataEnd;
    if (!sizeKnown && offset + 16 <= buf.length && buf.readUInt32LE(offset) === 0x08074b50) {
      offset += 16;
    }

    if (!name || name.endsWith('/')) continue;
    if (flags & 0x01) continue; // encrypted

    let data;
    try {
      if (method === 0) {
        data = compressed;
      } else if (method === 8) {
        data = await inflateRaw(compressed);
      } else {
        continue;
      }
    } catch {
      continue;
    }
    if (uncompSize && sizeKnown && data.length !== uncompSize && method === 0) {
      // ignore mismatch for store; keep data
    }
    entries.push({ path: name.replace(/^\/+/, ''), data });
  }
  return entries;
}

function shouldSkipPath(relPath) {
  const parts = relPath.split('/').filter(Boolean);
  if (parts.some((p) => SKIP_DIR_PARTS.has(p.toLowerCase()))) return true;
  if (parts.some((p) => p === '..')) return true;
  return false;
}

function looksLikeText(relPath, data) {
  const base = path.posix.basename(relPath).toLowerCase();
  const ext = path.posix.extname(base);
  if (TEXT_EXT.has(ext)) return true;
  if (TEXT_BASENAMES.has(base) || TEXT_BASENAMES.has(base.replace(/\..*$/, ''))) return true;
  if (ext === '' && data.length <= 4096) {
    // Heuristic: mostly printable
    let bad = 0;
    const n = Math.min(data.length, 512);
    for (let i = 0; i < n; i++) {
      const c = data[i];
      if (c === 0) return false;
      if (c < 9 || (c > 13 && c < 32 && c !== 27)) bad += 1;
    }
    return bad / n < 0.05;
  }
  return false;
}

function safeRelPath(relPath) {
  return relPath
    .replace(/\\/g, '/')
    .replace(/^\/+/, '')
    .split('/')
    .filter((p) => p && p !== '.' && p !== '..')
    .join('/');
}

/**
 * Unpack zip into outputDirectory/codebase and write manifest + brief.
 * @param {string} outputDirectory
 * @param {Buffer} zipBuf
 * @param {{ zip_filename?: string }} [opts]
 */
export async function harvestZipToCodebase(outputDirectory, zipBuf, opts = {}) {
  const entries = await readZipEntries(zipBuf);
  if (!entries.length) {
    throw httpError(400, 'zip contained no readable files', {
      phase: 'harvest',
      reason: 'empty_zip_entries'
    });
  }

  const codebaseRoot = path.join(outputDirectory, CODEBASE_DIR);
  await fsp.mkdir(codebaseRoot, { recursive: true });

  const included = [];
  const skipped = [];
  let totalBytes = 0;

  // Prefer shallow / readme-like files first for the byte budget.
  const ranked = [...entries].sort((a, b) => {
    const score = (entry) => {
      const lower = entry.path.toLowerCase();
      let s = 0;
      if (/readme/i.test(lower)) s -= 100;
      if (/package\.json$/i.test(lower)) s -= 80;
      if (/index\.(html|tsx?|jsx?)$/i.test(lower)) s -= 60;
      s += lower.split('/').length * 5;
      s += Math.min(entry.data?.length || 0, 100000) / 100000;
      return s;
    };
    return score(a) - score(b);
  });

  for (const entry of ranked) {
    const rel = safeRelPath(entry.path);
    if (!rel) {
      skipped.push({ path: entry.path, reason: 'empty_path' });
      continue;
    }
    if (shouldSkipPath(rel)) {
      skipped.push({ path: rel, reason: 'filtered_dir' });
      continue;
    }
    if (!looksLikeText(rel, entry.data)) {
      skipped.push({ path: rel, reason: 'non_text_or_binary' });
      continue;
    }
    let textBuf = entry.data;
    if (textBuf.length > MAX_FILE_BYTES) {
      textBuf = textBuf.subarray(0, MAX_FILE_BYTES);
      skipped.push({
        path: rel,
        reason: `truncated_to_${MAX_FILE_BYTES}_bytes`
      });
    }
    if (totalBytes + textBuf.length > MAX_EXTRACTED_TEXT_BYTES) {
      skipped.push({ path: rel, reason: 'budget_exhausted' });
      continue;
    }

    const dest = path.join(codebaseRoot, ...rel.split('/'));
    await fsp.mkdir(path.dirname(dest), { recursive: true });
    const text = textBuf.toString('utf8');
    await fsp.writeFile(dest, text, 'utf8');
    totalBytes += Buffer.byteLength(text, 'utf8');
    included.push({ path: rel, bytes: Buffer.byteLength(text, 'utf8') });
  }

  if (!included.length) {
    throw httpError(400, 'zip had no harvestable text sources', {
      phase: 'harvest',
      reason: 'no_text_files',
      skipped_count: skipped.length
    });
  }

  const zipFilename = String(opts.zip_filename || 'upload.zip').trim() || 'upload.zip';
  const manifest = [
    '# Codebase harvest manifest',
    '',
    `- zip_filename: ${zipFilename}`,
    `- zip_bytes: ${zipBuf.length}`,
    `- included_files: ${included.length}`,
    `- skipped_entries: ${skipped.length}`,
    `- harvested_text_bytes: ${totalBytes}`,
    `- max_extracted_text_bytes: ${MAX_EXTRACTED_TEXT_BYTES}`,
    '',
    '## Included',
    ...included.map((f) => `- \`${f.path}\` (${f.bytes} bytes)`),
    '',
    '## Skipped (sample)',
    ...skipped.slice(0, 40).map((f) => `- \`${f.path}\` — ${f.reason}`),
    skipped.length > 40 ? `- … ${skipped.length - 40} more` : ''
  ]
    .filter(Boolean)
    .join('\n');

  await fsp.writeFile(path.join(outputDirectory, CODEBASE_MANIFEST), manifest, 'utf8');

  const brief = {
    schema: 'codebase_brief/0.1',
    zip_filename: zipFilename,
    zip_bytes: zipBuf.length,
    included_count: included.length,
    skipped_count: skipped.length,
    harvested_text_bytes: totalBytes,
    included_paths: included.map((f) => f.path).slice(0, 200)
  };
  await fsp.writeFile(
    path.join(outputDirectory, CODEBASE_BRIEF),
    JSON.stringify(brief, null, 2),
    'utf8'
  );

  return brief;
}
