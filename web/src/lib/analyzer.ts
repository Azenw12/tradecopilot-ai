export interface Candle {
  time: number; // Unix timestamp in seconds
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
}

export interface FairValueGap {
  type: "BULLISH" | "BEARISH";
  top: number;
  bottom: number;
  time: number;
}

export interface OrderBlock {
  type: "BULLISH" | "BEARISH";
  high: number;
  low: number;
  time: number;
}

export interface LiquidityLevel {
  type: "BSL" | "SSL"; // Buy-Side Liquidity (Swing High) / Sell-Side Liquidity (Swing Low)
  price: number;
  time: number;
}

export interface LiquiditySweep {
  type: "BSL_SWEEP" | "SSL_SWEEP";
  price: number;
  time: number;
}

export interface OteZone {
  low: number;
  high: number;
  mid: number;
  direction: "BULLISH" | "BEARISH";
}

export type KillzoneSession =
  | "LONDON KILLZONE"
  | "NY KILLZONE"
  | "ASIAN SESSION"
  | "OFF-HOURS"
  | "MARKET CLOSED (WEEKEND)";

export interface ConfluenceChecklist {
  htfTrendAligned: boolean;
  liquiditySwept: boolean;
  fvgObConfluence: boolean;
  adxTrendStrength: boolean;
  activeKillzone: boolean;
  structureOrOteAligned: boolean;
}

export interface SmcAnalysis {
  symbol: string;
  timeframe: string;
  currentPrice: number;
  trend: "BULLISH" | "BEARISH" | "RANGING";
  structureEvent: "BOS" | "CHoCH" | "NONE";
  bias: "BUY" | "SELL" | "WAIT";
  confidence: number; // 0 - 100
  confluenceCount: number; // out of 6
  session: KillzoneSession;
  entryZone: { low: number; high: number; mid: number };
  stopLoss: number;
  tp1: number; // 1:1.5 RR (Move SL to BE)
  tp2: number; // 1:3.0 RR
  tp3: number; // 1:4.5 RR
  atr14: number;
  adx14: number;
  ema20: number;
  ema50: number;
  ema200: number;
  fvgs: FairValueGap[];
  orderBlocks: OrderBlock[];
  liquidityLevels: LiquidityLevel[];
  liquiditySweep: LiquiditySweep | null;
  oteZone: OteZone | null;
  checklist: ConfluenceChecklist;
  reasons: string[];
}

function calculateEMA(values: number[], period: number): number[] {
  if (values.length === 0) return [];
  const k = 2 / (period + 1);
  const ema: number[] = [values[0]];
  for (let i = 1; i < values.length; i++) {
    ema.push(values[i] * k + ema[i - 1] * (1 - k));
  }
  return ema;
}

function calculateATR(candles: Candle[], period = 14): number {
  if (candles.length < 2) return 0;
  const trs: number[] = [];
  for (let i = 1; i < candles.length; i++) {
    const curr = candles[i];
    const prev = candles[i - 1];
    const tr = Math.max(
      curr.high - curr.low,
      Math.abs(curr.high - prev.close),
      Math.abs(curr.low - prev.close)
    );
    trs.push(tr);
  }
  const slice = trs.slice(-period);
  return slice.reduce((acc, v) => acc + v, 0) / slice.length;
}

function calculateADX(candles: Candle[], period = 14): number {
  if (candles.length < period * 2) return 20;
  const plusDM: number[] = [];
  const minusDM: number[] = [];
  const tr: number[] = [];

  for (let i = 1; i < candles.length; i++) {
    const curr = candles[i];
    const prev = candles[i - 1];
    const upMove = curr.high - prev.high;
    const downMove = prev.low - curr.low;

    plusDM.push(upMove > downMove && upMove > 0 ? upMove : 0);
    minusDM.push(downMove > upMove && downMove > 0 ? downMove : 0);
    tr.push(
      Math.max(
        curr.high - curr.low,
        Math.abs(curr.high - prev.close),
        Math.abs(curr.low - prev.close)
      )
    );
  }

  let smoothTR = tr.slice(0, period).reduce((a, b) => a + b, 0);
  let smoothPlusDM = plusDM.slice(0, period).reduce((a, b) => a + b, 0);
  let smoothMinusDM = minusDM.slice(0, period).reduce((a, b) => a + b, 0);

  const dxValues: number[] = [];
  for (let i = period; i < tr.length; i++) {
    smoothTR = smoothTR - smoothTR / period + tr[i];
    smoothPlusDM = smoothPlusDM - smoothPlusDM / period + plusDM[i];
    smoothMinusDM = smoothMinusDM - smoothMinusDM / period + minusDM[i];

    const plusDI = smoothTR > 0 ? (smoothPlusDM / smoothTR) * 100 : 0;
    const minusDI = smoothTR > 0 ? (smoothMinusDM / smoothTR) * 100 : 0;
    const diSum = plusDI + minusDI;
    const dx = diSum > 0 ? (Math.abs(plusDI - minusDI) / diSum) * 100 : 0;
    dxValues.push(dx);
  }

  if (dxValues.length === 0) return 20;
  const recentDx = dxValues.slice(-period);
  return recentDx.reduce((a, b) => a + b, 0) / recentDx.length;
}

