"use client";

import { useEffect, useRef } from "react";
import {
  CandlestickSeries,
  ColorType,
  createChart,
  IChartApi,
  UTCTimestamp,
} from "lightweight-charts";
import { Candle, SmcAnalysis } from "@/lib/analyzer";

interface TradingChartProps {
  candles: Candle[];
  analysis: SmcAnalysis | null;
}

export default function TradingChart({ candles, analysis }: TradingChartProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<IChartApi | null>(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const chart = createChart(container, {
      layout: {
        background: { type: ColorType.Solid, color: "#0b0f19" },
        textColor: "#94a3b8",
      },
      grid: {
        vertLines: { color: "#1e293b" },
        horzLines: { color: "#1e293b" },
      },
      width: container.clientWidth,
      height: 440,
      timeScale: {
        timeVisible: true,
        secondsVisible: false,
        borderColor: "#1e293b",
      },
      rightPriceScale: {
        borderColor: "#1e293b",
      },
    });

    chartRef.current = chart;

    const candleSeries = chart.addSeries(CandlestickSeries, {
      upColor: "#10b981",
      downColor: "#ef4444",
      borderVisible: false,
      wickUpColor: "#10b981",
      wickDownColor: "#ef4444",
    });

    if (candles.length > 0) {
      candleSeries.setData(
        candles.map((c) => ({
          time: c.time as UTCTimestamp,
          open: c.open,
          high: c.high,
          low: c.low,
          close: c.close,
        }))
      );
      chart.timeScale().fitContent();
    }

    if (analysis) {
      candleSeries.createPriceLine({
        price: analysis.entryZone.mid,
        color: "#38bdf8",
        lineWidth: 2,
        lineStyle: 0,
        axisLabelVisible: true,
        title: "ENTRY",
      });

      candleSeries.createPriceLine({
        price: analysis.stopLoss,
        color: "#ef4444",
        lineWidth: 2,
        lineStyle: 2,
        axisLabelVisible: true,
        title: "SL",
      });

      candleSeries.createPriceLine({
        price: analysis.tp1,
        color: "#10b981",
        lineWidth: 1,
        lineStyle: 2,
        axisLabelVisible: true,
        title: "TP1 (1:1.5 BE)",
      });

      candleSeries.createPriceLine({
        price: analysis.tp2,
        color: "#22c55e",
        lineWidth: 2,
        lineStyle: 0,
        axisLabelVisible: true,
        title: "TP2 (1:3)",
      });

      candleSeries.createPriceLine({
        price: analysis.tp3,
        color: "#16a34a",
        lineWidth: 1,
        lineStyle: 2,
        axisLabelVisible: true,
        title: "TP3 (1:4.5)",
      });

      if (analysis.oteZone) {
        candleSeries.createPriceLine({
          price: analysis.oteZone.high,
          color: "#6366f1",
          lineWidth: 1,
          lineStyle: 2,
          axisLabelVisible: true,
          title: "OTE 0.618",
        });
        candleSeries.createPriceLine({
          price: analysis.oteZone.low,
          color: "#6366f1",
          lineWidth: 1,
          lineStyle: 2,
          axisLabelVisible: true,
          title: "OTE 0.786",
        });
      }

      if (analysis.liquiditySweep) {
        candleSeries.createPriceLine({
          price: analysis.liquiditySweep.price,
          color: "#ec4899",
          lineWidth: 1,
          lineStyle: 1,
          axisLabelVisible: true,
          title: `SWEEP (${analysis.liquiditySweep.type === "BSL_SWEEP" ? "BSL" : "SSL"})`,
        });
      }

      const latestOb = analysis.orderBlocks[analysis.orderBlocks.length - 1];
      if (latestOb) {
        candleSeries.createPriceLine({
          price: (latestOb.high + latestOb.low) / 2,
          color: "#a855f7",
          lineWidth: 1,
          lineStyle: 3,
          axisLabelVisible: true,
          title: `${latestOb.type} OB`,
        });
      }

      const latestFvg = analysis.fvgs[analysis.fvgs.length - 1];
      if (latestFvg) {
        candleSeries.createPriceLine({
          price: (latestFvg.top + latestFvg.bottom) / 2,
          color: "#f59e0b",
          lineWidth: 1,
          lineStyle: 3,
          axisLabelVisible: true,
          title: `${latestFvg.type} FVG`,
        });
      }
    }

    const handleResize = () => {
      if (container && chartRef.current) {
        chartRef.current.applyOptions({ width: container.clientWidth });
      }
    };

    window.addEventListener("resize", handleResize);
    return () => {
      window.removeEventListener("resize", handleResize);
      chart.remove();
      chartRef.current = null;
    };
  }, [candles, analysis]);

  return (
    <div className="w-full rounded-xl border border-slate-800 bg-[#0b0f19] p-2">
      <div ref={containerRef} className="w-full" />
    </div>
  );
}
