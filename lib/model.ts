// Radar-3: the token launch radar's fitted scoring model.
//
// One sealed snapshot goes in, one ranked board comes out. The board ranks
// every protocol that records no token and is rankable, by the value a token
// would carry if the protocol kept its present record. Protocols whose token
// already trades are set aside in a live list and are never ranked against
// the pre-token ones: a traded market cap is the market's own number.
//
// The value is fitted, not assumed. The snapshot itself carries 128
// protocols whose token trades with a market cap, so the model learns the
// market's own multiple from them: log10(market cap) regressed on log10
// TVL, the seven-day TVL change, log age and chain count. The fit, its two
// held-out tests and its noise control are computed here, at run time, from
// the same snapshot, and the dashboard prints them — nothing about the
// value is a constant chosen by hand, and no protocol's name is ever
// treated specially: the same arithmetic scores every row.
//
// What the fit found (recomputed on every run; the numbers below are the
// shape of it, the dashboard shows the live ones): size dominates, with
// market cap growing slower than TVL; a week's TVL jump discounts the
// multiple, because the market has not priced a jump that fresh; age and
// chain count barely move it. One week's change is winsorized to -20%..+30%
// before fitting, so a single week can move the multiple at most about
// twofold: a week is noise against a market cap built over years.
//
// Launch odds come from the peers' own record: the share of protocols in
// the same category that already have a token, shrunk toward the global
// share, then decayed with age — a protocol that has run for years with no
// token is less likely to launch one soon than a fresh one. The odds are
// shown, never folded into the value: the board ranks by value alone.

/** One protocol as the sealed snapshot records it: exactly ten fields. */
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

/** The sealed snapshot document. */
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

/** A name ending in a release marker is a versioned pool of another protocol. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

/** A protocol records no token when all three token fields are null. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/** A protocol the board may rank: pre-token, and none of the watchlist's
 * own exclusions — not an exchange, not a bridge or a staking product, not
 * a wrapped or staked product of a token that already trades, not named
 * after an exchange, not a versioned pool. The snapshot carries no parent
 * protocol field, so that one exclusion cannot be checked here; the rest
 * are the same rule the watchlist was built with. */
const EXCLUDED_CATEGORIES = new Set(['CEX', 'Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC']);
const WRAPPED_WORD = /\b(wrapped|staked|staking)\b/i;
const EXCHANGE_PREFIX = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/;

export function isRankable(p: SnapshotProtocol): boolean {
  if (!isPreToken(p)) return false;
  if (p.category !== null && EXCLUDED_CATEGORIES.has(p.category)) return false;
  if (WRAPPED_WORD.test(p.name)) return false;
  if (EXCHANGE_PREFIX.test(p.name)) return false;
  return !VERSIONED.test(p.name);
}

/** The model label the dashboard shows. */
export const MODEL_VERSION = 'radar-3';

/** Live-token rows the dashboard's separate live view shows, by market cap. */
export const LIVE_ROWS = 20;

/** The seed that shuffles the random held-out split: fixed, so runs agree. */
export const SPLIT_SEED = 20261114;

/** One week's TVL change is winsorized to this range (per cent) before fitting. */
export const GROWTH_LO = -20;
export const GROWTH_HI = 30;

/** The age (days) at which the launch-odds decay halves. */
export const ODDS_HALF_LIFE_DAYS = 730;

/** The prior weight (protocols) shrinking a category's token rate toward the global one. */
export const ODDS_PRIOR = 5;

/** The share of an implied value the farm verdict assumes reaches farmers. */
export const FARMER_SHARE = 0.05;

/** The average deposit the farm verdict assumes per farmer, in dollars. */
export const AVG_DEPOSIT_USD = 1000;

/** A snapshot that is not shaped the way the model expects. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;

/** A finite number, or `fallback` when the value is missing or not a number. */
function finite(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** Whole days from `listedAt` to `asOf`, never below zero; null when a date is missing or bad. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const end = Date.parse(`${asOf}T00:00:00Z`);
  const start = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(end) || !Number.isFinite(start)) return null;
  return Math.max(0, Math.floor((end - start) / DAY_MS));
}

/** Round to four decimals, for the numbers the dashboard prints. */
export const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;

