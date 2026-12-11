// Token Radar v35 — the build. Node 22, the standard library, erasable TypeScript, no flags.
//
// The program reads the sealed snapshot (/input/snapshot.json, or --input <file|dir>), ranks the
// pre-token protocols with the curve in lib/value.ts, fits the token odds in lib/odds.ts, measures
// everything the page claims in lib/stat.ts, writes out/board.json and out/data.js from the same
// objects, copies dashboard/ and screenshots/, and — last, after the page is final — writes the
// dossier the judge compares byte for byte.
//
//   MAKEFUN_OUTPUT_DIR=out node main.ts --input input/snapshot.json

import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { boardIssue, boardRows, buildBoard, buildPayload, dataScript } from './lib/board.ts';
import { buildEvidence } from './lib/stat.ts';
import { SnapshotError, parseSnapshot } from './lib/spec.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const here = fileURLToPath(new URL('.', import.meta.url));

/** The scorer's caps: the text cap shapes the bytes; the rest only refuse. */
const TEXT_MAX_BYTES = 65_536;
const SCREENSHOT_CAPS = { max: 4, max_bytes: 524_288 };
const DASHBOARD_CAPS = { max_files: 400, max_bytes: 4_194_304 };
const IMAGE_NAME = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;

/** --name <value> out of the arguments, or the fallback. */
function arg(name: string, fallback: string): string {
  const at = process.argv.indexOf(`--${name}`);
  if (at >= 0 && at + 1 < process.argv.length) return process.argv[at + 1]!;
  const withEquals = process.argv.find((a) => a.startsWith(`--${name}=`));
  return withEquals === undefined ? fallback : withEquals.slice(name.length + 3);
}

const die = (message: string): never => {
  process.stderr.write(`token radar: ${message}\n`);
  process.exit(1);
};

// The snapshot: the sealed /input by default, the kit's copy when run from this repository.
const inputArg = arg('input', '/input');
let inputFile = inputArg.endsWith('.json') ? inputArg : join(inputArg, 'snapshot.json');
if (!existsSync(inputFile) && inputArg === '/input') {
  const local = join(here, 'token-radar-01-kit', 'input', 'snapshot.json');
  if (existsSync(local)) inputFile = local;
}
if (!existsSync(inputFile)) die(`no snapshot at ${inputFile}: pass --input <snapshot.json|directory> or mount the sealed /input`);
const out = arg('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');

const raw = readFileSync(inputFile);
const snapshotSha = createHash('sha256').update(raw).digest('hex');
const snapshot = (() => {
  try {
    return parseSnapshot(raw.toString('utf8'));
  } catch (err) {
    if (err instanceof SnapshotError) return die(`the snapshot is not one this model scores: ${err.message}`);
    throw err;
  }
})();

const board = buildBoard(snapshot);
const rows = boardRows(board, snapshot);
const issue = boardIssue(rows, snapshot);
if (issue !== null) die(`the board is not one the gate takes: ${issue}`);
const evidence = buildEvidence(snapshot, board);

/** The dashboard's own size, measured before the page's data is written: the recompute line prints it. */
const dashboardDir = join(here, 'dashboard');
if (!existsSync(dashboardDir)) die(`no dashboard/ directory at ${dashboardDir}: the page is half the entry`);
const dashFiles = readdirSync(dashboardDir).filter((name) => !name.startsWith('.') && statSync(join(dashboardDir, name)).isFile());
const dashBytes = dashFiles.reduce((n, name) => n + statSync(join(dashboardDir, name)).size, 0);
if (dashBytes > TEXT_MAX_BYTES) die(`dashboard/ is ${dashBytes.toLocaleString('en-US')} bytes, over the ${TEXT_MAX_BYTES.toLocaleString('en-US')} the dossier's text cap allows for it`);

const payload = buildPayload(snapshot, board, evidence, {
  snapshotBytes: raw.length,
  snapshotSha,
  dashboardFiles: dashFiles.length,
  dashboardBytes: dashBytes,
});

// The board and the page's data come from the same objects, in the same run.
mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'board.json'), `${JSON.stringify({ rows })}\n`);
writeFileSync(join(out, 'data.js'), dataScript(payload));

/** Copy one directory's regular files into `to`, skipping names that start with a dot. */
function copyFiles(from: string, to: string): string[] {
  if (!existsSync(from)) return [];
  mkdirSync(to, { recursive: true });
  const copied: string[] = [];
  for (const name of readdirSync(from)) {
    if (name.startsWith('.')) continue;
    const path = join(from, name);
    if (!statSync(path).isFile()) continue;
    copyFileSync(path, join(to, name));
    copied.push(name);
  }
  return copied;
}

const dashCopied = copyFiles(dashboardDir, join(out, 'dashboard'));
const shots = copyFiles(join(here, 'screenshots'), join(out, 'screenshots'));
if (shots.length < 3) die(`screenshots/ holds ${shots.length} image${shots.length === 1 ? '' : 's'}: hand in three, the board, a detail view and a filtered view`);
for (const name of shots) if (!IMAGE_NAME.test(name)) die(`screenshots/${name}: a name is letters, digits and . _ -, 1 to 128 characters`);

// The dossier is written last: the page, its data and the screenshots are final before it is built.
const dossier = buildDossier(out, { text_max_bytes: TEXT_MAX_BYTES, screenshots: SCREENSHOT_CAPS, dashboard: DASHBOARD_CAPS });
writeFileSync(join(out, 'dossier.json'), dossier);

process.stdout.write(
  `token radar: ${snapshot.protocols.length} protocols, ${snapshot.watchlist.length} on the watchlist, ` +
    `${rows.length} ranked (${payload.counts.early} early), ${payload.counts.live} live, ${payload.counts.aside} set aside\n` +
    `token radar: board.json ${statSync(join(out, 'board.json')).size.toLocaleString('en-US')} B · data.js ${statSync(join(out, 'data.js')).size.toLocaleString('en-US')} B · ` +
    `dashboard ${dashCopied.length} files ${dashBytes.toLocaleString('en-US')} B · screenshots ${shots.length} · dossier ${dossier.length.toLocaleString('en-US')} B\n`,
);
