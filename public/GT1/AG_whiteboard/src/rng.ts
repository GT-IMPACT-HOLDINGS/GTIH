/** Mulberry32 seeded PRNG — same seed yields the same sequence. */
export function createRng(seed: number): () => number {
  let t = seed >>> 0;
  return () => {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

export const DEFAULT_VELOCITY_MIN_SEC = 5;
export const DEFAULT_VELOCITY_MAX_SEC = 8;

/** Sample work duration uniformly in [minSec, maxSec] (left→right node fill). */
export function sampleTraversalSeconds(
  rng: () => number,
  minSec: number = DEFAULT_VELOCITY_MIN_SEC,
  maxSec: number = DEFAULT_VELOCITY_MAX_SEC,
): number {
  const lo = Math.min(minSec, maxSec);
  const hi = Math.max(minSec, maxSec);
  return lo + rng() * (hi - lo);
}

export function randomSeed(): number {
  return (Math.random() * 0xffffffff) >>> 0;
}