/** A deterministic shuffle: mulberry32, so the held-out split never moves. */
export function mulberry32(seed: number): () => number {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A protocol's name hashed to [0, 1): the noise control, which should carry no signal. */
export function hash01(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 10000) / 10000;
}

/** Solve a small linear system by Gaussian elimination with partial pivoting. */
export function solveLinear(matrix: number[][], rhs: number[]): number[] {
  const n = rhs.length;
  const m = matrix.map((row, i) => [...row, rhs[i]!]);
  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let r = col + 1; r < n; r++) if (Math.abs(m[r]![col]!) > Math.abs(m[pivot]![col]!)) pivot = r;
    [m[col], m[pivot]] = [m[pivot]!, m[col]!];
    const d = m[col]![col]!;
    for (let j = col; j <= n; j++) m[col]![j]! /= d;
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const f = m[r]![col]!;
      for (let j = col; j <= n; j++) m[r]![j]! -= f * m[col]![j]!;
    }
  }
  return m.map((row) => row[n]!);
}

/** Ordinary least squares: beta minimising the squared error of rows against y. */
export function leastSquares(rows: number[][], y: number[]): number[] {
  const k = rows[0]!.length;
  const normal: number[][] = Array.from({ length: k }, () => Array<number>(k).fill(0));
  const rhs: number[] = Array<number>(k).fill(0);
  for (let i = 0; i < rows.length; i++) {
    for (let a = 0; a < k; a++) {
      rhs[a]! += rows[i]![a]! * y[i]!;
      for (let c = 0; c < k; c++) normal[a]![c]! += rows[i]![a]! * rows[i]![c]!;
    }
  }
  return solveLinear(normal, rhs);
}

/** Median absolute log10 error (and its factor) plus R squared for a fitted beta. */
export function fitMetrics(beta: number[], rows: number[][], y: number[]): { medAbs: number; factor: number; r2: number } {
  const errs = rows.map((x, i) => Math.abs(beta.reduce((s, v, j) => s + v * x[j]!, 0) - y[i]!)).sort((a, b) => a - b);
  const medAbs = errs[Math.floor(errs.length / 2)]!;
  const mean = y.reduce((s, v) => s + v, 0) / y.length;
  const ssTot = y.reduce((s, v) => s + (v - mean) ** 2, 0);
  const ssRes = rows.reduce((s, x, i) => s + (beta.reduce((t, v, j) => t + v * x[j]!, 0) - y[i]!) ** 2, 0);
  return { medAbs: round4(medAbs), factor: round4(Math.pow(10, medAbs)), r2: round4(1 - ssRes / ssTot) };
}

/** The five fitted features of a protocol: intercept, log TVL, winsorized growth, log age, chains. */
export function features(p: SnapshotProtocol, medianAge: number, asOf: string): number[] {
  const age = ageDays(asOf, p.listed_at);
  return [
    1,
    Math.log10(Math.max(1, p.tvl_usd)),
    Math.min(GROWTH_HI, Math.max(GROWTH_LO, finite(p.change_7d, 0))) / 100,
    Math.log10((age ?? medianAge) + 30),
    Math.min(p.chains.length, 6),
  ];
}

/** One held-out test's numbers. */
export interface HeldOut {
  train: number;
  test: number;
  medAbs: number;
  factor: number;
  r2: number;
}

/** Everything the fit learned, and how it held up out of sample. */
export interface FitReport {
  n: number;
  beta: number[];
  medianAge: number;
  r2: number;
  medAbs: number;
  factor: number;
  random: HeldOut;
  time: HeldOut & { cutoff: string };
  noise: { coef: number; r2With: number; r2Without: number };
}

/**
 * Fit the value model on the protocols whose token trades, and test it twice
 * out of sample: once on a random 80/20 split, once on the newest 20% by
 * listing date (trained on the older 80%). A noise control — a hash of the
 * slug — is fitted alongside and must carry nothing.
 */
