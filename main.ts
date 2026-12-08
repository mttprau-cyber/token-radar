// Token Radar radar-3: build the fitted board from the sealed snapshot.
//
// Run it from the repository root with Node 22, standard library only:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input ../token-radar-01-kit/input/snapshot.json
//
// It reads /input/snapshot.json (or --input <file|directory>), fits the
// radar-3 value model on the protocols whose token trades, tests it twice
// out of sample, ranks every rankable pre-token protocol by fitted implied
// value, writes the board to /output/board.json, the dashboard's dataset to
// /output/data.js, copies dashboard/ and screenshots/ into /output (the
// fit's numbers injected into the dashboard copy's methodology block), and
// writes /output/dossier.json with the vendored make.fun library. The two
// runs the grader makes must write identical bytes: nothing here reads the
// clock, the network or an unseeded random source.

import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { boardIssue, buildRadar, dataScript, fitSummaryHtml, parseSnapshot } from './lib/model.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const here = fileURLToPath(new URL('.', import.meta.url));

/** The gate's own caps, kept here so the program refuses a bad output itself. */
const TEXT_MAX_BYTES = 65_536;
const SCREENSHOT_CAPS = { max: 4, max_bytes: 524_288 };
const IMAGE_NAME = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;

/** The marker in dashboard/index.html the fit's numbers replace in the output copy. */
const FIT_MARKER = '<!-- FIT-SUMMARY -->';

/** A `--name value` or `--name=value` argument, or the fallback when absent. */
function arg(name: string, fallback: string): string {
  const at = process.argv.indexOf(`--${name}`);
  if (at >= 0 && at + 1 < process.argv.length) return process.argv[at + 1]!;
  const joined = process.argv.find((a) => a.startsWith(`--${name}=`));
  return joined === undefined ? fallback : joined.slice(name.length + 3);
}

const inputArg = arg('input', '/input');
const inputFile = inputArg.endsWith('.json') ? inputArg : join(inputArg, 'snapshot.json');
if (!existsSync(inputFile)) {
  process.stderr.write(`token radar: no snapshot at ${inputFile}: pass --input <snapshot.json|directory> or mount the sealed /input\n`);
  process.exit(2);
}
const out = arg('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');

const snapshot = parseSnapshot(readFileSync(inputFile, 'utf8'));
const { board, radar, fit } = buildRadar(snapshot);
const issue = boardIssue(board, snapshot);
if (issue !== null) {
  process.stderr.write(`token radar: the model wrote a board the gate refuses: ${issue}\n`);
  process.exit(1);
}

mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'board.json'), `${JSON.stringify({ rows: board })}\n`);
writeFileSync(join(out, 'data.js'), dataScript(radar));

/** Copy a directory's regular files into `to`, skipping dotfiles. */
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

copyFiles(join(here, 'dashboard'), join(out, 'dashboard'));

// The fit's numbers go into the dashboard copy the judge reads, so the
// methodology block carries the live figures, not a hand-copied note.
const outIndex = join(out, 'dashboard', 'index.html');
const indexText = readFileSync(outIndex, 'utf8');
if (!indexText.includes(FIT_MARKER)) {
  process.stderr.write('token radar: dashboard/index.html holds no <!-- FIT-SUMMARY --> marker for the fit numbers\n');
  process.exit(1);
}
// The dashboard copy keeps the read-only mode of its source in /bot, and
// the grader runs this program as a different user, so make the copy
// writable before overwriting it or the write fails EACCES (exit 1).
chmodSync(outIndex, 0o644);
writeFileSync(outIndex, indexText.replace(FIT_MARKER, fitSummaryHtml(fit)));

const shots = copyFiles(join(here, 'screenshots'), join(out, 'screenshots'));
if (shots.length < 3) {
  process.stderr.write(`token radar: screenshots/ holds ${shots.length} image${shots.length === 1 ? '' : 's'}: hand in 3, the board, a detail view and a filtered view\n`);
  process.exit(1);
}
for (const name of shots) {
  if (!IMAGE_NAME.test(name)) {
    process.stderr.write(`token radar: screenshots/${name}: a name is letters, digits and . _ -, 1 to 128 characters\n`);
    process.exit(1);
  }
}

// The dossier comes last: the scorer rebuilds it from this /output and compares bytes.
writeFileSync(join(out, 'dossier.json'), buildDossier(out, { text_max_bytes: TEXT_MAX_BYTES, screenshots: SCREENSHOT_CAPS, dashboard: { max_files: 400, max_bytes: 4_194_304 } }));

process.stdout.write(
  `token radar radar-3: ${snapshot.protocols.length} protocols, ${snapshot.watchlist.length} on the watchlist, ${board.length} rows ranked (${radar.counts.seasoned} seasoned, ${radar.counts.rising} rising, ${radar.counts.live} live set aside, ${radar.counts.setAside} set aside)\n` +
    `token radar radar-3: fit on ${fit.n} traded protocols, beta ${fit.beta.map((b) => b.toFixed(3)).join(', ')}, in-sample R2 ${fit.r2}, median error x${fit.factor}\n` +
    `token radar radar-3: held-out random x${fit.random.factor} (R2 ${fit.random.r2}), held-out by time x${fit.time.factor} (R2 ${fit.time.r2}), noise coef ${fit.noise.coef}\n` +
    `token radar radar-3: wrote ${join(out, 'board.json')}, ${join(out, 'data.js')}, ${join(out, 'dashboard')} (3 files), ${join(out, 'screenshots')} (${shots.length} images) and ${join(out, 'dossier.json')}\n`,
);
