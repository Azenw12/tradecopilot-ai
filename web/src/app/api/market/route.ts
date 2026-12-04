import { NextRequest, NextResponse } from "next/server";
import { analyzeMarket, Candle } from "@/lib/analyzer";

export const dynamic = "force-dynamic";
export const revalidate = 0;

const YAHOO_SYMBOL_MAP: Record<string, string> = {
  XAUUSD: "GC=F",
  BTCUSD: "BTC-USD",
  EURUSD: "EURUSD=X",
  GBPUSD: "GBPUSD=X",
  USDJPY: "USDJPY=X",
};

const YAHOO_INTERVAL_MAP: Record<string, { interval: string; range: string }> = {
  M5: { interval: "5m", range: "5d" },
  M15: { interval: "15m", range: "5d" },
  H1: { interval: "60m", range: "1mo" },
  H4: { interval: "1h", range: "3mo" },
};

const TWELVE_INTERVAL_MAP: Record<string, string> = {
  M5: "5min",
  M15: "15min",
  H1: "1h",
  H4: "4h",
};

function formatTwelveSymbol(symbol: string): string {
  if (symbol === "XAUUSD") return "XAU/USD";
  if (symbol === "BTCUSD") return "BTC/USD";
  if (symbol.length === 6) return `${symbol.slice(0, 3)}/${symbol.slice(3)}`;
  return symbol;
}

async function fetchTwelveData(symbol: string, timeframe: string): Promise<Candle[] | null> {
  const apiKey = process.env.TWELVEDATA_API_KEY;
  if (!apiKey) return null;

  const interval = TWELVE_INTERVAL_MAP[timeframe] || "15min";
  const tdSymbol = formatTwelveSymbol(symbol);
  const url = `https://api.twelvedata.com/time_series?symbol=${encodeURIComponent(
    tdSymbol
  )}&interval=${interval}&outputsize=180&apikey=${apiKey}`;

  const res = await fetch(url, { next: { revalidate: 15 } });
  if (!res.ok) return null;
  const json = await res.json();
  if (!Array.isArray(json.values)) return null;

  return json.values
    .map((v: Record<string, string>) => ({
      time: Math.floor(new Date(v.datetime.replace(" ", "T") + "Z").getTime() / 1000),
      open: parseFloat(v.open),
      high: parseFloat(v.high),
      low: parseFloat(v.low),
      close: parseFloat(v.close),
      volume: v.volume ? parseFloat(v.volume) : 0,
    }))
    .filter((c: Candle) => !Number.isNaN(c.close))
    .reverse();
}

async function fetchYahooFinance(symbol: string, timeframe: string): Promise<Candle[]> {
  const yfSymbol = YAHOO_SYMBOL_MAP[symbol] || "GC=F";
  const cfg = YAHOO_INTERVAL_MAP[timeframe] || YAHOO_INTERVAL_MAP.M15;
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(
    yfSymbol
  )}?interval=${cfg.interval}&range=${cfg.range}`;

  const res = await fetch(url, {
    headers: { "User-Agent": "Mozilla/5.0" },
    next: { revalidate: 15 },
  });

  if (!res.ok) {
    throw new Error(`Yahoo Finance returned ${res.status}`);
  }

  const json = await res.json();
  const result = json?.chart?.result?.[0];
  if (!result) throw new Error("No chart data from Yahoo Finance");

  const timestamps: number[] = result.timestamp || [];
  const quote = result.indicators?.quote?.[0] || {};
  const candles: Candle[] = [];

  for (let i = 0; i < timestamps.length; i++) {
    const open = quote.open?.[i];
    const high = quote.high?.[i];
    const low = quote.low?.[i];
    const close = quote.close?.[i];
    if (
      open == null ||
      high == null ||
      low == null ||
      close == null ||
      Number.isNaN(close)
    ) {
      continue;
    }
    candles.push({
      time: timestamps[i],
      open: Number(open),
      high: Number(high),
      low: Number(low),
      close: Number(close),
      volume: quote.volume?.[i] ? Number(quote.volume[i]) : 0,
    });
  }

  return candles.slice(-180);
}

async function fetchSpotGoldPrice(): Promise<{
  price: number | null;
  source?: string;
  error?: string;
}> {
  const errs: string[] = [];

  // Source 1: gold-api.com
  try {
    const res = await fetch("https://api.gold-api.com/price/XAU", {
      cache: "no-store",
      headers: { "User-Agent": "Mozilla/5.0" },
    });
    if (res.ok) {
      const data = await res.json();
      const price = Number(data?.price);
      if (!Number.isNaN(price) && price > 1000) {
        return { price, source: "gold_api_spot" };
      }
      errs.push("goldapi_invalid");
    } else {
      errs.push(`goldapi_${res.status}`);
    }
  } catch {
    errs.push("goldapi_err");
  }

  // Source 2: goldprice.org
  try {
    const res = await fetch("https://data-asg.goldprice.org/dbXRates/USD", {
      cache: "no-store",
      headers: { "User-Agent": "Mozilla/5.0" },
    });
    if (res.ok) {
      const data = await res.json();
      const price = Number(data?.items?.[0]?.xauPrice);
      if (!Number.isNaN(price) && price > 1000) {
        return { price, source: "goldprice_spot" };
      }
      errs.push("goldprice_invalid");
    } else {
      errs.push(`goldprice_${res.status}`);
    }
  } catch {
    errs.push("goldprice_err");
  }

  return { price: null, error: errs.join(",") || "spot_err" };
}

const round2 = (v: number) => Math.round(v * 100) / 100;

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const symbol = (searchParams.get("symbol") || "XAUUSD").toUpperCase();
  const timeframe = (searchParams.get("timeframe") || "M15").toUpperCase();

  try {
    let source = "twelvedata";
    let candles = await fetchTwelveData(symbol, timeframe);

    if (!candles || candles.length < 30) {
      source = "yahoo_finance";
      candles = await fetchYahooFinance(symbol, timeframe);
    }

    if (symbol === "XAUUSD" && candles.length > 0) {
      const spot = await fetchSpotGoldPrice();
      if (spot.price !== null && spot.source) {
        const offset = spot.price - candles[candles.length - 1].close;
        candles = candles.map((c) => ({
          ...c,
          open: round2(c.open + offset),
          high: round2(c.high + offset),
          low: round2(c.low + offset),
          close: round2(c.close + offset),
        }));
        source = spot.source;
      } else {
        source = `${source} (${spot.error || "spot_err"})`;
      }
    }

    const analysis = analyzeMarket(symbol, timeframe, candles);

    return NextResponse.json({
      ok: true,
      source,
      candles,
      analysis,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to load market data";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
