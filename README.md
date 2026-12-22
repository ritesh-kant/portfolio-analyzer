# Portfolio Analyzer

Charting and paper trading for the AR order-flow strategy, on NSE futures and stocks and on NQ.

| Page | What it does |
| --- | --- |
| `/board` | Market board |
| `/ar` | AR Strategy: presets, comparisons and replays |
| `/ar-auto` | AR auto: the paper trader's trades and settings |
| `/chart` | Chart with indicators, order flow, a screener panel and a broker panel |

## Structure

- `apps/web`: the Next.js app (deployed by Vercel)
- `apps/web/ar-trader`: the AR auto trader, one AWS Fargate task per NSE session ([README](apps/web/ar-trader/README.md))
- `apps/signal-engine`: Python backtest engine and tick recorders ([README](apps/signal-engine/README.md))
- `research`: backtests, hypotheses and specs ([dashboard manual](research/backtests/README-dashboard.md))
- `infrastructure`: CloudFormation for the AR trader and the ECS cluster it runs in

## Local development

```bash
pnpm install
```

Copy `apps/web/.env.local.example` to `apps/web/.env.local` and fill it in, then:

```bash
pnpm --filter web dev
```
