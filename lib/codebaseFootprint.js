/**
 * Host footprints for propose-from-codebase (SUD → draft OSNG).
 *
 * Lexiom terms (see GTIH `public/gt2/gtih/API.md` “Footprint-then-synthesize”):
 * - **SUD** — the harvested program under `codebase/` (delivered software, not an OSN).
 * - **OSNG** — the draft Outcome Specification Graph Hanuman will propose later.
 * - **Footprints** — host-only structural markers written with **zero GT3 consults**.
 *   Hanuman must ground seed / `output_spec` / SCREEN-SHOT DoEs in these files.
 *
 * Three scans mirror the recovery order: input anchors → data-flow hints → sinks.
 * Soft-fail: always emit JSON skeletons + a manifest, even when the SUD has no UI/script.
 */

import fsp from 'fs/promises';
import path from 'path';
import { CODEBASE_DIR } from './codebaseZipHarvest.js';

/** Finished footprint filenames written beside the Job’s `codebase/` tree. */
export const INPUT_ANCHORS = 'INPUT_ANCHORS.json';
export const DATA_FLOWS = 'DATA_FLOWS.json';
export const SINK_PATTERNS = 'SINK_PATTERNS.json';
export const FOOTPRINT_MANIFEST = 'FOOTPRINT_MANIFEST.md';

/** Canonical list of footprint artifacts recorded on PROPOSE_BRIEF / HANDOFF. */
export const FOOTPRINT_ARTIFACTS = Object.freeze([
  INPUT_ANCHORS,
  DATA_FLOWS,
  SINK_PATTERNS,
  FOOTPRINT_MANIFEST
]);

/** Only these extensions are treated as UI/script sources for footprint scans. */
const SCAN_EXT = new Set([
  '.html',
  '.htm',
  '.js',
  '.mjs',
  '.cjs',
  '.jsx',
  '.ts',
  '.tsx'
]);

/** Label/static text that suggests “profile / person” input near a control. */
const LABEL_HINTS =
  /\b(name|age|email|user|username|profile|preference|password|phone|address)\b/i;
/** Literal greeting language near a sink — hints a personalized-output outcome. */
const GREETING_HINTS =
  /\b(hello|welcome|hi\b|greetings|dear\s+\w+)/i;

/**
 * Recursively list every file under a directory (absolute paths).
 * Intent: discover harvested SUD paths so we can filter to scan-worthy extensions.
 *
 * @param {string} dir
 * @returns {Promise<string[]>}
 */
async function walkFiles(dir) {
  const out = [];
  let entries;
  try {
    entries = await fsp.readdir(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const ent of entries) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) {
      out.push(...(await walkFiles(full)));
    } else if (ent.isFile()) {
      out.push(full);
    }
  }
  return out;
}

/**
 * Map a character index in a source buffer to a 1-based line number.
 * Intent: give Hanuman / humans a stable locus (“index.html:51”) for each marker.
 */
function lineOf(text, index) {
  if (index < 0) return 1;
  return text.slice(0, index).split(/\r?\n/).length;
}

/**
 * Shorten a snippet for footprint JSON (single line, capped length).
 * Intent: keep markers small enough to ship in Job workspace without dumping the SUD.
 */
function clipSnippet(s, n = 80) {
  const t = String(s || '')
    .replace(/\s+/g, ' ')
    .trim();
  if (t.length <= n) return t;
  return t.slice(0, n - 1) + '…';
}

/**
 * Read one HTML attribute from a raw tag string (best-effort).
 * Intent: recover id/name/placeholder so input anchors name the control, not only its markup.
 */
function attr(tag, name) {
  const re = new RegExp(`\\b${name}\\s*=\\s*["']([^"']*)["']`, 'i');
  const m = tag.match(re);
  return m ? m[1] : null;
}

/**
 * Scan one file for **input anchors** — where the SUD gathers user data.
 * Intent: support the “profile / ask-name” side of a draft OSNG (forms, inputs, Name-like labels).
 * This is structural evidence of an outcome boundary, not yet an `output_spec`.
 *
 * @param {string} relPath path relative to `codebase/`
 * @param {string} text file contents
 * @returns {{ forms: object[], inputs: object[], labels: object[] }}
 */