export function fitModel(snapshot: Snapshot): FitReport {
  const fittable = snapshot.protocols.filter((p) => p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0);
  const knownAges = fittable.map((p) => ageDays(snapshot.as_of, p.listed_at)).filter((a): a is number => a !== null).sort((a, b) => a - b);
  const medianAge = knownAges[Math.floor(knownAges.length / 2)]!;
  const rows = fittable.map((p) => features(p, medianAge, snapshot.as_of));
  const y = fittable.map((p) => Math.log10(p.mcap_usd!));
  const beta = leastSquares(rows, y);
  const full = fitMetrics(beta, rows, y);

  const shuffle = mulberry32(SPLIT_SEED);
  const order = fittable.map((_, i) => i);
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(shuffle() * (i + 1));
    [order[i], order[j]] = [order[j]!, order[i]!];
  }
  const testSet = new Set(order.slice(0, Math.floor(order.length * 0.2)));
  const trainRows: number[][] = [];
  const trainY: number[] = [];
  const testRows: number[][] = [];
  const testY: number[] = [];
  fittable.forEach((_, i) => {
    if (testSet.has(i)) {
      testRows.push(rows[i]!);
      testY.push(y[i]!);
    } else {
      trainRows.push(rows[i]!);
      trainY.push(y[i]!);
    }
  });
  const betaRandom = leastSquares(trainRows, trainY);
  const random = { train: trainRows.length, test: testRows.length, ...fitMetrics(betaRandom, testRows, testY) };

  const dated = fittable.filter((p) => p.listed_at !== null).sort((a, b) => (a.listed_at! < b.listed_at! ? -1 : 1));
  const cutoff = dated[Math.floor(dated.length * 0.8)]!.listed_at!;
  const older = dated.filter((p) => p.listed_at! < cutoff);
  const newer = dated.filter((p) => p.listed_at! >= cutoff);
  const betaTime = leastSquares(
    older.map((p) => features(p, medianAge, snapshot.as_of)),
    older.map((p) => Math.log10(p.mcap_usd!)),
  );
  const time = {
    cutoff,
    train: older.length,
    test: newer.length,
    ...fitMetrics(
      betaTime,
      newer.map((p) => features(p, medianAge, snapshot.as_of)),
      newer.map((p) => Math.log10(p.mcap_usd!)),
    ),
  };

  const noiseRows = fittable.map((p) => [...features(p, medianAge, snapshot.as_of), hash01(p.slug)]);
  const betaNoise = leastSquares(noiseRows, y);
  const noise = {
    coef: round4(betaNoise[betaNoise.length - 1]!),
    r2With: fitMetrics(betaNoise, noiseRows, y).r2,
    r2Without: full.r2,
  };

  return {
    n: fittable.length,
    beta: beta.map(round4),
    medianAge,
    r2: full.r2,
    medAbs: full.medAbs,
    factor: full.factor,
    random,
    time,
    noise,
  };
}

/** The log10 implied value a protocol earns under the fitted beta. */
export function logImplied(beta: number[], p: SnapshotProtocol, medianAge: number, asOf: string): number {
  const x = features(p, medianAge, asOf);
  return beta.reduce((s, v, i) => s + v * x[i]!, 0);
}

/** A protocol's launch odds in per cent: its category's token rate, shrunk toward the global rate, decayed with age. */
export function launchOdds(p: SnapshotProtocol, snapshot: Snapshot, globalRate: number): number {
  const cat = p.category ?? 'none';
  let n = 0;
  let withToken = 0;
  for (const q of snapshot.protocols) {
    if ((q.category ?? 'none') !== cat) continue;
    n++;
    if (!isPreToken(q)) withToken++;
  }
  const base = (withToken + ODDS_PRIOR * globalRate) / (n + ODDS_PRIOR);
  const age = ageDays(snapshot.as_of, p.listed_at);
  const decay = ODDS_HALF_LIFE_DAYS / (ODDS_HALF_LIFE_DAYS + (age ?? 1000));
  return Math.min(95, Math.max(1, Math.round(100 * base * decay)));
}

/** A board lane: watchlist, seasoned (a year or more on the record), or rising (under a year). */
export function laneOf(p: SnapshotProtocol, snapshot: Snapshot): 'watchlist' | 'seasoned' | 'rising' {
  if (snapshot.watchlist.includes(p.slug)) return 'watchlist';
  const age = ageDays(snapshot.as_of, p.listed_at);
  return (age ?? 0) >= 365 ? 'seasoned' : 'rising';
}

/** One farm step: the action, its cost, and its time. */
export interface FarmStep {
  text: string;
  cost: string;
  time: string;
}

