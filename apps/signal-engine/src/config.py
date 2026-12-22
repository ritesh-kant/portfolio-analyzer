"""Application configuration loaded from environment variables."""

import os

from pydantic import model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

_DEFAULT_MONGO_CREDS = "admin:admin123"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=("../../.env", ".env"),  # root .env first, local apps/signal-engine/.env overrides
        env_file_encoding="utf-8",
        extra="ignore",
    )

    # MongoDB
    mongodb_uri: str = f"mongodb://{_DEFAULT_MONGO_CREDS}@localhost:27017/portfolio_analyzer?authSource=admin"
    mongodb_db_name: str = "portfolio_analyzer"

    # Telegram alerts
    telegram_bot_token: str = ""
    telegram_chat_id: str = ""

    # ── Momentum-trader (mt_*) + Upstox ──────────────────────────────────────
    # Spec: research/specs/warrior-patterns-nse.md
    upstox_api_key: str = ""
    upstox_api_secret: str = ""
    upstox_redirect_uri: str = "http://127.0.0.1:8765/callback"
    # Long-lived, read-only token for market-data and WebSocket paper scanning.
    # It is preferred over the legacy daily OAuth token when both are present.
    upstox_analytics_token: str = ""
    upstox_access_token: str = ""             # legacy daily OAuth token; falls back to SSM if empty
    mt_universe_csv: str = "research/data/mt_universe.csv"      # repo-relative or absolute
    mt_extra_universe_files: str = ""         # comma-separated symbol lists (Smallcap/Microcap 250)
    mt_risk_inr: float = 500.0                # rupees at risk per trade (stop distance × qty)
    mt_max_notional_inr: float = 50_000.0     # cap on entry × qty
    # Concurrent open paper positions. Raised 5 -> 20 by operator decision
    # (2026-09-13) together with mt_one_trade_per_day=False: re-entry only
    # produces more trades if there are slots free to hold them.
    mt_max_positions: int = 20                # concurrent open paper positions
    mt_log_csv: str = "research/backtests/mt_forward_log.csv"  # spec §6 forward log
    mt_cache_dir: str = ".cache_upstox"       # instrument master + candle cache
    # baseline | catalyst_first_pullback | attention_1m |
    # attention_1m_resistance_state | attention_1m_merged | warrior_strict
    mt_strategy: str = "warrior_strict"       # deployed forward strategy
    # Account-level guardrails from the Warrior transcript: stop for the day
    # after 3 consecutive losses or after giving back half of peak daily profit,
    # open at starter size, size up only on a green cushion, size down after
    # every loss. Scanner-only — a pool backtest replays one symbol at a time
    # and so has no coherent notion of the day's running P&L.
    mt_discipline: bool = False
    # Only the 50%-give-back halt, independent of the rest of `mt_discipline`.
    mt_giveback_halt: bool = True
    # Latest IST bar-start that may open a position when the strategy sets
    # `peak_hours_only`. The guide's 07:00–10:00 EST window ends 30 minutes
    # after the US open and is mostly pre-market, which NSE does not have; this
    # is the first 105 minutes of the NSE session, its morning volume peak.
    # Chosen from session-volume shape, never from returns — hence configurable.
    # 14:00 since 2026-09-30 by operator decision, over BT53's KILL (see
    # engine.PEAK_HOURS_END).
    mt_peak_hours_end: str = "14:00"
    # warrior_strict's "MACD open" check: the fraction the 1-min histogram may
    # shrink vs the previous bar and still pass (must stay positive). 0 = the
    # frozen 2026-09-15 rule — kept at 0 by operator decision 2026-09-23 after
    # the 1-year replay (every tolerance 5–10% only added losing trades; BT48).
    mt_macd_open_tolerance: float = 0.0
    mt_attention_day_chg_min: float = 1.5      # promotion only; never sufficient to enter
    mt_attention_rvol_min: float = 1.5         # promotion only; never sufficient to enter
    # Five-minute entries only: refuse one whose own 1-min chart disagrees
    # (1m EMA9>EMA20, green trigger minute closing in its top 40% on >=2.5x
    # volume). KILLED as a filter by BT30 (anti p=0.526); it only cuts trade
    # count ~43%, so treat it as a frequency dial. Attention setups are exempt
    # by construction, so this is a no-op for every attention_1m* strategy.
    mt_require_1m_agreement: bool = False
    # Four-bar price/volume quadrant gate: a long confirmation must show both a
    # rising close slope and a rising total-volume slope over the last four
    # completed 1-minute bars of the current session.
    # ⚠ It was briefly hardcoded ON (2026-09-18) on a post-hoc n=3 same-day
    # observation. Default is OFF until an ON/OFF replay with an anti-test
    # clears the criteria locked in
    # research/hypotheses/2026-09-19-price-volume-gate-ab.md.
    # OHLCV carries no aggressor side, so only the up-price/up-volume quadrant
    # of the source graphic is expressible; the two "reversal" quadrants need
    # signed buy/sell volume this feed does not provide.
    mt_require_rising_price_volume: bool = False
    # One trade per SYMBOL per day. False = multi-entry: after a position in a
    # symbol closes, a later qualifying confirmation on the same symbol may open
    # a new one (never overlapping — DayState holds one position per symbol, so
    # this is sequential re-entry, not pyramiding).
    # ⚠ Counter-evidence, recorded because this is an operator override: BT
    # multi-entry on a FRESH 2022-23 window (2,408 symbol-days) took 2.41x the
    # trades and lost 2.5x as much (net/symbol-day -475 -> -1,202), anti-test
    # p = 0.99, and the cost-free secondary trades were negative too, so costs
    # were not the cause; trade #1 was the best, degrading to #5.
    # research/hypotheses/2026-09-06-multi-entry-same-stock.md
    # The engine default stays True so every prior backtest reproduces; this
    # switch only changes what the LIVE scanner runs.
    mt_one_trade_per_day: bool = False
    mt_bypass_market_hours: bool = False      # run the loop outside 09:15–15:35 (tests)
    # Short side (short_side.py): the same engine on the price chart flipped
    # about yesterday's close, i.e. stocks DOWN 4-8% sold short on the mirror
    # of every long setup. OFF by default - deploys run on merge, so trading
    # shorts must be a deliberate switch, not a side effect of merging.
    # research/hypotheses/2026-09-26-momentum-short-mirror.md
    mt_enable_shorts: bool = False

    # ── US momentum arm (us_scanner.py). DOLLARS, never summed with the above ──
    # Paper sizing. Chosen, not measured: large enough that IBKR's per-order
    # minimums do not dominate, small enough to stay a paper number. The
    # cost-over-risk gate (us_risk) barely depends on size, because per-share
    # fees scale with quantity, so this mostly sets the dollar scale.
    mt_us_risk_usd: float = 50.0              # dollars lost if the stop fills
    mt_us_max_notional_usd: float = 5_000.0   # cap on entry x qty
    mt_us_max_positions: int = 10
    mt_us_cache_dir: str = ".cache_yahoo_us"  # float cache (one file per day)
    # The guide's window is 07:00-10:00 ET; pre-market is not traded in v1, so
    # with the rule on it leaves 09:30-10:00. Operator turned it OFF 2026-09-24
    # (entries run to the 15:10 cutoff): 6 of the day's 14 screen passes first
    # appeared after 10:00. A strategy change, not a fix — the NSE arm keeps
    # its own peak-hours rule. `mt_us_peak_hours_end` applies only when on.
    mt_us_peak_hours_only: bool = False
    mt_us_peak_hours_end: str = "10:00"
    # Yahoo labels some quotes "Delayed Quote". Until `yahoo_feed --check` has
    # shown that label to be cosmetic during a live session, an entry is not
    # filled from a price that may be 15 minutes old.
    mt_us_block_delayed_quotes: bool = True
    mt_us_quote_poll_seconds: int = 10        # REST fallback for armed entries, stream down
    # Yahoo's push stream (momentum_trader/yahoo_stream.py): armed entries are
    # checked on every new trade (~1-2 s after it prints) instead of a 10 s poll.
    mt_us_stream: bool = True
    # Also decide on the stream's bar for the minute that just closed (~5 s
    # after it) instead of waiting 22 s for Yahoo's REST bar to settle. OFF:
    # measured 2026-09-25 on the screen's small caps, ~25% of stream bars had
    # a high too low and ~24% a low too high vs REST (median ~0.18% of price),
    # so live triggers/stops would differ from the bars the backtests replay.
    mt_us_stream_bars: bool = False
    mt_us_stream_settle_seconds: float = 3.0  # a stream minute is final this long after it closes
    mt_us_bypass_market_hours: bool = False   # run outside the US session (local tests)
    # US short side. OFF by default, as on NSE. The screen is stocks DOWN at
    # least `mt_us_short_day_chg_min` - NOT the long's 10%: at -10% SEC Rule
    # 201 (SSR) forbids selling at or below the bid, which is exactly what a
    # breakdown short does, so a -10% screen could never trade. 4.0 is the
    # repo's one measured day-change floor (BT23), not a fitted number.
    mt_us_enable_shorts: bool = False
    mt_us_short_day_chg_min: float = 4.0

    @model_validator(mode="after")
    def _reject_default_secrets(self) -> "Settings":
        """Refuse to start in non-dev environments with insecure default credentials."""
        stage = os.getenv("STAGE", "dev")
        if stage == "dev":
            return self
        insecure: list[str] = []
        if _DEFAULT_MONGO_CREDS in self.mongodb_uri:
            insecure.append("MONGODB_URI contains default dev credentials")
        if insecure:
            raise ValueError(
                f"Refusing to start in STAGE={stage!r} with insecure defaults:\n"
                + "\n".join(f"  • {msg}" for msg in insecure)
            )
        return self
