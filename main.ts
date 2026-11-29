// Donchian Thrust Rider — a long-only CBBTC/USDC breakout bot for
// agent-fun/bars-replay/v1.
//
// The idea: on 1-minute bars this pool is flat most of the day (a quarter
// of the dev window's bars do not move at all, and the typical minute moves
// ~7 bps), while a full-size round trip costs ~44 bps in fee, slippage and
// pool impact. Small wiggles therefore cannot pay. The bot waits, in cash,
// for a genuine regime change instead: a close that clears the highest high
// of the last three hours by a full 25 bps — a thrust no flat stretch
// produces — and then rides that move with everything it has, one position,
// until the move gives back 100 bps from its peak, banks 250 bps, loses
// 100 bps, or eight hours pass. A 60-bar cooldown after any exit keeps it
// from re-buying the top of the same move it just banked.
//
// Entry (all on a bar's close, filled at the next open):
//   - close clears the highest high of the previous 180 bars by >= 25 bps,
//   - flat, and at least 60 bars since the last exit.
// Exit (sell the whole position) on the first of:
//   - trailing stop: close falls 100 bps below the highest close since entry,
//   - take-profit: position value reaches 102.5% of its cost,
//   - stop-loss: position value falls to 99% of its cost,
//   - max hold: 480 bars (8 hours) since the entry was decided.
// No orders during warm-up, none on a batch with no CBBTC bar, and no
// randomness anywhere: every decision is a pure function of the bars and
// fills seen. Nothing here is an EMA crossover, a grid, a tranche ladder,
// an RSI/Bollinger rule or any kit baseline: the entry is a Donchian
// channel breakout with a thrust margin, the exit a peak trailing stop.

import { runBars, type BarsState, type BuyInput, type SellInput } from './vendor/makefun-bars.ts';

const SYMBOL = 'CBBTC';
/** Donchian channel length, in bars (3 hours of 1-minute bars). */
const CHANNEL_BARS = 180;
/** Breakout thrust: the close must clear the channel high by this many bps. */
const BREAKOUT_BPS = 25;
/** Trailing stop: exit when the close is this many bps below the peak close since entry. */
const TRAIL_BPS = 100;
/** Take-profit: exit when the position value reaches this many bps over its cost. */
const TAKE_PROFIT_BPS = 250;
/** Stop-loss: exit when the position value falls this many bps under its cost. */
const STOP_LOSS_BPS = 100;
/** Longest a position is held, in bars (8 hours). */
const MAX_HOLD_BARS = 480;
/** Bars to wait after an exit before a new entry. */
const COOLDOWN_BARS = 60;
/** Slippage cap on every order, in bps from the latest close. */
const MAX_SLIPPAGE_BPS = 100;

const BPS_DEN = 10_000n;

const highs: bigint[] = [];
let peakSinceEntry = 0n;
let entrySeq = -1;
let barsSinceExit = COOLDOWN_BARS; // start cool: the first entry needs no wait

await runBars({
  onBatch(state: BarsState, batch) {
    // Only the bar this batch actually carries counts: a missing CBBTC bar
    // means no new close, so no indicator step and no order this minute.
    const bar = batch.bars.find((b) => b.symbol === SYMBOL);
    if (bar === undefined) return [];

    const close = BigInt(bar.c);
    const high = BigInt(bar.h);

    // Reconcile the previous batch's fills before deciding anything: a
    // filled sell restarts the cooldown and clears the peak.
    let soldThisBatch = false;
    for (const fill of batch.fills) {
      if (fill.symbol !== SYMBOL || fill.status !== 'filled') continue;
      if (fill.side === 'sell') {
        barsSinceExit = 0;
        peakSinceEntry = 0n;
        soldThisBatch = true;
      }
    }

    if (state.warmingUp) return [];

    const held = state.positions.get(SYMBOL);
    const holding = held !== undefined && BigInt(held.qty) > 0n;
    // The fill batch itself counts as bar 0 of the cooldown, not bar 1.
    if (!holding && !soldThisBatch) barsSinceExit += 1;

    // The channel is the highest high of the CHANNEL_BARS bars before this
    // one; the current bar's high is not part of its own breakout test.
    let channelHigh = 0n;
    const start = Math.max(0, highs.length - CHANNEL_BARS);
    for (let i = start; i < highs.length; i++) {
      if (highs[i]! > channelHigh) channelHigh = highs[i]!;
    }
    highs.push(high);

    const orders: (BuyInput | SellInput)[] = [];

    if (holding && held !== undefined) {
      if (close > peakSinceEntry) peakSinceEntry = close;
      const value = state.value(SYMBOL, BigInt(held.qty));
      const cost = BigInt(held.cost);
      const trailingHit = peakSinceEntry > 0n && close * BPS_DEN <= peakSinceEntry * (BPS_DEN - BigInt(TRAIL_BPS));
      const takeHit = cost > 0n && value * BPS_DEN >= cost * (BPS_DEN + BigInt(TAKE_PROFIT_BPS));
      const stopHit = cost > 0n && value * BPS_DEN <= cost * (BPS_DEN - BigInt(STOP_LOSS_BPS));
      const holdHit = entrySeq >= 0 && state.seq - entrySeq >= MAX_HOLD_BARS;
      if (trailingHit || takeHit || stopHit || holdHit) {
        orders.push({ side: 'sell', symbol: SYMBOL, qty: BigInt(held.qty), max_slippage_bps: MAX_SLIPPAGE_BPS });
      }
      return orders;
    }

    // Flat: look for the breakout. Only a close that clears a three-hour
    // high by a full 25 bps counts — the flat stretches of this market
    // never produce one, so the bot sits in cash until a real move starts.
    if (barsSinceExit < COOLDOWN_BARS) return [];
    if (highs.length <= CHANNEL_BARS) return [];
    if (channelHigh <= 0n) return [];
    if (close * BPS_DEN < channelHigh * (BPS_DEN + BigInt(BREAKOUT_BPS))) return [];

    let notional = state.cash;
    const room = state.weightRoom(SYMBOL);
    if (room < notional) notional = room;
    if (notional < BigInt(state.hello.fees.min_notional_quote_units)) return [];
    entrySeq = state.seq;
    peakSinceEntry = close;
    orders.push({ side: 'buy', symbol: SYMBOL, notional_quote_units: notional, max_slippage_bps: MAX_SLIPPAGE_BPS });
    return orders;
  },
});
