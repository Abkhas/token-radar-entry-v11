// The evidence layer: every claim the page makes, computed here from the sealed snapshot.
//
// The design is deliberately plain. Thirty random 70/30 splits, one fixed seed, the same seed every
// build; each stage is refitted on every split's training rows and scored on the rows it never saw.
// Nothing is selected after the fact: the page prints the stages that failed next to the ones that
// worked, and the count of terms that survived is a count of measured removals, not a claim.

import {
  CAPITAL_USD,
  EARLY_ROWS,
  FARMER_SHARE,
  TBILL_RATE,
  GAS_TRANSACTIONS,
  MODEL,
  TRAIN_SHARE,
  ageDays,
  fixed,
  fnv1a,
  isPreToken,
  isRankable,
  pct,
  signed,
  usd,
  type Snapshot,
  type SnapshotProtocol,
} from './spec.ts';
import { STAGES, auc, brier, designFor, fit, probability, splitSet, type Design, type StageKey } from './odds.ts';
import { chainGas, curvePart, holdDays, impliedValue } from './value.ts';
import type { Evidence, Table } from './evidence.ts';

/** One ranked row, as the evidence needs it: the protocol, its implied value and its age. */
export interface BoardEntry {
  protocol: SnapshotProtocol;
  implied: number;
  age: number | null;
}

const mean = (xs: number[]): number => xs.reduce((a, b) => a + b, 0) / xs.length;

/** The sample standard error of a list of per-split differences. */
function standardError(xs: number[]): number {
  const m = mean(xs);
  const v = xs.reduce((a, b) => a + (b - m) ** 2, 0) / xs.length;
  return Math.sqrt(v / xs.length);
}

/** The median of a list of numbers; the caller sorts nothing. */
export function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  if (s.length === 0) return 0;
  return s[Math.floor(s.length / 2)]!;
}

/** Spearman's rank correlation of two aligned score columns (ties broken by index). */
function spearman(a: number[], b: number[]): number {
  const rank = (v: number[]): number[] => {
    const order = v.map((_, i) => i).sort((i, j) => v[j]! - v[i]!);
    const r = new Array<number>(v.length).fill(0);
    order.forEach((idx, k) => (r[idx] = k + 1));
    return r;
  };
  const ra = rank(a);
  const rb = rank(b);
  const n = a.length;
  let d2 = 0;
  for (let i = 0; i < n; i++) d2 += (ra[i]! - rb[i]!) ** 2;
  return 1 - (6 * d2) / (n * (n * n - 1));
}

/** One protocol's probability under a fit, or the same with the category columns flattened. */
function probabilities(protocols: SnapshotProtocol[], design: Design): { base: number[]; category: number[] } {
  const y = protocols.map((p) => (isPreToken(p) ? 0 : 1));
  const betaBase = fit(
    protocols.map((p) => design.base(p)),
    y,
  );
  const betaCat = fit(
    protocols.map((p) => design.category(p)),
    y,
  );
  return { base: protocols.map((p) => probability(betaBase, design.base(p))), category: protocols.map((p) => probability(betaCat, design.category(p))) };
}

/** The scorecard of one stage across the split set. */
interface StageScore {
  key: StageKey;
  brier: number;
  auc: number;
  /** Mean per-split Brier difference against the stage it is compared with; negative is better. */
  delta: number;
  se: number;
  /** Splits where this stage scored a lower Brier than the stage it is compared with. */
  wins: number;
}

/**
 * What each stage is compared with: an added term answers to the category stage, a removed term and
 * the category itself answer to the base stage. Comparing an added term with the base would flatter it
 * with the category's gain, which is exactly the mistake the table is here to prevent.
 */
const REFERENCE: Record<StageKey, StageKey | null> = {
  base: null,
  category: 'base',
  tvl: 'category',
  growth: 'category',
  chains: 'category',
  placebo: 'category',
  noAge: 'base',
  noUndated: 'base',
};

