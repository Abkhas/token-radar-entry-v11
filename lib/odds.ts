// The token-odds stage: a logistic model of one question — does this protocol have a token? — with
// age, a missing-date flag and, this version, the protocol's category.
//
// Fitting is Newton's method on the logistic likelihood (IRLS), plain arrays, no library. Every term
// enters as one column, so a term can be dropped or added and the whole stage refitted in the same
// loop; that is what makes the comparison rows on the page possible without a second implementation.

import { SEED, SPLITS, TRAIN_SHARE, ageDays, type SnapshotProtocol } from './spec.ts';

/** A design is a feature function per stage: the same protocol in, one row of numbers out. */
export type Features = (p: SnapshotProtocol) => number[];

export interface Design {
  /** The five categories with the most protocols in the snapshot, by count then name. */
  cats: string[];
  /** The median age in days, for the protocols that carry a listing date. */
  medianAgeDays: number;
  base: Features;
  category: Features;
  tvl: Features;
  growth: Features;
  chains: Features;
  placebo: Features;
  noAge: Features;
  noUndated: Features;
}

/** A fitted stage: its coefficient vector. */
export interface Fit {
  beta: number[];
}

const sigmoid = (z: number): number => 1 / (1 + Math.exp(-Math.max(-30, Math.min(30, z))));

const median = (xs: number[]): number => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length === 0 ? 0 : s[Math.floor(s.length / 2)]!;
};

/** FNV-1a over a slug, scaled to [0,1): the placebo column, deterministic and meaningless by design. */
function hash01(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h / 0x100000000;
}