/**
 * 5-bar fractal swing high/low detection (2 bars left + center + 2 bars right)
 */
function detectSwings(candles: Candle[], lookback = 2): LiquidityLevel[] {
  const levels: LiquidityLevel[] = [];
  for (let i = lookback; i < candles.length - lookback; i++) {
    const c = candles[i];
    let isHigh = true;
    let isLow = true;
    for (let j = i - lookback; j <= i + lookback; j++) {
      if (j === i) continue;
      if (candles[j].high >= c.high) isHigh = false;
      if (candles[j].low <= c.low) isLow = false;
    }
    if (isHigh) levels.push({ type: "BSL", price: c.high, time: c.time });
    if (isLow) levels.push({ type: "SSL", price: c.low, time: c.time });
  }
  return levels.slice(-8);
}

/**
 * Detect Liquidity Sweep: wick pierces previous swing high/low and closes back inside range
 */
function detectLiquiditySweep(
  candles: Candle[],
  swings: LiquidityLevel[]
): LiquiditySweep | null {
  if (candles.length < 10 || swings.length === 0) return null;
  const recentCandles = candles.slice(-8);

  for (let i = recentCandles.length - 1; i >= 0; i--) {
    const c = recentCandles[i];
    for (const s of [...swings].reverse()) {
      if (s.time >= c.time) continue;
      if (s.type === "BSL" && c.high > s.price && c.close < s.price) {
        return { type: "BSL_SWEEP", price: c.high, time: c.time };
      }
      if (s.type === "SSL" && c.low < s.price && c.close > s.price) {
        return { type: "SSL_SWEEP", price: c.low, time: c.time };
      }
    }
  }
  return null;
}

/**
 * Detect Unmitigated FVG with middle candle body impulse > 1.3x ATR
 */
function detectUnmitigatedFVGs(candles: Candle[], atr: number): FairValueGap[] {
  const fvgs: FairValueGap[] = [];
  for (let i = 2; i < candles.length; i++) {
    const c1 = candles[i - 2];
    const c2 = candles[i - 1];
    const c3 = candles[i];
    const impulseBody = Math.abs(c2.close - c2.open);
    if (impulseBody < atr * 1.3) continue;

    if (c1.high < c3.low) {
      const bottom = c1.high;
      const top = c3.low;
      const mitigated = candles.slice(i + 1).some((fc) => fc.low <= bottom);
      if (!mitigated) {
        fvgs.push({ type: "BULLISH", bottom, top, time: c2.time });
      }
    }
    if (c1.low > c3.high) {
      const top = c1.low;
      const bottom = c3.high;
      const mitigated = candles.slice(i + 1).some((fc) => fc.high >= top);
      if (!mitigated) {
        fvgs.push({ type: "BEARISH", top, bottom, time: c2.time });
      }
    }
  }
  return fvgs.slice(-4);
}

function detectOrderBlocks(candles: Candle[], atr: number): OrderBlock[] {
  const obs: OrderBlock[] = [];
  for (let i = 1; i < candles.length - 1; i++) {
    const prev = candles[i];
    const next = candles[i + 1];
    const impulse = Math.abs(next.close - next.open);
    if (impulse < atr * 1.2) continue;

    if (prev.close < prev.open && next.close > next.open) {
      obs.push({
        type: "BULLISH",
        high: prev.high,
        low: prev.low,
        time: prev.time,
      });
    }
    if (prev.close > prev.open && next.close < next.open) {
      obs.push({
        type: "BEARISH",
        high: prev.high,
        low: prev.low,
        time: prev.time,
      });
    }
  }
  return obs.slice(-4);
}

/**
 * ICT Killzone Session Detector in WIB (UTC+7)
 * London Killzone: 14:00 - 17:00 WIB
 * NY Killzone: 19:00 - 23:59 WIB
 * Asian Session: 07:00 - 13:59 WIB
 * Off-Hours: Other hours
 */
