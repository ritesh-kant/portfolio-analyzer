# Signal engine

Python code that the backtests and the chart use. It is not a deployed service: the live news, options and momentum
traders that used to run from here were removed on 2026-12-22 (see git history before that date).

| | |
| --- | --- |
| `src/momentum_trader/` | The strategy engine `research/backtests` imports (`pnpm bt`, `pnpm bt:lab`, `pnpm bt:dashboard`) |
| `src/news_trader/` | NIFTY 50 / 500 symbol lists, the NSE holiday calendar, intraday costs, the Telegram sender |
| `src/options_trader/` | Gamma levels (`gex.py`, ported to `apps/web/lib/tv/gex.ts`) and the Upstox option chain, for `pnpm gex` |
| `src/scrapers/nse.py` | NSE corporate announcements, for the backtest lab |
| `scripts/capture_ticks.py`, `scripts/capture_yahoo_futures_ticks.py` | The tick recorders the Chart page starts; they write `data/ticks/` |

## Setup

```bash
pnpm bt:setup
```

## Checks

```bash
cd apps/signal-engine && uv run --extra dev pytest
```
