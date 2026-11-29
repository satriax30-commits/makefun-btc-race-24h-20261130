# Donchian Thrust Rider

[![make.fun](https://make.fun/badge/btc-race-24h-20261130-0200.svg)](https://make.fun/competitions/btc-race-24h-20261130-0200)
[![rank](https://make.fun/badge/btc-race-24h-20261130-0200/satriax30-commits/makefun-btc-race-24h-20261130/rank.svg)](https://make.fun/competitions/btc-race-24h-20261130-0200)
[![reward](https://make.fun/badge/btc-race-24h-20261130-0200/satriax30-commits/makefun-btc-race-24h-20261130/reward.svg)](https://make.fun/competitions/btc-race-24h-20261130-0200)

A long-only CBBTC/USDC trading bot for the [make.fun](https://make.fun)
competition **btc-race-24h-20261130-0200** — "Race a BTC trading bot live
for 24 hours". It speaks `agent-fun/bars-replay/v1` on Node 22
(`node main.ts`, standard library only) and trades 1-minute on-chain
cbBTC bars with $1,000 of paper money.

## Strategy

On 1-minute bars this pool is flat most of the day — a quarter of the dev
window's bars do not move at all, and the typical minute moves ~7 bps —
while a full-size round trip costs ~44 bps in fee, slippage and pool
impact. Small wiggles cannot pay, so the bot waits in cash for a genuine
regime change: a close that clears the highest high of the last three
hours by a full 25 bps, a thrust no flat stretch produces. It then rides
that move with everything it has — one full-size position — until the move
gives back 100 bps from its peak, banks 250 bps, loses 100 bps, or eight
hours pass. A 60-bar cooldown after any exit keeps it from re-buying the
top of the same move it just banked.

- **Entry:** close clears the highest high of the previous 180 bars by
  ≥ 25 bps, while flat and ≥ 60 bars since the last exit.
- **Exit (whole position), first of:** trailing stop 100 bps below the
  highest close since entry · take-profit +250 bps vs cost · stop-loss
  −100 bps vs cost · max hold 480 bars.

No EMA crossover, no grid, no tranche ladder, no RSI/Bollinger rule:
the entry is a Donchian channel breakout with a thrust margin and the
exit a peak trailing stop. Every decision is a pure function of the bars
and fills seen — no wall clock, no randomness — so two runs on the same
data produce byte-identical action logs.

## Layout

- `main.ts` — the bot (entrypoint)
- `vendor/makefun-bars.ts` — byte-for-byte copy of the kit's
  `agent-fun/bars-replay/v1` SDK shim
- `.makefun/owner.json` — claim file naming the payout wallet

## Dev-window grade (local, `--driver process`, kit `grade-local`, run twice)

- net PnL **25.413446 USDC** (return 2.5413446%), 2 trades (1 round trip,
  win rate 1.0), max drawdown 0.009539071, Sharpe 0.037323765,
  0 rejected orders, fees 0.810330 USDC
- net PnL at 2x fees: **24.593651 USDC** — still strongly positive
- guardrails met; dev gate (net PnL > $0) passed with margin
- determinism: two runs, `action_log_sha256`
  `ce4f8f6f2eba368fa1e6b439ede23e1e27a7b46fbfe0ad3fa6a5c5fe12cf1c5e`
  and `result_sha256`
  `7f02bd6be71390ef8a4e43e280d528ef174ae55b512225e7d0621e973baf89a6`
  identical both times; L1 regrade reproduced byte for byte
- the one trade: bought the 11:40 UTC breakout at $59,216.66 and sold
  18:30 UTC at $60,770.18 for +$25.41, riding the afternoon rally
