"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity,
  ArrowLeft,
  ExternalLink,
  Landmark,
  Newspaper,
  Plus,
  RefreshCw,
  Trash2,
  TrendingUp,
} from "lucide-react";
import TradingChart from "@/components/TradingChart";
import type { IdxStockAnalysis } from "@/app/api/idx-screener/route";

const DEFAULT_TICKERS = [
  "BUMI.JK",
  "BRMS.JK",
  "DEWA.JK",
  "GTSI.JK",
  "COAL.JK",
  "ACES.JK",
  "KRAS.JK",
  "FUTR.JK",
  "ANTM.JK",
  "ADRO.JK",
  "PTBA.JK",
  "BBCA.JK",
];

const WATCHLIST_KEY = "tradecopilot_idx_watchlist_v1";

type FilterType =
  | "ALL"
  | "ANTI_BERDARAH"
  | "STRONG_BUY"
  | "BUY_ON_WEAKNESS"
  | "FUNDAMENTAL_SEHAT"
  | "VOLUME_SPIKE";

export default function IdxScreenerPage() {
  const [tickers, setTickers] = useState<string[]>(DEFAULT_TICKERS);
  const [customTicker, setCustomTicker] = useState("");
  const [stocks, setStocks] = useState<IdxStockAnalysis[]>([]);
  const [ihsgChangePct, setIhsgChangePct] = useState<number>(0);
  const [marketRegime, setMarketRegime] = useState<string>("MEMUAT...");
  const [loading, setLoading] = useState(false);
  const [filter, setFilter] = useState<FilterType>("ALL");
  const [selectedStock, setSelectedStock] = useState<IdxStockAnalysis | null>(null);

  // IDX Lot Calculator (1 Lot = 100 Lembar)
  const [capitalIdr, setCapitalIdr] = useState<string>("10000000");
  const [riskPct, setRiskPct] = useState<string>("1");

  useEffect(() => {
    try {
      const saved = localStorage.getItem(WATCHLIST_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          setTickers(parsed);
        }
      }
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setSelectedStock(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const fetchScreener = useCallback(async (list: string[]) => {
    setLoading(true);
    try {
      const res = await fetch(
        `/api/idx-screener?tickers=${encodeURIComponent(list.join(","))}`
      );
      const data = await res.json();
      if (data.ok) {
        setStocks(data.stocks || []);
        setIhsgChangePct(data.ihsgChangePct ?? 0);
        setMarketRegime(data.marketRegime || "IHSG HIJAU / KONDUSIF");
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchScreener(tickers);
  }, [tickers, fetchScreener]);

  const handleAddTicker = () => {
    const clean = customTicker.trim().toUpperCase().replace(".JK", "");
    if (!clean) return;
    const formatted = `${clean}.JK`;
    if (tickers.includes(formatted)) {
      setCustomTicker("");
      return;
    }
    const next = [formatted, ...tickers];
    setTickers(next);
    setCustomTicker("");
    try {
      localStorage.setItem(WATCHLIST_KEY, JSON.stringify(next));
    } catch {
      // ignore
    }
  };

  const handleRemoveTicker = (ticker: string) => {
    const next = tickers.filter((t) => t !== ticker);
    setTickers(next);
    if (selectedStock?.ticker === ticker) setSelectedStock(null);
    try {
      localStorage.setItem(WATCHLIST_KEY, JSON.stringify(next));
    } catch {
      // ignore
    }
  };

  const filteredStocks = useMemo(() => {
    return stocks.filter((s) => {
      if (filter === "ANTI_BERDARAH") return s.relativeStrength > 0;
      if (filter === "STRONG_BUY") return s.signal === "STRONG BUY / ROTASI SEKTOR";
      if (filter === "BUY_ON_WEAKNESS") return s.signal === "BUY ON WEAKNESS (DEMAND)";
      if (filter === "FUNDAMENTAL_SEHAT")
        return s.fundamental.status === "SEHAT / UNDERVALUED";
      if (filter === "VOLUME_SPIKE") return s.volumeRatio >= 1.5;
      return true;
    });
  }, [stocks, filter]);

  const calcMaxLot = (entry: number, stopLoss: number) => {
    const cap = Math.max(0, parseFloat(capitalIdr) || 0);
    const risk = Math.max(0.1, parseFloat(riskPct) || 1);
    const riskRp = cap * (risk / 100);
    const slDist = Math.max(1, entry - stopLoss);
    const maxShares = riskRp / slDist;
    return Math.max(0, Math.floor(maxShares / 100));
  };

  const isBerdarah = ihsgChangePct < -0.5;

  const week52PosPct = useMemo(() => {
    if (
      !selectedStock ||
      selectedStock.fundamental.week52Low === null ||
      selectedStock.fundamental.week52High === null
    ) {
      return null;
    }
    const low = selectedStock.fundamental.week52Low;
    const high = selectedStock.fundamental.week52High;
    if (high <= low) return null;
    return Math.max(
      0,
      Math.min(100, Math.round(((selectedStock.price - low) / (high - low)) * 100))
    );
  }, [selectedStock]);

  return (
    <div className="relative min-h-screen overflow-x-hidden bg-[#05070A] text-zinc-100">
      {/* Ambient Glow Orbs */}
      <div className="pointer-events-none fixed inset-0 z-0">
        <div className="absolute -left-40 -top-40 h-[500px] w-[500px] rounded-full bg-cyan-500/15 blur-[130px]" />
        <div className="absolute -bottom-40 -right-40 h-[500px] w-[500px] rounded-full bg-emerald-500/10 blur-[130px]" />
      </div>
      <div className="relative z-10 mx-auto max-w-7xl space-y-3 p-3 pb-24 md:p-4">
        {/* Top Control Strip */}
        <header className="sticky top-0 z-30 flex min-h-[48px] flex-wrap items-center justify-between gap-2 rounded-lg border-b border-cyan-500/20 bg-[#0A0E17]/80 px-3 py-2 shadow-[0_4px_30px_rgba(0,0,0,0.6)] backdrop-blur-xl">
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-1.5">
              <Activity className="h-4 w-4 text-cyan-400" />
              <span className="text-xs font-extrabold tracking-widest text-white">
                ZEN DESK
              </span>
            </div>

            <div className="flex items-center rounded-lg border border-white/10 bg-[#0B0F17] p-0.5 text-[11px] font-semibold">
              <Link
                href="/"
                className="rounded-md px-2.5 py-1 text-zinc-400 transition hover:text-white"
              >
                XAUUSD
              </Link>
              <span className="rounded-md bg-gradient-to-r from-cyan-500 to-blue-600 px-2.5 py-1 font-semibold text-white shadow-[0_0_20px_rgba(6,182,212,0.45)]">
                IDX SAHAM
              </span>
            </div>

            <span
              className={`font-mono tabular-nums text-[11px] font-bold ${
                isBerdarah ? "text-rose-400" : "text-emerald-400"
              }`}
            >
              ● IHSG {ihsgChangePct >= 0 ? "+" : ""}
              {ihsgChangePct.toFixed(2)}% ({marketRegime})
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center rounded-[4px] border border-[#2A2F3A] bg-[#1C2128] px-2 py-1 text-[11px]">
              <span className="mr-1.5 text-zinc-400">Modal</span>
              <input
                type="number"
                value={capitalIdr}
                onChange={(e) => setCapitalIdr(e.target.value)}
                className="w-24 bg-transparent font-mono tabular-nums text-white focus:outline-none"
              />
              <span className="mx-1.5 text-zinc-600">|</span>
              <span className="mr-1 text-zinc-400">Risk%</span>
              <input
                type="number"
                step="0.25"
                value={riskPct}
                onChange={(e) => setRiskPct(e.target.value)}
                className="w-10 bg-transparent font-mono tabular-nums text-white focus:outline-none"
              />
            </div>

            <div className="flex items-center rounded-[4px] border border-[#2A2F3A] bg-[#1C2128]">
              <input
                type="text"
                placeholder="+ Kode (TLKM)"
                value={customTicker}
                onChange={(e) => setCustomTicker(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") handleAddTicker();
                }}
                className="w-28 bg-transparent px-2.5 py-1 text-[11px] uppercase text-white placeholder:normal-case placeholder:text-zinc-500 focus:outline-none"
              />
              <button
                onClick={handleAddTicker}
                className="rounded-r-[4px] bg-sky-500 px-2.5 py-1 text-[11px] font-bold text-slate-950 hover:bg-sky-400"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
            </div>

            <button
              onClick={() => void fetchScreener(tickers)}
              disabled={loading}
              className="rounded-[4px] border border-[#2A2F3A] bg-[#1C2128] px-2.5 py-1 text-[11px] text-zinc-300 hover:text-white disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            </button>
          </div>
        </header>

        {/* Filter Strip */}
        <div className="flex flex-wrap items-center gap-1.5 rounded-[4px] border border-white/[0.07] border-t-white/[0.12] bg-[#12161F]/90 px-3 py-2 shadow-[0_8px_30px_rgba(0,0,0,0.45)] backdrop-blur-md">
          {(
            [
              ["ALL", "SEMUA"],
              ["ANTI_BERDARAH", "ANTI-BERDARAH (RS > 0)"],
              ["STRONG_BUY", "STRONG BUY"],
              ["BUY_ON_WEAKNESS", "BUY ON WEAKNESS"],
              ["FUNDAMENTAL_SEHAT", "FUNDAMENTAL SEHAT"],
              ["VOLUME_SPIKE", "VOLUME SPIKE"],
            ] as [FilterType, string][]
          ).map(([key, label]) => (
            <button
              key={key}
              onClick={() => setFilter(key)}
              className={`rounded-[4px] px-2.5 py-1 text-[11px] font-bold tracking-wider transition ${
                filter === key
                  ? "bg-sky-500 text-slate-950"
                  : "border border-[#2A2F3A] bg-[#1C2128] text-zinc-300 hover:text-white"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {/* Full-Width Screener Watchlist */}
        <div className="rounded-lg border border-white/10 bg-gradient-to-b from-[#131926]/90 to-[#0B0F17]/95 shadow-[inset_0_1px_0_rgba(255,255,255,0.12),0_10px_30px_rgba(0,0,0,0.5)] backdrop-blur-md">
          {loading && stocks.length === 0 ? (
            <div className="py-16 text-center font-mono text-xs text-zinc-400">
              MEMUAT DATA MULTI-PILAR IDX...
            </div>
          ) : (
            <>
              {/* Desktop Table */}
              <div className="hidden overflow-x-auto md:block">
                <table className="w-full text-left font-mono tabular-nums text-xs">
                  <thead>
                    <tr className="border-b border-[#2A2F3A] bg-[#1C2128] text-[10px] font-bold uppercase tracking-wider text-zinc-400">
                      <th className="px-4 py-3">Emiten</th>
                      <th className="px-4 py-3 text-right">Harga &amp; %</th>
                      <th className="px-3 py-3 text-right">RS vs IHSG</th>
                      <th className="px-3 py-3 text-right">Vol Spike</th>
                      <th className="px-3 py-3">Pola Teknikal</th>
                      <th className="px-3 py-3 text-right">Area Beli</th>
                      <th className="px-3 py-3 text-right">SL</th>
                      <th className="px-3 py-3 text-right">TP1</th>
                      <th className="px-3 py-3 text-right">Max Lot</th>
                      <th className="px-3 py-3">Sinyal</th>
                      <th className="px-3 py-3"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#2A2F3A]">
                    {filteredStocks.map((s) => (
                      <tr
                        key={s.ticker}
                        onClick={() => setSelectedStock(s)}
                        className="cursor-pointer border-b border-white/5 transition-all hover:border-cyan-500/30 hover:bg-cyan-500/10"
                      >
                        <td className="px-4 py-3">
                          <div className="font-bold text-[#E6EDF3]">{s.code}</div>
                          <div className="text-[10px] text-zinc-400">
                            Score {s.convictionScore}/100
                          </div>
                          <div className="mt-1 h-1 w-16 overflow-hidden rounded-full bg-zinc-800">
                            <div
                              className="h-full rounded-full bg-gradient-to-r from-cyan-500 to-emerald-400"
                              style={{ width: `${s.convictionScore}%` }}
                            />
                          </div>
                        </td>
                        <td className="px-4 py-3 text-right">
                          <div className="font-semibold text-[#E6EDF3]">
                            Rp{s.price.toLocaleString("id-ID")}
                          </div>
                          <div
                            className={`text-[10px] ${
                              s.changePct >= 0 ? "text-emerald-400" : "text-rose-400"
                            }`}
                          >
                            {s.changePct >= 0 ? "+" : ""}
                            {s.changePct.toFixed(2)}%
                          </div>
                        </td>
                        <td
                          className={`px-3 py-3 text-right text-[11px] font-semibold ${
                            s.relativeStrength >= 0 ? "text-emerald-400" : "text-rose-400"
                          }`}
                        >
                          {s.relativeStrength >= 0 ? "+" : ""}
                          {s.relativeStrength.toFixed(1)}%
                        </td>
                        <td
                          className={`px-3 py-3 text-right text-[11px] ${
                            s.volumeRatio >= 1.5
                              ? "font-bold text-amber-300"
                              : "text-[#E6EDF3]"
                          }`}
                        >
                          {s.volumeRatio}x
                        </td>
                        <td className="px-3 py-3 text-[11px] text-indigo-300">
                          {s.patterns[0] || "-"}
                        </td>
                        <td className="px-3 py-3 text-right font-semibold text-sky-300">
                          {s.levels.entry}
                        </td>
                        <td className="px-3 py-3 text-right font-semibold text-rose-400">
                          {s.levels.stopLoss}
                        </td>
                        <td className="px-3 py-3 text-right font-semibold text-emerald-400">
                          {s.levels.tp1}
                        </td>
                        <td className="px-3 py-3 text-right font-bold text-amber-300">
                          {calcMaxLot(s.levels.entry, s.levels.stopLoss)}
                        </td>
                        <td className="px-3 py-3">
                          <span
                            className={`inline-block rounded-[4px] px-2 py-0.5 text-[10px] font-bold ${
                              s.signal.startsWith("STRONG BUY")
                                ? "active-signal-beam border border-emerald-500/40 bg-emerald-500/20 text-emerald-300"
                                : s.signal.startsWith("BUY ON WEAKNESS")
                                ? "bg-sky-500/20 text-sky-300"
                                : s.signal.startsWith("SPECULATIVE")
                                ? "bg-amber-500/20 text-amber-300"
                                : "bg-[#1C2128] text-zinc-400"
                            }`}
                          >
                            {s.signal}
                          </span>
                        </td>
                        <td
                          className="px-3 py-3 text-right"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleRemoveTicker(s.ticker);
                          }}
                        >
                          <Trash2 className="h-3.5 w-3.5 text-zinc-500 hover:text-rose-400" />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Mobile Compact List */}
              <div className="divide-y divide-[#2A2F3A] md:hidden">
                {filteredStocks.map((s) => (
                  <div
                    key={s.ticker}
                    onClick={() => setSelectedStock(s)}
                    className="cursor-pointer p-3.5 transition hover:bg-[#1C2128]"
                  >
                    <div className="flex items-center justify-between">
                      <div>
                        <span className="text-sm font-bold text-[#E6EDF3]">{s.code}</span>
                        <span className="ml-2 rounded-[4px] bg-[#1C2128] px-1.5 py-0.5 text-[10px] font-bold text-sky-300">
                          {s.signal.split(" ")[0]}
                        </span>
                      </div>
                      <div className="text-right font-mono tabular-nums">
                        <span className="text-sm font-bold text-[#E6EDF3]">
                          Rp{s.price.toLocaleString("id-ID")}
                        </span>
                        <span
                          className={`ml-1.5 text-xs ${
                            s.changePct >= 0 ? "text-emerald-400" : "text-rose-400"
                          }`}
                        >
                          {s.changePct >= 0 ? "+" : ""}
                          {s.changePct.toFixed(2)}%
                        </span>
                      </div>
                    </div>
                    <div className="mt-2 flex items-center justify-between font-mono tabular-nums text-[11px] text-zinc-400">
                      <span>
                        Beli: <strong className="text-sky-300">{s.levels.entry}</strong> | SL:{" "}
                        <strong className="text-rose-400">{s.levels.stopLoss}</strong>
                      </span>
                      <span>
                        Lot: <strong className="text-amber-300">{calcMaxLot(s.levels.entry, s.levels.stopLoss)}</strong>
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>

        <footer className="rounded-[4px] border border-[#2A2F3A] bg-[#161B22] px-4 py-2.5 text-center text-[11px] text-zinc-400">
          Klik salah satu saham untuk membuka Chart Candlestick Interaktif &amp; Tesis Lengkap. Data `.JK` memiliki delay ~10–15 menit saat jam bursa BEI.
        </footer>
      </div>

      {/* On-Demand Slide-Over Detail Modal */}
      {selectedStock && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-0 backdrop-blur-xl md:p-4">
          <div className="modal-pop flex h-full w-full max-w-5xl flex-col overflow-y-auto border-[#2A2F3A] bg-[#0F1218] md:h-auto md:max-h-[92vh] md:rounded-[4px] md:border">
            {/* Sticky Modal Header */}
            <div className="sticky top-0 z-20 flex flex-wrap items-center justify-between gap-2 border-b border-white/10 bg-[#0B0F17]/95 px-4 py-3 backdrop-blur-xl">
              <div className="flex items-center gap-3">
                <button
                  onClick={() => setSelectedStock(null)}
                  className="flex items-center gap-1 rounded-[4px] border border-[#2A2F3A] bg-[#161B22] px-2.5 py-1.5 text-xs font-semibold text-[#E6EDF3] hover:bg-[#1C2128]"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  Kembali ke Screener
                </button>
                <div>
                  <h2 className="text-base font-extrabold text-white">
                    {selectedStock.code}.JK
                  </h2>
                  <p className="font-mono tabular-nums text-xs text-zinc-400">
                    Rp{selectedStock.price.toLocaleString("id-ID")} (
                    {selectedStock.changePct >= 0 ? "+" : ""}
                    {selectedStock.changePct.toFixed(2)}%)
                  </p>
                </div>
              </div>

              <span className="rounded-[4px] border border-sky-500/40 bg-sky-500/15 px-3 py-1 font-mono text-xs font-bold text-sky-300">
                {selectedStock.signal}
              </span>
            </div>

            {/* Key Levels Bar */}
            <div className="px-4 pb-4">
            <div className="mt-3 grid grid-cols-5 gap-2 font-mono tabular-nums text-xs">
              <div className="rounded-[4px] border border-[#2A2F3A] bg-[#161B22] p-2.5 text-center">
                <div className="text-[10px] text-zinc-400">AREA BELI</div>
                <div className="mt-0.5 font-bold text-sky-300">
                  {selectedStock.levels.entry}
                </div>
              </div>
              <div className="rounded-[4px] border border-[#2A2F3A] bg-[#161B22] p-2.5 text-center">
                <div className="text-[10px] text-zinc-400">SL</div>
                <div className="mt-0.5 font-bold text-rose-400">
                  {selectedStock.levels.stopLoss}
                </div>
              </div>
              <div className="rounded-[4px] border border-[#2A2F3A] bg-[#161B22] p-2.5 text-center">
                <div className="text-[10px] text-zinc-400">TP1</div>
                <div className="mt-0.5 font-bold text-emerald-400">
                  {selectedStock.levels.tp1}
                </div>
              </div>
              <div className="rounded-[4px] border border-[#2A2F3A] bg-[#161B22] p-2.5 text-center">
                <div className="text-[10px] text-zinc-400">TP2</div>
                <div className="mt-0.5 font-bold text-emerald-300">
                  {selectedStock.levels.tp2}
                </div>
              </div>
              <div className="rounded-[4px] border border-[#2A2F3A] bg-[#161B22] p-2.5 text-center">
                <div className="text-[10px] text-zinc-400">MAX LOT</div>
                <div className="mt-0.5 font-bold text-amber-300">
                  {calcMaxLot(selectedStock.levels.entry, selectedStock.levels.stopLoss)}
                </div>
              </div>
            </div>

            {/* Interactive Chart */}
            <div className="mt-3 rounded-[4px] border border-[#2A2F3A] bg-[#161B22] p-3">
              <TradingChart
                candles={selectedStock.candles}
                analysis={null}
                entryLabel="AREA BELI"
                lockedSetup={{
                  entry: selectedStock.levels.entry,
                  stopLoss: selectedStock.levels.stopLoss,
                  tp1: selectedStock.levels.tp1,
                  tp2: selectedStock.levels.tp2,
                  tp3: selectedStock.levels.tp2,
                }}
              />
            </div>

            {/* Valuation & Indicator Metrics */}
            <div className="mt-3 grid grid-cols-2 gap-2 font-mono tabular-nums text-xs md:grid-cols-4">
              <div className="rounded-[4px] border border-white/[0.07] border-l-2 border-l-cyan-500 bg-[#12161F]/90 p-2.5 transition-all duration-150 hover:border-white/[0.15] hover:bg-[#171C28]">
                <div className="text-[10px] text-zinc-400">VOL RATIO</div>
                <div className="mt-0.5 font-bold text-[#E6EDF3]">
                  {selectedStock.volumeRatio}x
                </div>
              </div>
              <div className="rounded-[4px] border border-white/[0.07] bg-[#12161F]/90 p-2.5 transition-all duration-150 hover:border-white/[0.15] hover:bg-[#171C28]">
                <div className="text-[10px] text-zinc-400">RSI (14)</div>
                <div className="mt-0.5 font-bold text-[#E6EDF3]">
                  {selectedStock.rsi14}
                </div>
              </div>
              <div className="rounded-[4px] border border-white/[0.07] border-l-2 border-l-emerald-500 bg-[#12161F]/90 p-2.5 transition-all duration-150 hover:border-white/[0.15] hover:bg-[#171C28]">
                <div className="text-[10px] text-zinc-400">52W RANGE</div>
                <div className="mt-0.5 text-[11px] font-bold text-sky-300">
                  Rp{(selectedStock.fundamental.week52Low ?? 0).toLocaleString("id-ID")} — Rp
                  {(selectedStock.fundamental.week52High ?? 0).toLocaleString("id-ID")} •{" "}
                  {week52PosPct ?? 0}%
                </div>
                <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-zinc-800">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-sky-500 to-emerald-400"
                    style={{ width: `${week52PosPct ?? 0}%` }}
                  />
                </div>
              </div>
              <div className="rounded-[4px] border border-white/[0.07] bg-[#12161F]/90 p-2.5 transition-all duration-150 hover:border-white/[0.15] hover:bg-[#171C28]">
                <div className="text-[10px] text-zinc-400">
                  {selectedStock.fundamental.per !== null ||
                  selectedStock.fundamental.pbv !== null
                    ? "PER / PBV"
                    : "AVG VOL 20D / VOLATILITAS"}
                </div>
                <div className="mt-0.5 font-bold text-[#E6EDF3]">
                  {selectedStock.fundamental.per !== null ||
                  selectedStock.fundamental.pbv !== null
                    ? `${selectedStock.fundamental.per ?? "-"} / ${
                        selectedStock.fundamental.pbv ?? "-"
                      }`
                    : `${(selectedStock.avgVol20 / 1e6).toFixed(1)}M / ${
                        selectedStock.dailyVolatilityPct
                      }%`}
                </div>
              </div>
            </div>

            {/* 3-Pillar Thesis */}
            <div className="mt-3 grid grid-cols-1 gap-2.5 text-xs md:grid-cols-3">
              <div className="rounded-[4px] border border-[#2A2F3A] bg-[#161B22] p-3">
                <div className="mb-1 flex items-center gap-1.5 text-[10px] font-bold uppercase text-sky-400">
                  <TrendingUp className="h-3.5 w-3.5" />
                  Teknikal &amp; Pola
                </div>
                <p className="text-[#E6EDF3]">{selectedStock.thesis.technical}</p>
              </div>
              <div className="rounded-[4px] border border-[#2A2F3A] bg-[#161B22] p-3">
                <div className="mb-1 flex items-center gap-1.5 text-[10px] font-bold uppercase text-emerald-400">
                  <Newspaper className="h-3.5 w-3.5" />
                  Sektor &amp; Katalis Berita
                </div>
                <p className="text-[#E6EDF3]">{selectedStock.thesis.sectorCatalyst}</p>
              </div>
              <div className="rounded-[4px] border border-[#2A2F3A] bg-[#161B22] p-3">
                <div className="mb-1 flex items-center gap-1.5 text-[10px] font-bold uppercase text-amber-400">
                  <Landmark className="h-3.5 w-3.5" />
                  Jejak Bandar &amp; Konglo
                </div>
                <p className="text-[#E6EDF3]">{selectedStock.thesis.smartMoney}</p>
              </div>
            </div>

            {/* Latest News */}
            {selectedStock.news.length > 0 && (
              <div className="mt-3 space-y-1.5">
                <div className="text-[10px] font-bold uppercase tracking-wider text-zinc-400">
                  Berita Terbaru
                </div>
                {selectedStock.news.map((n, idx) => (
                  <a
                    key={idx}
                    href={n.link}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center justify-between gap-2 rounded-[4px] border border-[#2A2F3A] bg-[#161B22] p-2.5 text-xs text-[#E6EDF3] hover:border-sky-500/50 hover:text-sky-300"
                  >
                    <span className="line-clamp-1">{n.title}</span>
                    <ExternalLink className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
                  </a>
                ))}
              </div>
            )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
