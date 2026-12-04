import { NextRequest, NextResponse } from "next/server";

export interface Mt5SyncPayload {
  broker: string;
  balance: number;
  equity: number;
  daily_pnl: number;
  total_trades_today: number;
  consecutive_losses: number;
  updated_at: string;
}

let latestMt5Snapshot: Mt5SyncPayload | null = null;

export async function GET() {
  return NextResponse.json({
    ok: true,
    connected: latestMt5Snapshot !== null,
    snapshot: latestMt5Snapshot,
  });
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as Partial<Mt5SyncPayload>;
    latestMt5Snapshot = {
      broker: body.broker || "Exness MT5",
      balance: Number(body.balance ?? 10000),
      equity: Number(body.equity ?? 10000),
      daily_pnl: Number(body.daily_pnl ?? 0),
      total_trades_today: Number(body.total_trades_today ?? 0),
      consecutive_losses: Number(body.consecutive_losses ?? 0),
      updated_at: body.updated_at || new Date().toISOString(),
    };
    return NextResponse.json({ ok: true, snapshot: latestMt5Snapshot });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Invalid MT5 payload";
    return NextResponse.json({ ok: false, error: message }, { status: 400 });
  }
}
