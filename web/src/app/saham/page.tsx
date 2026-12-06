"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity,
  AlertTriangle,
  BarChart3,
  Calculator,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Newspaper,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
  X,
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
  const [expandedNews, setExpandedNews] = useState<Record<string, boolean>>({});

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

  return (
    <div className="min-h-screen bg-[#09090B] text-zinc-100">
      <div className="mx-auto max-w-[1440px] space-y-3 p-3 pb-24 md:p-4 md:pb-24">
        {/* Top Bar */}
        <header className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-[#27272A] bg-[#111113] px-4 py-2.5">
          <div className="flex items-center gap-3">
            <Activity className="h-4 w-4 text-sky-400" />
            <span className="text-sm font-extrabold tracking-wider text-white">
              ZEN MARKET DESK
            </span>
            <span className="flex items-center gap-1.5 font-mono text-[11px] font-semibold text-emerald-400">
              <span>●</span>
              IDX SCREENER
            </span>
            <div className="flex items-center rounded-md border border-[#27272A] bg-[#09090B] p-0.5 text-[11px] font-semibold">
              <Link
                href="/"
                className="rounded px-2 py-0.5 text-zinc-400 transition hover:text-white"
              >
                XAUUSD / FOREX
              </Link>
              <span className="rounded bg-[#18181B] px-2 py-0.5 text-white">
                IDX SAHAM
              </span>
            </div>
          </div>

          <button
            onClick={() => void fetchScreener(tickers)}
            disabled={loading}
            className="flex items-center gap-1.5 rounded-md border border-[#27272A] bg-[#09090B] px-3 py-1.5 text-xs font-semibold text-zinc-200 hover:border-zinc-500 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            Refresh Screener
          </button>
        </header>

        {/* IHSG Market Regime Banner */}
        <div
          className={`flex flex-wrap items-center justify-between gap-2 rounded-md border px-4 py-3 ${
            isBerdarah
              ? "border-rose-500/50 bg-rose-500/15 text-rose-200"
              : "border-emerald-500/40 bg-emerald-500/10 text-emerald-200"
          }`}
        >
          <div className="flex items-center gap-2">
            {isBerdarah ? (
              <AlertTriangle className="h-4 w-4 text-rose-400" />
            ) : (
              <ShieldCheck className="h-4 w-4 text-emerald-400" />
            )}
            <span className="text-xs font-extrabold tracking-wide">
              {isBerdarah
                ? `${marketRegime} — FOKUS SAHAM RS POSITIF`
                : marketRegime}
            </span>
          </div>
          <span className="font-mono tabular-nums text-xs font-bold">
            IHSG (^JKSE): {ihsgChangePct >= 0 ? "+" : ""}
            {ihsgChangePct.toFixed(2)}%
          </span>
        </div>

        {/* Selected Stock Interactive Chart & Thesis Drawer */}
        {selectedStock && (
          <div className="rounded-md border border-[#27272A] bg-[#111113] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#27272A] pb-2.5">
              <div>
                <h2 className="text-sm font-extrabold text-white">
                  {selectedStock.code}.JK — Chart &amp; Tesis Investasi
                </h2>
                <p className="font-mono tabular-nums text-xs text-zinc-400">
                  Harga: Rp{selectedStock.price.toLocaleString("id-ID")} | 52W:{" "}
                  {selectedStock.fundamental.week52Low ?? "N/A"} -{" "}
                  {selectedStock.fundamental.week52High ?? "N/A"}
                </p>
              </div>
              <button
                onClick={() => setSelectedStock(null)}
                className="rounded-md border border-[#27272A] bg-[#18181B] p-1.5 text-zinc-400 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <TradingChart
              candles={selectedStock.candles}
              analysis={null}
              lockedSetup={{
                entry: selectedStock.levels.entry,
                stopLoss: selectedStock.levels.stopLoss,
                tp1: selectedStock.levels.tp1,
                tp2: selectedStock.levels.tp2,
                tp3: selectedStock.levels.tp2,
              }}
            />

            {/* Thesis Panel */}
            <div className="rounded-md border border-[#27272A] bg-[#09090B] p-3.5 space-y-2">
              <h3 className="text-xs font-bold uppercase tracking-wider text-sky-400">
                Kenapa Saham Ini Menarik?
              </h3>
              <div className="grid grid-cols-1 gap-2.5 text-xs md:grid-cols-3">
                <div className="rounded-md border border-[#27272A] bg-[#111113] p-2.5">
                  <p className="mb-1 text-[10px] font-bold uppercase text-zinc-400">
                    Struktur Teknikal
                  </p>
                  <p className="text-zinc-200">{selectedStock.thesis.technical}</p>
                </div>
                <div className="rounded-md border border-[#27272A] bg-[#111113] p-2.5">
                  <p className="mb-1 text-[10px] font-bold uppercase text-zinc-400">
                    Sektor &amp; Katalis Berita
                  </p>
                  <p className="text-zinc-200">{selectedStock.thesis.sectorCatalyst}</p>
                </div>
                <div className="rounded-md border border-[#27272A] bg-[#111113] p-2.5">
                  <p className="mb-1 text-[10px] font-bold uppercase text-zinc-400">
                    Aliran Bandar &amp; Konglomerasi
                  </p>
                  <p className="text-zinc-200">{selectedStock.thesis.smartMoney}</p>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Controls: Lot Calculator + Custom Ticker */}
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          <div className="rounded-md border border-[#27272A] bg-[#111113] p-3.5">
            <h2 className="mb-2.5 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-zinc-300">
              <Calculator className="h-3.5 w-3.5 text-sky-400" />
              Kalkulator Lot Saham IDX (1 Lot = 100 Lembar)
            </h2>
            <div className="grid grid-cols-2 gap-2.5 text-xs">
              <div>
                <label className="mb-1 block text-[11px] text-zinc-400">
                  Modal Akun (IDR)
                </label>
                <input
                  type="number"
                  value={capitalIdr}
                  onChange={(e) => setCapitalIdr(e.target.value)}
                  className="w-full rounded-md border border-[#27272A] bg-[#09090B] px-3 py-2 font-mono tabular-nums text-white focus:border-sky-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-zinc-400">
                  Risiko per Trade (%)
                </label>
                <input
                  type="number"
                  step="0.25"
                  value={riskPct}
                  onChange={(e) => setRiskPct(e.target.value)}
                  className="w-full rounded-md border border-[#27272A] bg-[#09090B] px-3 py-2 font-mono tabular-nums text-white focus:border-sky-500 focus:outline-none"
                />
              </div>
            </div>
          </div>

          <div className="rounded-md border border-[#27272A] bg-[#111113] p-3.5">
            <h2 className="mb-2.5 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-zinc-300">
              <BarChart3 className="h-3.5 w-3.5 text-emerald-400" />
              Watchlist &amp; Filter Cepat
            </h2>
            <div className="flex gap-2">
              <input
                type="text"
                placeholder="Tambah kode saham (misal: TLKM)"
                value={customTicker}
                onChange={(e) => setCustomTicker(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") handleAddTicker();
                }}
                className="flex-1 rounded-md border border-[#27272A] bg-[#09090B] px-3 py-2 text-xs uppercase text-white placeholder:normal-case placeholder:text-zinc-500 focus:border-sky-500 focus:outline-none"
              />
              <button
                onClick={handleAddTicker}
                className="flex items-center gap-1 rounded-md bg-sky-500 px-3 py-2 text-xs font-bold text-slate-950 hover:bg-sky-400"
              >
                <Plus className="h-3.5 w-3.5" />
                Tambah
              </button>
            </div>

            <div className="mt-2.5 flex flex-wrap gap-1.5">
              {(
                [
                  ["ALL", "Semua"],
                  ["ANTI_BERDARAH", "Anti-Berdarah (RS > 0)"],
                  ["STRONG_BUY", "Strong Buy"],
                  ["BUY_ON_WEAKNESS", "Buy on Weakness"],
                  ["FUNDAMENTAL_SEHAT", "Fundamental Sehat"],
                  ["VOLUME_SPIKE", "Volume Spike"],
                ] as [FilterType, string][]
              ).map(([key, label]) => (
                <button
                  key={key}
                  onClick={() => setFilter(key)}
                  className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition ${
                    filter === key
                      ? "bg-sky-500 text-slate-950"
                      : "bg-[#18181B] text-zinc-300 border border-[#27272A] hover:text-white"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Stock Cards Grid */}
        {loading && stocks.length === 0 ? (
          <div className="rounded-md border border-[#27272A] bg-[#111113] py-12 text-center text-xs text-zinc-400">
            Memuat data multi-pilar saham IDX...
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
            {filteredStocks.map((s) => {
              const maxLot = calcMaxLot(s.levels.entry, s.levels.stopLoss);
              const isNewsOpen = !!expandedNews[s.ticker];

              return (
                <div
                  key={s.ticker}
                  className="flex flex-col justify-between rounded-md border border-[#27272A] bg-[#111113] p-4 transition hover:border-zinc-500"
                >
                  <div
                    onClick={() => setSelectedStock(s)}
                    className="cursor-pointer"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="text-base font-extrabold text-white">
                            {s.code}
                          </span>
                          <span
                            className={`rounded px-2 py-0.5 text-[10px] font-bold ${
                              s.signal.startsWith("STRONG BUY")
                                ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/40"
                                : s.signal.startsWith("BUY ON WEAKNESS")
                                ? "bg-sky-500/20 text-sky-300 border border-sky-500/40"
                                : s.signal.startsWith("SPECULATIVE")
                                ? "bg-amber-500/20 text-amber-300 border border-amber-500/40"
                                : "bg-[#18181B] text-zinc-400"
                            }`}
                          >
                            {s.signal}
                          </span>
                        </div>
                        <p className="mt-0.5 font-mono tabular-nums text-[11px] text-zinc-400">
                          Score: <span className="font-bold text-white">{s.convictionScore}/100</span> •{" "}
                          {s.fundamental.status}
                        </p>
                      </div>

                      <div className="text-right font-mono tabular-nums">
                        <p className="text-base font-bold text-white">
                          Rp{s.price.toLocaleString("id-ID")}
                        </p>
                        <p
                          className={`text-xs font-semibold ${
                            s.changePct >= 0 ? "text-emerald-400" : "text-rose-400"
                          }`}
                        >
                          {s.changePct >= 0 ? "+" : ""}
                          {s.changePct.toFixed(2)}% (RS:{" "}
                          {s.relativeStrength >= 0 ? "+" : ""}
                          {s.relativeStrength.toFixed(2)}%)
                        </p>
                      </div>
                    </div>

                    {/* Pattern Badges */}
                    {s.patterns.length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-1">
                        {s.patterns.map((p) => (
                          <span
                            key={p}
                            className="rounded border border-indigo-500/30 bg-indigo-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-300"
                          >
                            {p}
                          </span>
                        ))}
                      </div>
                    )}

                    {/* Metrics Strip */}
                    <div className="mt-3 grid grid-cols-4 gap-1.5 rounded-md border border-[#27272A] bg-[#09090B] p-2 text-center font-mono tabular-nums text-[11px]">
                      <div>
                        <p className="text-[10px] text-zinc-500">Vol</p>
                        <p
                          className={`font-bold ${
                            s.volumeRatio >= 1.5 ? "text-amber-300" : "text-zinc-200"
                          }`}
                        >
                          {s.volumeRatio}x
                        </p>
                      </div>
                      <div>
                        <p className="text-[10px] text-zinc-500">PER</p>
                        <p className="font-bold text-zinc-200">
                          {s.fundamental.per ?? "N/A"}
                        </p>
                      </div>
                      <div>
                        <p className="text-[10px] text-zinc-500">PBV</p>
                        <p className="font-bold text-zinc-200">
                          {s.fundamental.pbv ?? "N/A"}
                        </p>
                      </div>
                      <div>
                        <p className="text-[10px] text-zinc-500">ROE</p>
                        <p className="font-bold text-zinc-200">
                          {s.fundamental.roe !== null ? `${s.fundamental.roe}%` : "N/A"}
                        </p>
                      </div>
                    </div>

                    {/* Entry / SL / TP1 / TP2 + Max Lot */}
                    <div className="mt-2 grid grid-cols-5 gap-1.5 font-mono tabular-nums text-[11px]">
                      <div className="rounded border border-[#27272A] bg-[#09090B] p-1.5 text-center">
                        <p className="text-[9px] text-zinc-500">ENTRY</p>
                        <p className="font-bold text-sky-300">{s.levels.entry}</p>
                      </div>
                      <div className="rounded border border-[#27272A] bg-[#09090B] p-1.5 text-center">
                        <p className="text-[9px] text-zinc-500">SL</p>
                        <p className="font-bold text-rose-400">{s.levels.stopLoss}</p>
                      </div>
                      <div className="rounded border border-[#27272A] bg-[#09090B] p-1.5 text-center">
                        <p className="text-[9px] text-zinc-500">TP1</p>
                        <p className="font-bold text-emerald-400">{s.levels.tp1}</p>
                      </div>
                      <div className="rounded border border-[#27272A] bg-[#09090B] p-1.5 text-center">
                        <p className="text-[9px] text-zinc-500">TP2</p>
                        <p className="font-bold text-emerald-300">{s.levels.tp2}</p>
                      </div>
                      <div className="rounded border border-[#27272A] bg-[#09090B] p-1.5 text-center">
                        <p className="text-[9px] text-zinc-500">MAX LOT</p>
                        <p className="font-bold text-amber-300">{maxLot}</p>
                      </div>
                    </div>
                  </div>

                  {/* News Accordion & Remove */}
                  <div className="mt-3 border-t border-[#27272A] pt-2.5">
                    <div className="flex items-center justify-between">
                      <button
                        onClick={() =>
                          setExpandedNews((prev) => ({
                            ...prev,
                            [s.ticker]: !prev[s.ticker],
                          }))
                        }
                        className="flex items-center gap-1.5 text-[11px] font-semibold text-zinc-300 hover:text-white"
                      >
                        <Newspaper className="h-3.5 w-3.5 text-sky-400" />
                        Berita Terbaru ({s.news.length})
                        {isNewsOpen ? (
                          <ChevronUp className="h-3.5 w-3.5" />
                        ) : (
                          <ChevronDown className="h-3.5 w-3.5" />
                        )}
                      </button>

                      <button
                        onClick={() => handleRemoveTicker(s.ticker)}
                        title="Hapus dari watchlist"
                        className="rounded p-1 text-zinc-500 hover:bg-[#18181B] hover:text-rose-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    {isNewsOpen && (
                      <div className="mt-2 space-y-1.5">
                        {s.news.length === 0 ? (
                          <p className="text-[11px] text-zinc-500">
                            Tidak ada berita terbaru.
                          </p>
                        ) : (
                          s.news.map((n, idx) => (
                            <a
                              key={idx}
                              href={n.link}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="flex items-start justify-between gap-2 rounded-md border border-[#27272A] bg-[#09090B] p-2 text-[11px] text-zinc-300 hover:text-sky-300"
                            >
                              <span className="line-clamp-2">{n.title}</span>
                              <ExternalLink className="mt-0.5 h-3 w-3 shrink-0 text-zinc-500" />
                            </a>
                          ))
                        )}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Footer Delay Note */}
        <footer className="rounded-md border border-[#27272A] bg-[#111113] px-4 py-2.5 text-center text-[11px] text-zinc-400">
          Catatan: Data saham IDX (`.JK`) dari Yahoo Finance memiliki delay ~10–15 menit saat jam bursa BEI. Klik kartu saham untuk membuka chart candlestick &amp; tesis lengkap.
        </footer>
      </div>
    </div>
  );
}