export function detectKillzoneSession(date: Date = new Date()): KillzoneSession {
  const utcDay = date.getUTCDay();
  const utcHour = date.getUTCHours();
  if (utcDay === 6 || (utcDay === 0 && utcHour < 22)) {
    return "MARKET CLOSED (WEEKEND)";
  }
  const wibHour = (utcHour + 7) % 24;
  if (wibHour >= 14 && wibHour < 17) return "LONDON KILLZONE";
  if (wibHour >= 19 && wibHour <= 23) return "NY KILLZONE";
  if (wibHour >= 7 && wibHour < 14) return "ASIAN SESSION";
  return "OFF-HOURS";
}

function calculateOteZone(
  swings: LiquidityLevel[],
  direction: "BULLISH" | "BEARISH"
): OteZone | null {
  const lastBsl = [...swings].reverse().find((s) => s.type === "BSL");
  const lastSsl = [...swings].reverse().find((s) => s.type === "SSL");
  if (!lastBsl || !lastSsl || lastBsl.price <= lastSsl.price) return null;

  const range = lastBsl.price - lastSsl.price;
  if (direction === "BULLISH") {
    return {
      high: lastBsl.price - range * 0.618,
      low: lastBsl.price - range * 0.786,
      mid: lastBsl.price - range * 0.705,
      direction: "BULLISH",
    };
  }
  return {
    low: lastSsl.price + range * 0.618,
    high: lastSsl.price + range * 0.786,
    mid: lastSsl.price + range * 0.705,
    direction: "BEARISH",
  };
}

