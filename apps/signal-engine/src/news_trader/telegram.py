"""Telegram Bot API sender. Fire-and-forget: it logs on failure but never raises."""

import logging

import httpx

logger = logging.getLogger(__name__)

_TIMEOUT = httpx.Timeout(connect=5.0, read=10.0, write=5.0, pool=5.0)
_API_BASE = "https://api.telegram.org/bot{token}/sendMessage"

# The Bot API puts the TOKEN IN THE URL, and httpx logs every request URL at
# INFO ("HTTP Request: POST https://api.telegram.org/bot<token>/..."). Every
# entrypoint that configures logging at INFO therefore wrote the bot token to
# CloudWatch on each alert — found in the mt-scanner logs on 2026-09-24. Raise
# httpx's own logger to WARNING here, in the one module that builds such a URL,
# so no caller can re-leak it. Failures still surface: _send logs them itself.
logging.getLogger("httpx").setLevel(logging.WARNING)


def _send(bot_token: str, chat_id: str, text: str) -> None:
    if not bot_token or not chat_id:
        logger.debug("telegram_skipped no token/chat_id configured")
        return
    try:
        url = _API_BASE.format(token=bot_token)
        with httpx.Client(timeout=_TIMEOUT) as client:
            resp = client.post(url, json={"chat_id": chat_id, "text": text, "parse_mode": "HTML"})
            if not resp.is_success:
                logger.warning("telegram_send_failed status=%d body=%s", resp.status_code, resp.text[:200])
    except Exception as exc:
        logger.warning("telegram_error err=%s", exc)
