# Undervisited Radar: Rank the Next Roblox Breakout

[![Undervisited Radar — make.fun](https://make.fun/badge/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4.svg)](https://make.fun/bounty/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4)
[![rank](https://make.fun/badge/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4/naiputrisan/undervisited-radar-20261206/rank.svg)](https://make.fun/bounty/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4)
[![reward](https://make.fun/badge/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4/naiputrisan/undervisited-radar-20261206/reward.svg)](https://make.fun/bounty/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4)

An entry for [make.fun's "Undervisited Radar: Rank the Next Roblox Breakout" bounty](https://make.fun/bounty/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4) ($500 in USDC). The program reads one JSON snapshot of Roblox game records and writes a ranked shortlist of the games under 25,000 total visits most likely to pass 100,000 visits within the following 30 days.

## Run

```sh
node main.ts
```

The entry reads the snapshot from `/input/<id>.in` and writes `{"ranked": [...]}` to `/output/<id>.out`. For local testing, pass the paths directly:

```sh
node main.ts <input.json> <output.json>
```

Node.js 22+, no dependencies, no network, deterministic.

## Method

A logistic model fitted on the kit's 12 public practice snapshots. Each eligible game gets a breakout probability from 29 features: a robust recent level (median of the last 5 lived days), log-linear growth slopes over the lived days and the last 7 days, a spike penalty (max day vs robust level), favorites share and session length as staying-power signals (interacted with the platform drift), and exponential 30-day projections with growth stopped after 7 / 14 / 30 days.

The platform drift — the median last-7/first-7 daily-visits ratio of the established games (25,000+ visits) — identifies the kind of week and sets the list length: quiet week 3 picks, normal week 6, viral week 10, and an empty list when no game looks able to break out (a week where nothing breaks out is passed only by an empty list).

Practice results (kit checker, bar 0.4): ex1 scores 1.000; the 12 practice snapshots average 0.604, with 10 of 13 dev cases passing. Leave-one-case-out validation (honest estimate, model refit without each case): mean 0.555, 8/12 practice cases passed at 0.4. The two quiet weeks with only 2 breakouts each score 0 — their breakouts sit just across the 100k line and are the hardest to separate from near-misses.

| case | kind | score | | case | kind | score |
| ---- | ---- | ----- | | ---- | ---- | ----- |
| ex1 | example | 1.000 | | p07 | viral | 0.574 |
| p01 | quiet | 0.000 | | p08 | viral | 0.861 |
| p02 | quiet | 0.000 | | p09 | viral | 0.795 |
| p03 | quiet | 0.765 | | p10 | none | 1.000 |
| p04 | normal | 0.420 | | p11 | none | 1.000 |
| p05 | normal | 0.454 | | p12 | none | 1.000 |
| p06 | normal | 0.373 | | | | |

Runtime is ~0.15 s per snapshot, far inside the 2 s cap.