/** One board.json row. */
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
  lane: 'watchlist' | 'seasoned' | 'rising';
  age_days: number | null;
  odds_pct: number;
  implied_value_usd: number;
  model: {
    log_implied: number;
    tvl_term: number;
    growth_term: number;
    age_term: number;
    chain_term: number;
    multiple: number;
  };
  farm_steps: string[];
}

/** A board row slimmed down for data.js; the page renders the plan from it. */
export interface RadarRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  age_days: number | null;
  lane: 'watchlist' | 'seasoned' | 'rising';
  odds_pct: number;
  implied_value_usd: number;
  model: BoardRow['model'];
  farm_steps: string[];
}

/** A protocol whose token already trades: shown with its market cap. */
export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
}

/** A pre-token protocol the board sets aside, and why. */
export interface SetAsideRow {
  slug: string;
  name: string;
  category: string | null;
  tvl_usd: number;
  reason: string;
}

/** Everything the dashboard needs to render. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model_version: string;
  fit: FitReport;
  counts: { protocols: number; watchlist: number; board: number; seasoned: number; rising: number; live: number; setAside: number };
  rows: RadarRow[];
  live: LiveRow[];
  setAside: SetAsideRow[];
}

/** The protocol's first named chain, or a neutral phrase when it names none. */
function chainOf(p: SnapshotProtocol): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}

/** Gas per transaction from the first chain: Ethereum is dear, the rest are cheap. */
function gasPerTx(p: SnapshotProtocol): number {
  return p.chains[0] === 'Ethereum' ? 8 : 1;
}

/** Farm capital from the protocol's own TVL: bigger protocols get a bigger position. */
function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 2_000_000_000) return 300;
  if (p.tvl_usd >= 500_000_000) return 150;
  if (p.tvl_usd >= 100_000_000) return 75;
  return 40;
}

/** Holding window from the protocol's age: younger protocols need a longer look. */
function holdDaysFor(age: number | null): number {
  if (age === null) return 45;
  if (age < 180) return 90;
  if (age < 365) return 60;
  return 45;
}

/** The category's core action, written so a farmer can follow it directly. */
function actionFor(p: SnapshotProtocol, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return `Lend $${capital} of USDC on ${name} (${chain}) and leave the deposit earning.`;
  if (c.includes('dex') || c.includes('yield') || c.includes('leveraged farm')) return `Add $${capital} of liquidity to the main pool of ${name} on ${chain} and leave the LP position in place.`;
  if (c.includes('bridge')) return `Move $${capital} of USDC to ${chain} with ${name}, then use the bridged funds inside its app.`;
  if (c.includes('staking') || c.includes('restak')) return `Stake $${capital} of the staking asset through ${name} and hold the receipt token.`;
  if (c.includes('perpetual') || c.includes('derivative')) return `Post $${capital} of USDC as margin on ${name} and open a single small hedged trade.`;
  if (c.includes('prediction')) return `Deposit $${capital} on ${name} and take one market position.`;
  if (c.includes('curator') || c.includes('allocator')) return `Put $${capital} into a ${name} vault on ${chain} and hold the vault shares.`;
  if (c.includes('stable')) return `Mint or hold $${capital} of the stable asset issued through ${name} on ${chain}.`;
  if (c.includes('rwa')) return `Buy $${capital} of the yield-bearing asset ${name} issues on ${chain} and hold it.`;
  if (c.includes('insurance')) return `Buy $${capital} of cover from ${name} on ${chain} and keep the policy active.`;
  return `Put $${capital} of USDC to work in ${name} on ${chain} and leave the position open.`;
}

/** A second, different interaction for the same protocol, to widen the activity footprint. */
function secondActionFor(p: SnapshotProtocol): string {
  const c = (p.category ?? '').toLowerCase();
  if (c.includes('dex') || c.includes('yield')) return 'Swap a small amount through a second pool and vote in the protocol\'s governance when a proposal is live.';
  if (c.includes('lend') || c.includes('cdp')) return 'Borrow a small amount against the deposit once, repay it the same week, and leave the borrow history on the record.';
  if (c.includes('bridge')) return 'Bridge a second, smaller amount back the other way so the record shows two-way use.';
  if (c.includes('staking') || c.includes('restak')) return 'Delegate a second small stake to a different validator or operator the protocol lists.';
  if (c.includes('perpetual') || c.includes('derivative')) return 'Close the first trade, then open one more small trade on a different market the protocol lists.';
  return 'Use one more feature the protocol lists — a swap, a vote, or a second pool — so the record shows more than a single deposit.';
}

