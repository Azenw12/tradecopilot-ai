import { NextRequest, NextResponse } from "next/server";
import { analyzeMarket, Candle } from "@/lib/analyzer";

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

const BINANCE_INTERVAL_MAP: Record<string, string> = {
  M5: "5m",
  M15: "15m",
  H1: "1h",
  H4: "4h",
};

async function fetchSpotGoldCandles(timeframe: string): Promise<Candle[] | null> {
  try {
    const interval = BINANCE_INTERVAL_MAP[timeframe] || "15m";
    const url = `https://api.binance.vision/api/v3/klines?symbol=PAXGUSDT&interval=${interval}&limit=200`;
    const res = await fetch(url, {
      headers: { "User-Agent": "Mozilla/5.0" },
      next: { revalidate: 15 },
    });
    if (!res.ok) return null;
    const rows = await res.json();
    if (!Array.isArray(rows)) return null;

    return rows
      .map((r: unknown[]) => ({
        time: Math.floor(Number(r[0]) / 1000),
        open: parseFloat(String(r[1])),
        high: parseFloat(String(r[2])),
        low: parseFloat(String(r[3])),
        close: parseFloat(String(r[4])),
        volume: parseFloat(String(r[5])) || 0,
      }))
      .filter((c: Candle) => !Number.isNaN(c.close));
  } catch {
    return null;
  }
}

async function fetchSwissquoteXauMid(): Promise<number | null> {
  try {
    const res = await fetch(
      "https://forex-data-feed.swissquote.com/public-quotes/bbo/instrument/XAU/USD",
      { next: { revalidate: 10 } }
    );
    if (!res.ok) return null;
    const json = await res.json();
    const prices = json?.[0]?.spreadProfilePrices?.[0];
    if (!prices) return null;
    const bid = Number(prices.bid);
    const ask = Number(prices.ask);
    if (Number.isNaN(bid) || Number.isNaN(ask)) return null;
    return (bid + ask) / 2;
  } catch {
    return null;
  }
}

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const symbol = (searchParams.get("symbol") || "XAUUSD").toUpperCase();
  const timeframe = (searchParams.get("timeframe") || "M15").toUpperCase();

  try {
    let source = "twelvedata";
    let candles = await fetchTwelveData(symbol, timeframe);

    if ((!candles || candles.length < 30) && symbol === "XAUUSD") {
      const spotCandles = await fetchSpotGoldCandles(timeframe);
      if (spotCandles && spotCandles.length >= 30) {
        const sqMid = await fetchSwissquoteXauMid();
        if (sqMid !== null) {
          const offset = sqMid - spotCandles[spotCandles.length - 1].close;
          candles = spotCandles.map((c) => ({
            ...c,
            open: c.open + offset,
            high: c.high + offset,
            low: c.low + offset,
            close: c.close + offset,
          }));
          source = "swissquote_spot";
        } else {
          candles = spotCandles;
          source = "binance_vision_paxg";
        }
      }
    }

    if (!candles || candles.length < 30) {
      source = "yahoo_finance";
      candles = await fetchYahooFinance(symbol, timeframe);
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
