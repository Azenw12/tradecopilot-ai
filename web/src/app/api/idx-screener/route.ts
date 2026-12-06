import { NextRequest, NextResponse } from "next/server";

export const dynamic = "force-dynamic";
export const revalidate = 0;

const DEFAULT_WATCHLIST = [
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

export interface NewsItem {
  title: string;
  link: string;
  pubDate: string;
  sentiment: "POSITIVE" | "NEGATIVE" | "NEUTRAL";
}

export interface IdxStockAnalysis {
  ticker: string;
  code: string;
  price: number;
  changePct: number;
  relativeStrength: number;
  volumeRatio: number;
  rsi14: number;
  emaAlignment: "BULLISH" | "BEARISH" | "MIXED";
  fundamental: {
    per: number | null;
    pbv: number | null;
    roe: number | null;
    der: number | null;
    status: "SEHAT / UNDERVALUED" | "NETRAL" | "SPEKULATIF";
  };
  levels: {
    entry: number;
    stopLoss: number;
    tp1: number;
    tp2: number;
  };
  news: NewsItem[];
  newsSentimentScore: number;
  convictionScore: number;
  signal:
    | "STRONG BUY / ROTASI SEKTOR"
    | "BUY ON WEAKNESS (DEMAND)"
    | "SPECULATIVE SCALP"
    | "WAIT / HINDARI";
}

function calcEma(values: number[], period: number): number {
  if (values.length === 0) return 0;
  const k = 2 / (period + 1);
  let ema = values[0];
  for (let i = 1; i < values.length; i++) {
    ema = values[i] * k + ema * (1 - k);
  }
  return ema;
}

function calcRsi(closes: number[], period = 14): number {
  if (closes.length <= period) return 50;
  let gains = 0;
  let losses = 0;
  for (let i = closes.length - period; i < closes.length; i++) {
    const diff = closes[i] - closes[i - 1];
    if (diff >= 0) gains += diff;
    else losses += Math.abs(diff);
  }
  const avgGain = gains / period;
  const avgLoss = losses / period;
  if (avgLoss === 0) return 100;
  const rs = avgGain / avgLoss;
  return Math.round((100 - 100 / (1 + rs)) * 10) / 10;
}

async function fetchYahooDaily(symbol: string) {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(
    symbol
  )}?interval=1d&range=6mo`;
  const res = await fetch(url, {
    cache: "no-store",
    headers: { "User-Agent": "Mozilla/5.0" },
  });
  if (!res.ok) return null;
  const json = await res.json();
  const result = json?.chart?.result?.[0];
  if (!result) return null;

  const quote = result.indicators?.quote?.[0] || {};
  const closes: number[] = [];
  const highs: number[] = [];
  const lows: number[] = [];
  const volumes: number[] = [];

  const len = (result.timestamp || []).length;
  for (let i = 0; i < len; i++) {
    const c = quote.close?.[i];
    const h = quote.high?.[i];
    const l = quote.low?.[i];
    const v = quote.volume?.[i] ?? 0;
    if (c == null || h == null || l == null || Number.isNaN(c)) continue;
    closes.push(Number(c));
    highs.push(Number(h));
    lows.push(Number(l));
    volumes.push(Number(v));
  }

  if (closes.length < 2) return null;
  const lastClose = closes[closes.length - 1];
  const prevClose = closes[closes.length - 2];
  const changePct = prevClose > 0 ? ((lastClose - prevClose) / prevClose) * 100 : 0;

  return { closes, highs, lows, volumes, lastClose, changePct };
}

async function fetchFundamentals(symbol: string) {
  try {
    const url = `https://query1.finance.yahoo.com/v10/finance/quoteSummary/${encodeURIComponent(
      symbol
    )}?modules=defaultKeyStatistics,financialData`;
    const res = await fetch(url, {
      cache: "no-store",
      headers: { "User-Agent": "Mozilla/5.0" },
    });
    if (!res.ok) return null;
    const json = await res.json();
    const resObj = json?.quoteSummary?.result?.[0];
    if (!resObj) return null;

    const stats = resObj.defaultKeyStatistics || {};
    const fin = resObj.financialData || {};

    const per =
      typeof stats.forwardPE?.raw === "number"
        ? Math.round(stats.forwardPE.raw * 10) / 10
        : typeof stats.trailingPE?.raw === "number"
        ? Math.round(stats.trailingPE.raw * 10) / 10
        : null;
    const pbv =
      typeof stats.priceToBook?.raw === "number"
        ? Math.round(stats.priceToBook.raw * 100) / 100
        : null;
    const roe =
      typeof fin.returnOnEquity?.raw === "number"
        ? Math.round(fin.returnOnEquity.raw * 1000) / 10
        : null;
    const der =
      typeof fin.debtToEquity?.raw === "number"
        ? Math.round((fin.debtToEquity.raw / 100) * 100) / 100
        : null;

    return { per, pbv, roe, der };
  } catch {
    return null;
  }
}

const POSITIVE_KW = [
  "laba",
  "naik",
  "akuisisi",
  "dividen",
  "ekspansi",
  "rebound",
  "untung",
  "melonjak",
  "buyback",
  "kontrak",
  "proyek",
  "cuan",
];
const NEGATIVE_KW = [
  "rugi",
  "turun",
  "anjlok",
  "utang",
  "suspend",
  "gagal",
  "merosot",
  "koreksi",
  "pkpu",
  "bangkrut",
];

async function fetchGoogleNews(code: string): Promise<NewsItem[]> {
  try {
    const url = `https://news.google.com/rss/search?q=${encodeURIComponent(
      `${code} saham IDX`
    )}&hl=id&gl=ID&ceid=ID:id`;
    const res = await fetch(url, {
      cache: "no-store",
      headers: { "User-Agent": "Mozilla/5.0" },
    });
    if (!res.ok) return [];
    const xml = await res.text();
    const items: NewsItem[] = [];
    const itemRegex = /<item>([\s\S]*?)<\/item>/g;
    let match: RegExpExecArray | null;
    while ((match = itemRegex.exec(xml)) !== null && items.length < 3) {
      const block = match[1];
      const titleMatch = block.match(/<title><!\[CDATA\[([\s\S]*?)\]\]><\/title>|<title>([\s\S]*?)<\/title>/);
      const linkMatch = block.match(/<link>([\s\S]*?)<\/link>/);
      const dateMatch = block.match(/<pubDate>([\s\S]*?)<\/pubDate>/);
      const title = (titleMatch?.[1] || titleMatch?.[2] || "").trim();
      const link = (linkMatch?.[1] || "").trim();
      const pubDate = (dateMatch?.[1] || "").trim();
      if (!title) continue;

      const lower = title.toLowerCase();
      const posHits = POSITIVE_KW.filter((k) => lower.includes(k)).length;
      const negHits = NEGATIVE_KW.filter((k) => lower.includes(k)).length;
      const sentiment: NewsItem["sentiment"] =
        posHits > negHits ? "POSITIVE" : negHits > posHits ? "NEGATIVE" : "NEUTRAL";

      items.push({ title, link, pubDate, sentiment });
    }
    return items;
  } catch {
    return [];
  }
}

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const rawTickers = searchParams.get("tickers");
  const tickers = rawTickers
    ? rawTickers
        .split(",")
        .map((t) => t.trim().toUpperCase())
        .filter(Boolean)
        .map((t) => (t.endsWith(".JK") ? t : `${t}.JK`))
    : DEFAULT_WATCHLIST;

  try {
    const ihsgData = await fetchYahooDaily("^JKSE");
    const ihsgChangePct = ihsgData
      ? Math.round(ihsgData.changePct * 100) / 100
      : 0;
    const marketRegime =
      ihsgChangePct < -0.5
        ? "IHSG BERDARAH — MODE SELEKTIF"
        : "IHSG HIJAU / KONDUSIF";

    const results = await Promise.all(
      tickers.map(async (ticker): Promise<IdxStockAnalysis | null> => {
        const code = ticker.replace(".JK", "");
        const [daily, fund, news] = await Promise.all([
          fetchYahooDaily(ticker),
          fetchFundamentals(ticker),
          fetchGoogleNews(code),
        ]);

        if (!daily) return null;

        const { closes, highs, lows, volumes, lastClose, changePct } = daily;
        const rs = Math.round((changePct - ihsgChangePct) * 100) / 100;

        // Volume spike
        const recentVols = volumes.slice(-21, -1);
        const avgVol20 =
          recentVols.length > 0
            ? recentVols.reduce((a, b) => a + b, 0) / recentVols.length
            : 1;
        const todayVol = volumes[volumes.length - 1] || 0;
        const volumeRatio =
          avgVol20 > 0 ? Math.round((todayVol / avgVol20) * 100) / 100 : 1;

        // EMAs & RSI
        const ema20 = calcEma(closes, 20);
        const ema50 = calcEma(closes, 50);
        const ema200 = calcEma(closes, Math.min(200, closes.length));
        const emaAlignment: "BULLISH" | "BEARISH" | "MIXED" =
          lastClose > ema20 && ema20 > ema50
            ? "BULLISH"
            : lastClose < ema20 && ema20 < ema50
            ? "BEARISH"
            : "MIXED";
        const rsi14 = calcRsi(closes, 14);

        // Support / Resistance (20-day window)
        const recentLows = lows.slice(-20);
        const recentHighs = highs.slice(-20);
        const support = Math.min(...recentLows);
        const resistance = Math.max(...recentHighs);
        const entry = Math.round(Math.max(support, lastClose * 0.985));
        const stopLoss = Math.round(support * 0.97);
        const risk = Math.max(1, entry - stopLoss);
        const tp1 = Math.round(Math.max(resistance, entry + risk * 1.5));
        const tp2 = Math.round(entry + risk * 3.0);

        // Fundamental classification
        const per = fund?.per ?? null;
        const pbv = fund?.pbv ?? null;
        const roe = fund?.roe ?? null;
        const der = fund?.der ?? null;

        let fundScore = 50;
        if (per !== null && per > 0 && per <= 15) fundScore += 15;
        else if (per !== null && per > 30) fundScore -= 10;
        if (pbv !== null && pbv > 0 && pbv <= 1.5) fundScore += 15;
        if (roe !== null && roe >= 12) fundScore += 15;
        if (der !== null && der <= 1.0) fundScore += 5;
        fundScore = Math.max(0, Math.min(100, fundScore));

        const fundStatus: IdxStockAnalysis["fundamental"]["status"] =
          fundScore >= 70
            ? "SEHAT / UNDERVALUED"
            : fundScore >= 45
            ? "NETRAL"
            : "SPEKULATIF";

        // Technical & Volume Score (0-100)
        let techScore = 40;
        if (emaAlignment === "BULLISH") techScore += 25;
        else if (emaAlignment === "MIXED") techScore += 10;
        if (volumeRatio >= 1.5) techScore += 20;
        else if (volumeRatio >= 1.1) techScore += 10;
        if (rsi14 >= 40 && rsi14 <= 68) techScore += 15;
        else if (rsi14 < 35) techScore += 10; // oversold demand
        if (lastClose > ema200) techScore += 5;
        techScore = Math.max(0, Math.min(100, techScore));

        // Relative Strength Score (0-100)
        const rsScore = Math.max(0, Math.min(100, 50 + rs * 10));

        // News Sentiment Score (0-100)
        let newsScore = 50;
        for (const n of news) {
          if (n.sentiment === "POSITIVE") newsScore += 15;
          if (n.sentiment === "NEGATIVE") newsScore -= 15;
        }
        newsScore = Math.max(0, Math.min(100, newsScore));

        const convictionScore = Math.round(
          techScore * 0.35 + rsScore * 0.25 + fundScore * 0.25 + newsScore * 0.15
        );

        const signal: IdxStockAnalysis["signal"] =
          convictionScore >= 72
            ? "STRONG BUY / ROTASI SEKTOR"
            : convictionScore >= 58
            ? "BUY ON WEAKNESS (DEMAND)"
            : convictionScore >= 44
            ? "SPECULATIVE SCALP"
            : "WAIT / HINDARI";

        return {
          ticker,
          code,
          price: Math.round(lastClose),
          changePct: Math.round(changePct * 100) / 100,
          relativeStrength: rs,
          volumeRatio,
          rsi14,
          emaAlignment,
          fundamental: {
            per,
            pbv,
            roe,
            der,
            status: fundStatus,
          },
          levels: {
            entry,
            stopLoss,
            tp1,
            tp2,
          },
          news,
          newsSentimentScore: newsScore,
          convictionScore,
          signal,
        };
      })
    );

    const stocks = results
      .filter((r): r is IdxStockAnalysis => r !== null)
      .sort((a, b) => b.convictionScore - a.convictionScore);

    return NextResponse.json({
      ok: true,
      ihsgChangePct,
      marketRegime,
      stocks,
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to load IDX screener";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
