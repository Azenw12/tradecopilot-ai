"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity,
  AlertOctagon,
  Bot,
  Calculator,
  Check,
  Copy,
  History,
  RefreshCw,
  RotateCcw,
  Settings,
  ShieldCheck,
  Target,
  TrendingDown,
  TrendingUp,
  X,
} from "lucide-react";
import TradingChart from "@/components/TradingChart";
import { analyzeMarket, calculateLotSize, Candle, SmcAnalysis } from "@/lib/analyzer";

const SYMBOLS = ["XAUUSD", "BTCUSD", "EURUSD", "GBPUSD", "USDJPY"];
const TIMEFRAMES = ["M5", "M15", "H1", "H4"];
const STORAGE_KEY = "tradecopilot_risk_state_v2";
const USD_TO_IDR = 16000;

type Currency = "USD" | "IDR";
type AccountType = "Standard" | "Cent";

interface TradeRecord {
  id: string;
  time: string;
  pair: string;
  result: "WIN" | "LOSS";
  pnl: number;
}

interface LocalRiskState {
  balance: number;
  currency: Currency;
  accountType: AccountType;
  dailyPnl: number;
  tradesToday: number;
  consecutiveLosses: number;
  maxTradesPerDay: number;
  maxConsecutiveLosses: number;
  maxDailyLoss: number;
  defaultRiskPct: number;
  tradeHistory: TradeRecord[];
}

const DEFAULT_RISK_STATE: LocalRiskState = {
  balance: 0,
  currency: "USD",
  accountType: "Standard",
  dailyPnl: 0,
  tradesToday: 0,
  consecutiveLosses: 0,
  maxTradesPerDay: 5,
  maxConsecutiveLosses: 2,
  maxDailyLoss: 0,
  defaultRiskPct: 1.0,
  tradeHistory: [],
};

function formatMoney(amount: number, currency: Currency): string {
  if (currency === "IDR") {
    return `Rp${Math.round(amount).toLocaleString("id-ID")}`;
  }
  return `$${amount.toFixed(2)}`;
}

function priceToPips(distance: number, symbol: string): number {
  if (distance <= 0) return 0;
  if (symbol.includes("JPY")) return Math.round((distance / 0.01) * 10) / 10;
  if (symbol.includes("XAU") || symbol.includes("BTC")) {
    return Math.round((distance / 0.1) * 10) / 10;
  }
  return Math.round((distance / 0.0001) * 10) / 10;
}

