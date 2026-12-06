"use client";

import Link from "next/link";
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
import { calculateLotSize, Candle, SmcAnalysis } from "@/lib/analyzer";

const SYMBOLS = ["XAUUSD", "BTCUSD", "EURUSD", "GBPUSD", "USDJPY"];
const TIMEFRAMES = ["M5", "M15", "H1", "H4"];
const STORAGE_KEY = "tradecopilot_risk_state_v2";
const DEFAULT_USD_TO_IDR = 18342;

type Currency = "USD" | "IDR";
type AccountType = "Standard" | "Cent";
type SetupStatus = "SCANNING" | "RUNNING" | "TP1_HIT" | "PARTIAL_BE";

interface LockedSetup {
  pair: string;
  timeframe: string;
  bias: "BUY" | "SELL" | "WAIT";
  entry: number;
  stopLoss: number;
  tp1: number;
  tp2: number;
  tp3: number;
  lotSize: number;
  lockedAt: string;
  entryTouched: boolean;
}

interface TradeRecord {
  id: string;
  time: string;
  pair: string;
  result: "WIN" | "LOSS" | "TP_FULL" | "PARTIAL" | "ADJ";
  pnl: number;
  note?: string;
}

interface LocalRiskState {
  balance: number;
  currency: Currency;
  accountType: AccountType;
  usdToIdr: number;
  dailyPnl: number;
  tradesToday: number;
  lossesToday: number;
  consecutiveLosses: number;
  maxTradesPerDay: number;
  maxConsecutiveLosses: number;
  maxDailyLoss: number;
  defaultRiskPct: number;
  lastResetDate: string;
  setupStatus: SetupStatus;
  lockedSetup: LockedSetup | null;
  tradeHistory: TradeRecord[];
}

function getWibDateStr(): string {
  return new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Jakarta" });
}