export function analyzeMarket(
  symbol: string,
  timeframe: string,
  candles: Candle[],
  htfBias?: "BULLISH" | "BEARISH" | "NEUTRAL"
): SmcAnalysis {
  const closes = candles.map((c) => c.close);
  const currentPrice = closes[closes.length - 1] ?? 0;

  const ema20Arr = calculateEMA(closes, 20);
  const ema50Arr = calculateEMA(closes, 50);
  const ema200Arr = calculateEMA(closes, 200);

  const ema20 = ema20Arr[ema20Arr.length - 1] ?? currentPrice;
  const ema50 = ema50Arr[ema50Arr.length - 1] ?? currentPrice;
  const ema200 = ema200Arr[ema200Arr.length - 1] ?? currentPrice;
  const atr14 = calculateATR(candles, 14) || currentPrice * 0.002;
  const adx14 = calculateADX(candles, 14);
  const session = detectKillzoneSession();

  const liquidityLevels = detectSwings(candles, 2);
  const liquiditySweep = detectLiquiditySweep(candles, liquidityLevels);
  const fvgs = detectUnmitigatedFVGs(candles, atr14);
  const orderBlocks = detectOrderBlocks(candles, atr14);

  const reasons: string[] = [];
  let bullScore = 0;
  let bearScore = 0;

  // 1. HTF Trend Alignment (EMA 20 / 50 / 200)
  const bullEma = ema20 > ema50 && currentPrice > ema200;
  const bearEma = ema20 < ema50 && currentPrice < ema200;
  if (bullEma) {
    bullScore += 20;
    reasons.push("HTF Bullish EMA alignment (EMA20 > EMA50, price > EMA200)");
  } else if (bearEma) {
    bearScore += 20;
    reasons.push("HTF Bearish EMA alignment (EMA20 < EMA50, price < EMA200)");
  } else {
    reasons.push("Mixed EMA structure (no clear HTF trend)");
  }

  // 2. Market Structure (BOS / CHoCH on 5-bar fractals)
  const lastBsl = [...liquidityLevels].reverse().find((l) => l.type === "BSL");
  const lastSsl = [...liquidityLevels].reverse().find((l) => l.type === "SSL");
  let structureEvent: "BOS" | "CHoCH" | "NONE" = "NONE";
  let bullStructure = false;
  let bearStructure = false;

  if (lastBsl && currentPrice > lastBsl.price) {
    structureEvent = ema20 > ema50 ? "BOS" : "CHoCH";
    bullStructure = true;
    bullScore += 20;
    reasons.push(`Bullish ${structureEvent} above fractal high (${lastBsl.price.toFixed(2)})`);
  } else if (lastSsl && currentPrice < lastSsl.price) {
    structureEvent = ema20 < ema50 ? "BOS" : "CHoCH";
    bearStructure = true;
    bearScore += 20;
    reasons.push(`Bearish ${structureEvent} below fractal low (${lastSsl.price.toFixed(2)})`);
  }

  // 3. Liquidity Sweep
  if (liquiditySweep?.type === "SSL_SWEEP") {
    bullScore += 20;
    reasons.push(`SSL Liquidity Swept at ${liquiditySweep.price.toFixed(2)}`);
  } else if (liquiditySweep?.type === "BSL_SWEEP") {
    bearScore += 20;
    reasons.push(`BSL Liquidity Swept at ${liquiditySweep.price.toFixed(2)}`);
  }

  // 4. Unmitigated FVG + Order Block Confluence
  const latestBullFvg = [...fvgs].reverse().find((f) => f.type === "BULLISH");
  const latestBearFvg = [...fvgs].reverse().find((f) => f.type === "BEARISH");
  const latestBullOb = [...orderBlocks].reverse().find((o) => o.type === "BULLISH");
  const latestBearOb = [...orderBlocks].reverse().find((o) => o.type === "BEARISH");

  const bullFvgOb = Boolean(latestBullFvg && latestBullOb);
  const bearFvgOb = Boolean(latestBearFvg && latestBearOb);

  if (bullFvgOb) {
    bullScore += 20;
    reasons.push("Unmitigated Bullish FVG + Order Block confluence");
  } else if (latestBullFvg || latestBullOb) {
    bullScore += 10;
  }

  if (bearFvgOb) {
    bearScore += 20;
    reasons.push("Unmitigated Bearish FVG + Order Block confluence");
  } else if (latestBearFvg || latestBearOb) {
    bearScore += 10;
  }

  // 5. ADX(14) Trend Strength Filter
  const adxValid = adx14 >= 20;
  if (adxValid) {
    bullScore += 10;
    bearScore += 10;
    reasons.push(`ADX(14) = ${adx14.toFixed(1)} (Trending market)`);
  } else {
    bullScore -= 10;
    bearScore -= 10;
    reasons.push(`ADX(14) = ${adx14.toFixed(1)} < 20 (Sideways/choppy filter)`);
  }

  // 6. ICT Killzone Session
  const activeKillzone =
    session === "LONDON KILLZONE" || session === "NY KILLZONE";
  if (activeKillzone) {
    bullScore += 10;
    bearScore += 10;
    reasons.push(`Active ${session} (high institutional volume)`);
  } else {
    bullScore -= 15;
    bearScore -= 15;
    reasons.push(`${session} (low institutional volume)`);
  }

  const isBullFavored = bullScore >= bearScore;
  const preferredDir: "BULLISH" | "BEARISH" = isBullFavored ? "BULLISH" : "BEARISH";
  const oteZone = calculateOteZone(liquidityLevels, preferredDir);

  const checklist: ConfluenceChecklist = {
    htfTrendAligned:
      htfBias && htfBias !== "NEUTRAL"
        ? isBullFavored
          ? htfBias === "BULLISH" && bullEma
          : htfBias === "BEARISH" && bearEma
        : isBullFavored
        ? bullEma
        : bearEma,
    liquiditySwept: isBullFavored
      ? liquiditySweep?.type === "SSL_SWEEP"
      : liquiditySweep?.type === "BSL_SWEEP",
    fvgObConfluence: isBullFavored ? bullFvgOb : bearFvgOb,
    adxTrendStrength: adxValid,
    activeKillzone,
    structureOrOteAligned: isBullFavored ? bullStructure : bearStructure,
  };

  const confluenceCount = Object.values(checklist).filter(Boolean).length;
  const rawConfidence = Math.max(bullScore, bearScore, 15);
  const confidence = Math.max(0, Math.min(98, rawConfidence));

  const trend: "BULLISH" | "BEARISH" | "RANGING" = !adxValid
    ? "RANGING"
    : bullScore > bearScore + 10
    ? "BULLISH"
    : bearScore > bullScore + 10
    ? "BEARISH"
    : "RANGING";

  // Strict Gate: require >= 4 of 6 confluences AND >= 70% confidence; force WAIT on weekend
  let bias: "BUY" | "SELL" | "WAIT" = "WAIT";
  if (
    session !== "MARKET CLOSED (WEEKEND)" &&
    confluenceCount >= 4 &&
    confidence >= 70
  ) {
    bias = isBullFavored ? "BUY" : "SELL";
  }

  const isSell = bias === "SELL" || (bias === "WAIT" && !isBullFavored);

  // Entry snapped to nearest unmitigated OB / FVG / OTE within 1.5x ATR
  const maxDist = atr14 * 1.5;
  interface EntryCandidate {
    entry: number;
    slAnchor: number;
  }
  const candidates: EntryCandidate[] = [];

  if (isSell) {
    for (const ob of orderBlocks) {
      if (ob.type === "BEARISH") {
        candidates.push({ entry: ob.low, slAnchor: ob.high });
      }
    }
    for (const fvg of fvgs) {
      if (fvg.type === "BEARISH") {
        candidates.push({ entry: (fvg.top + fvg.bottom) / 2, slAnchor: fvg.top });
      }
    }
    if (oteZone) {
      candidates.push({ entry: oteZone.mid, slAnchor: oteZone.high });
    }
  } else {
    for (const ob of orderBlocks) {
      if (ob.type === "BULLISH") {
        candidates.push({ entry: ob.high, slAnchor: ob.low });
      }
    }
    for (const fvg of fvgs) {
      if (fvg.type === "BULLISH") {
        candidates.push({ entry: (fvg.top + fvg.bottom) / 2, slAnchor: fvg.bottom });
      }
    }
    if (oteZone) {
      candidates.push({ entry: oteZone.mid, slAnchor: oteZone.low });
    }
  }

  const validCandidates = candidates
    .filter((c) =>
      isSell
        ? c.entry > currentPrice && c.entry - currentPrice <= maxDist
        : c.entry < currentPrice && currentPrice - c.entry <= maxDist
    )
    .sort((a, b) => Math.abs(currentPrice - a.entry) - Math.abs(currentPrice - b.entry));

  const bestCandidate = validCandidates[0] ?? null;
  const entryMid = bestCandidate ? bestCandidate.entry : currentPrice;

  const entryLow = entryMid - atr14 * 0.2;
  const entryHigh = entryMid + atr14 * 0.2;

  // Tight SL: beyond selected zone/OB/swing + 0.1 * ATR(14) buffer, clamped by timeframe
  const buffer = atr14 * 0.1;
  let rawStopLoss: number;
  if (isSell) {
    const anchor = bestCandidate
      ? bestCandidate.slAnchor
      : liquiditySweep?.type === "BSL_SWEEP"
      ? liquiditySweep.price
      : entryMid + atr14;
    rawStopLoss = anchor + buffer;
  } else {
    const anchor = bestCandidate
      ? bestCandidate.slAnchor
      : liquiditySweep?.type === "SSL_SWEEP"
      ? liquiditySweep.price
      : entryMid - atr14;
    rawStopLoss = anchor - buffer;
  }

  const tfUpper = timeframe.toUpperCase();
  const maxSlDist =
    tfUpper === "M5" ? 2.0 : tfUpper === "M15" ? 3.0 : 5.0;
  const riskDist = Math.min(
    maxSlDist,
    Math.max(0.1, Math.abs(entryMid - rawStopLoss))
  );
  const stopLoss = isSell ? entryMid + riskDist : entryMid - riskDist;
  const tp1 = isSell ? entryMid - riskDist * 1.5 : entryMid + riskDist * 1.5;
  const tp2 = isSell ? entryMid - riskDist * 3.0 : entryMid + riskDist * 3.0;
  const tp3 = isSell ? entryMid - riskDist * 4.5 : entryMid + riskDist * 4.5;

  return {
    symbol,
    timeframe,
    currentPrice,
    trend,
    structureEvent,
    bias,
    confidence,
    confluenceCount,
    session,
    entryZone: { low: entryLow, high: entryHigh, mid: entryMid },
    stopLoss,
    tp1,
    tp2,
    tp3,
    atr14,
    adx14,
    ema20,
    ema50,
    ema200,
    fvgs,
    orderBlocks,
    liquidityLevels,
    liquiditySweep,
    oteZone,
    checklist,
    reasons,
  };
}

export function calculateLotSize(
  balance: number,
  riskPct: number,
  slDistancePrice: number,
  symbol: string
): { riskUsd: number; lotSize: number } {
  const riskUsd = Math.max(0, balance * (riskPct / 100));
  if (slDistancePrice <= 0) return { riskUsd, lotSize: 0.01 };

  // Approximate contract value per 1.00 price move per 1.0 lot
  const contractMultiplier = symbol.includes("XAU")
    ? 100
    : symbol.includes("BTC")
    ? 1
    : 100000;

  const rawLot = riskUsd / (slDistancePrice * contractMultiplier);
  const lotSize = Math.max(0.01, Math.round(rawLot * 100) / 100);
  return { riskUsd: Math.round(riskUsd * 100) / 100, lotSize };
}
