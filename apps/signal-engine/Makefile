.PHONY: install typecheck lint lint-fix test mt-test mt-backtest-smoke

install:
	uv sync --all-extras

typecheck:
	uv run mypy src

lint:
	uv run ruff check src

lint-fix:
	uv run ruff check src --fix

test:
	uv run pytest

# The backtest engine (src/momentum_trader), used by research/backtests
mt-test:
	uv run pytest tests/momentum_trader/ -v

# Pool backtest smoke test (50 symbols, one year) — full run: see bt17 docstring
mt-backtest-smoke:
	cd ../.. && uv run research/backtests/bt17_momentum_pool.py --start 2025-01-01 --end 2025-06-30 --limit 50
