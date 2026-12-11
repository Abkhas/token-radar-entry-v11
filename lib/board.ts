// The board: which protocols are ranked, in what order, and every other protocol's reason for not
// being on it. The rows the gate reads (board.json) and the payload the page reads (data.js) are built
// here from the same objects, so the page cannot drift from the file.

import {
  CAPITAL_USD,
  EARLY_ROWS,
  FARMER_SHARE,
  GAS_TRANSACTIONS,
  MODEL,
  MODEL_VERSION,
  TBILL_RATE,
  ageDays,
  isPreToken,
  isRankable,
  isPooled,
  isVenue,
  type ModelConstants,
  type Snapshot,
  type SnapshotProtocol,
} from './spec.ts';
import { designFor, fit, probability } from './odds.ts';
import { impliedValue } from './value.ts';
import { farmSteps, farmVerdict, stepText, type FarmStep, type FarmVerdict } from './farm.ts';
import { buildEvidence, recomputeLine, type BoardEntry } from './stat.ts';
import type { Evidence } from './evidence.ts';

/** One row of board.json: exactly the gate's shape. */
export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
  token_status: 'pre-token';
  age_days: number | null;
  implied_value_usd: number;
  model: {
    base_multiple: number;
    growth_pct: number;
    growth_multiplier: number;
    maturity_multiplier: number;
    age_days: number | null;
  };
  farm_steps: string[];
}

/** A ranked row as the page reads it: the gate's fields plus the odds, the farm verdict and the steps. */
export interface RadarRow extends Omit<BoardRow, 'gecko_id' | 'symbol' | 'model' | 'farm_steps' | 'token_status'> {
  base: number;
  growth_pct: number;
  growth_multiplier: number;
  maturity_multiplier: number;
  p: number;
  p_base: number;
  delta: number;
  farm: FarmVerdict;
  steps: string[];
}

/** A live-token protocol: no rank, the market's own value, and the odds as a reading, not a plan. */
export interface LiveView {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
  listed_at: string | null;
  age_days: number | null;
  base: number;
  growth_pct: number;
  growth_multiplier: number;
  maturity_multiplier: number;
  implied: number;
  p: number;
}

/** Why a protocol is not on the board, and what it is. */
export type AsideReason = 'venue' | 'pool' | 'above' | 'cut';

export interface AsideView {
  slug: string;
  name: string;
  category: string | null;
  tvl_usd: number;
  chains: string[];
  listed_at: string | null;
  age_days: number | null;
  base: number;
  growth_pct: number;
  growth_multiplier: number;
  maturity_multiplier: number;
  implied: number;
  p: number;
  reason: AsideReason;
  label: string;
}

/** The ledger: every protocol in exactly one bucket, with the set-aside total split by reason. */
export interface Ledger {
  total: number;
  ranked: number;
  live: number;
  setAside: number;
  parts: { label: string; count: number }[];
  note: string;
}

export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  snapshot_bytes: number;
  snapshot_sha: string;
  model: ModelConstants & { version: string; capital: number; share: number; tbill: number; gas_transactions: number };
  counts: { protocols: number; watchlist: number; board: number; early: number; live: number; aside: number };
  evidence: Evidence;
  ledger: Ledger;
  recompute: string;
  rows: RadarRow[];
  live: LiveView[];
  aside: AsideView[];
}

const round = (n: number, digits: number): number => {
  const f = 10 ** digits;
  return Math.round(n * f) / f;
};

/**
 * The ranked rows: every watchlist slug, then the highest-TVL rankable pre-token protocols below the
 * floor, capped at EARLY_ROWS, sorted by implied value with the slug as the only tiebreak.
 */
export function buildBoard(snapshot: Snapshot): BoardEntry[] {
  const index = new Map(snapshot.protocols.map((p) => [p.slug, p]));
  const chosen = new Map<string, SnapshotProtocol>();
  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p !== undefined) chosen.set(slug, p);
  }
  const early = snapshot.protocols
    .filter((p) => !chosen.has(p.slug) && isRankable(p) && p.tvl_usd < snapshot.floor_usd)
    .sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0))
    .slice(0, EARLY_ROWS);
  for (const p of early) chosen.set(p.slug, p);
  const scored = [...chosen.values()].map((p) => {
    const v = impliedValue(p, snapshot.as_of);
    return { protocol: p, implied: v.implied, age: v.age };
  });
  scored.sort((a, b) => b.implied - a.implied || (a.protocol.slug < b.protocol.slug ? -1 : a.protocol.slug > b.protocol.slug ? 1 : 0));
  return scored;
}

