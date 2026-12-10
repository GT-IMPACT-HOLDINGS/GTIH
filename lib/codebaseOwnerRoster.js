/**
 * Owner roster for propose-from-codebase Jobs.
 * Selected pool owners → N OSNs with profile steering; none → default unassigned triad.
 */

export const DEFAULT_UNASSIGNED_OWNER = 'unassigned';
export const DEFAULT_UNASSIGNED_NODE_COUNT = 3;

/**
 * Hardcoded reverse-engineer owner pool (server-authoritative profile text for Jobs).
 * `summary` — short display hint
 * `profile` — role description (UI tooltips)
 * `title_guidance` — Title / output_spec steering for Hanuman (not shown in UI tooltips)
 */
export const CODEBASE_OWNER_POOL = Object.freeze([
  Object.freeze({
    id: 'thor',
    owner: 'Thor',
    summary: 'code designer & developer',
    profile:
      'Code designer & developer: owns how the program is built and delivered as working behavior.',
    title_guidance:
      'Title and output_spec should name a build/delivery outcome (what the software successfully constructs or enables for someone), treating the SUD as a black box.'
  }),
  Object.freeze({
    id: 'hulk',
    owner: 'Hulk',
    summary: 'security vulnerabilities',
    profile:
      'Security: owns trust boundaries, abuse cases, and protection of people and data.',
    title_guidance:
      'Title and output_spec should name a safety/integrity outcome (what remains safe, validated, or non-exploitable), treating the SUD as a black box.'
  }),
  Object.freeze({
    id: 'robin',
    owner: 'Robin',
    summary: 'UX/UI',
    profile: 'UX/UI: owns what people see, feel, and accomplish.',
    title_guidance:
      'Title and output_spec should name a human-facing interaction outcome (clarity, flow, feedback, delight), treating the SUD as a black box.'
  }),
  Object.freeze({
    id: 'moshe',
    owner: 'Moshe',
    summary: 'product management & strategy',
    profile:
      'Product management & strategy: owns the why — who the product is for, which need it fulfills, and what “success” means as a fulfilled user/business outcome.',
    title_guidance:
      'Title and output_spec should answer why this program exists and what valuable result it delivers, treating the SUD as a black box.'
  }),
  Object.freeze({
    id: 'hezi',
    owner: 'Hezi',
    summary: 'system architecture & data engineering',
    profile:
      'System architecture & data engineering: owns the macro shape — how major capabilities connect, how information moves end-to-end, and how the whole stays coherent under load.',
    title_guidance:
      'Title and output_spec should name structural/data-flow outcomes at system level, treating the SUD as a black box.'
  }),
  Object.freeze({
    id: 'elisha',
    owner: 'Elisha',
    summary: 'QA & DevOps',
    profile:
      'QA & DevOps: owns correctness under stress and operability — what must hold before people rely on it, how failures surface, and how the service stays reliable.',
    title_guidance:
      'Title and output_spec should name assurance/reliability outcomes (checks that pass, recoverable failures, live readiness), treating the SUD as a black box.'
  })
]);

const POOL_BY_OWNER = new Map(
  CODEBASE_OWNER_POOL.map((entry) => [entry.owner.toLowerCase(), entry])
);

/**
 * Resolve selected owner names into a roster for brief/prompt.
 * Unknown names are dropped; pool order is stable (not click order).
 *
 * @param {unknown} selectedOwners
 * @returns {{
 *   node_count: number,
 *   owners: string[],
 *   profiles: Array<{ owner: string, profile: string, summary?: string, title_guidance?: string }>,
 *   profile_steering: boolean,
 *   requested: string[],
 *   dropped: string[]
 * }}
 */
export function resolveCodebaseOwnerRoster(selectedOwners) {
  const raw = Array.isArray(selectedOwners) ? selectedOwners : [];
  const requested = [];
  const seen = new Set();
  const dropped = [];
  for (const item of raw) {
    const name = typeof item === 'string' ? item.trim() : '';
    if (!name) continue;
    requested.push(name);
    const entry = POOL_BY_OWNER.get(name.toLowerCase());
    if (!entry) {
      dropped.push(name);
      continue;
    }
    if (seen.has(entry.owner)) continue;
    seen.add(entry.owner);
  }

  // Preserve pool order regardless of request order.
  const ordered = CODEBASE_OWNER_POOL.filter((entry) => seen.has(entry.owner));

  if (ordered.length >= 1) {
    return {
      node_count: ordered.length,
      owners: ordered.map((e) => e.owner),
      profiles: ordered.map((e) => ({
        owner: e.owner,
        profile: e.profile,
        summary: e.summary,
        title_guidance: e.title_guidance
      })),
      profile_steering: true,
      requested,
      dropped
    };
  }

  return {
    node_count: DEFAULT_UNASSIGNED_NODE_COUNT,
    owners: Array.from(
      { length: DEFAULT_UNASSIGNED_NODE_COUNT },
      () => DEFAULT_UNASSIGNED_OWNER
    ),
    profiles: [],
    profile_steering: false,
    requested,
    dropped
  };
}