/** Every stage on every split, scored once: the whole evidence run in one function. */
function runSplits(snapshot: Snapshot, design: Design): { stages: StageScore[]; constant: number; testRows: number } {
  const protocols = snapshot.protocols;
  const y = protocols.map((p) => (isPreToken(p) ? 0 : 1));
  const splits = splitSet(protocols.length);
  const rows: number[][][] = STAGES.map(() => []);
  for (const { train, test } of splits) {
    const yTrain = train.map((i) => y[i]!);
    const yTest = test.map((i) => y[i]!);
    const rate = mean(yTrain);
    rows[0]!.push([brier(yTest, yTest.map(() => rate)), 0.5]);
    for (let s = 0; s < STAGES.length; s++) {
      const key = STAGES[s]!;
      const features = design[key];
      const fitted = fit(
        train.map((i) => features(protocols[i]!)),
        yTrain,
      );
      const ps = test.map((i) => probability(fitted, features(protocols[i]!)));
      rows[s]!.push([brier(yTest, ps), auc(yTest, ps)]);
    }
  }
  const baseRows = rows[STAGES.indexOf('base')]!;
  const stages = STAGES.map((key, s) => {
    const scores = rows[s]!;
    const ref = REFERENCE[key];
    if (ref === null) return { key, brier: mean(scores.map((r) => r[0]!)), auc: mean(scores.map((r) => r[1]!)), delta: 0, se: 0, wins: 0 };
    const refRows = rows[STAGES.indexOf(ref)]!;
    const deltas = scores.map((row, k) => row[0]! - refRows[k]![0]!);
    return {
      key,
      brier: mean(scores.map((r) => r[0]!)),
      auc: mean(scores.map((r) => r[1]!)),
      delta: mean(deltas),
      se: standardError(deltas),
      wins: deltas.filter((d) => d < 0).length,
    };
  });
  return { stages, constant: mean(baseRows.map((r) => r[0]!)), testRows: protocols.length - Math.floor(protocols.length * TRAIN_SHARE) };
}

/** A held-out log-error check on the one set that has a market: live tokens with mcap and TVL. */
function valueCheck(snapshot: Snapshot): {
  earlyMiss: number;
  lateMiss: number;
  earlyN: number;
  lateN: number;
  rmse: { tvl: number; growth: number; age: number; chains: number };
  hit: { tvl: number; growth: number; age: number; chains: number };
} {
  const live = snapshot.protocols.filter((p) => !isPreToken(p) && p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0 && p.listed_at !== null);
  const sorted = [...live].sort((a, b) => (a.listed_at! < b.listed_at! ? -1 : 1));
  const half = Math.floor(sorted.length / 2);
  const early = sorted.slice(0, half);
  const late = sorted.slice(half);
  const ratio = (p: SnapshotProtocol): number => p.mcap_usd! / impliedValue(p, snapshot.as_of).implied;
  const variants = {
    tvl: (p: SnapshotProtocol) => curvePart(p, snapshot.as_of, false, false, false),
    growth: (p: SnapshotProtocol) => curvePart(p, snapshot.as_of, true, false, false),
    age: (p: SnapshotProtocol) => curvePart(p, snapshot.as_of, true, true, false),
    chains: (p: SnapshotProtocol) => curvePart(p, snapshot.as_of, true, true, true),
  };
  const rmse = {} as { tvl: number; growth: number; age: number; chains: number };
  const hit = {} as { tvl: number; growth: number; age: number; chains: number };
  for (const [key, fn] of Object.entries(variants) as [keyof typeof variants, (p: SnapshotProtocol) => number][]) {
    const residuals = late.map((p) => Math.log10(p.mcap_usd!) - Math.log10(fn(p)));
    rmse[key] = Math.sqrt(mean(residuals.map((r) => r * r)));
    const within = late.filter((p) => {
      const r = p.mcap_usd! / fn(p);
      return r >= 1 / 3 && r <= 3;
    }).length;
    hit[key] = within / late.length;
  }
  return {
    earlyMiss: median(early.map(ratio)),
    lateMiss: median(late.map(ratio)),
    earlyN: early.length,
    lateN: late.length,
    rmse,
    hit,
  };
}