const DEFAULT_RISK_STATE: LocalRiskState = {
  balance: 0,
  currency: "USD",
  accountType: "Standard",
  usdToIdr: DEFAULT_USD_TO_IDR,
  dailyPnl: 0,
  tradesToday: 0,
  lossesToday: 0,
  consecutiveLosses: 0,
  maxTradesPerDay: 5,
  maxConsecutiveLosses: 2,
  maxDailyLoss: 0,
  defaultRiskPct: 1.0,
  lastResetDate: "",
  setupStatus: "SCANNING",
  lockedSetup: null,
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
  const [candles, setCandles] = useState<Candle[]>([]);
  const [analysis, setAnalysis] = useState<SmcAnalysis | null>(null);
  const [dataSource, setDataSource] = useState<string>("");
  const [loadingMarket, setLoadingMarket] = useState(false);

  const [riskState, setRiskState] = useState<LocalRiskState>(DEFAULT_RISK_STATE);
  const [riskPct, setRiskPct] = useState(1.0);

  // Account Settings Modal
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [draftBalance, setDraftBalance] = useState("0");
  const [draftCurrency, setDraftCurrency] = useState<Currency>("USD");
  const [draftAccountType, setDraftAccountType] = useState<AccountType>("Standard");
  const [draftMaxDailyLoss, setDraftMaxDailyLoss] = useState("0");
  const [draftUsdToIdr, setDraftUsdToIdr] = useState(String(DEFAULT_USD_TO_IDR));

  // Balance Adjustment / Cashback Modal
  const [adjOpen, setAdjOpen] = useState(false);
  const [adjAmount, setAdjAmount] = useState("");
  const [adjType, setAdjType] = useState<"Cashback" | "Deposit" | "Withdraw">("Cashback");

  // Quick Trade Logger & Win Confirmation Popup
  const [tradeAmount, setTradeAmount] = useState("");
  const [winModalOpen, setWinModalOpen] = useState(false);

  // AI Trade Auditor
  const [question, setQuestion] = useState("Should I take this setup?");
  const [auditorReply, setAuditorReply] = useState<string>("");
  const [auditorVerdict, setAuditorVerdict] = useState<"GO" | "NO-GO" | null>(null);
  const [auditorLoading, setAuditorLoading] = useState(false);
  const [copiedSetup, setCopiedSetup] = useState(false);
  const [autoNotice, setAutoNotice] = useState<string | null>(null);
  const [bottomTab, setBottomTab] = useState<"PLAN" | "HISTORY" | "AUDITOR">("PLAN");

  // Load risk state from localStorage on mount + auto-reset if WIB date changed
  useEffect(() => {
    const timer = setTimeout(() => {
      try {
        const todayWib = getWibDateStr();
        const saved = localStorage.getItem(STORAGE_KEY);
        if (saved) {
          const parsed = JSON.parse(saved);
          const merged: LocalRiskState = {
            ...DEFAULT_RISK_STATE,
            ...parsed,
            tradeHistory: Array.isArray(parsed.tradeHistory) ? parsed.tradeHistory : [],
          };
          if (merged.lastResetDate !== todayWib) {
            const resetState: LocalRiskState = {
              ...merged,
              dailyPnl: 0,
              tradesToday: 0,
              lossesToday: 0,
              consecutiveLosses: 0,
              tradeHistory: [],
              lastResetDate: todayWib,
            };
            setRiskState(resetState);
            localStorage.setItem(STORAGE_KEY, JSON.stringify(resetState));
          } else {
            setRiskState(merged);
          }
        } else {
          const initState = { ...DEFAULT_RISK_STATE, lastResetDate: todayWib };
          setRiskState(initState);
          localStorage.setItem(STORAGE_KEY, JSON.stringify(initState));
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
    setDraftUsdToIdr(String(riskState.usdToIdr || DEFAULT_USD_TO_IDR));
    setSettingsOpen(true);
  };

  const saveAccountSettings = () => {
    const parsedBalance = Math.max(0, parseFloat(draftBalance) || 0);
    const parsedMaxLoss = Math.max(0, parseFloat(draftMaxDailyLoss) || 0);
    const parsedRate = Math.max(1000, parseFloat(draftUsdToIdr) || DEFAULT_USD_TO_IDR);
    updateRiskState((prev) => ({
      ...prev,
      balance: parsedBalance,
      currency: draftCurrency,
      accountType: draftAccountType,
      maxDailyLoss: parsedMaxLoss,
      usdToIdr: parsedRate,
    }));
    setSettingsOpen(false);
  };

  const fetchMarket = useCallback(async () => {
    setLoadingMarket(true);
    try {
      const res = await fetch(`/api/market?symbol=${symbol}&timeframe=${timeframe}`);
      const data = await res.json();
      if (data.ok) {
        setCandles(data.candles);
        setAnalysis(data.analysis);
        setDataSource(data.source);
      }
    } finally {
      setLoadingMarket(false);
    }
  }, [symbol, timeframe]);

  useEffect(() => {
    const t = setTimeout(() => void fetchMarket(), 0);
    const interval = setInterval(() => {
      void fetchMarket();
      const todayWib = getWibDateStr();
      updateRiskState((prev) => {
        if (!prev.lastResetDate || prev.lastResetDate === todayWib) return prev;
        return {
          ...prev,
          dailyPnl: 0,
          tradesToday: 0,
          lossesToday: 0,
          consecutiveLosses: 0,
          tradeHistory: [],
          lastResetDate: todayWib,
        };
      });
    }, 30000);
    return () => {
      clearTimeout(t);
      clearInterval(interval);
    };
  }, [fetchMarket, updateRiskState]);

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
    if (riskState.lossesToday >= 2 || riskState.consecutiveLosses >= riskState.maxConsecutiveLosses) {
      return {
        isLocked: true,
        reason: `Max daily SL limit breached (${Math.max(riskState.lossesToday, riskState.consecutiveLosses)}/2 SL)`,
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
    const rate = riskState.usdToIdr || DEFAULT_USD_TO_IDR;
    const balanceUsd =
      riskState.currency === "IDR"
        ? riskState.balance / rate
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
  }, [riskState.balance, riskState.currency, riskState.accountType, riskState.usdToIdr, riskPct, slDistance, symbol]);

  const activeSetup = useMemo(() => {
    if (riskState.setupStatus !== "SCANNING" && riskState.lockedSetup) {
      return riskState.lockedSetup;
    }
    if (!analysis) return null;
    return {
      pair: symbol,
      timeframe,
      bias: analysis.bias,
      entry: analysis.entryZone.mid,
      stopLoss: analysis.stopLoss,
      tp1: analysis.tp1,
      tp2: analysis.tp2,
      tp3: analysis.tp3,
      lotSize: positionCalc.lotSize,
      lockedAt: "",
      entryTouched: false,
    };
  }, [riskState.setupStatus, riskState.lockedSetup, analysis, symbol, timeframe, positionCalc.lotSize]);

  // Autonomous Setup Engine: Auto-Lock & Auto-Lifecycle
  useEffect(() => {
    if (circuitBreaker.isLocked) return;

    // 1. Auto-Lock when SCANNING and valid BUY/SELL signal appears
    if (
      riskState.setupStatus === "SCANNING" &&
      analysis &&
      (analysis.bias === "BUY" || analysis.bias === "SELL")
    ) {
      const nowStr = new Date().toLocaleTimeString("id-ID", {
        hour: "2-digit",
        minute: "2-digit",
      });
      const snapshot: LockedSetup = {
        pair: symbol,
        timeframe,
        bias: analysis.bias,
        entry: analysis.entryZone.mid,
        stopLoss: analysis.stopLoss,
        tp1: analysis.tp1,
        tp2: analysis.tp2,
        tp3: analysis.tp3,
        lotSize: positionCalc.lotSize,
        lockedAt: nowStr,
        entryTouched: false,
      };
      updateRiskState((prev) => ({
        ...prev,
        setupStatus: "RUNNING",
        lockedSetup: snapshot,
      }));
      return;
    }

    // 2. Monitor live price against lockedSetup
    const locked = riskState.lockedSetup;
    if (
      riskState.setupStatus === "SCANNING" ||
      !locked ||
      locked.pair !== symbol ||
      candles.length === 0
    ) {
      return;
    }

    const last = candles[candles.length - 1];
    const isBuy = locked.bias === "BUY";
    const touchedNow = isBuy ? last.low <= locked.entry : last.high >= locked.entry;
    const entryTouched = locked.entryTouched || touchedNow;

    const hitTp3 = isBuy ? last.high >= locked.tp3 : last.low <= locked.tp3;
    const hitTp2 = isBuy ? last.high >= locked.tp2 : last.low <= locked.tp2;
    const hitTp1 = isBuy ? last.high >= locked.tp1 : last.low <= locked.tp1;
    const hitSl = isBuy ? last.low <= locked.stopLoss : last.high >= locked.stopLoss;

    if (!entryTouched && (hitTp2 || hitSl)) {
      setAutoNotice("SETUP EXPIRED / MISSED — Harga lari sebelum pullback. Kembali ke SCANNING.");
      updateRiskState((prev) => ({
        ...prev,
        setupStatus: "SCANNING",
        lockedSetup: null,
      }));
      return;
    }

    if (entryTouched && hitSl) {
      setAutoNotice("SL HIT — Setup dibuka kembali ke SCANNING.");
      updateRiskState((prev) => ({
        ...prev,
        setupStatus: "SCANNING",
        lockedSetup: null,
      }));
      return;
    }

    if (hitTp3) {
      setAutoNotice("ALL TP HIT (TP3) — Silakan catat profit di Quick Trade Logger.");
      updateRiskState((prev) => ({
        ...prev,
        setupStatus: "SCANNING",
        lockedSetup: null,
      }));
      return;
    }

    if (riskState.setupStatus === "RUNNING" && hitTp1) {
      updateRiskState((prev) => ({
        ...prev,
        setupStatus: "TP1_HIT",
        lockedSetup: prev.lockedSetup
          ? { ...prev.lockedSetup, entryTouched }
          : null,
      }));
      return;
    }

    if (touchedNow && !locked.entryTouched) {
      updateRiskState((prev) => ({
        ...prev,
        lockedSetup: prev.lockedSetup
          ? { ...prev.lockedSetup, entryTouched: true }
          : null,
      }));
    }
  }, [
    analysis,
    candles,
    symbol,
    timeframe,
    positionCalc.lotSize,
    circuitBreaker.isLocked,
    riskState.setupStatus,
    riskState.lockedSetup,
    updateRiskState,
  ]);

  const handleUnlockSetup = () => {
    setAutoNotice(null);
    updateRiskState((prev) => ({
      ...prev,
      setupStatus: "SCANNING",
      lockedSetup: null,
    }));
  };

  const handleCloseBreakeven = () => {
    updateRiskState((prev) => ({
      ...prev,
      setupStatus: "SCANNING",
      lockedSetup: null,
    }));
  };

  const recordLossInstant = () => {
    const rawVal = Math.abs(parseFloat(tradeAmount) || 0);
    if (rawVal <= 0) return;

    const signedPnl = -rawVal;
    const timeStr = new Date().toLocaleTimeString("id-ID", {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });

    updateRiskState((prev) => {
      const nextBalance = Math.max(0, Math.round((prev.balance + signedPnl) * 100) / 100);
      const nextDailyPnl = Math.round((prev.dailyPnl + signedPnl) * 100) / 100;
      const newRecord: TradeRecord = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        time: timeStr,
        pair: prev.lockedSetup?.pair || symbol,
        result: "LOSS",
        pnl: signedPnl,
      };
      return {
        ...prev,
        balance: nextBalance,
        dailyPnl: nextDailyPnl,
        tradesToday: prev.tradesToday + 1,
        lossesToday: prev.lossesToday + 1,
        consecutiveLosses: prev.consecutiveLosses + 1,
        setupStatus: "SCANNING",
        lockedSetup: null,
        tradeHistory: [newRecord, ...prev.tradeHistory],
      };
    });
    setTradeAmount("");
  };

  const recordWinChoice = (mode: "TP_FULL" | "PARTIAL") => {
    const rawVal = Math.abs(parseFloat(tradeAmount) || 0);
    if (rawVal <= 0) return;

    const timeStr = new Date().toLocaleTimeString("id-ID", {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });

    updateRiskState((prev) => {
      const nextBalance = Math.max(0, Math.round((prev.balance + rawVal) * 100) / 100);
      const nextDailyPnl = Math.round((prev.dailyPnl + rawVal) * 100) / 100;
      const newRecord: TradeRecord = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        time: timeStr,
        pair: prev.lockedSetup?.pair || symbol,
        result: mode,
        pnl: rawVal,
      };

      if (mode === "TP_FULL") {
        return {
          ...prev,
          balance: nextBalance,
          dailyPnl: nextDailyPnl,
          tradesToday: prev.tradesToday + 1,
          consecutiveLosses: 0,
          setupStatus: "SCANNING",
          lockedSetup: null,
          tradeHistory: [newRecord, ...prev.tradeHistory],
        };
      }

      return {
        ...prev,
        balance: nextBalance,
        dailyPnl: nextDailyPnl,
        setupStatus: "PARTIAL_BE",
        tradeHistory: [newRecord, ...prev.tradeHistory],
      };
    });

    setTradeAmount("");
    setWinModalOpen(false);
  };

  const handleBalanceAdjustment = () => {
    const rawVal = parseFloat(adjAmount);
    if (Number.isNaN(rawVal) || rawVal === 0) return;
    const signedAmt = adjType === "Withdraw" ? -Math.abs(rawVal) : rawVal;
    const timeStr = new Date().toLocaleTimeString("id-ID", {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });

    updateRiskState((prev) => {
      const nextBalance = Math.max(0, Math.round((prev.balance + signedAmt) * 100) / 100);
      const newRecord: TradeRecord = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        time: timeStr,
        pair: adjType.toUpperCase(),
        result: "ADJ",
        pnl: signedAmt,
        note: adjType,
      };
      return {
        ...prev,
        balance: nextBalance,
        tradeHistory: [newRecord, ...prev.tradeHistory],
      };
    });

    setAdjAmount("");
    setAdjOpen(false);
  };

  const resetDaily = () => {
    updateRiskState((prev) => ({
      ...prev,
      dailyPnl: 0,
      tradesToday: 0,
      lossesToday: 0,
      consecutiveLosses: 0,
      lastResetDate: getWibDateStr(),
      setupStatus: "SCANNING",
      lockedSetup: null,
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
    <div className="relative min-h-screen overflow-x-hidden bg-[#05070A] text-zinc-100 lg:flex lg:h-screen lg:flex-col lg:overflow-hidden">
      {/* Ambient Glow Orbs */}
      <div className="pointer-events-none fixed inset-0 z-0">
        <div className="absolute -left-40 -top-40 h-[500px] w-[500px] rounded-full bg-cyan-500/15 blur-[130px]" />
        <div className="absolute -bottom-40 -right-40 h-[500px] w-[500px] rounded-full bg-emerald-500/10 blur-[130px]" />
      </div>
      <div className="relative z-10 mx-auto flex w-full max-w-[1600px] flex-1 flex-col gap-2 p-2 lg:min-h-0">
        {/* Top Control Strip */}
        <header className="sticky top-0 z-30 flex min-h-[48px] flex-wrap items-center justify-between gap-2 rounded-lg border-b border-cyan-500/20 bg-[#0A0E17]/80 px-3 py-2 shadow-[0_4px_30px_rgba(0,0,0,0.6)] backdrop-blur-xl">
          <div className="flex flex-wrap items-center gap-3">
            <Activity className="h-4 w-4 text-cyan-400" />
            <span className="text-xs font-extrabold tracking-widest text-white">
              ZEN MARKET DESK
            </span>
            <div className="flex items-center rounded-lg border border-white/10 bg-[#0B0F17] p-0.5 text-[11px] font-semibold">
              <span className="rounded-md bg-gradient-to-r from-cyan-500 to-blue-600 px-2.5 py-1 font-semibold text-white shadow-[0_0_20px_rgba(6,182,212,0.45)]">
                XAUUSD / FOREX
              </span>
              <Link
                href="/saham"
                className="rounded-md px-2.5 py-1 text-zinc-400 transition hover:text-white"
              >
                IDX SAHAM
              </Link>
            </div>
            <span
              className={`flex items-center gap-1 font-mono text-[11px] font-semibold ${
                analysis?.session === "MARKET CLOSED (WEEKEND)"
                  ? "text-amber-400"
                  : "text-emerald-400"
              }`}
            >
              <span>●</span>
              {analysis?.session === "MARKET CLOSED (WEEKEND)"
                ? "MARKET CLOSED"
                : analysis?.session || "LIVE FEED"}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <div className="flex items-center border border-[#2A2F3A] bg-[#1C2128]">
              {SYMBOLS.map((s) => (
                <button
                  key={s}
                  onClick={() => setSymbol(s)}
                  className={`px-2 py-1 font-mono text-[11px] font-bold transition ${
                    symbol === s
                      ? "bg-sky-500 text-slate-950"
                      : "text-zinc-400 hover:text-white"
                  }`}
                >
                  {s}
                </button>
              ))}
            </div>

            <div className="flex items-center border border-[#2A2F3A] bg-[#1C2128]">
              {TIMEFRAMES.map((tf) => (
                <button
                  key={tf}
                  onClick={() => setTimeframe(tf)}
                  className={`px-2 py-1 font-mono text-[11px] font-bold transition ${
                    timeframe === tf
                      ? "bg-emerald-500 text-slate-950"
                      : "text-zinc-400 hover:text-white"
                  }`}
                >
                  {tf}
                </button>
              ))}
            </div>

            <button
              onClick={fetchMarket}
              disabled={loadingMarket}
              title="Refresh Market"
              className="border border-[#2A2F3A] bg-[#1C2128] px-2 py-1 text-xs text-zinc-300 hover:text-white"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loadingMarket ? "animate-spin" : ""}`} />
            </button>

            <button
              onClick={openSettingsModal}
              className="flex items-center gap-1.5 border border-[#2A2F3A] bg-[#1C2128] px-2.5 py-1 font-mono text-[11px] font-semibold text-zinc-200 hover:border-zinc-600"
            >
              <Settings className="h-3 w-3 text-sky-400" />
              <span>
                {riskState.currency} • {riskState.accountType}
              </span>
            </button>

            <div
              className={`flex items-center gap-1.5 border px-2.5 py-1 font-mono text-[11px] font-bold ${
                circuitBreaker.isLocked
                  ? "border-rose-500/60 bg-rose-600 text-white"
                  : "border-emerald-500/40 bg-emerald-500/15 text-emerald-400 shadow-[0_0_15px_rgba(16,185,129,0.2)]"
              }`}
            >
              {circuitBreaker.isLocked ? (
                <>
                  <AlertOctagon className="h-3 w-3" />
                  LOCKED
                </>
              ) : (
                <>
                  <span className="relative flex h-2 w-2">
                    <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
                    <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-400" />
                  </span>
                  SAFE TO TRADE
                </>
              )}
            </div>
          </div>
        </header>

        {/* Metrics Ribbon */}
        <section className="grid grid-cols-1 gap-2 md:grid-cols-5">
          <div className="rounded-lg border border-white/10 border-l-2 border-l-cyan-500 bg-gradient-to-b from-[#131926]/90 to-[#0B0F17]/95 p-3 shadow-[inset_0_1px_0_rgba(255,255,255,0.12),0_10px_30px_rgba(0,0,0,0.5)] backdrop-blur-md">
            <div className="flex items-center justify-between">
              <p className="text-[10px] uppercase tracking-wider text-zinc-400">
                Balance ({riskState.accountType})
              </p>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => setAdjOpen(true)}
                  className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-300 hover:bg-emerald-500/25"
                >
                  + Adj / Cashback
                </button>
                <button
                  onClick={openSettingsModal}
                  className="text-[10px] font-semibold text-cyan-400 hover:underline"
                >
                  Edit
                </button>
              </div>
            </div>
            <p className="mt-0.5 font-mono tabular-nums text-2xl font-bold tracking-tight text-white">
              {formatMoney(riskState.balance, riskState.currency)}
            </p>
          </div>

          <div className="rounded-lg border border-white/10 border-l-2 border-l-emerald-500 bg-gradient-to-b from-[#131926]/90 to-[#0B0F17]/95 p-3 shadow-[inset_0_1px_0_rgba(255,255,255,0.12),0_10px_30px_rgba(0,0,0,0.5)] backdrop-blur-md">
            <p className="text-[10px] uppercase tracking-wider text-zinc-400">Daily PnL</p>
            <p
              className={`mt-0.5 font-mono tabular-nums text-2xl font-bold tracking-tight ${
                riskState.dailyPnl >= 0
                  ? "text-emerald-400 drop-shadow-[0_0_12px_rgba(16,185,129,0.35)]"
                  : "text-rose-400"
              }`}
            >
              {riskState.dailyPnl >= 0 ? "+" : "-"}
              {formatMoney(Math.abs(riskState.dailyPnl), riskState.currency)}
            </p>
          </div>

          <div className="rounded-lg border border-white/10 bg-gradient-to-b from-[#131926]/90 to-[#0B0F17]/95 p-3 shadow-[inset_0_1px_0_rgba(255,255,255,0.12),0_10px_30px_rgba(0,0,0,0.5)] backdrop-blur-md">
            <p className="text-[10px] uppercase tracking-wider text-zinc-400">Trades Today</p>
            <p className="mt-0.5 font-mono tabular-nums text-xl font-bold text-white">
              {riskState.tradesToday}{" "}
              <span className="text-xs font-normal text-zinc-400">
                / {riskState.maxTradesPerDay}
              </span>
            </p>
            <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-zinc-800">
              <div
                className="h-full rounded-full bg-cyan-400 transition-all"
                style={{
                  width: `${Math.min(100, (riskState.tradesToday / riskState.maxTradesPerDay) * 100)}%`,
                }}
              />
            </div>
          </div>

          <div className="flex items-center justify-between rounded-lg border border-white/10 bg-gradient-to-b from-[#131926]/90 to-[#0B0F17]/95 p-3 shadow-[inset_0_1px_0_rgba(255,255,255,0.12),0_10px_30px_rgba(0,0,0,0.5)] backdrop-blur-md">
            <div className="flex-1 pr-2">
              <p className="text-[10px] uppercase tracking-wider text-zinc-400">Consec SL</p>
              <p
                className={`mt-0.5 font-mono tabular-nums text-xl font-bold ${
                  riskState.consecutiveLosses >= riskState.maxConsecutiveLosses
                    ? "text-rose-400"
                    : "text-amber-400"
                }`}
              >
                {riskState.consecutiveLosses} / {riskState.maxConsecutiveLosses}
              </p>
              <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-zinc-800">
                <div
                  className="h-full rounded-full bg-rose-500 transition-all"
                  style={{
                    width: `${Math.min(100, (riskState.consecutiveLosses / riskState.maxConsecutiveLosses) * 100)}%`,
                  }}
                />
              </div>
            </div>
            <button
              onClick={resetDaily}
              className="flex items-center gap-1 border border-[#2A2F3A] bg-[#1C2128] px-2 py-1 text-[10px] font-semibold text-zinc-300 hover:text-white"
            >
              <RotateCcw className="h-3 w-3" />
              Reset
            </button>
          </div>

          {/* Quick Trade Logger */}
          <div className="rounded-lg border border-white/10 bg-gradient-to-b from-[#131926]/90 to-[#0B0F17]/95 p-3 shadow-[inset_0_1px_0_rgba(255,255,255,0.12),0_10px_30px_rgba(0,0,0,0.5)] backdrop-blur-md">
            <p className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
              Log Trade ({riskState.currency})
            </p>
            <div className="flex items-center gap-1">
              <input
                type="number"
                min="0"
                step="any"
                placeholder={`Nominal`}
                value={tradeAmount}
                onChange={(e) => setTradeAmount(e.target.value)}
                className="w-full border border-[#2A2F3A] bg-[#1C2128] px-2 py-1 font-mono tabular-nums text-xs text-white focus:border-sky-500 focus:outline-none"
              />
              <button
                onClick={() => setWinModalOpen(true)}
                disabled={!tradeAmount || parseFloat(tradeAmount) <= 0}
                className="btn-shine bg-emerald-500/20 px-2.5 py-1 text-[11px] font-bold text-emerald-400 shadow-[0_0_12px_rgba(16,185,129,0.15)] hover:bg-emerald-500/30 disabled:opacity-40"
              >
                Win
              </button>
              <button
                onClick={recordLossInstant}
                disabled={!tradeAmount || parseFloat(tradeAmount) <= 0}
                className="bg-red-500/20 px-2.5 py-1 text-[11px] font-bold text-red-400 hover:bg-red-500/30 disabled:opacity-40"
              >
                Loss
              </button>
            </div>
          </div>
        </section>

        {/* Main Split-Pane Workspace: 8 cols Left / 4 cols Right */}
        <div className="grid grid-cols-1 gap-[1px] border-t border-[#2A2F3A] bg-[#2A2F3A] lg:grid-cols-12">
          {/* Left 8 cols */}
          <div className="space-y-[1px] bg-[#2A2F3A] lg:col-span-8">
            <div className="min-h-[520px] rounded-lg border border-cyan-500/25 bg-gradient-to-b from-[#131926]/90 to-[#0B0F17]/95 p-3 shadow-[0_0_40px_rgba(6,182,212,0.08)] backdrop-blur-md">
              <div className="mb-2 flex items-center justify-between text-xs text-zinc-400">
                <span className="font-mono">
                  {symbol} • {timeframe} • {dataSource || "loading..."}
                </span>
                {analysis && (
                  <span>
                    ATR(14): {analysis.atr14.toFixed(2)} | EMA20: {analysis.ema20.toFixed(2)}
                  </span>
                )}
              </div>
              <TradingChart
                candles={candles}
                analysis={analysis}
                lockedSetup={
                  riskState.setupStatus !== "SCANNING"
                    ? riskState.lockedSetup
                    : null
                }
              />
            </div>

            {/* Auto-Lifecycle Notice */}
            {autoNotice && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-[4px] border border-sky-500/40 bg-sky-500/10 px-4 py-2.5 text-sky-200">
                <span className="text-xs font-semibold">{autoNotice}</span>
                <button
                  onClick={() => setAutoNotice(null)}
                  className="text-xs font-bold text-sky-300 hover:text-white"
                >
                  Tutup
                </button>
              </div>
            )}

            {/* TP1_HIT / PARTIAL_BE Warning Banner */}
            {(riskState.setupStatus === "TP1_HIT" ||
              riskState.setupStatus === "PARTIAL_BE") && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-[4px] border border-amber-500/60 bg-amber-500/15 px-4 py-3 text-amber-200">
                <span className="text-xs font-extrabold tracking-wide">
                  {riskState.setupStatus === "TP1_HIT"
                    ? "TP1 (1:1) HIT — TP FULL / GESER SL KE BE"
                    : "PARTIAL_BE — GESER SL KE ENTRY"}
                </span>
                <button
                  onClick={handleCloseBreakeven}
                  className="rounded-[4px] bg-amber-500 px-3 py-1.5 text-xs font-bold text-slate-950 hover:bg-amber-400"
                >
                  Tutup BE (0)
                </button>
              </div>
            )}

            {/* Active Trade Setup & Execution Plan */}
            {activeSetup && (
              <div className="rounded-[4px] border border-[#2A2F3A] bg-[#161B22] p-3.5">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-zinc-300">
                      <Target className="h-3.5 w-3.5 text-emerald-400" />
                      Active Trade Setup &amp; Execution Plan
                    </h2>
                    <span
                      className={`rounded px-2 py-0.5 text-[10px] font-bold ${
                        riskState.setupStatus === "SCANNING"
                          ? "bg-[#18181B] text-zinc-400 border border-[#2A2F3A]"
                          : riskState.setupStatus === "TP1_HIT" ||
                            riskState.setupStatus === "PARTIAL_BE"
                          ? "bg-amber-500/20 text-amber-300 border border-amber-500/40"
                          : "bg-sky-500/20 text-sky-300 border border-sky-500/40"
                      }`}
                    >
                      {riskState.setupStatus === "SCANNING"
                        ? "SCANNING"
                        : "SETUP TERKUNCI — MENUNGGU EKSEKUSI / TP"}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {riskState.setupStatus !== "SCANNING" && (
                      <button
                        onClick={handleUnlockSetup}
                        className="rounded-[4px] border border-[#2A2F3A] bg-[#18181B] px-3 py-1.5 text-xs font-semibold text-zinc-300 transition hover:border-zinc-500 hover:text-white"
                      >
                        Cari Ulang Setup
                      </button>
                    )}

                    <button
                      onClick={() => {
                        const orderType =
                          activeSetup.bias === "BUY"
                            ? "BUY LIMIT"
                            : activeSetup.bias === "SELL"
                            ? "SELL LIMIT"
                            : "WAIT";
                        const slDist = Math.abs(
                          activeSetup.entry - activeSetup.stopLoss
                        );
                        const pips = activeSetup.pair.includes("JPY")
                          ? (slDist * 100).toFixed(1)
                          : activeSetup.pair.includes("XAU")
                          ? (slDist * 10).toFixed(1)
                          : (slDist * 10000).toFixed(1);
                        const text = [
                          `${activeSetup.pair} (${activeSetup.timeframe}) | ${orderType}`,
                          `Entry: ${activeSetup.entry.toFixed(2)}`,
                          `SL: ${activeSetup.stopLoss.toFixed(2)} (${pips} pips)`,
                          `TP1 (1:1.5 BE): ${activeSetup.tp1.toFixed(2)}`,
                          `TP2 (1:3.0): ${activeSetup.tp2.toFixed(2)}`,
                          `TP3 (1:4.5): ${activeSetup.tp3.toFixed(2)}`,
                          `Lot: ${activeSetup.lotSize.toFixed(2)}`,
                        ].join("\n");
                        navigator.clipboard?.writeText(text);
                        setCopiedSetup(true);
                        setTimeout(() => setCopiedSetup(false), 2000);
                      }}
                      className="flex items-center gap-1.5 rounded-[4px] border border-slate-700 bg-slate-800/80 px-3 py-1.5 text-xs font-semibold text-slate-200 transition hover:border-emerald-500/50 hover:text-emerald-300"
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
                </div>

                {/* Mobile Compact Grid */}
                <div className="grid grid-cols-2 gap-2 md:hidden">
                  <div className="rounded-[4px] bg-[#1C2128] p-2.5">
                    <p className="text-[10px] uppercase text-slate-400">Order Type</p>
                    <p className="mt-0.5 text-xs font-bold text-slate-100">
                      {activeSetup.bias === "BUY"
                        ? "BUY LIMIT"
                        : activeSetup.bias === "SELL"
                        ? "SELL LIMIT"
                        : "WAIT"}
                    </p>
                  </div>
                  <div className="rounded-[4px] bg-[#1C2128] p-2.5">
                    <p className="text-[10px] uppercase text-slate-400">Lot Size</p>
                    <p className="mt-0.5 font-mono text-xs font-bold text-sky-300">
                      {activeSetup.lotSize.toFixed(2)} lot
                    </p>
                  </div>
                  <div className="rounded-[4px] bg-[#1C2128] p-2.5">
                    <p className="text-[10px] uppercase text-slate-400">Entry Price</p>
                    <p className="mt-0.5 font-mono text-xs font-bold text-white">
                      {activeSetup.entry.toFixed(2)}
                    </p>
                  </div>
                  <div className="rounded-[4px] bg-[#1C2128] p-2.5">
                    <p className="text-[10px] uppercase text-slate-400">Stop Loss</p>
                    <p className="mt-0.5 font-mono text-xs font-bold text-rose-400">
                      {activeSetup.stopLoss.toFixed(2)}
                    </p>
                  </div>
                  <div className="rounded-[4px] bg-[#1C2128] p-2.5">
                    <p className="text-[10px] uppercase text-slate-400">TP1 (BE)</p>
                    <p className="mt-0.5 font-mono text-xs font-bold text-emerald-400">
                      {activeSetup.tp1.toFixed(2)}
                    </p>
                  </div>
                  <div className="rounded-[4px] bg-[#1C2128] p-2.5">
                    <p className="text-[10px] uppercase text-slate-400">TP2 / TP3</p>
                    <p className="mt-0.5 font-mono text-xs font-bold text-emerald-300">
                      {activeSetup.tp2.toFixed(2)} / {activeSetup.tp3.toFixed(2)}
                    </p>
                  </div>
                </div>

                {/* Desktop Table */}
                <div className="hidden overflow-x-auto md:block">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-[#2A2F3A] text-[10px] font-semibold uppercase tracking-wider text-slate-400">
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
                              activeSetup.bias === "BUY"
                                ? "bg-emerald-500/20 text-emerald-400 border border-emerald-500/40"
                                : activeSetup.bias === "SELL"
                                ? "bg-rose-500/20 text-rose-400 border border-rose-500/40"
                                : "bg-amber-500/20 text-amber-300 border border-amber-500/40"
                            }`}
                          >
                            {activeSetup.bias === "BUY"
                              ? "BUY LIMIT"
                              : activeSetup.bias === "SELL"
                              ? "SELL LIMIT"
                              : "WAIT"}
                          </span>
                        </td>
                        <td className="py-2.5 pr-3 font-semibold text-slate-100">
                          {activeSetup.entry.toFixed(2)}
                        </td>
                        <td className="py-2.5 pr-3 text-rose-400">
                          {activeSetup.stopLoss.toFixed(2)}{" "}
                          <span className="text-[10px] text-slate-400">
                            (
                            {(() => {
                              const d = Math.abs(
                                activeSetup.entry - activeSetup.stopLoss
                              );
                              return activeSetup.pair.includes("JPY")
                                ? (d * 100).toFixed(1)
                                : activeSetup.pair.includes("XAU")
                                ? (d * 10).toFixed(1)
                                : (d * 10000).toFixed(1);
                            })()}{" "}
                            pips)
                          </span>
                        </td>
                        <td className="py-2.5 pr-3 text-emerald-400">
                          {activeSetup.tp1.toFixed(2)}
                        </td>
                        <td className="py-2.5 pr-3 text-emerald-400">
                          {activeSetup.tp2.toFixed(2)}
                        </td>
                        <td className="py-2.5 pr-3 text-emerald-300">
                          {activeSetup.tp3.toFixed(2)}
                        </td>
                        <td className="py-2.5 font-bold text-sky-300">
                          {activeSetup.lotSize.toFixed(2)} lot
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* Today's Trade History */}
            <div className="rounded-[4px] border border-[#2A2F3A] bg-[#161B22] p-3.5">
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
                <p className="rounded-[4px] bg-[#1C2128] py-4 text-center text-xs text-slate-500">
                  Belum ada trade tercatat hari ini. Gunakan &quot;Log Trade&quot; di atas.
                </p>
              ) : (
                <div className="max-h-48 overflow-y-auto rounded-[4px] border border-[#2A2F3A] bg-[#1C2128]">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-[#2A2F3A] text-[11px] uppercase text-slate-400">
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
            <div className="rounded-[4px] border border-[#2A2F3A] bg-[#161B22] p-3.5">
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
                  <div className="grid grid-cols-2 gap-2 rounded-[4px] bg-[#1C2128] p-2.5 text-xs">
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
                  <div className="space-y-1 rounded-[4px] border border-[#2A2F3A]/80 bg-[#1C2128] p-2.5 text-[11px]">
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
                    <div className="mt-1 flex items-center justify-between border-t border-[#2A2F3A] pt-1">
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
              className={`rounded-[4px] border border-[#2A2F3A] bg-[#161B22] p-3.5 ${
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
              <div className="flex items-center justify-between rounded-[4px] bg-[#1C2128] px-3 py-2 text-xs">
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
            <div className="rounded-[4px] border border-[#2A2F3A] bg-[#161B22] p-3.5">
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
                  className="flex-1 rounded-[4px] border border-slate-700 bg-[#1C2128] px-2.5 py-1.5 text-xs text-white focus:border-sky-500 focus:outline-none"
                />
                <button
                  onClick={runAuditor}
                  disabled={auditorLoading}
                  className="rounded-[4px] bg-sky-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-sky-400 disabled:opacity-50"
                >
                  {auditorLoading ? "..." : "Audit"}
                </button>
              </div>
              {auditorReply && (
                <pre className="mt-2 max-h-40 overflow-y-auto whitespace-pre-wrap rounded-[4px] border border-[#2A2F3A] bg-[#1C2128] p-2.5 font-sans text-[11px] leading-relaxed text-slate-300">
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
          <div className="w-full max-w-md rounded-[4px] border border-slate-700 bg-[#161B22] p-5 shadow-2xl">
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
                  className="w-full rounded-[4px] border border-slate-700 bg-[#1C2128] px-3 py-2 text-white focus:border-sky-500 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-slate-300">Mata Uang</label>
                  <select
                    value={draftCurrency}
                    onChange={(e) => setDraftCurrency(e.target.value as Currency)}
                    className="w-full rounded-[4px] border border-slate-700 bg-[#1C2128] px-3 py-2 text-white focus:border-sky-500 focus:outline-none"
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
                    className="w-full rounded-[4px] border border-slate-700 bg-[#1C2128] px-3 py-2 text-white focus:border-sky-500 focus:outline-none"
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
                  className="w-full rounded-[4px] border border-slate-700 bg-[#1C2128] px-3 py-2 text-white focus:border-sky-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-slate-300">
                  Kurs USD ke IDR (Exness)
                </label>
                <input
                  type="number"
                  min="1000"
                  step="1"
                  value={draftUsdToIdr}
                  onChange={(e) => setDraftUsdToIdr(e.target.value)}
                  className="w-full rounded-[4px] border border-slate-700 bg-[#1C2128] px-3 py-2 text-white focus:border-sky-500 focus:outline-none"
                />
              </div>
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button
                onClick={() => setSettingsOpen(false)}
                className="rounded-[4px] border border-slate-700 px-3 py-1.5 text-xs font-semibold text-slate-300 hover:bg-slate-800"
              >
                Batal
              </button>
              <button
                onClick={saveAccountSettings}
                className="rounded-[4px] bg-sky-500 px-4 py-1.5 text-xs font-bold text-slate-950 hover:bg-sky-400"
              >
                Simpan
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Win Confirmation Popup (TP FULL vs PARTIAL TP) */}
      {winModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <div className="w-full max-w-sm rounded-2xl border border-slate-700 bg-[#161B22] p-5 shadow-2xl">
            <h3 className="text-sm font-bold text-white">Konfirmasi Profit Trade</h3>
            <p className="mt-1 text-xs text-slate-400">
              Nominal:{" "}
              <span className="font-bold text-emerald-400">
                {formatMoney(Math.abs(parseFloat(tradeAmount) || 0), riskState.currency)}
              </span>
            </p>
            <div className="mt-4 space-y-2.5">
              <button
                onClick={() => recordWinChoice("TP_FULL")}
                className="w-full rounded-[4px] bg-emerald-600 py-3.5 text-sm font-bold text-white transition hover:bg-emerald-500"
              >
                TP FULL (Posisi Kelar)
              </button>
              <button
                onClick={() => recordWinChoice("PARTIAL")}
                className="w-full rounded-[4px] border border-amber-500/50 bg-amber-500/20 py-3.5 text-sm font-bold text-amber-300 transition hover:bg-amber-500/30"
              >
                PARTIAL TP (Ambil Sikit / Running)
              </button>
              <button
                onClick={() => setWinModalOpen(false)}
                className="w-full rounded-[4px] border border-slate-700 py-2.5 text-xs font-semibold text-slate-300 hover:bg-slate-800"
              >
                Batal
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Balance Adjustment / Cashback Modal */}
      {adjOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <div className="w-full max-w-sm rounded-2xl border border-slate-700 bg-[#161B22] p-5 shadow-2xl">
            <h3 className="text-sm font-bold text-white">Adjustment / Cashback</h3>
            <p className="mt-1 text-xs text-slate-400">
              Hanya mengubah saldo tanpa memengaruhi Daily PnL, jumlah trade, atau win rate.
            </p>
            <div className="mt-4 space-y-3 text-xs">
              <div>
                <label className="mb-1 block text-slate-300">Keterangan</label>
                <select
                  value={adjType}
                  onChange={(e) =>
                    setAdjType(e.target.value as "Cashback" | "Deposit" | "Withdraw")
                  }
                  className="w-full rounded-[4px] border border-slate-700 bg-[#1C2128] px-3 py-2 text-white focus:border-sky-500 focus:outline-none"
                >
                  <option value="Cashback">Cashback</option>
                  <option value="Deposit">Deposit</option>
                  <option value="Withdraw">Withdraw</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-slate-300">
                  Nominal ({riskState.currency})
                </label>
                <input
                  type="number"
                  step="any"
                  placeholder="Contoh: 50000"
                  value={adjAmount}
                  onChange={(e) => setAdjAmount(e.target.value)}
                  className="w-full rounded-[4px] border border-slate-700 bg-[#1C2128] px-3 py-2 text-white focus:border-sky-500 focus:outline-none"
                />
              </div>
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                onClick={() => setAdjOpen(false)}
                className="rounded-[4px] border border-slate-700 px-3 py-1.5 text-xs font-semibold text-slate-300 hover:bg-slate-800"
              >
                Batal
              </button>
              <button
                onClick={handleBalanceAdjustment}
                className="rounded-[4px] bg-emerald-500 px-4 py-1.5 text-xs font-bold text-slate-950 hover:bg-emerald-400"
              >
                Simpan Adj
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
