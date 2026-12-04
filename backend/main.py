from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
import MetaTrader5 as mt5
import pandas as pd
import numpy as np
from datetime import datetime, timedelta

app = FastAPI(title="Zen Trade Copilot & Anti-Overtrade Guard")
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])

# Aturan Anti-Overtrade (Ubah sesuai selera)
RULES = {
    "max_daily_loss_pct": 15.0,   # Maksimal rugi harian 15%
    "max_trades_per_day": 6,      # Maksimal 6x entry per hari
    "max_consecutive_loss": 2,    # Kena SL 2x beruntun = LOCKED!
    "cooldown_minutes": 30        # Wajib istirahat 30 menit setelah kena SL
}

def init_mt5():
    if not mt5.initialize():
        return False
    return True

@app.get("/api/status")
def get_account_and_guard(symbol: str = "XAUUSDm"):
    if not init_mt5():
        return {"connected": False, "error": "MT5 belum dibuka atau belum login!"}

    acc = mt5.account_info()
    if acc is None:
        return {"connected": False, "error": "Gagal baca akun MT5"}

    # Ambil history trade hari ini
    now = datetime.now()
    start_day = datetime(now.year, now.month, now.day)
    deals = mt5.history_deals_get(start_day, now + timedelta(days=1))

    daily_pnl = 0.0
    closed_trades = []
    if deals:
        for d in deals:
            if d.entry == mt5.DEAL_ENTRY_OUT:
                pnl = d.profit + d.swap + d.commission
                daily_pnl += pnl
                closed_trades.append({"time": d.time, "pnl": pnl})

    # Hitung consecutive loss & waktu SL terakhir
    consec_loss = 0
    last_loss_time = None
    for t in reversed(closed_trades):
        if t["pnl"] < 0:
            consec_loss += 1
            if last_loss_time is None:
                last_loss_time = datetime.fromtimestamp(t["time"])
        else:
            break

    # Cek status LOCKED (Anti-Overtrade / Anti-MC)
    lock_reasons = []
    daily_loss_limit = -(acc.balance * (RULES["max_daily_loss_pct"] / 100.0))
    if daily_pnl <= daily_loss_limit and acc.balance > 0:
        lock_reasons.append(f"Batas rugi harian ({RULES['max_daily_loss_pct']}%) tercapai!")
    if len(closed_trades) >= RULES["max_trades_per_day"]:
        lock_reasons.append(f"Sudah {len(closed_trades)}x trade hari ini (Max {RULES['max_trades_per_day']}).")
    if consec_loss >= RULES["max_consecutive_loss"]:
        lock_reasons.append(f"Kena SL {consec_loss}x beruntun! Stop dulu biar ga emosi.")
    if last_loss_time:
        mins_since_loss = (now - last_loss_time).total_seconds() / 60.0
        if mins_since_loss < RULES["cooldown_minutes"]:
            sisa = int(RULES["cooldown_minutes"] - mins_since_loss)
            lock_reasons.append(f"Cooldown aktif: tunggu {sisa} menit lagi sebelum entry.")

    return {
        "connected": True,
        "currency": acc.currency,
        "balance": round(acc.balance, 2),
        "equity": round(acc.equity, 2),
        "floating_pnl": round(acc.profit, 2),
        "daily_pnl": round(daily_pnl, 2),
        "trades_today": len(closed_trades),
        "consecutive_losses": consec_loss,
        "status": "LOCKED" if lock_reasons else "SAFE_TO_TRADE",
        "lock_reasons": lock_reasons
    }

@app.get("/api/signal")
def analyze_market(symbol: str = "XAUUSDm"):
    if not init_mt5():
        return {"error": "MT5 belum aktif"}

    mt5.symbol_select(symbol, True)
    rates_m15 = mt5.copy_rates_from_pos(symbol, mt5.TIMEFRAME_M15, 0, 100)
    rates_h1 = mt5.copy_rates_from_pos(symbol, mt5.TIMEFRAME_H1, 0, 100)

    if rates_m15 is None or rates_h1 is None:
        return {"error": f"Symbol {symbol} tidak ketemu di MT5"}

    df15 = pd.DataFrame(rates_m15)
    df1 = pd.DataFrame(rates_h1)

    # Hitung EMA 20 & EMA 50 untuk arah tren
    df15["ema20"] = df15["close"].ewm(span=20).mean()
    df15["ema50"] = df15["close"].ewm(span=50).mean()
    df1["ema50"] = df1["close"].ewm(span=50).mean()

    # Hitung ATR(14) M15 untuk ukur volatilitas wajar XAUUSD
    tr = np.maximum(df15["high"] - df15["low"],
         np.maximum(abs(df15["high"] - df15["close"].shift(1)),
                    abs(df15["low"] - df15["close"].shift(1))))
    atr = tr.rolling(14).mean().iloc[-1]

    tick = mt5.symbol_info_tick(symbol)
    price = tick.bid
    h1_bull = df1["close"].iloc[-1] > df1["ema50"].iloc[-1]
    m15_bull = df15["ema20"].iloc[-1] > df15["ema50"].iloc[-1]

    # Tentukan Bias, Entry, SL, dan TP berbasis struktur & ATR
    if h1_bull and m15_bull:
        bias = "BUY"
        entry = round(price, 3)
        sl = round(entry - (atr * 1.5), 3)
        tp1 = round(entry + (atr * 2.0), 3)
        tp2 = round(entry + (atr * 3.5), 3)
        reason = "Tren H1 & M15 searah Bullish (di atas EMA 50). Cari peluang Buy searah momentum."
    elif (not h1_bull) and (not m15_bull):
        bias = "SELL"
        entry = round(price, 3)
        sl = round(entry + (atr * 1.5), 3)
        tp1 = round(entry - (atr * 2.0), 3)
        tp2 = round(entry - (atr * 3.5), 3)
        reason = "Tren H1 & M15 searah Bearish (di bawah EMA 50). Cari peluang Sell searah momentum."
    else:
        bias = "WAIT (SIDEWAYS / BEDA ARAH)"
        entry = round(price, 3)
        sl = 0
        tp1 = 0
        tp2 = 0
        reason = "Tren H1 dan M15 berlawanan! Rawan kocokan atas-bawah, tahan dulu jangan entry."

    return {
        "symbol": symbol,
        "current_price": price,
        "bias": bias,
        "entry": entry,
        "stop_loss": sl,
        "tp1": tp1,
        "tp2": tp2,
        "atr_m15": round(atr, 3),
        "reason": reason
    }

from fastapi.responses import FileResponse
@app.get("/")
def serve_ui():
    return FileResponse("frontend/index.html")
