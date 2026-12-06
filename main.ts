// Undervisited Radar — rank the next Roblox breakout.
//
// Reads one snapshot (/input/<id>.in, or argv[2]) and writes a ranked
// shortlist of at most 10 eligible game ids (visits < 25,000) to
// /output/<id>.out (or argv[3]).
//
// Method: a logistic model fitted on the kit's 12 public practice
// snapshots (leave-one-case-out mean checker score 0.555, 8/12 cases
// passed at the 0.4 bar). Features per game: a robust recent level
// (median of the last 5 lived days), log-linear growth slopes over the
// lived days and the last 7 days, a spike penalty (max day vs robust
// level), favorites share and session length (staying power, and their
// interaction with the platform drift), and exponential 30-day
// projections with the growth stopped after 7 / 14 / 30 days.
// The platform drift (median last-7/first-7 ratio of the established
// games, visits >= 25,000) sets the list length: a quiet week gets 3
// picks, a normal week 6, a viral week 10, and a week where nothing
// looks able to break out gets an empty list.
//
// Deterministic: no randomness, no network, no reads outside the repo.

import { readdirSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join, basename, dirname } from "node:path";

const LOG_100K = Math.log(100000);

// Logistic weights fitted on the 12 practice snapshots (see README).
// BETA[0] is the intercept; MU / SD standardise the 29 features.
const BETA = [
  -6.171, 0.4204, 0.3793, -0.0409, 1.1041, 0.0666, -0.1218, -0.4828, 0.493,
  -0.8892, 0.1272, -0.0541, -0.0206, 0.1226, 0.2181, 0.2849, -0.1768, 0.1445,
  -0.4545, 0.1175, 0.4227, 0.3245, 0.4486, 0.5706, 0.4794, -0.5901, 0.0886,
  -0.3854, 0.4584, -0.3961,
];
const MU = [
  -3.3555, 0.016, 0.0147, 0.016, 0.0525, 1.3899, 3.5728, 1.006, 0.5629,
  0.0223, 0.1273, 0.0066, 0.17, -1.9339, -2.2125, -1.9257, 8.0594, 1.0761,
  0.0033, 0.0527, 1.3951, -3.3336, 11.9316, 4.6903, 0.0153, 1.1823, 0.2339,
  1.4517, 0.0717,
];
const SD = [
  1.5484, 0.1002, 0.1038, 0.0717, 0.0298, 0.7748, 1.5817, 0.1381, 0.6183,
  0.4214, 0.3333, 0.0206, 0.5228, 1.9796, 1.521, 2.058, 1.3163, 0.7589,
  0.0123, 0.031, 0.7993, 1.579, 4.0278, 1.5185, 0.151, 0.4898, 0.1148, 3.3081,
  0.8382,
];

interface Game {
  id: string;
  visits: number;
  favorites: number;
  avg_session_min: number;
  days_since_release: number;
  daily_visits: number[];
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const s = [...values].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}

function logSlope(xs: number[], ys: number[]): number {
  const m = xs.length;
  if (m < 2) return 0;
  let sx = 0, sy = 0, sxx = 0, sxy = 0;
  for (let i = 0; i < m; i++) {
    sx += xs[i];
    sy += ys[i];
    sxx += xs[i] * xs[i];
    sxy += xs[i] * ys[i];
  }
  const den = m * sxx - sx * sx;
  if (den === 0) return 0;
  return (m * sxy - sx * sy) / den;
}