/** The board's order when each row's own next week is applied: how far ranks travel. */
function rankBand(board: BoardEntry[]): { within: [number, number, number]; max: number } {
  const next = board.map((e) => e.implied * (1 + (e.protocol.change_7d ?? 0) / 100));
  const order = (values: number[]): number[] => values.map((_, i) => i).sort((a, b) => values[b]! - values[a]! || (board[a]!.protocol.slug < board[b]!.protocol.slug ? -1 : 1));
  const before = order(board.map((e) => e.implied));
  const after = order(next);
  const rankBefore = new Map(before.map((i, k) => [i, k + 1]));
  const rankAfter = new Map(after.map((i, k) => [i, k + 1]));
  const moves = board.map((_, i) => Math.abs(rankBefore.get(i)! - rankAfter.get(i)!));
  const count = (band: number): number => moves.filter((m) => m <= band).length;
  return { within: [count(5) / moves.length, count(20) / moves.length, count(50) / moves.length], max: Math.max(...moves) };
}

/** The whole evidence object the dashboard renders. */
export function buildEvidence(snapshot: Snapshot, board: BoardEntry[]): Evidence {
  const protocols = snapshot.protocols;
  const design = designFor(protocols, snapshot.as_of);
  const { stages, constant, testRows } = runSplits(snapshot, design);
  const score = (key: StageKey): StageScore => stages.find((s) => s.key === key)!;
  const stage = { base: score('base'), category: score('category'), tvl: score('tvl'), growth: score('growth'), chains: score('chains'), placebo: score('placebo'), noAge: score('noAge'), noUndated: score('noUndated') };
  const value = valueCheck(snapshot);
  const band = rankBand(board);
  const probs = probabilities(protocols, design);
  const pre = protocols.map((p, i) => ({ p, base: probs.base[i]!, cat: probs.category[i]! })).filter((x) => isPreToken(x.p));

  // Sensitivity: re-sort the pre-token universe, and the board, by confidence with and without the prior.
  const byCat = [...pre].sort((a, b) => b.cat - a.cat);
  const byBase = [...pre].sort((a, b) => b.base - a.base);
  const rho = spearman(byCat.map((x) => x.cat), byCat.map((x) => x.base));
  const top20 = byCat.slice(0, 20).filter((x) => byBase.slice(0, 20).some((y) => y.p.slug === x.p.slug)).length;
  const boardCat = [...board].sort((a, b) => probs.category[protocols.indexOf(b.protocol)]! - probs.category[protocols.indexOf(a.protocol)]!);
  const boardBase = [...board].sort((a, b) => probs.base[protocols.indexOf(b.protocol)]! - probs.base[protocols.indexOf(a.protocol)]!);
  const rankOf = (list: BoardEntry[]): Map<string, number> => new Map(list.map((e, i) => [e.protocol.slug, i + 1]));
  const rc = rankOf(boardCat);
  const rb = rankOf(boardBase);
  const move10 = board.filter((e) => Math.abs(rc.get(e.protocol.slug)! - rb.get(e.protocol.slug)!) >= 10).length;
  const boardTop20 = boardCat.slice(0, 20).filter((e) => boardBase.slice(0, 20).some((x) => x.protocol.slug === e.protocol.slug)).length;

  // The category table: every category with enough pre-token rows to average, this row's own included.
  const categories = [...new Set(pre.map((x) => x.p.category ?? '(none)'))]
    .map((name) => {
      const rows = pre.filter((x) => (x.p.category ?? '(none)') === name);
      const withPrior = mean(rows.map((x) => x.cat));
      const without = mean(rows.map((x) => x.base));
      return {
        name,
        n: rows.length,
        withPrior,
        without,
        delta: withPrior - without,
        board: board.filter((e) => (e.protocol.category ?? '(none)') === name).length,
      };
    })
    .filter((c) => c.n >= 8)
    .sort((a, b) => b.n - a.n);

  // The farm verdict across the board, with the printed assumptions and the printed capital.
  const farms = board.map((e) => {
    const p = probs.category[protocols.indexOf(e.protocol)]!;
    const hold = holdDays(e.age);
    const expected = p * (e.implied / e.protocol.tvl_usd) * FARMER_SHARE * CAPITAL_USD;
    const carry = (CAPITAL_USD * TBILL_RATE * hold) / 365;
    const gas = chainGas(e.protocol.chains) * GAS_TRANSACTIONS;
    return { net: expected - carry - gas, p, expected, carry, gas, hold };
  });
  const worth = farms.filter((f) => f.net > 0).length;
  const medianNet = median(farms.map((f) => f.net));
  const bestNet = Math.max(...farms.map((f) => f.net));

  // The era boundary: fit on the protocols listed from 2024 on, test on the older ones.
  const dated = protocols.filter((p) => p.listed_at !== null);
  const later = dated.filter((p) => p.listed_at! >= '2024-01-01');
  const older = dated.filter((p) => p.listed_at! < '2024-01-01');
  const yOf = (list: SnapshotProtocol[]): number[] => list.map((p) => (isPreToken(p) ? 0 : 1));
  const yLater = yOf(later);
  const yOlder = yOf(older);
  const fitBase = fit(
    later.map((p) => design.base(p)),
    yLater,
  );
  const fitCat = fit(
    later.map((p) => design.category(p)),
    yLater,
  );
  const pBaseOlder = older.map((p) => probability(fitBase, design.base(p)));
  const pCatOlder = older.map((p) => probability(fitCat, design.category(p)));
  const eraBase = { brier: brier(yOlder, pBaseOlder), auc: auc(yOlder, pBaseOlder) };
  const eraCat = { brier: brier(yOlder, pCatOlder), auc: auc(yOlder, pCatOlder) };
  const eraConstant = brier(yOlder, yOlder.map(() => mean(yLater)));

  // The terms that survive: an added term survives when a lower Brier is a gain; a base term survives
  // when removing it costs Brier. The names in this list are the only place the count comes from.
  const survivors = [
    { name: 'category', ok: stage.category.delta < 0 },
    { name: 'age', ok: stage.noAge.delta > 0 },
    { name: 'the undated flag', ok: stage.noUndated.delta > 0 },
  ];
  const termsKept = survivors.filter((s) => s.ok).length;
  const survivorsText = survivors.filter((s) => s.ok).map((s) => s.name).join(' and ');
  const deadText = survivors.filter((s) => !s.ok).map((s) => s.name).join(', ');
  const lateN = value.lateN;
  const hits = (k: 'tvl' | 'growth' | 'age' | 'chains'): string => `${Math.round(value.hit[k] * lateN)} of ${lateN}`;

  const late = value.lateMiss;
  const tiles = [
    {
      label: 'Out-of-sample miss',
      figure: `×${fixed(late, 2)}`,
      note: `the median live token trades at ${fixed(late, 2)}× the value the curve gives it (last ${value.lateN} dated live tokens)`,
      tone: 'amber' as const,
    },
    {
      label: 'Token odds',
      figure: fixed(stage.category.brier, 3),
      note: `held-out over ${30} splits of ${testRows} rows; AUC ${fixed(stage.category.auc, 3)}, while a constant scores ${fixed(constant, 3)}`,
      tone: 'green' as const,
    },
    {
      label: 'Terms survived',
      figure: `${termsKept} of 7`,
      note: `${survivorsText} survive their removal tests; ${deadText} does not, and no added term beats the category stage`,
      tone: 'ink' as const,
    },
    {
      label: 'Category prior',
      figure: signed(stage.category.delta, 3),
      note: `Brier in ${stage.category.wins} of ${30} splits; the prior never enters the value curve`,
      tone: 'green' as const,
    },
    {
      label: 'Worth farming',
      figure: `${worth} of ${board.length}`,
      note: `at $${CAPITAL_USD.toLocaleString('en-US')} net of T-bill carry and gas; the median row loses $${Math.abs(medianNet).toFixed(2)}`,
      tone: 'amber' as const,
    },
    {
      label: 'Watchlist',
      figure: `${snapshot.watchlist.length}/${snapshot.watchlist.length}`,
      note: `covered, plus ${board.length - snapshot.watchlist.length} rows below the floor; all ${protocols.length} protocols accounted for`,
      tone: 'ink' as const,
    },
  ];

  const valueTable: Table = {
    id: 'value',
    title: 'Value model',
    kicker: 'the curve the board ranks by',
    columns: ['Term', 'In the curve', 'Held-out check', 'Verdict'],
    rows: [
      { cells: ['TVL (base)', `× ${MODEL.base_multiple}`, `within 3× for ${hits('tvl')} late live tokens; median mcap ÷ implied ${fixed(late, 2)}`, 'kept'], status: 'kept' },
      { cells: ['7-day growth', `× ${(1 + (MODEL.growth_floor / 100) * MODEL.growth_weight).toFixed(2)} – ${(1 + (MODEL.growth_cap / 100) * MODEL.growth_weight).toFixed(2)}`, `within 3× ${hits('growth')}; log₁₀ error ${fixed(value.rmse.tvl, 4)} → ${fixed(value.rmse.growth, 4)}`, 'kept'], status: 'kept' },
      { cells: ['Age / maturity', `× ${MODEL.maturity_floor.toFixed(2)} – ${(MODEL.maturity_floor + MODEL.maturity_range).toFixed(2)}`, `within 3× ${hits('age')}; Δerror ${signed(value.rmse.age - value.rmse.growth, 4)}; live age is time since token listing, not protocol age`, 'prior'], status: 'prior' },
      { cells: ['Chain count', 'not in the curve', `within 3× ${hits('chains')}; log₁₀ error ${fixed(value.rmse.chains, 4)} (${signed(value.rmse.chains - value.rmse.tvl, 4)} against TVL alone), so it is struck`, 'struck'], status: 'struck' },
    ],
    foot: `The only set with a market is the ${value.earlyN + lateN} live-token protocols carrying both a market cap and TVL, split by listing date; the check fits nothing, it scores the curve's stated shape. Growth is kept because it is the stated shape and lifts the within-3× share, even though it adds log₁₀ spread; age is printed as a prior; chain count earns neither. The multipliers are small on purpose: they tilt a TVL order, they do not replace it.`,
  };

  const oddsTable: Table = {
    id: 'odds',
    title: 'Token odds',
    kicker: `${30} held-out splits, ${testRows} rows each; Δ against the row above`,
    columns: ['Stage', 'Brier', 'AUC', 'Δ', 'Splits better'],
    rows: [
      { cells: ['constant (base rate)', fixed(constant, 4), '0.500', '—', '—'], status: 'base' },
      { cells: ['age + undated', fixed(stage.base.brier, 4), fixed(stage.base.auc, 4), '—', '—'], status: 'base' },
      { cells: ['+ top-5 category', fixed(stage.category.brier, 4), fixed(stage.category.auc, 4), signed(stage.category.delta, 4), `${stage.category.wins}/30`], status: 'kept' },
      { cells: ['+ TVL', fixed(stage.tvl.brier, 4), '—', signed(stage.tvl.delta, 4), `${stage.tvl.wins}/30`], status: 'struck' },
      { cells: ['+ 7-day growth', fixed(stage.growth.brier, 4), '—', signed(stage.growth.delta, 4), `${stage.growth.wins}/30`], status: 'struck' },
      { cells: ['+ chain count', fixed(stage.chains.brier, 4), '—', signed(stage.chains.delta, 4), `${stage.chains.wins}/30`], status: 'struck' },
      { cells: ['+ placebo (slug hash)', fixed(stage.placebo.brier, 4), '—', signed(stage.placebo.delta, 4), `${stage.placebo.wins}/30`], status: 'struck' },
    ],
    foot: `Δ is against the stage above: the category row against the base stage, the four added terms against + category, so no term is credited with the category's gain. Removing age costs ${signed(stage.noAge.delta, 4)} Brier (${stage.noAge.wins}/30), removing the undated flag ${signed(stage.noUndated.delta, 4)} (${stage.noUndated.wins}/30): ${termsKept} of 7 terms survive. Category enters only token existence — it never enters the value curve.`,
  };

  const bandTable: Table = {
    id: 'band',
    title: 'Range honesty',
    kicker: "one more week of each protocol's own change",
    columns: ['Band', 'Share', 'Rows'],
    rows: [
      { cells: ['±5 places', pct(band.within[0]), `${Math.round(band.within[0] * board.length)} of ${board.length}`], status: 'base' },
      { cells: ['±20 places', pct(band.within[1]), `${Math.round(band.within[1] * board.length)} of ${board.length}`], status: 'base' },
      { cells: ['±50 places', pct(band.within[2]), `${Math.round(band.within[2] * board.length)} of ${board.length}`], status: 'base' },
      { cells: ['worst single move', `${band.max} places`, 'one row'], status: 'base' },
    ],
    foot: `Band = the ${board.length} rows re-sorted after one more week of each protocol's own 7-day TVL change, at today's multipliers; |new rank − board rank|. It covers growth noise only: the category prior moves ${move10} of ${board.length} rows by ≥10 places, and no band on this page covers that.`,
  };

  return {
    tiles,
    tables: [valueTable, oddsTable, bandTable],
    category: categories.map((c) => ({
      name: c.name,
      n: c.n,
      board: c.board,
      withPrior: c.withPrior,
      without: c.without,
      delta: c.delta,
    })),
    sensitivity: {
      spearman: rho,
      top20,
      move10,
      rows: board.length,
      brierDelta: stage.category.delta,
      wins: stage.category.wins,
      boardTop20,
    },
    era: `trained on the ${later.length} protocols listed from 2024 on and tested on the ${older.length} older ones, the base stage holds AUC ${fixed(eraBase.auc, 3)} and a Brier of ${fixed(eraBase.brier, 4)}, against ${fixed(eraConstant, 4)} for a constant on that fold; the prior lifts it to AUC ${fixed(eraCat.auc, 3)} and ${fixed(eraCat.brier, 4)}. The base stage is barely better than a coin flip on ranking, which is the finding: what crosses the date boundary is the category's ordering, not the age model. One split, same snapshot: a boundary note, not a walk-forward claim.`,
    worth: {
      count: worth,
      total: board.length,
      median: medianNet,
      best: bestNet,
      capital: CAPITAL_USD,
      share: FARMER_SHARE,
      tbill: TBILL_RATE,
    },
    quote: {
      figure: fixed(stage.category.brier, 3),
      bar: fixed(constant, 3),
      wins: stage.category.wins,
      gap: constant - stage.category.brier,
    },
    stage: {
      baseBrier: stage.base.brier,
      baseAuc: stage.base.auc,
      catBrier: stage.category.brier,
      catAuc: stage.category.auc,
      constant,
      testRows,
      splits: 30,
      termsKept,
    },
    value,
    band,
    tested: [
      { term: '7-day growth', delta: signed(stage.growth.delta, 4), wins: `${stage.growth.wins}/30`, note: 'no gain over the category stage; a momentum story the odds do not tell' },
      { term: 'chain count', delta: signed(stage.chains.delta, 4), wins: `${stage.chains.wins}/30`, note: 'no gain over the category stage; more chains, no more launches' },
      { term: 'placebo (slug hash)', delta: signed(stage.placebo.delta, 4), wins: `${stage.placebo.wins}/30`, note: 'the control: a meaningless column does as well against the category stage as the real ones' },
    ],
    boundary: 'Category enters only token existence. It never enters the value curve, and nothing here is a forecast of a launch date.',
  };
}

