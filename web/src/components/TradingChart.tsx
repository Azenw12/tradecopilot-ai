"use client";

import { useEffect, useRef, useState } from "react";
import {
  CandlestickSeries,
  ColorType,
  createChart,
  IChartApi,
  IPriceLine,
  ISeriesApi,
  UTCTimestamp,
} from "lightweight-charts";
import { Candle, SmcAnalysis } from "@/lib/analyzer";

export interface ChartLockedLevels {
  entry: number;
  stopLoss: number;
  tp1: number;
  tp2: number;
  tp3: number;
}

interface TradingChartProps {
  candles: Candle[];
  analysis: SmcAnalysis | null;
  lockedSetup?: ChartLockedLevels | null;
  entryLabel?: string;
}

export default function TradingChart({
  candles,
  analysis,
  lockedSetup,
  entryLabel,
}: TradingChartProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const seriesRef = useRef<ISeriesApi<"Candlestick"> | null>(null);
  const priceLinesRef = useRef<IPriceLine[]>([]);
  const hasFitRef = useRef<boolean>(false);
  const [showOverlays, setShowOverlays] = useState<boolean>(false);

  // Initialize chart once
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const getHeight = () =>
      typeof window !== "undefined" && window.innerWidth < 768 ? 300 : 440;

    const chart = createChart(container, {
      layout: {
        background: { type: ColorType.Solid, color: "#161B22" },
        textColor: "#8B949E",
      },
      grid: {
        vertLines: { color: "#1C2128" },
        horzLines: { color: "#1C2128" },
      },
      width: container.clientWidth,
      height: getHeight(),
      timeScale: {
        timeVisible: true,
        secondsVisible: false,
        borderColor: "#1e293b",
      },
      rightPriceScale: {
        borderColor: "#1e293b",
      },
    });

    const candleSeries = chart.addSeries(CandlestickSeries, {
      upColor: "#10b981",
      downColor: "#ef4444",
      borderVisible: false,
      wickUpColor: "#10b981",
      wickDownColor: "#ef4444",
    });

    chartRef.current = chart;
    seriesRef.current = candleSeries;

    const observer = new ResizeObserver(() => {
      if (!containerRef.current || !chartRef.current) return;
      chartRef.current.applyOptions({
        width: containerRef.current.clientWidth,
        height: getHeight(),
      });
    });
    observer.observe(container);

    return () => {
      observer.disconnect();
      chart.remove();
      chartRef.current = null;
      seriesRef.current = null;
      priceLinesRef.current = [];
      hasFitRef.current = false;
    };
  }, []);

  // Update candle data in-place without destroying chart
  useEffect(() => {
    const series = seriesRef.current;
    const chart = chartRef.current;
    if (!series || !chart || candles.length === 0) return;

    series.setData(
      candles.map((c) => ({
        time: c.time as UTCTimestamp,
        open: c.open,
        high: c.high,
        low: c.low,
        close: c.close,
      }))
    );

    if (!hasFitRef.current) {
      chart.timeScale().fitContent();
      hasFitRef.current = true;
    }
  }, [candles]);

  // Update price lines in-place
  useEffect(() => {
    const series = seriesRef.current;
    if (!series) return;

    for (const line of priceLinesRef.current) {
      series.removePriceLine(line);
    }
    priceLinesRef.current = [];

    const addLine = (
      price: number,
      color: string,
      lineWidth: 1 | 2 | 3 | 4,
      lineStyle: 0 | 1 | 2 | 3 | 4,
      title: string
    ) => {
      const line = series.createPriceLine({
        price,
        color,
        lineWidth,
        lineStyle,
        axisLabelVisible: true,
        title,
      });
      priceLinesRef.current.push(line);
    };

    const entryPrice = lockedSetup ? lockedSetup.entry : analysis?.entryZone.mid;
    const slPrice = lockedSetup ? lockedSetup.stopLoss : analysis?.stopLoss;
    const tp1Price = lockedSetup ? lockedSetup.tp1 : analysis?.tp1;
    const tp2Price = lockedSetup ? lockedSetup.tp2 : analysis?.tp2;
    const tp3Price = lockedSetup ? lockedSetup.tp3 : analysis?.tp3;

    if (
      entryPrice !== undefined &&
      slPrice !== undefined &&
      tp1Price !== undefined &&
      tp2Price !== undefined
    ) {
      addLine(
        entryPrice,
        "#38bdf8",
        2,
        0,
        entryLabel ?? (lockedSetup ? "LOCKED ENTRY" : "ENTRY")
      );
      addLine(slPrice, "#ef4444", 2, 2, "SL");
      addLine(tp1Price, "#10b981", 1, 2, "TP1 (1:1)");
      addLine(tp2Price, "#22c55e", 2, 0, "TP2 (1:3)");
    }

    if (showOverlays && analysis) {
      if (tp3Price !== undefined) {
        addLine(tp3Price, "#16a34a", 1, 2, "TP3 (1:3)");
      }
      if (analysis.oteZone) {
        addLine(analysis.oteZone.high, "#6366f1", 1, 2, "OTE 0.618");
        addLine(analysis.oteZone.low, "#6366f1", 1, 2, "OTE 0.786");
      }
      if (analysis.liquiditySweep) {
        addLine(
          analysis.liquiditySweep.price,
          "#ec4899",
          1,
          1,
          `SWEEP (${analysis.liquiditySweep.type === "BSL_SWEEP" ? "BSL" : "SSL"})`
        );
      }
      const latestOb = analysis.orderBlocks[analysis.orderBlocks.length - 1];
      if (latestOb) {
        addLine(
          (latestOb.high + latestOb.low) / 2,
          "#a855f7",
          1,
          1,
          `OB (${latestOb.type === "BULLISH" ? "BULL" : "BEAR"})`
        );
      }
      const latestFvg = analysis.fvgs[analysis.fvgs.length - 1];
      if (latestFvg) {
        addLine(
          (latestFvg.top + latestFvg.bottom) / 2,
          "#f59e0b",
          1,
          1,
          `FVG (${latestFvg.type === "BULLISH" ? "BULL" : "BEAR"})`
        );
      }
    }
  }, [analysis, lockedSetup, showOverlays, entryLabel]);

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-end">
        <button
          type="button"
          onClick={() => setShowOverlays((prev) => !prev)}
          className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition ${
            showOverlays
              ? "border-indigo-500/50 bg-indigo-500/20 text-indigo-300"
              : "border-slate-700 bg-slate-800/70 text-slate-400 hover:text-slate-200"
          }`}
        >
          {showOverlays
            ? "Hide SMC Overlays (OB/FVG/OTE/Sweep)"
            : "Show SMC Overlays (OB/FVG/OTE/Sweep)"}
        </button>
      </div>
      <div
        ref={containerRef}
        className="w-full overflow-hidden rounded-[4px] border border-[#2A2F3A] bg-[#161B22]"
      />
    </div>
  );
}
