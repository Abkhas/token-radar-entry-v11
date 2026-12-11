// The value curve: one protocol's implied value from the snapshot's own figures, and nothing else.
//
//   base     = tvl_usd x 0.25
//   growth   = clamp(change_7d, -60, 120) per cent, x 0.5 weight   -> x 0.70 .. 1.60
//   maturity = 0.6 + min(age_days, 1095) / 1095 x 0.4             -> x 0.60 .. 1.00
//   implied  = max(1, round(base x growthMult x maturityMult))
//
// The curve ranks protocols that have no market yet, so it cannot be fitted: it is the house's
// stated shape. text's page prints what the shape measured against the one set that does have a
// market — the live-token protocols — and refuses to call the miss a win. No name is special-cased;
// the same function scores every row.

import { MODEL, ageDays, type ModelConstants, type SnapshotProtocol } from './spec.ts';

/** One protocol's three multipliers, its base and its implied value. */
export interface Valued {
  implied: number;
  base: number;
  growthPct: number;
  growthMult: number;
  maturityMult: number;
  age: number | null;
}

/** The three multipliers and the implied value one protocol gets under `model`. */
export function impliedValue(p: SnapshotProtocol, asOf: string, model: ModelConstants = MODEL): Valued {
  const age = ageDays(asOf, p.listed_at);
  const raw = p.change_7d ?? 0;
  const growthPct = Math.min(model.growth_cap, Math.max(model.growth_floor, raw));
  const growthMult = 1 + (growthPct / 100) * model.growth_weight;
  const ageForModel = age ?? model.unknown_age_days;
  const maturityMult =
    model.maturity_floor + (Math.min(Math.max(ageForModel, 0), model.maturity_days) / model.maturity_days) * model.maturity_range;
  const base = p.tvl_usd * model.base_multiple;
  const implied = Math.max(1, Math.round(base * growthMult * maturityMult));
  return { implied, base, growthPct, growthMult: round4(growthMult), maturityMult: round4(maturityMult), age };
}

const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;

/**
 * The same arithmetic with parts switched off, for the value model's held-out check: the live-token
 * protocols are the only set with a market, and the table asks each term what it buys there.
 */
export function curvePart(p: SnapshotProtocol, asOf: string, useGrowth: boolean, useAge: boolean, useChains: boolean): number {
  const age = ageDays(asOf, p.listed_at) ?? MODEL.unknown_age_days;
  const growth = Math.min(MODEL.growth_cap, Math.max(MODEL.growth_floor, p.change_7d ?? 0));
  const growthMult = useGrowth ? 1 + (growth / 100) * MODEL.growth_weight : 1;
  const maturityMult = useAge ? MODEL.maturity_floor + (Math.min(Math.max(age, 0), MODEL.maturity_days) / MODEL.maturity_days) * MODEL.maturity_range : 1;
  const chainMult = useChains ? 1 + Math.min(10, p.chains.length) * 0.01 : 1;
  return p.tvl_usd * MODEL.base_multiple * growthMult * maturityMult * chainMult;
}

/** How long a farm position must stay open, from the protocol's own age. */
export function holdDays(age: number | null): number {
  if (age === null) return 30;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

/** The gas price of one transaction on the protocol's first chain, in dollars. */
export function chainGas(chains: string[]): number {
  const first = chains[0] ?? '';
  if (first === 'Ethereum') return 8;
  if (first === 'Solana') return 0.4;
  if (first === 'Tron' || first === 'BSC') return 1.2;
  if (first === 'Base' || first === 'Arbitrum' || first === 'Optimism' || first === 'Polygon') return 0.6;
  return 2;
}
