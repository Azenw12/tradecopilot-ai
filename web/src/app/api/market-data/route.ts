import { NextRequest, NextResponse } from "next/server";
import { analyzeMarket, Candle, SmcAnalysis } from "@/lib/analyzer";

export const dynamic = "force-dynamic";
export const revalidate = 0;

const marketCache = new Map<
  string,
  { ts: number; candles: Candle[]; analysis: SmcAnalysis }
>();
const inFlightRequests = new Map<
  string,
  Promise<{ ok: boolean; status: number; source?: string; candles?: Candle[]; analysis?: SmcAnalysis; error?: string }>
>();

function getCacheTtl(timeframe: string): number {
  return timeframe === "H1" || timeframe === "H4" ? 300_000 : 60_000;
}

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
  const cacheKey = `${symbol}_${interval}`;
  const ttl = getCacheTtl(timeframe);
  const cached = marketCache.get(cacheKey);
  if (cached && Date.now() - cached.ts < ttl) {
    return NextResponse.json({
      ok: true,
      source: "twelvedata_cache",
      candles: cached.candles,
      analysis: cached.analysis,
    });
  }

  let pending = inFlightRequests.get(cacheKey);
  if (!pending) {
    const url = `https://api.twelvedata.com/time_series?symbol=${encodeURIComponent(
      tdSymbol
    )}&interval=${interval}&outputsize=300&timezone=Asia/Jakarta&apikey=${apiKey}`;

    pending = (async () => {
      try {
        const res = await fetch(url, { cache: "no-store" });
        if (!res.ok) {
          if (cached) {
            return {
              ok: true,
              status: 200,
              source: "twelvedata_stale_cache",
              candles: cached.candles,
              analysis: cached.analysis,
            };
          }
          return {
            ok: false,
            status: res.status,
            error:
              res.status === 429
                ? "API Limit — coba refresh 30 detik lagi"
                : `Twelve Data HTTP ${res.status}`,
          };
        }

        const json = await res.json();
        if (json.status === "error" || json.code === 429 || !Array.isArray(json.values)) {
          if (cached) {
            return {
              ok: true,
              status: 200,
              source: "twelvedata_stale_cache",
              candles: cached.candles,
              analysis: cached.analysis,
            };
          }
          return {
            ok: false,
            status: json.code === 429 ? 429 : 502,
            error:
              json.code === 429
                ? "API Limit — coba refresh 30 detik lagi"
                : json.message || "No time_series data from Twelve Data",
          };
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
        marketCache.set(cacheKey, { ts: Date.now(), candles, analysis });

        return {
          ok: true,
          status: 200,
          source: "twelvedata",
          candles,
          analysis,
        };
      } catch (error) {
        if (cached) {
          return {
            ok: true,
            status: 200,
            source: "twelvedata_stale_cache",
            candles: cached.candles,
            analysis: cached.analysis,
          };
        }
        return {
          ok: false,
          status: 500,
          error: error instanceof Error ? error.message : "Failed to fetch Twelve Data",
        };
      } finally {
        inFlightRequests.delete(cacheKey);
      }
    })();

    inFlightRequests.set(cacheKey, pending);
  }

  const result = await pending;
  if (!result.ok) {
    return NextResponse.json(
      { ok: false, error: result.error },
      { status: result.status }
    );
  }

  return NextResponse.json({
    ok: true,
    source: result.source,
    candles: result.candles,
    analysis: result.analysis,
  });
}
