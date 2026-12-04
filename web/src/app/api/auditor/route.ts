import { NextRequest, NextResponse } from "next/server";
import { SmcAnalysis } from "@/lib/analyzer";

interface RiskState {
  balance: number;
  dailyPnl: number;
  tradesToday: number;
  consecutiveLosses: number;
  maxTradesPerDay: number;
  maxConsecutiveLosses: number;
  maxDailyLoss?: number;
  currency?: "IDR" | "USD";
  accountType?: "Standard" | "Cent";
  defaultRiskPct: number;
  isLocked: boolean;
  lockReason: string | null;
}

interface AuditorRequest {
  question: string;
  analysis: SmcAnalysis | null;
  risk: RiskState;
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as AuditorRequest;
    const { question, analysis, risk } = body;

    const cur = risk.currency === "IDR" ? "Rp" : "$";
    const fmt = (val: number) =>
      risk.currency === "IDR"
        ? `${cur}${Math.round(val).toLocaleString("id-ID")}`
        : `${cur}${val.toFixed(2)}`;

    const remainingTrades = Math.max(0, risk.maxTradesPerDay - risk.tradesToday);
    const remainingSl = Math.max(0, risk.maxConsecutiveLosses - risk.consecutiveLosses);
    const maxLoss = risk.maxDailyLoss ?? 0;
    const remainingLossAllowance =
      maxLoss > 0 ? Math.max(0, maxLoss + risk.dailyPnl) : null;

    if (risk.isLocked) {
      return NextResponse.json({
        ok: true,
        verdict: "NO-GO",
        reply: `NO-GO — LOCKED - STOP TRADING.\n\nReason: ${
          risk.lockReason || "Daily risk limit breached"
        }.\n\nDaily PnL: ${risk.dailyPnl >= 0 ? "+" : "-"}${fmt(Math.abs(risk.dailyPnl))} | Trades Today: ${
          risk.tradesToday
        }/${risk.maxTradesPerDay} | Consecutive SL: ${
          risk.consecutiveLosses
        }/${risk.maxConsecutiveLosses}.\n\nStep away from the charts. Protecting capital is your #1 edge.`,
      });
    }

    if (!analysis) {
      return NextResponse.json({
        ok: true,
        verdict: "NO-GO",
        reply: "NO-GO — Market structure data is not loaded yet. Wait for chart analysis.",
      });
    }

    const highConfidence = analysis.confidence >= 60 && analysis.bias !== "WAIT";
    const verdict = highConfidence ? "GO" : "NO-GO";

    const slDist = Math.abs(analysis.entryZone.mid - analysis.stopLoss);
    const tp1Dist = Math.abs(analysis.tp1 - analysis.entryZone.mid);
    const rr1 = slDist > 0 ? (tp1Dist / slDist).toFixed(2) : "0.00";

    const replyLines = [
      `${verdict} — ${analysis.symbol} (${analysis.timeframe}) | Bias: ${analysis.bias} (${analysis.confidence}% confidence)`,
      "",
      `• Structure: ${analysis.trend} (${analysis.structureEvent}) | EMA20: ${analysis.ema20.toFixed(2)} | EMA50: ${analysis.ema50.toFixed(2)} | EMA200: ${analysis.ema200.toFixed(2)}`,
      `• Entry Zone: ${analysis.entryZone.low.toFixed(2)} – ${analysis.entryZone.high.toFixed(2)} | R:R (TP1): 1:${rr1}`,
      `• SL: ${analysis.stopLoss.toFixed(2)} | TP1: ${analysis.tp1.toFixed(2)} | TP2: ${analysis.tp2.toFixed(2)}`,
      `• Sisa Kuota Risk: ${remainingTrades} trade tersisa (${risk.tradesToday}/${risk.maxTradesPerDay}) | Sisa toleransi SL beruntun: ${remainingSl}x${
        remainingLossAllowance !== null
          ? ` | Sisa batas rugi harian: ${fmt(remainingLossAllowance)}`
          : ""
      }`,
      "",
      highConfidence
        ? `Checklist passed for "${question}". Execute with strict ${risk.defaultRiskPct}% risk (${risk.accountType || "Standard"} ${risk.currency || "USD"}) and do not move your SL.`
        : `Stand aside for "${question}". Confidence (${analysis.confidence}%) or structure (${analysis.trend}) is not clean enough for an A+ setup.`,
    ];

    return NextResponse.json({
      ok: true,
      verdict,
      reply: replyLines.join("\n"),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Auditor error";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