function scanInputAnchors(relPath, text) {
  const forms = [];
  const inputs = [];
  const labels = [];

  // Forms mark a gather-data surface in the SUD.
  const formRe = /<form\b[^>]*>/gi;
  let m;
  while ((m = formRe.exec(text))) {
    forms.push({
      path: relPath,
      line: lineOf(text, m.index),
      snippet: clipSnippet(m[0], 120)
    });
  }

  // Inputs / textareas / selects are the concrete controls Ram’s outcome may name.
  const inputRe = /<(input|textarea|select)\b[^>]*>/gi;
  while ((m = inputRe.exec(text))) {
    const tag = m[0];
    inputs.push({
      path: relPath,
      line: lineOf(text, m.index),
      tag: (m[1] || 'input').toLowerCase(),
      type: attr(tag, 'type') || (m[1] && m[1].toLowerCase() !== 'input' ? m[1].toLowerCase() : 'text'),
      id: attr(tag, 'id'),
      name: attr(tag, 'name'),
      placeholder: attr(tag, 'placeholder'),
      snippet: clipSnippet(tag, 120)
    });
  }

  // <label> prose often names the human meaning of a field (“Your Name”).
  const labelRe = /<label\b[^>]*>([\s\S]*?)<\/label>/gi;
  while ((m = labelRe.exec(text))) {
    const inner = String(m[1] || '')
      .replace(/<[^>]+>/g, ' ')
      .trim();
    if (!inner) continue;
    labels.push({
      path: relPath,
      line: lineOf(text, m.index),
      text: clipSnippet(inner, 60),
      profile_hint: LABEL_HINTS.test(inner)
    });
  }

  // Static “Name:” / “Email:” style text near markup — semantic proximity without a <label>.
  const staticRe = /(?:^|>)([^<>]{0,40}\b(?:Name|Age|Email|User|Profile|Preference)\s*:?\s*)/gim;
  while ((m = staticRe.exec(text))) {
    const t = clipSnippet(m[1], 60);
    if (!t) continue;
    labels.push({
      path: relPath,
      line: lineOf(text, m.index),
      text: t,
      profile_hint: true,
      kind: 'static_proximity'
    });
  }

  return { forms, inputs, labels };
}

/**
 * Scan one file for **data-flow hints** — how input leaves the DOM into script memory.
 * Intent: show that the SUD *uses* profile data (sources + listeners), not only displays fields.
 * Edges are approximate (regex); empty arrays are honest when the host cannot prove a path.
 *
 * @param {string} relPath
 * @param {string} text
 * @returns {{ sources: object[], listeners: object[], edges: object[] }}
 */