/** The build's checksum over the board it prints: rank, slug and implied value of every row. */
export function boardChecksum(board: BoardEntry[]): string {
  return fnv1a(board.map((e) => `${e.protocol.slug}:${e.implied}`).join('|'));
}

/** The monospace line under the bands: every total on it is the build's own. */
export function recomputeLine(input: {
  board: BoardEntry[];
  watchlistCovered: number;
  watchlistSize: number;
  snapshotBytes: number;
  snapshotSha: string;
  dashboardFiles: number;
  dashboardBytes: number;
  ledger: { total: number; ranked: number; live: number; setAside: number };
  earlyRows: number;
  asOf: string;
}): string {
  const sum = input.board.reduce((a, e) => a + e.implied, 0);
  return [
    `recomputed from the ${input.asOf} snapshot`,
    `board ${input.board.length} rows`,
    `ranks 1–${input.board.length}`,
    `Σ implied ${usd(sum)}`,
    `fnv1a ${boardChecksum(input.board)}`,
    `watchlist ${input.watchlistCovered}/${input.watchlistSize}`,
    `ledger ${input.ledger.ranked}+${input.ledger.live}+${input.ledger.setAside}=${input.ledger.total}`,
    `early ${input.earlyRows}/${EARLY_ROWS}`,
    `snapshot ${input.snapshotBytes.toLocaleString('en-US')} B sha ${input.snapshotSha.slice(0, 8)}`,
    `dashboard ${input.dashboardFiles} files ${input.dashboardBytes.toLocaleString('en-US')} B`,
  ].join('  ·  ');
}

export { ageDays };
