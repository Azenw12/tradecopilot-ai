import { NextRequest, NextResponse } from "next/server";
import { analyzeMarket, Candle } from "@/lib/analyzer";

export const dynamic = "force-dynamic";
export const revalidate = 0;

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

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const symbol = (searchParams.get("symbol") || "XAUUSD").toUpperCase();
  const timeframe = (searchParams.get("timeframe") || "M15").toUpperCase();

  const apiKey =
    process.env.TWELVE_DATA_API_KEY || process.env.TWELVEDATA_API_KEY;
  if (!apiKey) {
    return NextResponse.json(
      { ok: false, error: "TWELVE_DATA_API_KEY is not configured" },
      { status: 500 }
    );
  }

  const interval = TWELVE_INTERVAL_MAP[timeframe] || "15min";
  const tdSymbol = formatTwelveSymbol(symbol);
  const url = `https://api.twelvedata.com/time_series?symbol=${encodeURIComponent(
    tdSymbol
  )}&interval=${interval}&outputsize=300&timezone=Asia/Jakarta&apikey=${apiKey}`;

  try {
    const res = await fetch(url, { cache: "no-store" });
    if (!res.ok) {
      return NextResponse.json(
        { ok: false, error: `Twelve Data HTTP ${res.status}` },
        { status: res.status }
      );
    }

    const json = await res.json();
    if (json.status === "error" || !Array.isArray(json.values)) {
      return NextResponse.json(
        { ok: false, error: json.message || "No time_series data from Twelve Data" },
        { status: 502 }
      );
    }

    const candles: Candle[] = json.values
      .map((v: Record<string, string>) => ({
        time: Math.floor(
          new Date(v.datetime.replace(" ", "T") + "+07:00").getTime() / 1000
        ),
        open: parseFloat(v.open),
        high: parseFloat(v.high),
        low: parseFloat(v.low),
        close: parseFloat(v.close),
        volume: v.volume ? parseFloat(v.volume) : 0,
      }))
      .filter((c: Candle) => !Number.isNaN(c.close))
      .reverse();

    const analysis = analyzeMarket(symbol, timeframe, candles);

    return NextResponse.json({
      ok: true,
      source: "twelvedata",
      candles,
      analysis,
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to fetch Twelve Data";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