/** board.json's exact rows: ranks 1..n, one implied value per row, six steps per plan. */
export function boardRows(board: BoardEntry[], snapshot: Snapshot): BoardRow[] {
  return board.map((entry, i) => {
    const p = entry.protocol;
    const v = impliedValue(p, snapshot.as_of);
    return {
      rank: i + 1,
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      change_7d: p.change_7d,
      mcap_usd: p.mcap_usd,
      listed_at: p.listed_at,
      gecko_id: p.gecko_id,
      symbol: p.symbol,
      token_status: 'pre-token',
      age_days: entry.age,
      implied_value_usd: entry.implied,
      model: {
        base_multiple: MODEL.base_multiple,
        growth_pct: v.growthPct,
        growth_multiplier: v.growthMult,
        maturity_multiplier: v.maturityMult,
        age_days: entry.age,
      },
      farm_steps: farmSteps(p, entry.age).map(stepText),
    };
  });
}

/** Why a protocol the board did not rank is set aside, or null when the board ranked it. */
function asideReason(p: SnapshotProtocol, ranked: Set<string>, snapshot: Snapshot): AsideReason | null {
  if (ranked.has(p.slug) || !isPreToken(p)) return null;
  if (isVenue(p)) return 'venue';
  if (isPooled(p)) return 'pool';
  if (!snapshot.watchlist.includes(p.slug) && p.tvl_usd >= snapshot.floor_usd) return 'above';
  return 'cut';
}

