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

const SECTOR_MAP: Record<string, { sector: string; group: string }> = {
  BUMI: { sector: "Energi / Batu Bara", group: "Grup Bakrie & Salim" },
  BRMS: { sector: "Emas & Mineral", group: "Grup Bakrie" },
  DEWA: { sector: "Jasa Pertambangan", group: "Grup Bakrie" },
  GTSI: { sector: "Energi / LNG Shipping", group: "Grup Humpuss" },
  COAL: { sector: "Energi / Batu Bara", group: "Independen / Trading" },
  ACES: { sector: "Konsumer / Ritel", group: "Grup Kawan Lama" },
  KRAS: { sector: "Infrastruktur / Baja", group: "BUMN (Mind ID / Danantara)" },
  FUTR: { sector: "Energi Terbarukan", group: "Independen / Spekulatif" },
  ANTM: { sector: "Emas & Nikel", group: "BUMN (MIND ID)" },
  ADRO: { sector: "Energi / Batu Bara", group: "Grup Adaro (Boy Thohir)" },
  PTBA: { sector: "Energi / Batu Bara", group: "BUMN (MIND ID)" },
  BBCA: { sector: "Perbankan", group: "Grup Djarum" },
  TLKM: { sector: "Infrastruktur / Telko", group: "BUMN" },
  BMRI: { sector: "Perbankan", group: "BUMN" },
  BBRI: { sector: "Perbankan", group: "BUMN" },
};

export interface NewsItem {
  title: string;
  link: string;
  pubDate: string;
  sentiment: "POSITIVE" | "NEGATIVE" | "NEUTRAL";
}