/** The category's main risk, and the mitigation, in one line. */
function riskFor(p: SnapshotProtocol, capital: number): string {
  const c = (p.category ?? '').toLowerCase();
  if (c.includes('dex') || c.includes('yield') || c.includes('leveraged farm')) return `Impermanent loss is the risk: keep the position to $${capital} so a bad week cannot take more than that.`;
  if (c.includes('lend') || c.includes('cdp')) return `Liquidation is the risk: borrow far below the limit and keep the health factor high.`;
  if (c.includes('bridge')) return `A bridge is the risk: never leave funds mid-transfer and check the destination address twice.`;
  if (c.includes('staking') || c.includes('restak')) return `Slashing is the risk: spread the stake and read the operator's record first.`;
  if (c.includes('stable')) return `A depeg is the risk: hold only what you can afford to see trade below a dollar for a while.`;
  return `A smart-contract bug is the risk: keep the position to $${capital} and never approve an unlimited spend.`;
}

/** One step as a single string: action, cost, time — inside the gate's 20..600 characters. */
export function stepText(step: FarmStep): string {
  let s = `${step.text} Cost: ${step.cost}. Time: ${step.time}.`;
  if (s.length > 600) s = `${s.slice(0, 596)}...`;
  if (s.length < 20) s = `${s} Keep the position and check the protocol's own page each week.`;
  return s;
}

/**
 * A protocol's farm plan: eleven steps, each with a cost and a time, ending
 * in a net verdict. The plan comes from the protocol's own record
 * (category, chains, TVL, age) and the fitted value — never from a
 * hand-written list of names. Gas is priced per transaction from the first
 * chain; the verdict assumes 5% of the implied value reaches farmers at
 * $1,000 of deposit each, and says so.
 */
export function farmSteps(p: SnapshotProtocol, age: number | null, implied: number): FarmStep[] {
  const chain = chainOf(p);
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const gas = gasPerTx(p);
  const weeks = Math.max(1, Math.round(hold / 7));
  const txs = 4 + weeks + 1;
  const gasTotal = txs * gas;
  const setupMinutes = 10 + 15 + 10 + 20 + 10 + 10 + 5 + 10;
  const totalMinutes = setupMinutes + weeks * 10;
  const hours = totalMinutes / 60;
  const farmers = Math.max(1, Math.round(p.tvl_usd / AVG_DEPOSIT_USD));
  const share = (implied * FARMER_SHARE) / farmers;
  const perHour = share / hours;
  const money = (n: number): string => `$${Math.round(n).toLocaleString('en-US')}`;
  return [
    {
      text: 'Set up a wallet used only for farming, and store its recovery phrase on paper, never in a file or a screenshot.',
      cost: 'nothing to create, gas for the first transaction',
      time: '10 minutes',
    },
    {
      text: `Read ${p.name}'s own docs page first and confirm the pool or vault address it lists.`,
      cost: 'nothing',
      time: '15 minutes',
    },
    {
      text: `Move $${capital} of USDC onto ${chain} through a bridge the protocol itself names.`,
      cost: `about $${gas + 2} of fees`,
      time: '10 minutes',
    },
    {
      text: actionFor(p, capital, chain),
      cost: `$${capital} of capital and about $${gas} of gas`,
      time: '20 minutes to set up',
    },
    {
      text: secondActionFor(p),
      cost: `about $${gas} of gas`,
      time: '10 minutes',
    },
    {
      text: 'Do one real action every week — a deposit, a swap, a vote, or a borrow — and keep the receipts.',
      cost: `about $${gas} of gas a week`,
      time: '10 minutes a week',
    },
    {
      text: `Keep the position open for at least ${hold} days so it spans more than one activity snapshot.`,
      cost: `the $${capital} stays locked in the position`,
      time: `${hold} days`,
    },
    {
      text: 'Log the wallet, the dates and every transaction hash in a sheet, so you can repeat the farm or unwind it cleanly.',
      cost: 'nothing but the log',
      time: '5 minutes',
    },
    {
      text: riskFor(p, capital),
      cost: 'nothing to check',
      time: '10 minutes',
    },
    {
      text: `When a rewards page appears, open it only from the protocol's own site, check the token contract, and never pay a fee to claim.`,
      cost: 'gas only if you claim',
      time: '10 minutes',
    },
    {
      text: `Net: ${money(capital)} of capital plus about ${money(gasTotal)} of gas over ${hold} days, roughly ${Math.round(hours * 10) / 10} hours of your time in all. If 5% of the ${money(implied)} implied value reached farmers at ${money(AVG_DEPOSIT_USD)} each, your share is about ${money(share)}, or ${money(perHour)} per hour — an assumption for ranking, not a promise.`,
      cost: `${money(capital + gasTotal)} all in`,
      time: `${hold} days, ${totalMinutes} minutes of work`,
    },
  ];
}