/** The whole dashboard payload, from the same objects board.json is written from. */
export function buildPayload(
  snapshot: Snapshot,
  board: BoardEntry[],
  evidence: Evidence,
  meta: { snapshotBytes: number; snapshotSha: string; dashboardFiles: number; dashboardBytes: number },
): RadarData {
  const protocols = snapshot.protocols;
  const y = protocols.map((p) => (isPreToken(p) ? 0 : 1));
  const design = designFor(protocols);
  const betaBase = fit(
    protocols.map((p) => design.base(p)),
    y,
  );
  const betaCat = fit(
    protocols.map((p) => design.category(p)),
    y,
  );
  const pOf = (p: SnapshotProtocol): number => probability(betaCat, design.category(p));
  const pBaseOf = (p: SnapshotProtocol): number => probability(betaBase, design.base(p));

  const ranked = new Set(board.map((e) => e.protocol.slug));
  const rows: RadarRow[] = board.map((entry, i) => {
    const p = entry.protocol;
    const v = impliedValue(p, snapshot.as_of);
    const pToken = pOf(p);
    const pBase = pBaseOf(p);
    return {
      rank: i + 1,
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      change_7d: p.change_7d,
      mcap_usd: p.mcap_usd,
      listed_at: p.listed_at,
      age_days: entry.age,
      implied_value_usd: entry.implied,
      base: Math.round(v.base),
      growth_pct: v.growthPct,
      growth_multiplier: v.growthMult,
      maturity_multiplier: v.maturityMult,
      p: round(pToken, 4),
      p_base: round(pBase, 4),
      delta: round(pToken - pBase, 4),
      farm: farmVerdict(p, entry.implied, pToken, entry.age),
      steps: farmSteps(p, entry.age).map(stepText),
    };
  });

  const live: LiveView[] = protocols
    .filter((p) => !isPreToken(p))
    .map((p) => {
      const v = impliedValue(p, snapshot.as_of);
      return {
        slug: p.slug,
        name: p.name,
        category: p.category,
        chains: p.chains,
        tvl_usd: p.tvl_usd,
        mcap_usd: p.mcap_usd,
        change_7d: p.change_7d,
        listed_at: p.listed_at,
        age_days: v.age,
        base: v.base,
        growth_pct: v.growthPct,
        growth_multiplier: v.growthMult,
        maturity_multiplier: v.maturityMult,
        implied: v.implied,
        p: round(pOf(p), 4),
      };
    })
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd);

  const reasonOrder: AsideReason[] = ['venue', 'pool', 'above', 'cut'];
  const labels: Record<AsideReason, string> = {
    venue: 'exchange venue',
    pool: 'wrapped or staked pool',
    above: 'above the floor, not on the watchlist',
    cut: 'below the early cut',
  };
  const aside: AsideView[] = protocols
    .map((p) => ({ p, reason: asideReason(p, ranked, snapshot) }))
    .filter((x): x is { p: SnapshotProtocol; reason: AsideReason } => x.reason !== null)
    .map(({ p, reason }) => {
      const v = impliedValue(p, snapshot.as_of);
      return {
        slug: p.slug,
        name: p.name,
        category: p.category,
        tvl_usd: p.tvl_usd,
        chains: p.chains,
        listed_at: p.listed_at,
        age_days: v.age,
        base: v.base,
        growth_pct: v.growthPct,
        growth_multiplier: v.growthMult,
        maturity_multiplier: v.maturityMult,
        implied: v.implied,
        p: round(pOf(p), 4),
        reason,
        label: labels[reason],
      };
    })
    .sort((a, b) => reasonOrder.indexOf(a.reason) - reasonOrder.indexOf(b.reason) || b.tvl_usd - a.tvl_usd);

  const count = (reason: AsideReason): number => aside.filter((a) => a.reason === reason).length;
  const parts = [
    { label: 'exchange venues', count: count('venue') },
    { label: 'wrapped or staked pools', count: count('pool') },
    { label: 'above the floor, off the watchlist', count: count('above') },
    { label: 'below the early cut', count: count('cut') },
  ];
  const ledger: Ledger = {
    total: protocols.length,
    ranked: board.length,
    live: live.length,
    setAside: aside.length,
    parts,
    note: `set aside: ${parts.map((p) => `${p.count} ${p.label}`).join(' · ')}`,
  };
  if (ledger.ranked + ledger.live + ledger.setAside !== ledger.total) {
    throw new Error(`the ledger does not close: ${ledger.ranked} + ${ledger.live} + ${ledger.setAside} != ${ledger.total}`);
  }
  const watchlistCovered = snapshot.watchlist.filter((s) => ranked.has(s)).length;

  return {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    snapshot_bytes: meta.snapshotBytes,
    snapshot_sha: meta.snapshotSha,
    model: { ...MODEL, version: MODEL_VERSION, capital: CAPITAL_USD, share: FARMER_SHARE, tbill: TBILL_RATE, gas_transactions: GAS_TRANSACTIONS },
    counts: {
      protocols: protocols.length,
      watchlist: snapshot.watchlist.length,
      board: board.length,
      early: board.length - watchlistCovered,
      live: live.length,
      aside: aside.length,
    },
    evidence,
    ledger,
    recompute: recomputeLine({
      board,
      watchlistCovered,
      watchlistSize: snapshot.watchlist.length,
      snapshotBytes: meta.snapshotBytes,
      snapshotSha: meta.snapshotSha,
      dashboardFiles: meta.dashboardFiles,
      dashboardBytes: meta.dashboardBytes,
      ledger,
      earlyRows: board.length - watchlistCovered,
      asOf: snapshot.as_of,
    }),
    rows,
    live,
    aside,
  };
}

/** Why a board is not one the gate will take, or null: coverage, ranks, order, one value, six steps. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slug${missing.length === 1 ? '' : 's'}: ${missing.slice(0, 5).join(', ')}`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  for (let i = 1; i < board.length; i++) if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return `all ${board.length} rows share the same implied value $${board[0]!.implied_value_usd}: a board that ranks nothing by value is not a ranking`;
  }
  for (const r of board) {
    if (r.farm_steps.length < 3 || r.farm_steps.length > 12) return `${r.slug} has ${r.farm_steps.length} farm steps`;
    for (const s of r.farm_steps) if (s.length < 20 || s.length > 600) return `${r.slug} has a farm step of ${s.length} characters`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug} has implied value ${r.implied_value_usd}`;
  }
  return null;
}

/** A compact data.js: the dashboard's whole dataset as one script, no fetch and no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}

