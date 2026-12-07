import { NextRequest, NextResponse } from "next/server";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const symbol = (searchParams.get("symbol") || "XAUUSD").toUpperCase();

  return NextResponse.json({
    ok: true,
    symbol,
    price: null,
    disabled: true,
    timestamp: Date.now(),
  });
}
