// Token Radar v35 — the snapshot's shape, the harvest's constants, and the one rule for what the
// board may rank.
//
// The board is a pre-token radar: it ranks protocols that record no token yet. A row is rankable
// when the protocol is pre-token, is not an exchange (a venue is not a launch), and is not a pool of
// another protocol (a name that ends in a release number, or begins with wrapped/staked, is someone
// else's asset wearing a protocol's TVL). Every other pre-token protocol is counted, set aside, and
// named in the ledger with its reason: nothing is silently dropped.

/** One protocol, exactly the ten fields the sealed snapshot carries. */
export interface SnapshotProtocol {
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
}

/** The whole sealed snapshot. */
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

/** The value curve's constants. They are the house model's, printed on the page, never fitted to names. */
export interface ModelConstants {
  base_multiple: number;
  growth_weight: number;
  growth_floor: number;
  growth_cap: number;
  maturity_floor: number;
  maturity_range: number;
  maturity_days: number;
  unknown_age_days: number;
}

export const MODEL: ModelConstants = {
  base_multiple: 0.25,
  growth_weight: 0.5,
  growth_floor: -60,
  growth_cap: 120,
  maturity_floor: 0.6,
  maturity_range: 0.4,
  maturity_days: 1095,
  unknown_age_days: 365,
};

export const MODEL_VERSION = 'radar-35';

/** How many pre-token protocols below the watchlist floor the early radar carries, by TVL. */
export const EARLY_ROWS = 158;

/** The farm verdict's assumptions: one printed position, one printed share, one printed rate. */
export const CAPITAL_USD = 1000;
export const FARMER_SHARE = 0.1;
export const TBILL_RATE = 0.043;
export const GAS_TRANSACTIONS = 2;

/** The evidence run: thirty random 70/30 splits, one fixed seed, one row per split. */
export const SPLITS = 30;
export const TRAIN_SHARE = 0.7;
export const SEED = 7;

/** DefiLlama's release-marker rule: a name ending in a version is a pool of another protocol. */
export const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

/** A wrapped or staked asset is a receipt for someone else's token, not a protocol with a launch ahead. */
export const POOLED_NAME = /\b(wrapped|staked|staking)\b/i;

const DAY_MS = 86_400_000;

/** A whole day count from `as_of` back to `listed_at`, clamped at zero; null when the date is absent. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** Whether a protocol records no token at all: the only protocols the board may rank. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/** An exchange is a venue for other people's tokens, not a protocol with a launch ahead. */
export function isVenue(p: SnapshotProtocol): boolean {
  return p.category === 'CEX';
}

/** A wrapped or staked pool, or a versioned release, is another protocol's asset. */
export function isPooled(p: SnapshotProtocol): boolean {
  return VERSIONED.test(p.name) || POOLED_NAME.test(p.name);
}

/** Pre-token, not a venue, not a pool: the rows the board may rank. */
export function isRankable(p: SnapshotProtocol): boolean {
  return isPreToken(p) && !isVenue(p) && !isPooled(p);
}

/** Why a snapshot is not one this model can score. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

/** The snapshot out of a file's text, refused unless it is the shape these models score. */
export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json has no watchlist of slugs');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`snapshot.json's protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError(`snapshot.json's protocol ${i} lacks a slug, a name or a TVL`);
    }
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });
  return { as_of: o.as_of, source: o.source, floor_usd: o.floor_usd, protocols, watchlist: o.watchlist as string[] };
}

// ---------------------------------------------------------------- figures

/** 2 significant decimals of a magnitude: $543.6M, $1.24B, $964,743, $0.83. */
export function usd(n: number): string {
  const a = Math.abs(n);
  if (a >= 1e9) return `$${(n / 1e9).toFixed(2)}B`;
  if (a >= 1e8) return `$${(n / 1e6).toFixed(0)}M`;
  if (a >= 1e6) return `$${(n / 1e6).toFixed(1)}M`;
  if (a >= 1e3) return `$${Math.round(n).toLocaleString('en-US')}`;
  if (a >= 1) return `$${n.toFixed(2)}`;
  return `$${n.toFixed(3)}`;
}

/** A signed decimal, with a real minus sign: −0.0181, +0.0002. */
export function signed(n: number, digits: number, plus = true): string {
  const s = Math.abs(n).toFixed(digits);
  if (s === (0).toFixed(digits)) return s;
  return n < 0 ? `−${s}` : plus ? `+${s}` : s;
}

/** 0.1941 to three places, no sign. */
export function fixed(n: number, digits: number): string {
  return n.toFixed(digits);
}

/** 73.2% */
export function pct(n: number, digits = 1): string {
  return `${(n * 100).toFixed(digits)}%`;
}

/** FNV-1a over a string, base 36: the page's checksum of the board it prints. */
export function fnv1a(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(36).toUpperCase().padStart(7, '0');
}