export interface IdxCandle {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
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
  patterns: string[];
  avgVol20: number;
  dailyVolatilityPct: number;
  candles: IdxCandle[];
  fundamental: {
    per: number | null;
    pbv: number | null;
    roe: number | null;
    der: number | null;
    marketCap: number | null;
    dividendYield: number | null;
    week52High: number | null;
    week52Low: number | null;
    status: "SEHAT / UNDERVALUED" | "NETRAL" | "SPEKULATIF";
  };
  levels: {
    entry: number;
    stopLoss: number;
    tp1: number;
    tp2: number;
  };
  thesis: {
    technical: string;
    sectorCatalyst: string;
    smartMoney: string;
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

function detectPatterns(
  candles: IdxCandle[],
  ema20: number,
  ema50: number,
  volumeRatio: number
): string[] {
  const patterns: string[] = [];
  if (candles.length < 20) return patterns;

  const recent = candles.slice(-20);
  const last = recent[recent.length - 1];
  const prev = recent[recent.length - 2];

  // Golden Cross EMA20/50
  if (ema20 > ema50 && last.close > ema20) {
    patterns.push("Golden Cross EMA20/50");
  }

  // Volume Accumulation Spike
  if (volumeRatio >= 1.5 && last.close >= last.open) {
    patterns.push("Volume Accumulation Spike");
  }

  // Bullish FVG (3-candle gap)
  for (let i = Math.max(2, candles.length - 6); i < candles.length; i++) {
    if (candles[i].low > candles[i - 2].high) {
      patterns.push("Bullish FVG");
      break;
    }
  }

  // Rally-Base-Rally (RBR Demand)
  if (
    prev.close > prev.open &&
    Math.abs(prev.close - prev.open) < prev.open * 0.015 &&
    last.close > last.open &&
    last.close > prev.high
  ) {
    patterns.push("Rally-Base-Rally (RBR Demand)");
  }

  // Double Bottom (2 lows within 2% in last 20 days)
  const lows = recent.map((c) => c.low);
  const minLow = Math.min(...lows);
  const nearMinCount = lows.filter((l) => l <= minLow * 1.02).length;
  if (nearMinCount >= 2 && last.close > minLow * 1.03) {
    patterns.push("Double Bottom");
  }

  // Ascending Triangle (higher lows + flat resistance)
  const firstHalfLow = Math.min(...lows.slice(0, 10));
  const secondHalfLow = Math.min(...lows.slice(10));
  if (secondHalfLow > firstHalfLow * 1.015 && last.close >= ema20) {
    patterns.push("Ascending Triangle");
  }

  // Bullish Flag
  if (last.close > ema20 && ema20 > ema50 && last.close < Math.max(...recent.map((c) => c.high))) {
    patterns.push("Bullish Flag");
  }

  return patterns.slice(0, 3);
}

async function fetchYahooDaily(symbol: string) {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(
    symbol
  )}?interval=1d&range=1y`;
  const res = await fetch(url, {
    cache: "no-store",
    headers: { "User-Agent": "Mozilla/5.0" },
  });
  if (!res.ok) return null;
  const json = await res.json();
  const result = json?.chart?.result?.[0];
  if (!result) return null;

  const timestamps: number[] = result.timestamp || [];
  const quote = result.indicators?.quote?.[0] || {};
  const candles: IdxCandle[] = [];
  const volumes: number[] = [];

  for (let i = 0; i < timestamps.length; i++) {
    const o = quote.open?.[i];
    const h = quote.high?.[i];
    const l = quote.low?.[i];
    const c = quote.close?.[i];
    const v = quote.volume?.[i] ?? 0;
    if (o == null || h == null || l == null || c == null || Number.isNaN(c)) continue;
    candles.push({
      time: timestamps[i],
      open: Number(o),
      high: Number(h),
      low: Number(l),
      close: Number(c),
    });
    volumes.push(Number(v));
  }

  if (candles.length < 2) return null;
  const lastClose = candles[candles.length - 1].close;
  const prevClose = candles[candles.length - 2].close;
  const changePct = prevClose > 0 ? ((lastClose - prevClose) / prevClose) * 100 : 0;

  return { candles, volumes, lastClose, changePct };
}

async function fetchFundamentals(symbol: string) {
  let per: number | null = null;
  let pbv: number | null = null;
  let roe: number | null = null;
  let der: number | null = null;
  let marketCap: number | null = null;
  let dividendYield: number | null = null;
  let week52High: number | null = null;
  let week52Low: number | null = null;

  // Try v7/finance/quote first (fast & reliable)
  try {
    const qUrl = `https://query1.finance.yahoo.com/v7/finance/quote?symbols=${encodeURIComponent(
      symbol
    )}`;
    const qRes = await fetch(qUrl, {
      cache: "no-store",
      headers: { "User-Agent": "Mozilla/5.0" },
    });
    if (qRes.ok) {
      const qJson = await qRes.json();
      const q = qJson?.quoteResponse?.result?.[0];
      if (q) {
        if (typeof q.trailingPE === "number") per = Math.round(q.trailingPE * 10) / 10;
        else if (typeof q.forwardPE === "number") per = Math.round(q.forwardPE * 10) / 10;
        if (typeof q.priceToBook === "number") pbv = Math.round(q.priceToBook * 100) / 100;
        if (typeof q.marketCap === "number") marketCap = q.marketCap;
        if (typeof q.trailingAnnualDividendYield === "number") {
          dividendYield = Math.round(q.trailingAnnualDividendYield * 1000) / 10;
        }
        if (typeof q.fiftyTwoWeekHigh === "number") week52High = Math.round(q.fiftyTwoWeekHigh);
        if (typeof q.fiftyTwoWeekLow === "number") week52Low = Math.round(q.fiftyTwoWeekLow);
      }
    }
  } catch {
    // ignore
  }

  // Fallback / enrich with v10/finance/quoteSummary
  try {
    const url = `https://query1.finance.yahoo.com/v10/finance/quoteSummary/${encodeURIComponent(
      symbol
    )}?modules=defaultKeyStatistics,financialData`;
    const res = await fetch(url, {
      cache: "no-store",
      headers: { "User-Agent": "Mozilla/5.0" },
    });
    if (res.ok) {
      const json = await res.json();
      const resObj = json?.quoteSummary?.result?.[0];
      if (resObj) {
        const stats = resObj.defaultKeyStatistics || {};
        const fin = resObj.financialData || {};
        if (per === null && typeof stats.forwardPE?.raw === "number") {
          per = Math.round(stats.forwardPE.raw * 10) / 10;
        }
        if (pbv === null && typeof stats.priceToBook?.raw === "number") {
          pbv = Math.round(stats.priceToBook.raw * 100) / 100;
        }
        if (typeof fin.returnOnEquity?.raw === "number") {
          roe = Math.round(fin.returnOnEquity.raw * 1000) / 10;
        }
        if (typeof fin.debtToEquity?.raw === "number") {
          der = Math.round((fin.debtToEquity.raw / 100) * 100) / 100;
        }
      }
    }
  } catch {
    // ignore
  }

  return { per, pbv, roe, der, marketCap, dividendYield, week52High, week52Low };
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
      const titleMatch = block.match(
        /<title><!\[CDATA\[([\s\S]*?)\]\]><\/title>|<title>([\s\S]*?)<\/title>/
      );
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

        const { candles, volumes, lastClose, changePct } = daily;
        const closes = candles.map((c) => c.close);
        const highs = candles.map((c) => c.high);
        const lows = candles.map((c) => c.low);
        const rs = Math.round((changePct - ihsgChangePct) * 100) / 100;

        const recentVols = volumes.slice(-21, -1);
        const avgVol20 =
          recentVols.length > 0
            ? recentVols.reduce((a, b) => a + b, 0) / recentVols.length
            : 1;
        const todayVol = volumes[volumes.length - 1] || 0;
        const volumeRatio =
          avgVol20 > 0 ? Math.round((todayVol / avgVol20) * 100) / 100 : 1;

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
        const patterns = detectPatterns(candles, ema20, ema50, volumeRatio);

        // 52W Low / High from up to 252 daily candles
        const candles252 = candles.slice(-252);
        const computed52wLow = Math.round(Math.min(...candles252.map((c) => c.low)));
        const computed52wHigh = Math.round(Math.max(...candles252.map((c) => c.high)));
        if (fund.week52Low === null) fund.week52Low = computed52wLow;
        if (fund.week52High === null) fund.week52High = computed52wHigh;

        // 14-day daily volatility % (ATR / close)
        const atrSlice = candles.slice(-14);
        const avgRange =
          atrSlice.length > 0
            ? atrSlice.reduce((sum, c) => sum + (c.high - c.low), 0) / atrSlice.length
            : 0;
        const dailyVolatilityPct =
          lastClose > 0 ? Math.round((avgRange / lastClose) * 1000) / 10 : 0;

        const recentLows = lows.slice(-20);
        const recentHighs = highs.slice(-20);
        const support = Math.min(...recentLows);
        const resistance = Math.max(...recentHighs);
        const entry = Math.round(Math.max(support, lastClose * 0.985));
        const stopLoss = Math.round(support * 0.97);
        const risk = Math.max(1, entry - stopLoss);
        const tp1 = Math.round(Math.max(resistance, entry + risk * 1.0));
        const tp2 = Math.round(entry + risk * 2.0);

        let fundScore = 50;
        if (fund.per !== null && fund.per > 0 && fund.per <= 15) fundScore += 15;
        else if (fund.per !== null && fund.per > 30) fundScore -= 10;
        if (fund.pbv !== null && fund.pbv > 0 && fund.pbv <= 1.5) fundScore += 15;
        if (fund.roe !== null && fund.roe >= 12) fundScore += 15;
        if (fund.der !== null && fund.der <= 1.0) fundScore += 5;
        fundScore = Math.max(0, Math.min(100, fundScore));

        const fundStatus: IdxStockAnalysis["fundamental"]["status"] =
          fundScore >= 70
            ? "SEHAT / UNDERVALUED"
            : fundScore >= 45
            ? "NETRAL"
            : "SPEKULATIF";

        let techScore = 40;
        if (emaAlignment === "BULLISH") techScore += 25;
        else if (emaAlignment === "MIXED") techScore += 10;
        if (volumeRatio >= 1.5) techScore += 20;
        else if (volumeRatio >= 1.1) techScore += 10;
        if (rsi14 >= 40 && rsi14 <= 68) techScore += 15;
        else if (rsi14 < 35) techScore += 10;
        if (lastClose > ema200) techScore += 5;
        techScore = Math.max(0, Math.min(100, techScore));

        const rsScore = Math.max(0, Math.min(100, 50 + rs * 10));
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

        const meta = SECTOR_MAP[code] || {
          sector: "Sektor Umum BEI",
          group: "Independen / Publik",
        };

        const thesis = {
          technical: `Struktur ${emaAlignment} dengan RSI(14) di ${rsi14}. ${
            patterns.length > 0
              ? `Terdeteksi pola: ${patterns.join(", ")}.`
              : "Harga bergerak di sekitar area demand 20-hari."
          } Support terdekat di Rp${Math.round(support).toLocaleString("id-ID")}.`,
          sectorCatalyst: `Sektor ${meta.sector}. ${
            news.length > 0
              ? `Katalis terbaru: "${news[0].title}".`
              : "Belum ada katalis berita signifikan hari ini."
          }`,
          smartMoney: `Afiliasi: ${meta.group}. Volume Ratio ${volumeRatio}x rata-rata 20 hari (${
            volumeRatio >= 1.5 && changePct >= 0
              ? "Indikasi Akumulasi Bandar"
              : volumeRatio >= 1.5 && changePct < 0
              ? "Waspada Distribusi"
              : "Aliran Normal"
          }).`,
        };

        return {
          ticker,
          code,
          price: Math.round(lastClose),
          changePct: Math.round(changePct * 100) / 100,
          relativeStrength: rs,
          volumeRatio,
          rsi14,
          emaAlignment,
          patterns,
          avgVol20: Math.round(avgVol20),
          dailyVolatilityPct,
          candles,
          fundamental: {
            ...fund,
            status: fundStatus,
          },
          levels: {
            entry,
            stopLoss,
            tp1,
            tp2,
          },
          thesis,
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