function scanDataFlows(relPath, text) {
  const sources = [];
  const listeners = [];
  const edges = [];

  // Reads of .value / .checked from getElementById / querySelector — classic DOM sources.
  const valueRe =
    /(?:document\.)?(?:getElementById|querySelector(?:All)?)\s*\(\s*(['"`])([^'"`]+)\1\s*\)(?:\s*\[[^\]]+\])?\s*(?:\.\s*value|\.\s*checked)/g;
  let m;
  while ((m = valueRe.exec(text))) {
    sources.push({
      path: relPath,
      line: lineOf(text, m.index),
      hook: m[0].includes('getElementById') ? 'getElementById' : 'querySelector',
      selector: m[2],
      property: m[0].includes('checked') ? 'checked' : 'value',
      snippet: clipSnippet(m[0], 100)
    });
  }

  // Assignment into a local — links DOM control → variable name for later sink grounding.
  const assignRe =
    /(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*[^=\n]*?(?:getElementById|querySelector)\s*\(\s*(['"`])([^'"`]+)\2\s*\)[^\n]*?\.\s*value/g;
  while ((m = assignRe.exec(text))) {
    const varName = m[1];
    const selector = m[3];
    sources.push({
      path: relPath,
      line: lineOf(text, m.index),
      hook: 'assignment',
      selector,
      variable: varName,
      property: 'value',
      snippet: clipSnippet(m[0], 120)
    });
    edges.push({
      path: relPath,
      line: lineOf(text, m.index),
      from: `dom:${selector}`,
      to: `var:${varName}`,
      kind: 'source_capture'
    });
  }

  // Event listeners mark when the SUD *acts* on gathered data (submit / click / input).
  const listenRe =
    /\.addEventListener\s*\(\s*(['"`])(click|submit|input|change|keyup|keydown)\1/g;
  while ((m = listenRe.exec(text))) {
    listeners.push({
      path: relPath,
      line: lineOf(text, m.index),
      event: m[2],
      snippet: clipSnippet(text.slice(m.index, m.index + 80), 100)
    });
  }

  // Inline HTML handlers — same intent when the page wires onclick/onsubmit without addEventListener.
  const onclickRe = /\bon(?:click|submit)\s*=\s*(['"`])([^'"`]*)\1/gi;
  while ((m = onclickRe.exec(text))) {
    listeners.push({
      path: relPath,
      line: lineOf(text, m.index),
      event: /onsubmit/i.test(m[0]) ? 'submit' : 'click',
      handler: clipSnippet(m[2], 80),
      kind: 'inline_html',
      snippet: clipSnippet(m[0], 100)
    });
  }

  return { sources, listeners, edges };
}

/**
 * Scan one file for **sinks** — where processed values become visible outcome on the page.
 * Intent: ground SCREEN-SHOT `inspection_prompt`s and “greeting” child OSNs in observable DOM writes.
 * Greeting literals / templates are extra hints that the SUD personalizes output with the name.
 *
 * @param {string} relPath
 * @param {string} text
 * @returns {{ sinks: object[], templates: object[] }}
 */
function scanSinkPatterns(relPath, text) {
  const sinks = [];
  const templates = [];

  // DOM write sites and alert() — places a DoE screenshot could later attest.
  const sinkRe =
    /\.\s*(innerText|innerHTML|textContent|outerHTML)\s*=|(\balert\s*\()/g;
  let m;
  while ((m = sinkRe.exec(text))) {
    const kind = m[1] || (m[2] ? 'alert' : 'unknown');
    const start = Math.max(0, m.index - 40);
    const end = Math.min(text.length, m.index + 120);
    const window = text.slice(start, end);
    sinks.push({
      path: relPath,
      line: lineOf(text, m.index),
      kind,
      greeting_hint: GREETING_HINTS.test(window),
      snippet: clipSnippet(window, 140)
    });
  }

  // Template literals that interpolate values — often “Hello ${name}” style outcomes.
  const tplRe = /`([^`]*\$\{[^`]+\}[^`]*)`/g;
  while ((m = tplRe.exec(text))) {
    const body = m[1];
    if (!GREETING_HINTS.test(body) && !/\$\{/.test(body)) continue;
    templates.push({
      path: relPath,
      line: lineOf(text, m.index),
      kind: 'template_literal',
      greeting_hint: GREETING_HINTS.test(body),
      snippet: clipSnippet(m[0], 140)
    });
  }

  // String concatenation that glues greeting words to dynamic parts.
  const concatHelloRe =
    /(['"`])([^'"`]*(?:Hello|Welcome|Hi)[^'"`]*)\1\s*\+|^\s*.*\+\s*(['"`])([^'"`]*(?:Hello|Welcome|Hi)[^'"`]*)\3/gim;
  while ((m = concatHelloRe.exec(text))) {
    templates.push({
      path: relPath,
      line: lineOf(text, m.index),
      kind: 'string_concat',
      greeting_hint: true,
      snippet: clipSnippet(m[0], 140)
    });
  }

  // Bare “Hello” / “Welcome” literals — weak but useful when sinks lack greeting_hint.
  const helloLitRe = /(['"`])((?:Hello|Welcome)[^'"`]{0,40})\1/g;
  while ((m = helloLitRe.exec(text))) {
    templates.push({
      path: relPath,
      line: lineOf(text, m.index),
      kind: 'greeting_literal',
      greeting_hint: true,
      snippet: clipSnippet(m[0], 80)
    });
  }

  return { sinks, templates };
}

/**
 * Write all host footprints for one propose-from-codebase Job directory.
 *
 * Intent (GTIH PoR sweet spot):
 * 1. Read the harvested **SUD** under `codebase/`.
 * 2. Emit anchors / flows / sinks **without consulting GT3**.
 * 3. Leave a manifest so Hanuman’s later single synthesis Job can ground the draft **OSNG**
 *    (`output_spec` + one SCREEN-SHOT DoE per node) in observable SUD structure.
 *
 * Soft-fail: if there is no HTML/JS, still write empty JSON + a weak note — the Job continues;
 * Hanuman must not invent a confident UI story Ram never saw in the SUD.
 *
 * @param {string} outputDirectory Job dir that already contains `codebase/`
 * @returns {Promise<{
 *   footprint_artifacts: string[],
 *   summary: object,
 *   weak: boolean,
 *   notes: string[]
 * }>}
 */
export async function writeCodebaseFootprints(outputDirectory) {
  const codebaseRoot = path.join(outputDirectory, CODEBASE_DIR);
  const allFiles = await walkFiles(codebaseRoot);
  const scanFiles = allFiles.filter((abs) =>
    SCAN_EXT.has(path.extname(abs).toLowerCase())
  );

  const anchors = { schema: 'input_anchors/0.1', forms: [], inputs: [], labels: [] };
  const flows = { schema: 'data_flows/0.1', sources: [], listeners: [], edges: [] };
  const sinksDoc = { schema: 'sink_patterns/0.1', sinks: [], templates: [] };

  const notes = [];
  if (!scanFiles.length) {
    notes.push(
      'No HTML/JS/TS files under codebase/ — footprints are empty skeletons. Synthesis must state uncertainty; do not invent a confident UI story.'
    );
  }

  // Per-file: accumulate the three footprint planes for the whole SUD tree.
  for (const abs of scanFiles) {
    const rel = path.relative(codebaseRoot, abs).split(path.sep).join('/');
    let text;
    try {
      text = await fsp.readFile(abs, 'utf8');
    } catch {
      notes.push(`Skipped unreadable file: ${rel}`);
      continue;
    }
    const a = scanInputAnchors(rel, text);
    anchors.forms.push(...a.forms);
    anchors.inputs.push(...a.inputs);
    anchors.labels.push(...a.labels);

    const f = scanDataFlows(rel, text);
    flows.sources.push(...f.sources);
    flows.listeners.push(...f.listeners);
    flows.edges.push(...f.edges);

    const s = scanSinkPatterns(rel, text);
    sinksDoc.sinks.push(...s.sinks);
    sinksDoc.templates.push(...s.templates);
  }

  // Counts travel on HANDOFF / RUN_RESULT meta — not part of the finished OSNG document.
  const summary = {
    scanned_files: scanFiles.length,
    forms: anchors.forms.length,
    inputs: anchors.inputs.length,
    labels: anchors.labels.length,
    sources: flows.sources.length,
    listeners: flows.listeners.length,
    edges: flows.edges.length,
    sinks: sinksDoc.sinks.length,
    templates: sinksDoc.templates.length,
    greeting_hints:
      sinksDoc.sinks.filter((x) => x.greeting_hint).length +
      sinksDoc.templates.filter((x) => x.greeting_hint).length
  };

  // “Weak” means Hanuman should admit uncertainty in seed — still emit three draft OSNs.
  const weak =
    summary.scanned_files === 0 ||
    (summary.inputs === 0 &&
      summary.sources === 0 &&
      summary.sinks === 0 &&
      summary.templates === 0);

  if (weak && scanFiles.length) {
    notes.push(
      'Scanned UI/script files but found little structure (no inputs/sources/sinks). Treat footprints as weak.'
    );
  }

  await fsp.writeFile(
    path.join(outputDirectory, INPUT_ANCHORS),
    JSON.stringify(anchors, null, 2),
    'utf8'
  );
  await fsp.writeFile(
    path.join(outputDirectory, DATA_FLOWS),
    JSON.stringify(flows, null, 2),
    'utf8'
  );
  await fsp.writeFile(
    path.join(outputDirectory, SINK_PATTERNS),
    JSON.stringify(sinksDoc, null, 2),
    'utf8'
  );

  // Human-readable gate for the laborer: what the host already proved about the SUD.
  const manifest = [
    '# Footprint manifest (host, 0 GT3 trips)',
    '',
    'Structural markers for SUD → OSNG synthesis. Hanuman must ground seed / output_spec / DoE in these files before consulting GT3.',
    '',
    `- scanned_files: ${summary.scanned_files}`,
    `- forms: ${summary.forms}`,
    `- inputs: ${summary.inputs}`,
    `- labels: ${summary.labels}`,
    `- sources: ${summary.sources}`,
    `- listeners: ${summary.listeners}`,
    `- edges: ${summary.edges}`,
    `- sinks: ${summary.sinks}`,
    `- templates: ${summary.templates}`,
    `- greeting_hints: ${summary.greeting_hints}`,
    `- weak: ${weak}`,
    '',
    '## Artifacts',
    ...FOOTPRINT_ARTIFACTS.filter((n) => n !== FOOTPRINT_MANIFEST).map(
      (n) => `- \`${n}\``
    ),
    '',
    '## Notes',
    ...(notes.length ? notes.map((n) => `- ${n}`) : ['- Footprints look usable for synthesis.'])
  ].join('\n');

  await fsp.writeFile(path.join(outputDirectory, FOOTPRINT_MANIFEST), manifest, 'utf8');

  return {
    footprint_artifacts: [...FOOTPRINT_ARTIFACTS],
    summary,
    weak,
    notes
  };
}