/** The five categories the snapshot carries most of, by count then name. */
export function topCategories(protocols: SnapshotProtocol[], k = 5): string[] {
  const counts = new Map<string, number>();
  for (const p of protocols) {
    const c = p.category ?? '(none)';
    counts.set(c, (counts.get(c) ?? 0) + 1);
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
    .slice(0, k)
    .map(([c]) => c);
}

/** The design the page's rows share: one set of category dummies, one median age. */
export function designFor(protocols: SnapshotProtocol[], asOf: string): Design {
  const cats = topCategories(protocols);
  const ages = protocols.map((p) => ageDays(asOf, p.listed_at)).filter((a): a is number => a !== null);
  const medianAgeDays = median(ages);
  const years = (p: SnapshotProtocol): number => Math.min(6, (ageDays(asOf, p.listed_at) ?? medianAgeDays) / 365);
  const undated = (p: SnapshotProtocol): number => (p.listed_at === null ? 1 : 0);
  const dummies = (p: SnapshotProtocol): number[] => cats.map((c) => (p.category === c ? 1 : 0));
  const core = (p: SnapshotProtocol): number[] => [1, years(p), undated(p)];
  const growth = (p: SnapshotProtocol): number => Math.max(-80, Math.min(200, p.change_7d ?? 0)) / 100;
  return {
    cats,
    medianAgeDays,
    base: core,
    category: (p) => [...core(p), ...dummies(p)],
    tvl: (p) => [1, Math.log10(p.tvl_usd), years(p), undated(p)],
    growth: (p) => [...core(p), growth(p)],
    chains: (p) => [...core(p), Math.min(10, p.chains.length)],
    placebo: (p) => [...core(p), hash01(p.slug)],
    noAge: (p) => [1, undated(p)],
    noUndated: (p) => [1, years(p)],
  };
}

/** The default fit's column, and how each stage is named in the evidence. */
export type StageKey = 'base' | 'category' | 'tvl' | 'growth' | 'chains' | 'placebo' | 'noAge' | 'noUndated';

export const STAGES: StageKey[] = ['base', 'category', 'tvl', 'growth', 'chains', 'placebo', 'noAge', 'noUndated'];

/**
 * Newton's method on the logistic likelihood: start at the base rate's log-odds, add the step the
 * Hessian allows, stop when the largest step is under 1e-8. A ridge of 1e-6 only keeps a column that
 * is all zeros from making the matrix singular; it is not tuning.
 */
export function fit(X: number[][], y: number[]): Fit {
  const n = X.length;
  const d = X[0]!.length;
  const beta = new Array<number>(d).fill(0);
  const positives = y.reduce((a, b) => a + b, 0);
  beta[0] = Math.log((positives + 0.5) / (n - positives + 0.5));
  const lambda = 1e-6;
  for (let step = 0; step < 60; step++) {
    const H: number[][] = Array.from({ length: d }, () => new Array<number>(d).fill(0));
    const g = new Array<number>(d).fill(0);
    for (let i = 0; i < n; i++) {
      const x = X[i]!;
      let z = 0;
      for (let j = 0; j < d; j++) z += beta[j]! * x[j]!;
      const p = sigmoid(z);
      const w = Math.max(1e-6, p * (1 - p));
      const r = y[i]! - p;
      for (let j = 0; j < d; j++) {
        g[j]! += r * x[j]!;
        for (let k = j; k < d; k++) H[j]![k]! += w * x[j]! * x[k]!;
      }
    }
    for (let j = 0; j < d; j++) {
      for (let k = 0; k < j; k++) H[j]![k] = H[k]![j]!;
      H[j]![j]! += lambda;
    }
    // Gauss-Jordan on [H | g]: the step is H^-1 g.
    const A = H.map((row, i) => [...row, g[i]!]);
    for (let c = 0; c < d; c++) {
      let pivot = c;
      for (let r = c + 1; r < d; r++) if (Math.abs(A[r]![c]!) > Math.abs(A[pivot]![c]!)) pivot = r;
      if (Math.abs(A[pivot]![c]!) < 1e-12) continue;
      [A[c], A[pivot]] = [A[pivot]!, A[c]!];
      for (let r = 0; r < d; r++) {
        if (r === c) continue;
        const f = A[r]![c]! / A[c]![c]!;
        for (let k = c; k <= d; k++) A[r]![k]! -= f * A[c]![k]!;
      }
    }
    let largest = 0;
    for (let j = 0; j < d; j++) {
      const delta = Math.abs(A[j]![j]!) > 1e-12 ? A[j]![d]! / A[j]![j]! : 0;
      beta[j]! += delta;
      largest = Math.max(largest, Math.abs(delta));
    }
    if (largest < 1e-8) break;
  }
  return { beta };
}

/** One protocol's probability under a fit. */
export function probability(fit: Fit, x: number[]): number {
  let z = 0;
  for (let j = 0; j < x.length; j++) z += fit.beta[j]! * x[j]!;
  return sigmoid(z);
}

/** Mean Brier score: how close the probabilities came, squared. */
export function brier(y: number[], p: number[]): number {
  let s = 0;
  for (let i = 0; i < y.length; i++) s += (p[i]! - y[i]!) ** 2;
  return s / y.length;
}

/** Area under the ROC curve, ties counted at the mean rank. */
export function auc(y: number[], p: number[]): number {
  const idx = y.map((_, i) => i).sort((a, b) => p[a]! - p[b]!);
  let rank = 1;
  let i = 0;
  let sum = 0;
  const positives = y.reduce((a, b) => a + b, 0);
  const negatives = y.length - positives;
  while (i < idx.length) {
    let j = i;
    while (j < idx.length && p[idx[j]!] === p[idx[i]!]) j++;
    const avg = (rank + rank + (j - i) - 1) / 2;
    for (let k = i; k < j; k++) if (y[idx[k]!] === 1) sum += avg;
    rank += j - i;
    i = j;
  }
  return positives && negatives ? (sum - (positives * (positives + 1)) / 2) / (positives * negatives) : 0.5;
}

/** mulberry32: a small seeded generator, so the thirty splits are the same thirty every build. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The indices of one split: a shuffle, then the first 70% train and the rest test. */
export function split(n: number, random: () => number): { train: number[]; test: number[] } {
  const idx = Array.from({ length: n }, (_, i) => i);
  for (let i = idx.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [idx[i], idx[j]] = [idx[j]!, idx[i]!];
  }
  const cut = Math.floor(n * TRAIN_SHARE);
  return { train: idx.slice(0, cut), test: idx.slice(cut) };
}

/** The fixed split set: SPLITS shuffles from one seed, each with its own 70/30 cut. */
export function splitSet(n: number): { train: number[]; test: number[] }[] {
  const random = rng(SEED);
  return Array.from({ length: SPLITS }, () => split(n, random));
}