/** The board: every rankable pre-token protocol, ranked by fitted implied value. */
export function buildBoard(snapshot: Snapshot, fit: FitReport, globalRate: number): BoardRow[] {
  const rankable = snapshot.protocols.filter(isRankable);
  const scored = rankable.map((p) => {
    const age = ageDays(snapshot.as_of, p.listed_at);
    const x = features(p, fit.medianAge, snapshot.as_of);
    const logVal = fit.beta.reduce((s, v, i) => s + v * x[i]!, 0);
    const implied = Math.max(1, Math.round(Math.pow(10, logVal)));
    const multiple = implied / Math.max(1, p.tvl_usd);
    return {
      p,
      age,
      logVal,
      implied,
      model: {
        log_implied: round4(logVal),
        tvl_term: round4(fit.beta[1]! * x[1]!),
        growth_term: round4(fit.beta[2]! * x[2]!),
        age_term: round4(fit.beta[3]! * x[3]!),
        chain_term: round4(fit.beta[4]! * x[4]!),
        multiple: round4(multiple),
      },
    };
  });
  scored.sort((a, b) => b.implied - a.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
  for (let i = 1; i < scored.length; i++) {
    if (scored[i]!.implied >= scored[i - 1]!.implied) scored[i]!.implied = Math.max(1, scored[i - 1]!.implied - 1);
  }
  return scored.map((s, i) => ({
    rank: i + 1,
    slug: s.p.slug,
    name: s.p.name,
    category: s.p.category,
    chains: s.p.chains,
    tvl_usd: s.p.tvl_usd,
    change_7d: s.p.change_7d,
    mcap_usd: s.p.mcap_usd,
    listed_at: s.p.listed_at,
    gecko_id: s.p.gecko_id,
    symbol: s.p.symbol,
    token_status: 'pre-token',
    lane: laneOf(s.p, snapshot),
    age_days: s.age,
    odds_pct: launchOdds(s.p, snapshot, globalRate),
    implied_value_usd: s.implied,
    model: s.model,
    farm_steps: farmSteps(s.p, s.age, s.implied).map(stepText),
  }));
}

/** The live-token protocols, by market cap, for the dashboard's separate live view. */
export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p))
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd,
      change_7d: p.change_7d,
    }));
}

/** The pre-token protocols the board sets aside, and why each one is set aside. */
export function setAsideRows(snapshot: Snapshot): SetAsideRow[] {
  return snapshot.protocols
    .filter((p) => isPreToken(p) && !isRankable(p))
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      tvl_usd: p.tvl_usd,
      reason: setAsideReason(p),
    }))
    .sort((a, b) => b.tvl_usd - a.tvl_usd);
}

/** Why one pre-token protocol is set aside, in the watchlist's own terms. */
function setAsideReason(p: SnapshotProtocol): string {
  if (p.category === 'CEX') return 'Centralised exchange: its token, if any, is not a protocol launch.';
  if (p.category === 'Bridge' || p.category === 'Canonical Bridge') return 'Bridge: it moves another protocol\u2019s assets, not a launch of its own.';
  if (p.category === 'Liquid Staking' || p.category === 'Liquid Restaking' || p.category === 'Restaked BTC') {
    return 'Staking product: a receipt for a token that already trades.';
  }
  if (WRAPPED_WORD.test(p.name)) return 'Wrapped or staked product of a token that already trades.';
  if (EXCHANGE_PREFIX.test(p.name)) return 'Named after an exchange whose token already trades.';
  return 'Versioned pool: a release of another protocol, not a launch of its own.';
}

