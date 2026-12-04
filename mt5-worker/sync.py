"""
Lightweight MT5-to-TradeCopilot Local Sync Worker
Syncs live MT5 account balance, equity, daily PnL, and consecutive losses via HTTP POST to /api/mt5-sync.
"""

import os
import time
from datetime import datetime, timezone
import MetaTrader5 as mt5
import requests

API_URL = os.getenv("TRADECOPILOT_SYNC_URL", "http://127.0.0.1:3000/api/mt5-sync")
SYNC_INTERVAL_SEC = int(os.getenv("SYNC_INTERVAL_SEC", "3"))


def compute_daily_stats(deals) -> tuple[float, int, int]:
    """Calculate daily PnL, total closed trades today, and consecutive losses."""
    if not deals:
        return 0.0, 0, 0

    closed_deals = [d for d in deals if d.entry == mt5.DEAL_ENTRY_OUT]
    closed_deals.sort(key=lambda d: d.time)

    daily_pnl = sum(d.profit + d.commission + d.swap for d in closed_deals)
    total_trades = len(closed_deals)

    consecutive_losses = 0
    for d in reversed(closed_deals):
        net = d.profit + d.commission + d.swap
        if net < 0:
            consecutive_losses += 1
        else:
            break

    return round(daily_pnl, 2), total_trades, consecutive_losses


def sync_once() -> None:
    account = mt5.account_info()
    if account is None:
        print(f"[WARN] mt5.account_info() failed: {mt5.last_error()}")
        return

    now_utc = datetime.now(timezone.utc)
    start_of_day = now_utc.replace(hour=0, minute=0, second=0, microsecond=0)
    deals = mt5.history_deals_get(start_of_day, now_utc)
    daily_pnl, total_trades_today, consecutive_losses = compute_daily_stats(deals)

    payload = {
        "broker": account.company or "Exness MT5",
        "balance": round(account.balance, 2),
        "equity": round(account.equity, 2),
        "daily_pnl": daily_pnl,
        "total_trades_today": total_trades_today,
        "consecutive_losses": consecutive_losses,
        "updated_at": now_utc.isoformat(),
    }

    res = requests.post(API_URL, json=payload, timeout=3)
    res.raise_for_status()
    print(
        f"[SYNC] Bal: ${account.balance:.2f} | Eq: ${account.equity:.2f} | "
        f"PnL: ${daily_pnl:+.2f} | Trades: {total_trades_today} | Consec SL: {consecutive_losses}"
    )


def main() -> None:
    if not mt5.initialize():
        raise RuntimeError(f"MT5 initialize() failed: {mt5.last_error()}")

    print(f"[MT5-WORKER] Connected to MetaTrader 5. Posting to {API_URL} every {SYNC_INTERVAL_SEC}s...")
    try:
        while True:
            try:
                sync_once()
            except Exception as exc:
                print(f"[ERROR] Sync iteration failed: {exc}")
            time.sleep(SYNC_INTERVAL_SEC)
    finally:
        mt5.shutdown()


if __name__ == "__main__":
    main()
