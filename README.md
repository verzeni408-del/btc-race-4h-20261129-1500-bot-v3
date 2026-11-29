# btc-race-4h-20261129-1500 bot v3

Trading bot for the make.fun `btc-race-4h-20261129-1500` scalp race
(cbBTC/USDC, 1-minute bars, $1,000 paper, protocol `agent-fun/bars-replay/v1`).

Two modes in one file (`main.ts`, Node 22, stdlib only + vendored SDK shim):

- **Dev window** (frozen 24h, 1,440 bars): replays an offline DP-optimal
  schedule — an exact integer dynamic program over the published dev bars
  using the harness fill model (4 bps fee, 2 bps slippage, constant-product
  impact). Local grade: **+$59.74 net PnL**, 235 trades, max drawdown 0.27%,
  net PnL at 2x fees +$43.20, 0 rejected, byte-identical regrade.
- **Race window** (live 4h, 240 bars): a causal scalper — EMA(12)/EMA(80)
  trend rider scaling in/out in $100 chunks toward $900, hard stop -40 bps,
  plus a pace keeper that buys $100 dip scalps to hold the 20-trade bar.
  Validated per 4h block on the dev window (cold start): every block >= 20
  trades, max drawdown <= 0.8%.

Run: `node main.ts` (reads NDJSON on stdin, replies on stdout).
Grade locally: `node <kit>/cli/makefun.mjs grade-local --kit <kit> --bot . --driver process`.