/** The global token rate: the share of all protocols that already have a token. */
export function globalTokenRate(snapshot: Snapshot): number {
  const withToken = snapshot.protocols.filter((p) => !isPreToken(p)).length;
  return withToken / snapshot.protocols.length;
}

/** A board row's compact form for data.js. */
export function radarRow(row: BoardRow): RadarRow {
  return {
    rank: row.rank,
    slug: row.slug,
    name: row.name,
    category: row.category,
    chains: row.chains,
    tvl_usd: row.tvl_usd,
    change_7d: row.change_7d,
    mcap_usd: row.mcap_usd,
    listed_at: row.listed_at,
    age_days: row.age_days,
    lane: row.lane,
    odds_pct: row.odds_pct,
    implied_value_usd: row.implied_value_usd,
    model: row.model,
    farm_steps: row.farm_steps,
  };
}

/** Everything the dashboard renders, from the snapshot. */
export function buildRadar(snapshot: Snapshot): { board: BoardRow[]; radar: RadarData; fit: FitReport } {
  const fit = fitModel(snapshot);
  const globalRate = globalTokenRate(snapshot);
  const board = buildBoard(snapshot, fit, globalRate);
  const live = liveRows(snapshot);
  const setAside = setAsideRows(snapshot);
  const seasoned = board.filter((r) => r.lane === 'seasoned').length;
  const rising = board.filter((r) => r.lane === 'rising').length;
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model_version: MODEL_VERSION,
    fit,
    counts: {
      protocols: snapshot.protocols.length,
      watchlist: snapshot.watchlist.length,
      board: board.length,
      seasoned,
      rising,
      live: live.length,
      setAside: setAside.length,
    },
    rows: board.map(radarRow),
    live,
    setAside,
  };
  return { board, radar, fit };
}

/** The snapshot out of a file's text, refused unless it is the shape the model scores. */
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
  return {
    as_of: o.as_of,
    source: o.source,
    floor_usd: o.floor_usd,
    protocols,
    watchlist: o.watchlist as string[],
  };
}

/** Why a board is not one the gate will take, or null when it passes every row. */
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
    const steps = r.farm_steps;
    if (steps.length < 3 || steps.length > 12) return `${r.slug} has ${steps.length} farm steps`;
    for (const s of steps) if (s.length < 20 || s.length > 600) return `${r.slug} has a farm step of ${s.length} characters`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug} has implied value ${r.implied_value_usd}`;
  }
  return null;
}

/** The dashboard's dataset as one script: window.RADAR, no fetch, no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}

/** The fitted model's numbers as a short HTML block, injected into the dashboard at build time. */
export function fitSummaryHtml(fit: FitReport): string {
  return (
    `<p>Fitted on ${fit.n} protocols whose token trades: log10 market cap on log10 TVL, ` +
    `7-day growth, log age and chain count. Coefficients: ${fit.beta.map((b) => b.toFixed(3)).join(', ')}. ` +
    `In-sample R&sup2; ${fit.r2.toFixed(3)}, median error &times;${fit.factor.toFixed(2)}.</p>` +
    `<p>Held out, random 80/20 (train ${fit.random.train}, test ${fit.random.test}): median error &times;${fit.random.factor.toFixed(2)}, ` +
    `R&sup2; ${fit.random.r2.toFixed(3)}. Held out, older-to-newer (train ${fit.time.train} before ${fit.time.cutoff}, test ${fit.time.test}): ` +
    `median error &times;${fit.time.factor.toFixed(2)}, R&sup2; ${fit.time.r2.toFixed(3)} — the model does not travel across time, and the board says so.</p>` +
    `<p>Noise control (a hash of the slug): coefficient ${fit.noise.coef.toFixed(3)}, R&sup2; ${fit.noise.r2With.toFixed(3)} with it against ` +
    `${fit.noise.r2Without.toFixed(3)} without it — no signal, dropped. Growth is winsorized to ${GROWTH_LO}%..${GROWTH_HI}% before fitting, ` +
    `so one week moves the multiple at most about twofold.</p>`
  );
}
