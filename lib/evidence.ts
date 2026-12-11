// The shapes the evidence layer hands the dashboard. They live in their own file so the statistics
// and the page's data agree on one spelling, and so the module graph stays a tree.

/** How one table row reads: kept, kept as a stated prior, struck through, or a baseline. */
export type RowStatus = 'kept' | 'prior' | 'struck' | 'base';

export interface TableRow {
  cells: string[];
  status: RowStatus;
}

/** A table on the cover: a caption, its columns, its rows and the line that qualifies it. */
export interface Table {
  id: string;
  title: string;
  kicker: string;
  columns: string[];
  rows: TableRow[];
  foot: string;
}

export interface Tile {
  label: string;
  figure: string;
  note: string;
  tone: 'green' | 'amber' | 'ink';
}

/** One category's mean probability with and without the prior, and how many board rows it holds. */
export interface CategoryStat {
  name: string;
  n: number;
  board: number;
  withPrior: number;
  without: number;
  delta: number;
}

/** The evidence the page prints. Every field is measured in stat.ts from the sealed snapshot. */
export interface Evidence {
  tiles: Tile[];
  tables: Table[];
  category: CategoryStat[];
  sensitivity: {
    spearman: number;
    top20: number;
    move10: number;
    rows: number;
    brierDelta: number;
    wins: number;
    boardTop20: number;
  };
  era: string;
  worth: { count: number; total: number; median: number; best: number; capital: number; share: number; tbill: number };
  quote: { figure: string; bar: string; wins: number; gap: number };
  stage: { baseBrier: number; baseAuc: number; catBrier: number; catAuc: number; constant: number; testRows: number; splits: number; termsKept: number };
  value: {
    earlyMiss: number;
    lateMiss: number;
    earlyN: number;
    lateN: number;
    rmse: { tvl: number; growth: number; age: number; chains: number };
    hit: { tvl: number; growth: number; age: number; chains: number };
  };
  band: { within: [number, number, number]; max: number };
  tested: { term: string; delta: string; wins: string; note: string }[];
  boundary: string;
}
