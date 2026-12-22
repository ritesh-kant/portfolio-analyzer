export default {
  "apps/web/**/*.{ts,tsx}": () => "pnpm --filter web typecheck",
  // backtest-dashboard conventions: registry format + the agent instruction files (stdlib python, no venv)
  "{research/backtests/dashboard_runs.json,AGENTS.md,CLAUDE.md,GEMINI.md,.clinerules,.github/copilot-instructions.md,.cursor/rules/*.mdc}":
    () => "python3 research/backtests/check_dashboard_registry.py",
};