function features(g: Game, drift: number): number[] {
  const d = g.daily_visits;
  const n = d.length;
  const age = Math.max(1, g.days_since_release);
  const livedIdx: number[] = [];
  for (let i = 0; i < n; i++) if (i - (n - age) >= 0) livedIdx.push(i);
  const lived = livedIdx.map((i) => d[i]);
  const m = lived.length;
  const xs = livedIdx.map((i) => i - (n - age));
  const ys = lived.map((v) => Math.log(v + 1));
  const slope = logSlope(xs, ys);
  const tail7 = livedIdx.slice(-7);
  const slope7 =
    tail7.length >= 2
      ? logSlope(
          tail7.map((i) => i - (n - age)),
          tail7.map((i) => Math.log(d[i] + 1)),
        )
      : slope;
  const first5 = median(lived.slice(0, 5));
  const last5 = median(lived.slice(-5));
  const growthR =
    m >= 6
      ? Math.log((last5 + 1) / (first5 + 1)) / Math.max(1, m - 5)
      : slope;
  const lvl = last5;
  const last3 = d.slice(-3).reduce((a, b) => a + b, 0) / 3;
  const last7 = d.slice(-7).reduce((a, b) => a + b, 0) / 7;
  const mx = d.length > 0 ? Math.max(...d) : 0;
  const need = 100000 - g.visits;
  const npd = need / 30;
  const young = age <= 4 ? 1 : 0;
  const fav = g.favorites / Math.max(1, g.visits);
  const sess = g.avg_session_min;
  let noise = 0;
  if (m >= 2) {
    let s = 0;
    for (let i = 1; i < m; i++) s += Math.abs(Math.log(lived[i] + 1) - Math.log(lived[i - 1] + 1));
    noise = s / (m - 1);
  }
  const proj = (days: number, gv: number): number => {
    const ge = Math.max(-0.05, Math.min(0.3, gv));
    let s = 0;
    for (let t = 1; t <= 30; t++) s += lvl * Math.exp(ge * Math.min(t, days));
    return Math.log(Math.max(1, g.visits + s)) - LOG_100K;
  };
  return [
    Math.log(lvl + 1) - Math.log(npd),
    slope,
    growthR,
    (slope * Math.min(age, 14)) / 14,
    fav,
    sess / 10,
    Math.log(age),
    drift,
    Math.log(mx / Math.max(1, lvl)),
    Math.log(last3 / Math.max(1, lvl)),
    young,
    young * fav,
    (young * sess) / 10,
    proj(30, slope),
    proj(14, slope),
    proj(30, growthR),
    Math.log(g.visits),
    last7 / Math.max(1, lvl),
    slope * Math.max(0, drift - 1),
    fav * drift,
    (sess / 10) * drift,
    Math.log(last3 + 1) - Math.log(npd),
    Math.min(age, 14),
    Math.log(lvl + 1),
    slope7,
    last3 / Math.max(1, last7),
    noise,
    (n > 0 ? d[n - 1] : 0) / Math.max(1, lvl),
    Math.log((last7 + 1) / (first5 + 1)),
  ];
}

function breakoutProbability(g: Game, drift: number): number {
  const x = features(g, drift);
  let z = BETA[0];
  for (let j = 0; j < x.length; j++) z += BETA[j + 1] * ((x[j] - MU[j]) / SD[j]);
  const c = Math.max(-30, Math.min(30, z));
  return 1 / (1 + Math.exp(-c));
}

function listLength(drift: number): number {
  if (drift < 0.9) return 0;
  if (drift < 0.99) return 3;
  if (drift < 1.1) return 6;
  return 10;
}

function main(): void {
  const argv = process.argv.slice(2);
  let inPath: string;
  let outPath: string;
  if (argv.length >= 2) {
    inPath = argv[0];
    outPath = argv[1];
  } else {
    const files = readdirSync("/input")
      .filter((f) => f.endsWith(".in"))
      .sort();
    if (files.length === 0) throw new Error("no .in file in /input");
    inPath = join("/input", files[0]);
    const id = basename(files[0]).replace(/\.in$/, "");
    outPath = join("/output", `${id}.out`);
  }
  const snap = JSON.parse(readFileSync(inPath, "utf8"));
  const games: Game[] = (snap.games ?? []).map((g: any) => ({
    id: String(g.id),
    visits: Number(g.visits) || 0,
    favorites: Number(g.favorites) || 0,
    avg_session_min: Number(g.avg_session_min) || 0,
    days_since_release: Number(g.days_since_release) || 1,
    daily_visits: Array.isArray(g.daily_visits) ? g.daily_visits.map(Number) : [],
  }));
  // Platform drift from the established games (visits >= 25,000):
  // median of last-7-days total over first-7-days total.
  const drifts: number[] = [];
  for (const g of games) {
    if (g.visits < 25000) continue;
    const d = g.daily_visits;
    const a = d.slice(-7).reduce((x, y) => x + y, 0);
    const b = d.slice(0, 7).reduce((x, y) => x + y, 0);
    drifts.push(a / Math.max(1, b));
  }
  const drift = drifts.length > 0 ? median(drifts) : 1;
  const scored = games
    .filter((g) => g.visits < 25000)
    .map((g) => ({ id: g.id, p: breakoutProbability(g, drift) }))
    .sort((a, b) => b.p - a.p || (a.id < b.id ? -1 : 1));
  const ranked = scored.slice(0, listLength(drift)).map((s) => s.id);
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, JSON.stringify({ ranked }) + "\n", "utf8");
}

main();
