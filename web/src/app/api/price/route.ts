import { NextRequest, NextResponse } from "next/server";

export const dynamic = "force-dynamic";
export const revalidate = 0;

function formatTwelveSymbol(symbol: string): string {
  if (symbol === "XAUUSD") return "XAU/USD";
  if (symbol === "BTCUSD") return "BTC/USD";
  if (symbol.length === 6) return `${symbol.slice(0, 3)}/${symbol.slice(3)}`;
  return symbol;
}

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const symbol = (searchParams.get("symbol") || "XAUUSD").toUpperCase();

  const apiKey =
    process.env.TWELVE_DATA_API_KEY || process.env.TWELVEDATA_API_KEY;
  if (!apiKey) {
    return NextResponse.json(
      { ok: false, error: "TWELVE_DATA_API_KEY is not configured" },
      { status: 500 }
    );
  }

  const tdSymbol = formatTwelveSymbol(symbol);
  const url = `https://api.twelvedata.com/price?symbol=${encodeURIComponent(
    tdSymbol
  )}&apikey=${apiKey}`;

  try {
    const res = await fetch(url, { cache: "no-store" });
    if (!res.ok) {
      return NextResponse.json(
        { ok: false, error: `Twelve Data HTTP ${res.status}` },
        { status: res.status }
      );
    }

    const json = await res.json();
    const price = parseFloat(json?.price);
    if (Number.isNaN(price)) {
      return NextResponse.json(
        { ok: false, error: json?.message || "Invalid price from Twelve Data" },
        { status: 502 }
      );
    }

    return NextResponse.json({
      ok: true,
      symbol,
      price,
      timestamp: Date.now(),
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to fetch live price";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