export default function DashboardPage() {
  const [symbol, setSymbol] = useState("XAUUSD");
  const [timeframe, setTimeframe] = useState("M15");
  const [rawCandles, setRawCandles] = useState<Candle[]>([]);
  const [rawAnalysis, setRawAnalysis] = useState<SmcAnalysis | null>(null);
  const [priceOffset, setPriceOffset] = useState<number>(0);
  const [mt5PriceInput, setMt5PriceInput] = useState<string>("");
  const [dataSource, setDataSource] = useState<string>("");
  const [loadingMarket, setLoadingMarket] = useState(false);

  const [riskState, setRiskState] = useState<LocalRiskState>(DEFAULT_RISK_STATE);
  const [mt5Connected, setMt5Connected] = useState(false);
  const [riskPct, setRiskPct] = useState(1.0);

  // Account Settings Modal
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [draftBalance, setDraftBalance] = useState("0");
  const [draftCurrency, setDraftCurrency] = useState<Currency>("USD");
  const [draftAccountType, setDraftAccountType] = useState<AccountType>("Standard");
  const [draftMaxDailyLoss, setDraftMaxDailyLoss] = useState("0");

  // Quick Trade Logger
  const [tradeAmount, setTradeAmount] = useState("");

  // AI Trade Auditor
  const [question, setQuestion] = useState("Should I take this setup?");
  const [auditorReply, setAuditorReply] = useState<string>("");
  const [auditorVerdict, setAuditorVerdict] = useState<"GO" | "NO-GO" | null>(null);
  const [auditorLoading, setAuditorLoading] = useState(false);
  const [copiedSetup, setCopiedSetup] = useState(false);

  // Load risk state from localStorage on mount
  useEffect(() => {
    const timer = setTimeout(() => {
      try {
        const saved = localStorage.getItem(STORAGE_KEY);
        if (saved) {
          const parsed = JSON.parse(saved);
          setRiskState({
            ...DEFAULT_RISK_STATE,
            ...parsed,
            tradeHistory: Array.isArray(parsed.tradeHistory) ? parsed.tradeHistory : [],
          });
        }
      } catch {
        // ignore storage errors
      }
    }, 0);
    return () => clearTimeout(timer);
  }, []);

  const updateRiskState = useCallback((updater: (prev: LocalRiskState) => LocalRiskState) => {
    setRiskState((prev) => {
      const next = updater(prev);
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  }, []);

  const openSettingsModal = () => {
    setDraftBalance(String(riskState.balance));
    setDraftCurrency(riskState.currency);
    setDraftAccountType(riskState.accountType);
    setDraftMaxDailyLoss(String(riskState.maxDailyLoss));
    setSettingsOpen(true);
  };

  const saveAccountSettings = () => {
    const parsedBalance = Math.max(0, parseFloat(draftBalance) || 0);
    const parsedMaxLoss = Math.max(0, parseFloat(draftMaxDailyLoss) || 0);
    updateRiskState((prev) => ({
      ...prev,
      balance: parsedBalance,
      currency: draftCurrency,
      accountType: draftAccountType,
      maxDailyLoss: parsedMaxLoss,
    }));
    setSettingsOpen(false);
  };

  const fetchMarket = useCallback(async () => {
    setLoadingMarket(true);
    try {
      const res = await fetch(`/api/market?symbol=${symbol}&timeframe=${timeframe}`);
      const data = await res.json();
      if (data.ok) {
        setRawCandles(data.candles);
        setRawAnalysis(data.analysis);
        setDataSource(data.source);
      }
    } finally {
      setLoadingMarket(false);
    }
  }, [symbol, timeframe]);

  const pollMt5 = useCallback(async () => {
    try {
      const res = await fetch("/api/mt5-sync");
      const data = await res.json();
      if (data.ok && data.connected && data.snapshot) {
        setMt5Connected(true);
        updateRiskState((prev) => ({
          ...prev,
          balance: data.snapshot.balance,
          dailyPnl: data.snapshot.daily_pnl,
          tradesToday: data.snapshot.total_trades_today,
          consecutiveLosses: data.snapshot.consecutive_losses,
        }));
      }
    } catch {
      // ignore transient polling errors
    }
  }, [updateRiskState]);

  useEffect(() => {
    const t = setTimeout(() => void fetchMarket(), 0);
    const interval = setInterval(() => void fetchMarket(), 30000);
    return () => {
      clearTimeout(t);
      clearInterval(interval);
    };
  }, [fetchMarket]);

  useEffect(() => {
    const t = setTimeout(() => void pollMt5(), 0);
    const interval = setInterval(() => void pollMt5(), 3000);
    return () => {
      clearTimeout(t);
      clearInterval(interval);
    };
  }, [pollMt5]);

  useEffect(() => {
    try {
      const saved = localStorage.getItem("tradecopilot_price_offset");
      if (saved !== null) {
        const parsed = parseFloat(saved);
        if (!Number.isNaN(parsed)) setPriceOffset(parsed);
      }
    } catch {
      // ignore storage errors
    }
  }, []);

  const candles = useMemo(() => {
    if (priceOffset === 0 || rawCandles.length === 0) return rawCandles;
    return rawCandles.map((c) => ({
      ...c,
      open: c.open + priceOffset,
      high: c.high + priceOffset,
      low: c.low + priceOffset,
      close: c.close + priceOffset,
    }));
  }, [rawCandles, priceOffset]);

  const analysis = useMemo(() => {
    if (priceOffset === 0) return rawAnalysis;
    if (candles.length === 0) return rawAnalysis;
    return analyzeMarket(symbol, timeframe, candles);
  }, [priceOffset, rawAnalysis, candles, symbol, timeframe]);

  const handleApplyMt5Price = () => {
    const mt5Val = parseFloat(mt5PriceInput);
    if (Number.isNaN(mt5Val) || rawCandles.length === 0) return;
    const rawPrice = rawCandles[rawCandles.length - 1].close;
    const nextOffset = mt5Val - rawPrice;
    setPriceOffset(nextOffset);
    try {
      localStorage.setItem("tradecopilot_price_offset", String(nextOffset));
    } catch {
      // ignore
    }
  };

  const handleResetPriceOffset = () => {
    setPriceOffset(0);
    setMt5PriceInput("");
    try {
      localStorage.removeItem("tradecopilot_price_offset");
    } catch {
      // ignore
    }
  };

  const circuitBreaker = useMemo(() => {
    if (
      riskState.maxDailyLoss > 0 &&
      riskState.dailyPnl <= -Math.abs(riskState.maxDailyLoss)
    ) {
      return {
        isLocked: true,
        reason: `Daily loss limit breached (${formatMoney(riskState.dailyPnl, riskState.currency)} <= -${formatMoney(riskState.maxDailyLoss, riskState.currency)})`,
      };
    }
    if (riskState.consecutiveLosses >= riskState.maxConsecutiveLosses) {
      return {
        isLocked: true,
        reason: `Consecutive SL limit breached (${riskState.consecutiveLosses}/${riskState.maxConsecutiveLosses})`,
      };
    }
    if (riskState.tradesToday >= riskState.maxTradesPerDay) {
      return {
        isLocked: true,
        reason: `Max daily trades reached (${riskState.tradesToday}/${riskState.maxTradesPerDay})`,
      };
    }
    return { isLocked: false, reason: null };
  }, [riskState]);

  const slDistance = useMemo(() => {
    if (!analysis) return 0;
    return Math.abs(analysis.entryZone.mid - analysis.stopLoss);
  }, [analysis]);

  const smcMetrics = useMemo(() => {
    if (!analysis) return null;
    const slDist = Math.abs(analysis.entryZone.mid - analysis.stopLoss);
    const tp1Dist = Math.abs(analysis.tp1 - analysis.entryZone.mid);
    const tp2Dist = Math.abs(analysis.tp2 - analysis.entryZone.mid);
    const slPips = priceToPips(slDist, symbol);
    const tp1Pips = priceToPips(tp1Dist, symbol);
    const tp2Pips = priceToPips(tp2Dist, symbol);
    const rr1 = slDist > 0 ? (tp1Dist / slDist).toFixed(2) : "0.00";
    const rr2 = slDist > 0 ? (tp2Dist / slDist).toFixed(2) : "0.00";
    const emaAlignedBull =
      analysis.ema20 > analysis.ema50 && analysis.ema50 > analysis.ema200;
    const emaAlignedBear =
      analysis.ema20 < analysis.ema50 && analysis.ema50 < analysis.ema200;
    const emaAlignment = emaAlignedBull
      ? "Bullish Stack (20 > 50 > 200)"
      : emaAlignedBear
      ? "Bearish Stack (20 < 50 < 200)"
      : "Mixed / Consolidation";

    return { slPips, tp1Pips, tp2Pips, rr1, rr2, emaAlignment };
  }, [analysis, symbol]);

  const positionCalc = useMemo(() => {
    const balanceUsd =
      riskState.currency === "IDR"
        ? riskState.balance / USD_TO_IDR
        : riskState.balance;
    const baseCalc = calculateLotSize(balanceUsd, riskPct, slDistance, symbol);
    const riskInCurrency =
      riskState.currency === "IDR"
        ? Math.round(riskState.balance * (riskPct / 100))
        : Math.round(riskState.balance * (riskPct / 100) * 100) / 100;

    // Exness Cent account: 1 Cent lot = 0.01 Standard lot
    const lotSize =
      riskState.balance <= 0
        ? 0
        : riskState.accountType === "Cent"
        ? Math.max(0.01, Math.round(baseCalc.lotSize * 100 * 100) / 100)
        : baseCalc.lotSize;

    return { riskInCurrency, lotSize };
  }, [riskState.balance, riskState.currency, riskState.accountType, riskPct, slDistance, symbol]);

  const recordTrade = (result: "WIN" | "LOSS") => {
    const rawVal = Math.abs(parseFloat(tradeAmount) || 0);
    if (rawVal <= 0) return;

    const signedPnl = result === "WIN" ? rawVal : -rawVal;
    const now = new Date();
    const timeStr = now.toLocaleTimeString("id-ID", {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });

    updateRiskState((prev) => {
      const nextBalance = Math.max(0, Math.round((prev.balance + signedPnl) * 100) / 100);
      const nextDailyPnl = Math.round((prev.dailyPnl + signedPnl) * 100) / 100;
      const nextTrades = prev.tradesToday + 1;
      const nextConsec = result === "LOSS" ? prev.consecutiveLosses + 1 : 0;

      const newRecord: TradeRecord = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        time: timeStr,
        pair: symbol,
        result,
        pnl: signedPnl,
      };

      return {
        ...prev,
        balance: nextBalance,
        dailyPnl: nextDailyPnl,
        tradesToday: nextTrades,
        consecutiveLosses: nextConsec,
        tradeHistory: [newRecord, ...prev.tradeHistory],
      };
    });

    setTradeAmount("");
  };

  const resetDaily = () => {
    updateRiskState((prev) => ({
      ...prev,
      dailyPnl: 0,
      tradesToday: 0,
      consecutiveLosses: 0,
      tradeHistory: [],
    }));
  };

  const runAuditor = async () => {
    setAuditorLoading(true);
    try {
      const res = await fetch("/api/auditor", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          question,
          analysis,
          risk: {
            ...riskState,
            defaultRiskPct: riskPct,
            isLocked: circuitBreaker.isLocked,
            lockReason: circuitBreaker.reason,
          },
        }),
      });
      const data = await res.json();
      if (data.ok) {
        setAuditorVerdict(data.verdict);
        setAuditorReply(data.reply);
      }
    } finally {
      setAuditorLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#090d16] text-slate-100">
      <div className="mx-auto max-w-[1440px] space-y-3 p-3 pb-24 md:p-4 md:pb-24">
        {/* Top Bar */}
        <header className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-[#111827] px-4 py-2.5">
          <div className="flex items-center gap-3">
            <Activity className="h-5 w-5 text-sky-400" />
            <span className="text-base font-bold tracking-tight text-white">
              TradeCopilot AI
            </span>
            <span className="hidden text-xs text-slate-400 md:inline">
              • {mt5Connected ? "MT5 Local Live" : "Browser LocalStorage"}
            </span>
            {analysis && (
              <span
                className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold tracking-wide ${
                  analysis.session === "ASIAN SESSION" ||
                  analysis.session === "OFF-HOURS"
                    ? "bg-slate-800 text-slate-400"
                    : "bg-indigo-500/20 text-indigo-300 border border-indigo-500/40"
                }`}
              >
                {analysis.session}
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {SYMBOLS.map((s) => (
              <button
                key={s}
                onClick={() => setSymbol(s)}
                className={`rounded-md px-2.5 py-1 text-xs font-semibold transition ${
                  symbol === s
                    ? "bg-sky-500 text-slate-950"
                    : "bg-slate-800/80 text-slate-300 hover:bg-slate-700"
                }`}
              >
                {s}
              </button>
            ))}

            <div className="mx-1 h-4 w-px bg-slate-700" />

            {TIMEFRAMES.map((tf) => (
              <button
                key={tf}
                onClick={() => setTimeframe(tf)}
                className={`rounded-md px-2 py-1 text-xs font-semibold transition ${
                  timeframe === tf
                    ? "bg-emerald-500 text-slate-950"
                    : "bg-slate-800/80 text-slate-300 hover:bg-slate-700"
                }`}
              >
                {tf}
              </button>
            ))}

            <button
              onClick={fetchMarket}
              disabled={loadingMarket}
              title="Refresh Market"
              className="ml-1 flex items-center gap-1 rounded-md border border-slate-700 bg-slate-800 px-2.5 py-1 text-xs font-medium text-slate-200 hover:bg-slate-700"
            >
              <RefreshCw className={`h-3 w-3 ${loadingMarket ? "animate-spin" : ""}`} />
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={openSettingsModal}
              className="flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1 text-xs font-semibold text-slate-200 hover:bg-slate-700"
            >
              <Settings className="h-3.5 w-3.5 text-sky-400" />
              <span>
                {riskState.currency} • {riskState.accountType}
              </span>
            </button>

            {/* Broker Price Sync / Offset */}
            <div className="flex items-center gap-1 rounded-lg border border-slate-700 bg-[#090d16] px-2 py-1">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                MT5 Price
              </span>
              <input
                type="number"
                step="any"
                value={mt5PriceInput}
                onChange={(e) => setMt5PriceInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") handleApplyMt5Price();
                }}
                placeholder={
                  rawCandles.length > 0
                    ? rawCandles[rawCandles.length - 1].close.toFixed(2)
                    : "3750.00"
                }
                className="w-20 bg-transparent text-xs font-mono text-slate-100 placeholder:text-slate-600 focus:outline-none"
              />
              <button
                type="button"
                onClick={handleApplyMt5Price}
                className="rounded bg-sky-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-sky-300 hover:bg-sky-500/30"
              >
                Sync
              </button>
              {priceOffset !== 0 && (
                <button
                  type="button"
                  onClick={handleResetPriceOffset}
                  title={`Reset offset (${priceOffset > 0 ? "+" : ""}${priceOffset.toFixed(2)})`}
                  className="rounded bg-slate-800 px-1 py-0.5 text-[10px] text-amber-300 hover:text-amber-200"
                >
                  ×
                </button>
              )}
            </div>

            {/* Status Badge */}
            <div
              className={`flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold ${
                circuitBreaker.isLocked
                  ? "animate-pulse bg-red-600 text-white"
                  : "border border-emerald-500/30 bg-emerald-500/15 text-emerald-400"
              }`}
            >
              {circuitBreaker.isLocked ? (
                <>
                  <AlertOctagon className="h-3.5 w-3.5" />
                  LOCKED - STOP TRADING
                </>
              ) : (
                <>
                  <ShieldCheck className="h-3.5 w-3.5" />
                  SAFE TO TRADE
                </>
              )}
            </div>
          </div>
        </header>

        {/* Stats Strip (4 horizontal cards + Quick Trade Logger) */}
        <section className="grid grid-cols-2 gap-3 lg:grid-cols-5">
          <div className="rounded-xl border border-slate-800 bg-[#111827] px-4 py-3">
            <div className="flex items-center justify-between">
              <p className="text-[11px] uppercase tracking-wider text-slate-400">
                Balance ({riskState.accountType})
              </p>
              <button
                onClick={openSettingsModal}
                className="text-[10px] font-semibold text-sky-400 hover:underline"
              >
                Edit
              </button>
            </div>
            <p className="mt-0.5 text-lg font-bold text-white">
              {formatMoney(riskState.balance, riskState.currency)}
            </p>
          </div>

          <div className="rounded-xl border border-slate-800 bg-[#111827] px-4 py-3">
            <p className="text-[11px] uppercase tracking-wider text-slate-400">Daily PnL</p>
            <p
              className={`mt-0.5 text-lg font-bold ${
                riskState.dailyPnl >= 0 ? "text-emerald-400" : "text-red-400"
              }`}
            >
              {riskState.dailyPnl >= 0 ? "+" : "-"}
              {formatMoney(Math.abs(riskState.dailyPnl), riskState.currency)}
            </p>
          </div>

          <div className="rounded-xl border border-slate-800 bg-[#111827] px-4 py-3">
            <p className="text-[11px] uppercase tracking-wider text-slate-400">Trades Today</p>
            <p className="mt-0.5 text-lg font-bold text-white">
              {riskState.tradesToday}{" "}
              <span className="text-xs font-normal text-slate-400">
                / {riskState.maxTradesPerDay}
              </span>
            </p>
          </div>

          <div className="flex items-center justify-between rounded-xl border border-slate-800 bg-[#111827] px-4 py-3">
            <div>
              <p className="text-[11px] uppercase tracking-wider text-slate-400">Consecutive SL</p>
              <p
                className={`mt-0.5 text-lg font-bold ${
                  riskState.consecutiveLosses >= riskState.maxConsecutiveLosses
                    ? "text-red-400"
                    : "text-amber-400"
                }`}
              >
                {riskState.consecutiveLosses} / {riskState.maxConsecutiveLosses}
              </p>
            </div>
            <button
              onClick={resetDaily}
              className="flex items-center gap-1 rounded bg-slate-800 px-2.5 py-1 text-[10px] font-semibold text-slate-300 hover:bg-slate-700"
            >
              <RotateCcw className="h-3 w-3" />
              Reset
            </button>
          </div>

          {/* Quick Trade Logger */}
          <div className="col-span-2 rounded-xl border border-slate-800 bg-[#111827] px-3.5 py-2.5 lg:col-span-1">
            <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-300">
              Log Trade ({riskState.currency})
            </p>
            <div className="flex flex-col gap-1.5">
              <input
                type="number"
                min="0"
                step="any"
                placeholder={`Nominal (${riskState.currency})`}
                value={tradeAmount}
                onChange={(e) => setTradeAmount(e.target.value)}
                className="w-full rounded-md border border-slate-700 bg-[#090d16] px-2.5 py-1 text-xs text-white focus:border-sky-500 focus:outline-none"
              />
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  onClick={() => recordTrade("WIN")}
                  disabled={!tradeAmount || parseFloat(tradeAmount) <= 0}
                  className="rounded-md bg-emerald-500/20 py-1 text-[11px] font-bold text-emerald-400 hover:bg-emerald-500/30 disabled:opacity-40"
                >
                  Record Win
                </button>
                <button
                  onClick={() => recordTrade("LOSS")}
                  disabled={!tradeAmount || parseFloat(tradeAmount) <= 0}
                  className="rounded-md bg-red-500/20 py-1 text-[11px] font-bold text-red-400 hover:bg-red-500/30 disabled:opacity-40"
                >
                  Record Loss
                </button>
              </div>
            </div>
          </div>
        </section>

        {/* Main Split Grid: 8 cols Left (Chart + Trade History) / 4 cols Right (SMC, Lot Calc, Auditor) */}
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
          {/* Left 8 cols */}
          <div className="space-y-3 lg:col-span-8">
            <div className="space-y-2">
              <div className="flex items-center justify-between px-1 text-xs text-slate-400">
                <span>
                  {symbol} • {timeframe} • Source: {dataSource || "loading..."}
                </span>
                {analysis && (
                  <span>
                    ATR(14): {analysis.atr14.toFixed(2)} | EMA20: {analysis.ema20.toFixed(2)}
                  </span>
                )}
              </div>
              <TradingChart candles={candles} analysis={analysis} />
            </div>

            {/* Active Trade Setup & Execution Plan */}
            {analysis && (
              <div className="rounded-xl border border-slate-800 bg-[#111827] p-3.5">
                <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                  <h2 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-300">
                    <Target className="h-3.5 w-3.5 text-emerald-400" />
                    Active Trade Setup &amp; Execution Plan
                  </h2>
                  <button
                    onClick={() => {
                      const orderType =
                        analysis.bias === "BUY"
                          ? "BUY LIMIT"
                          : analysis.bias === "SELL"
                          ? "SELL LIMIT"
                          : "WAIT";
                      const slDist = Math.abs(
                        analysis.entryZone.mid - analysis.stopLoss
                      );
                      const pips = symbol.includes("JPY")
                        ? (slDist * 100).toFixed(1)
                        : symbol.includes("XAU")
                        ? (slDist * 10).toFixed(1)
                        : (slDist * 10000).toFixed(1);
                      const text = [
                        `${symbol} (${timeframe}) | ${orderType}`,
                        `Entry: ${analysis.entryZone.mid.toFixed(2)}`,
                        `SL: ${analysis.stopLoss.toFixed(2)} (${pips} pips)`,
                        `TP1 (1:1.5 BE): ${analysis.tp1.toFixed(2)}`,
                        `TP2 (1:3.0): ${analysis.tp2.toFixed(2)}`,
                        `TP3 (1:4.5): ${analysis.tp3.toFixed(2)}`,
                        `Lot: ${positionCalc.lotSize.toFixed(2)}`,
                      ].join("\n");
                      navigator.clipboard?.writeText(text);
                      setCopiedSetup(true);
                      setTimeout(() => setCopiedSetup(false), 2000);
                    }}
                    className="flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/80 px-2.5 py-1 text-[11px] font-semibold text-slate-200 transition hover:border-emerald-500/50 hover:text-emerald-300"
                  >
                    {copiedSetup ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-emerald-400" />
                        Copied
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" />
                        Copy Setup
                      </>
                    )}
                  </button>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-800 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                        <th className="py-2 pr-3">Order Type</th>
                        <th className="py-2 pr-3">Entry Price</th>
                        <th className="py-2 pr-3">Stop Loss (SL)</th>
                        <th className="py-2 pr-3">TP1 (Move SL to BE)</th>
                        <th className="py-2 pr-3">TP2 (Main Target)</th>
                        <th className="py-2 pr-3">TP3 (Runner)</th>
                        <th className="py-2">Recommended Lot</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/60 font-mono">
                      <tr>
                        <td className="py-2.5 pr-3">
                          <span
                            className={`inline-flex rounded px-2 py-0.5 text-[11px] font-bold ${
                              analysis.bias === "BUY"
                                ? "bg-emerald-500/20 text-emerald-400 border border-emerald-500/40"
                                : analysis.bias === "SELL"
                                ? "bg-rose-500/20 text-rose-400 border border-rose-500/40"
                                : "bg-amber-500/20 text-amber-300 border border-amber-500/40"
                            }`}
                          >
                            {analysis.bias === "BUY"
                              ? "BUY LIMIT"
                              : analysis.bias === "SELL"
                              ? "SELL LIMIT"
                              : "WAIT"}
                          </span>
                        </td>
                        <td className="py-2.5 pr-3 font-semibold text-slate-100">
                          {analysis.entryZone.mid.toFixed(2)}
                        </td>
                        <td className="py-2.5 pr-3 text-rose-400">
                          {analysis.stopLoss.toFixed(2)}{" "}
                          <span className="text-[10px] text-slate-400">
                            (
                            {(() => {
                              const d = Math.abs(
                                analysis.entryZone.mid - analysis.stopLoss
                              );
                              return symbol.includes("JPY")
                                ? (d * 100).toFixed(1)
                                : symbol.includes("XAU")
                                ? (d * 10).toFixed(1)
                                : (d * 10000).toFixed(1);
                            })()}{" "}
                            pips)
                          </span>
                        </td>
                        <td className="py-2.5 pr-3 text-emerald-400">
                          {analysis.tp1.toFixed(2)}
                        </td>
                        <td className="py-2.5 pr-3 text-emerald-400">
                          {analysis.tp2.toFixed(2)}
                        </td>
                        <td className="py-2.5 pr-3 text-emerald-300">
                          {analysis.tp3.toFixed(2)}
                        </td>
                        <td className="py-2.5 font-bold text-sky-300">
                          {positionCalc.lotSize.toFixed(2)} lot
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* Today's Trade History */}
            <div className="rounded-xl border border-slate-800 bg-[#111827] p-3.5">
              <div className="mb-2.5 flex items-center justify-between">
                <h2 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-300">
                  <History className="h-3.5 w-3.5 text-sky-400" />
                  Today&apos;s Trade History
                </h2>
                <span className="text-[11px] text-slate-400">
                  {riskState.tradeHistory.length} trade(s) logged
                </span>
              </div>

              {riskState.tradeHistory.length === 0 ? (
                <p className="rounded-lg bg-[#090d16] py-4 text-center text-xs text-slate-500">
                  Belum ada trade tercatat hari ini. Gunakan &quot;Log Trade&quot; di atas.
                </p>
              ) : (
                <div className="max-h-48 overflow-y-auto rounded-lg border border-slate-800 bg-[#090d16]">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-800 text-[11px] uppercase text-slate-400">
                      <tr>
                        <th className="px-3 py-2">Waktu</th>
                        <th className="px-3 py-2">Pair</th>
                        <th className="px-3 py-2">Hasil</th>
                        <th className="px-3 py-2 text-right">PnL</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/60">
                      {riskState.tradeHistory.map((t) => (
                        <tr key={t.id} className="hover:bg-slate-800/30">
                          <td className="px-3 py-2 text-slate-400">{t.time}</td>
                          <td className="px-3 py-2 font-semibold text-white">{t.pair}</td>
                          <td className="px-3 py-2">
                            <span
                              className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                                t.result === "WIN"
                                  ? "bg-emerald-500/20 text-emerald-400"
                                  : "bg-red-500/20 text-red-400"
                              }`}
                            >
                              {t.result}
                            </span>
                          </td>
                          <td
                            className={`px-3 py-2 text-right font-bold ${
                              t.pnl >= 0 ? "text-emerald-400" : "text-red-400"
                            }`}
                          >
                            {t.pnl >= 0 ? "+" : "-"}
                            {formatMoney(Math.abs(t.pnl), riskState.currency)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>

          {/* Right 4 cols */}
          <div className="space-y-3 lg:col-span-4">
            {/* SMC Signal & Confluence Panel */}
            <div className="rounded-xl border border-slate-800 bg-[#111827] p-3.5">
              <div className="mb-2.5 flex items-center justify-between">
                <h2 className="text-xs font-bold uppercase tracking-wider text-slate-300">
                  SMC Signal &amp; Confluence
                </h2>
                {analysis && (
                  <span
                    className={`flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-bold ${
                      analysis.bias === "BUY"
                        ? "bg-emerald-500/20 text-emerald-400"
                        : analysis.bias === "SELL"
                        ? "bg-red-500/20 text-red-400"
                        : "bg-amber-500/20 text-amber-400"
                    }`}
                  >
                    {analysis.bias === "BUY" && <TrendingUp className="h-3 w-3" />}
                    {analysis.bias === "SELL" && <TrendingDown className="h-3 w-3" />}
                    {analysis.bias === "WAIT" ? "WAIT / NO SETUP" : analysis.bias} ({analysis.confidence}%)
                  </span>
                )}
              </div>

              {analysis && smcMetrics ? (
                <div className="space-y-2">
                  <div className="grid grid-cols-2 gap-2 rounded-lg bg-[#090d16] p-2.5 text-xs">
                    <div>
                      <span className="text-[11px] text-slate-400">Structure</span>
                      <p className="font-semibold text-white">
                        {analysis.trend} ({analysis.structureEvent})
                      </p>
                    </div>
                    <div>
                      <span className="text-[11px] text-slate-400">Entry</span>
                      <p className="font-semibold text-sky-400">
                        {analysis.entryZone.mid.toFixed(2)}
                      </p>
                    </div>
                    <div>
                      <span className="text-[11px] text-slate-400">
                        Stop Loss ({smcMetrics.slPips} pips)
                      </span>
                      <p className="font-semibold text-red-400">
                        {analysis.stopLoss.toFixed(2)}
                      </p>
                    </div>
                    <div>
                      <span className="text-[11px] text-slate-400">
                        TP1 (BE) / TP2 / TP3
                      </span>
                      <p className="font-semibold text-emerald-400">
                        {analysis.tp1.toFixed(2)} / {analysis.tp2.toFixed(2)} /{" "}
                        {analysis.tp3.toFixed(2)}
                      </p>
                    </div>
                  </div>

                  {/* Confluence Checklist */}
                  <div className="space-y-1 rounded-lg border border-slate-800/80 bg-[#090d16] p-2.5 text-[11px]">
                    {[
                      { label: "HTF Trend Aligned", ok: analysis.checklist.htfTrendAligned },
                      { label: "Liquidity Swept", ok: analysis.checklist.liquiditySwept },
                      { label: "FVG + OB Confluence", ok: analysis.checklist.fvgObConfluence },
                      { label: `ADX Trend Strength > 20 (${analysis.adx14.toFixed(1)})`, ok: analysis.checklist.adxTrendStrength },
                      { label: `Active Killzone (${analysis.session})`, ok: analysis.checklist.activeKillzone },
                    ].map((item) => (
                      <div key={item.label} className="flex items-center justify-between">
                        <span className="text-slate-300">{item.label}</span>
                        <span className={`font-bold ${item.ok ? "text-emerald-400" : "text-red-400"}`}>
                          {item.ok ? "✓" : "✗"}
                        </span>
                      </div>
                    ))}
                    <div className="mt-1 flex items-center justify-between border-t border-slate-800 pt-1">
                      <span className="text-slate-400">Risk : Reward</span>
                      <span className="font-semibold text-emerald-400">
                        1:{smcMetrics.rr1} (BE) • 1:{smcMetrics.rr2} • 1:4.50
                      </span>
                    </div>
                  </div>
                </div>
              ) : (
                <p className="text-xs text-slate-400">Loading analysis...</p>
              )}
            </div>

            {/* Lot Size Calculator */}
            <div
              className={`rounded-xl border border-slate-800 bg-[#111827] p-3.5 ${
                circuitBreaker.isLocked ? "opacity-50" : ""
              }`}
            >
              <div className="mb-2 flex items-center justify-between">
                <h2 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-300">
                  <Calculator className="h-3.5 w-3.5 text-emerald-400" />
                  Lot Size Calculator
                </h2>
                <span className="text-xs font-bold text-white">{riskPct}% Risk</span>
              </div>
              <input
                type="range"
                min="0.25"
                max="3.0"
                step="0.25"
                value={riskPct}
                disabled={circuitBreaker.isLocked}
                onChange={(e) => setRiskPct(parseFloat(e.target.value))}
                className="mb-2.5 w-full accent-sky-500 disabled:cursor-not-allowed"
              />
              <div className="flex items-center justify-between rounded-lg bg-[#090d16] px-3 py-2 text-xs">
                <span className="text-slate-400">
                  Risk:{" "}
                  <strong className="text-amber-400">
                    {formatMoney(positionCalc.riskInCurrency, riskState.currency)}
                  </strong>
                </span>
                <span className="text-sm font-bold text-emerald-400">
                  {circuitBreaker.isLocked
                    ? "LOCKED"
                    : `${positionCalc.lotSize} ${
                        riskState.accountType === "Cent" ? "Cent Lots" : "Lots"
                      }`}
                </span>
              </div>
              {riskState.balance <= 0 && !circuitBreaker.isLocked && (
                <p className="mt-1.5 text-[10px] text-amber-400">
                  Saldo masih 0. Klik &quot;Edit&quot; pada Balance untuk menghitung lot realistis.
                </p>
              )}
            </div>

            {/* AI Trade Auditor */}
            <div className="rounded-xl border border-slate-800 bg-[#111827] p-3.5">
              <div className="mb-2 flex items-center justify-between">
                <h2 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-300">
                  <Bot className="h-3.5 w-3.5 text-sky-400" />
                  AI Trade Auditor
                </h2>
                {auditorVerdict && (
                  <span
                    className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${
                      auditorVerdict === "GO"
                        ? "bg-emerald-500/20 text-emerald-400"
                        : "bg-red-500/20 text-red-400"
                    }`}
                  >
                    {auditorVerdict}
                  </span>
                )}
              </div>
              <div className="flex gap-1.5">
                <input
                  type="text"
                  value={question}
                  onChange={(e) => setQuestion(e.target.value)}
                  className="flex-1 rounded-lg border border-slate-700 bg-[#090d16] px-2.5 py-1.5 text-xs text-white focus:border-sky-500 focus:outline-none"
                />
                <button
                  onClick={runAuditor}
                  disabled={auditorLoading}
                  className="rounded-lg bg-sky-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-sky-400 disabled:opacity-50"
                >
                  {auditorLoading ? "..." : "Audit"}
                </button>
              </div>
              {auditorReply && (
                <pre className="mt-2 max-h-40 overflow-y-auto whitespace-pre-wrap rounded-lg border border-slate-800 bg-[#090d16] p-2.5 font-sans text-[11px] leading-relaxed text-slate-300">
                  {auditorReply}
                </pre>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Account Settings Modal */}
      {settingsOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-md rounded-xl border border-slate-700 bg-[#111827] p-5 shadow-2xl">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-sm font-bold text-white">Pengaturan Akun Trading</h3>
              <button
                onClick={() => setSettingsOpen(false)}
                className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label className="mb-1 block text-slate-300">Saldo Awal</label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={draftBalance}
                  onChange={(e) => setDraftBalance(e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-[#090d16] px-3 py-2 text-white focus:border-sky-500 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-slate-300">Mata Uang</label>
                  <select
                    value={draftCurrency}
                    onChange={(e) => setDraftCurrency(e.target.value as Currency)}
                    className="w-full rounded-lg border border-slate-700 bg-[#090d16] px-3 py-2 text-white focus:border-sky-500 focus:outline-none"
                  >
                    <option value="USD">USD ($)</option>
                    <option value="IDR">IDR (Rp)</option>
                  </select>
                </div>

                <div>
                  <label className="mb-1 block text-slate-300">Tipe Akun Exness</label>
                  <select
                    value={draftAccountType}
                    onChange={(e) => setDraftAccountType(e.target.value as AccountType)}
                    className="w-full rounded-lg border border-slate-700 bg-[#090d16] px-3 py-2 text-white focus:border-sky-500 focus:outline-none"
                  >
                    <option value="Standard">Standard</option>
                    <option value="Cent">Cent</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="mb-1 block text-slate-300">
                  Batas Rugi Harian ({draftCurrency}) — 0 = Nonaktif
                </label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={draftMaxDailyLoss}
                  onChange={(e) => setDraftMaxDailyLoss(e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-[#090d16] px-3 py-2 text-white focus:border-sky-500 focus:outline-none"
                />
              </div>
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button
                onClick={() => setSettingsOpen(false)}
                className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs font-semibold text-slate-300 hover:bg-slate-800"
              >
                Batal
              </button>
              <button
                onClick={saveAccountSettings}
                className="rounded-lg bg-sky-500 px-4 py-1.5 text-xs font-bold text-slate-950 hover:bg-sky-400"
              >
                Simpan
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
