// The farm plan and the farm verdict: what a person would actually do with this row, what it costs,
// and whether the arithmetic leaves anything behind.
//
// The plan is six steps, derived only from the protocol's own record — category, first chain, TVL,
// age. The verdict prices the position at one printed capital and one printed share of the protocol's
// value, subtracts the T-bill carry a holder gives up and two transactions of gas, and says so when
// the answer is no. An exchange is a venue, not a launch: its plan is suppressed, not invented.

import { CAPITAL_USD, FARMER_SHARE, GAS_TRANSACTIONS, TBILL_RATE, usd, type SnapshotProtocol } from './spec.ts';
import { chainGas, holdDays } from './value.ts';

/** A farm step: the action, what it costs, and how long it takes. */
export interface FarmStep {
  text: string;
  cost: string;
  time: string;
}

/** One plan step as the board prints it, inside the gate's 20..600 characters. */
export function stepText(step: FarmStep): string {
  let s = `${step.text} Cost: ${step.cost}. Time: ${step.time}.`;
  if (s.length > 600) s = `${s.slice(0, 596)}...`;
  if (s.length < 20) s = `${s} Hold the position and check the protocol's own page.`;
  return s;
}

/** The first chain a protocol names, or a neutral phrase. */
function chainOf(p: SnapshotProtocol): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}

/** The category's one action, in words a farmer can follow. */
function actionFor(p: SnapshotProtocol, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  const amount = usd(CAPITAL_USD);
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return `Supply ${amount} of USDC to ${name} on ${chain} and keep the position open.`;
  if (c.includes('dex') || c.includes('yield') || c.includes('leveraged farm')) return `Provide ${amount} of liquidity to ${name}'s deepest pool on ${chain} and keep the position open.`;
  if (c.includes('bridge')) return `Bridge ${amount} of USDC to ${chain} through ${name} and use the bridged funds inside its app at least once.`;
  if (c.includes('staking') || c.includes('restak')) return `Stake ${amount} of the chain's staking asset through ${name} on ${chain} and keep the receipt token.`;
  if (c.includes('perpetual') || c.includes('derivative')) return `Deposit ${amount} of USDC as margin on ${name} and open one small hedge against the position.`;
  if (c.includes('prediction')) return `Fund ${amount} and place one market position on ${name}, then leave the rest of the balance idle.`;
  if (c.includes('curator') || c.includes('allocator')) return `Deposit ${amount} into one ${name} vault on ${chain} and keep the shares.`;
  if (c.includes('stable')) return `Mint or deposit ${amount} of the stable asset through ${name} on ${chain} and hold it.`;
  if (c.includes('rwa')) return `Mint ${amount} of the protocol's yield asset on ${chain} and hold it through one full cycle.`;
  if (c.includes('insurance')) return `Buy ${amount} of cover from ${name} on ${chain} and keep the policy open.`;
  return `Deposit ${amount} of USDC into ${name} on ${chain} and keep the position open.`;
}

/**
 * A protocol's six-step plan, priced for the printed capital. Younger protocols get a longer hold,
 * because a token is more likely to land after the next snapshot than before it.
 */
export function farmSteps(p: SnapshotProtocol, age: number | null): FarmStep[] {
  const chain = chainOf(p);
  const hold = holdDays(age);
  const gas = chainGas(p.chains) * GAS_TRANSACTIONS;
  return [
    {
      text: 'Open a fresh wallet for this position alone and write the seed phrase on paper: the wallet should never hold anything else.',
      cost: 'under $3 of gas for the first transaction',
      time: '5 minutes',
    },
    {
      text: actionFor(p, chain),
      cost: `${usd(CAPITAL_USD)} of capital and about $${gas.toFixed(2)} of gas for two transactions`,
      time: '15 minutes to set up',
    },
    {
      text: 'Make one qualifying action a week — a deposit, a borrow, a swap or a vote — so the wallet is active across several snapshots rather than one.',
      cost: 'about $2 of gas a week',
      time: '10 minutes a week',
    },
    {
      text: `Hold the position for at least ${hold} days before you touch it; a drop usually counts wallets that stayed active for weeks, not hours.`,
      cost: `the ${usd(CAPITAL_USD)} stays in the position`,
      time: `${hold} days`,
    },
    {
      text: 'Claim only from the page the protocol publishes or the contract it names, and never pay a fee to claim: a request for gas to unlock a drop is the scam.',
      cost: 'no fee to check, and never a fee to claim',
      time: '10 minutes',
    },
    {
      text: 'Log the wallet, the dates and every transaction, so the position can be repeated next season or unwound without guessing what it held.',
      cost: 'nothing but the log',
      time: '5 minutes',
    },
  ];
}

/** What the farm verdict says: the four priced parts, the net, and whether the plan stands. */
export interface FarmVerdict {
  venue: boolean;
  live: boolean;
  expected: number;
  carry: number;
  gas: number;
  net: number;
  hold: number;
  worth: boolean;
  /** One sentence, printed under the number. */
  line: string;
}

/**
 * The verdict at the printed capital: expected value (probability x the protocol's implied value per
 * dollar of TVL x the farmer's share x capital), minus carry and gas. A venue or a live token gets a
 * suppressed plan and no number that pretends otherwise.
 */
export function farmVerdict(p: SnapshotProtocol, implied: number, pToken: number, age: number | null): FarmVerdict {
  const venue = p.category === 'CEX';
  const live = p.mcap_usd !== null || p.gecko_id !== null || p.symbol !== null;
  const hold = holdDays(age);
  const gas = chainGas(p.chains) * GAS_TRANSACTIONS;
  const expected = pToken * (p.tvl_usd > 0 ? implied / p.tvl_usd : 0) * FARMER_SHARE * CAPITAL_USD;
  const carry = (CAPITAL_USD * TBILL_RATE * hold) / 365;
  const net = expected - carry - gas;
  const worth = !venue && !live && net > 0;
  const round2 = (n: number): number => Math.round(n * 100) / 100;
  const line = venue
    ? 'An exchange is a venue for other people\'s tokens, not a launch: the plan is suppressed rather than invented.'
    : live
      ? 'This protocol already trades. The market has priced it; there is nothing here to farm, so no plan is printed.'
      : worth
        ? `At ${usd(CAPITAL_USD)} the position clears its carry and gas by ${usd(net)}: worth the time, barely.`
        : `At ${usd(CAPITAL_USD)} the position loses ${usd(Math.abs(net))} against carry and gas: not worth the time.`;
  return { venue, live, expected: round2(expected), carry: round2(carry), gas: round2(gas), net: round2(net), hold, worth, line };
}
