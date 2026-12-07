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
  | "MARKET CLOSED (WEEKEND)"
  | "DEAD_ZONE_LOCKED";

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
  const recentCandles = candles.slice(-10);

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
  const wibStr = date.toLocaleString("en-US", {
    timeZone: "Asia/Jakarta",
    hour12: false,
    hour: "2-digit",
    minute: "2-digit",
  });
  const [hStr, mStr] = wibStr.split(":");
  const wibHour = Number(hStr) % 24;
  const wibMin = Number(mStr) || 0;
  const totalMins = wibHour * 60 + wibMin;

  // DEAD ZONE 1: 03:30 - 07:00 WIB | DEAD ZONE 2: 11:30 - 14:00 WIB
  if ((totalMins >= 210 && totalMins < 420) || (totalMins >= 690 && totalMins < 840)) {
    return "DEAD_ZONE_LOCKED";
  }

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
  htfBias?: "BULLISH" | "BEARISH" | "NEUTRAL",
  evaluationDate?: Date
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
  const session = detectKillzoneSession(evaluationDate ?? new Date());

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
  const uncappedConfidence = Math.max(0, Math.min(98, rawConfidence));
  const confidence = activeKillzone
    ? uncappedConfidence
    : Math.min(65, uncappedConfidence);

  const trend: "BULLISH" | "BEARISH" | "RANGING" = !adxValid
    ? "RANGING"
    : bullScore > bearScore + 10
    ? "BULLISH"
    : bearScore > bullScore + 10
    ? "BEARISH"
    : "RANGING";

  // Candle confirmation (anti-falling-knife)
  const lastCandle = candles[candles.length - 1];
  const body = lastCandle ? Math.abs(lastCandle.close - lastCandle.open) : 0;
  const lowerWick = lastCandle
    ? Math.min(lastCandle.open, lastCandle.close) - lastCandle.low
    : 0;
  const upperWick = lastCandle
    ? lastCandle.high - Math.max(lastCandle.open, lastCandle.close)
    : 0;
  const bullConfirmed =
    !!lastCandle &&
    ((lastCandle.close > lastCandle.open && lastCandle.close > ema20) ||
      lowerWick > body * 1.2);
  const bearConfirmed =
    !!lastCandle &&
    ((lastCandle.close < lastCandle.open && lastCandle.close < ema20) ||
      upperWick > body * 1.2);

  // Strict Gate: require activeKillzone AND >= 4 of 6 confluences AND >= 70% confidence AND candle confirmation
  let bias: "BUY" | "SELL" | "WAIT" = "WAIT";
  if (session === "DEAD_ZONE_LOCKED") {
    reasons.unshift("DEAD ZONE WIB — Market Choppy / Spread Lebar. Dilarang Entry.");
  } else if (
    activeKillzone &&
    confluenceCount >= 4 &&
    confidence >= 70
  ) {
    if (isBullFavored && bullConfirmed) bias = "BUY";
    else if (!isBullFavored && bearConfirmed) bias = "SELL";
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
  const riskDist =
    symbol === "XAUUSD"
      ? 3.0
      : Math.min(maxSlDist, Math.max(0.1, Math.abs(entryMid - rawStopLoss)));
  const stopLoss = isSell ? entryMid + riskDist : entryMid - riskDist;
  const tp1 = isSell ? entryMid - riskDist : entryMid + riskDist;
  const tp2 = isSell ? entryMid - riskDist * 3.0 : entryMid + riskDist * 3.0;
  const tp3 = isSell ? entryMid - riskDist * 4.0 : entryMid + riskDist * 4.0;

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

export interface BacktestTrade {
  timeWib: string;
  bias: "BUY" | "SELL";
  entry: number;
  result: "WIN" | "LOSS" | "BE";
  pips: number;
}

export interface SmcBacktestResult {
  totalSignals: number;
  wins: number;
  losses: number;
  bes: number;
  winratePct: number;
  netPips: number;
  netProfitIdr: number;
  trades: BacktestTrade[];
}

/**
 * Backtest SMC algorithm on historical candles:
 * - Fixed 0.01 lot, fixed 30 pips ($3.00) SL, TP1 +30 pips (BE trigger), TP2 +90 pips (1:3 RR)
 * - Single position (no layering)
 * - Respects outside Dead Zone WIB hours using each candle's timestamp
 */
export function runSmcBacktest(
  candles: Candle[],
  timeframe: string,
  symbol = "XAUUSD"
): SmcBacktestResult {
  if (candles.length < 60) {
    return {
      totalSignals: 0,
      wins: 0,
      losses: 0,
      bes: 0,
      winratePct: 0,
      netPips: 0,
      netProfitIdr: 0,
      trades: [],
    };
  }

  let wins = 0;
  let losses = 0;
  let bes = 0;
  let inTrade = false;
  let tradeBias: "BUY" | "SELL" = "BUY";
  let entry = 0;
  let sl = 0;
  let tp1 = 0;
  let tp2 = 0;
  let touchedEntry = false;
  let beTriggered = false;
  let entryTimeWib = "";
  const trades: BacktestTrade[] = [];

  for (let i = 55; i < candles.length; i++) {
    const c = candles[i];

    if (inTrade) {
      if (!touchedEntry) {
        const hitEntry = tradeBias === "BUY" ? c.low <= entry : c.high >= entry;
        if (hitEntry) touchedEntry = true;
      }
      if (touchedEntry) {
        if (!beTriggered) {
          const hitTp1 = tradeBias === "BUY" ? c.high >= tp1 : c.low <= tp1;
          if (hitTp1) {
            beTriggered = true;
            sl = entry;
          }
        }
        const hitTp2 = tradeBias === "BUY" ? c.high >= tp2 : c.low <= tp2;
        if (hitTp2) {
          wins++;
          trades.push({
            timeWib: entryTimeWib,
            bias: tradeBias,
            entry,
            result: "WIN",
            pips: 90,
          });
          inTrade = false;
          continue;
        }
        const hitSl = tradeBias === "BUY" ? c.low <= sl : c.high >= sl;
        if (hitSl) {
          if (beTriggered) {
            bes++;
            trades.push({
              timeWib: entryTimeWib,
              bias: tradeBias,
              entry,
              result: "BE",
              pips: 0,
            });
          } else {
            losses++;
            trades.push({
              timeWib: entryTimeWib,
              bias: tradeBias,
              entry,
              result: "LOSS",
              pips: -30,
            });
          }
          inTrade = false;
          continue;
        }
      }
      continue;
    }

    // Check outside Dead Zone WIB using historical candle timestamp
    const candleDate = new Date(c.time * 1000);
    const session = detectKillzoneSession(candleDate);
    if (session === "DEAD_ZONE_LOCKED" || session === "MARKET CLOSED (WEEKEND)") {
      continue;
    }

    const slice = candles.slice(0, i + 1);
    const res = analyzeMarket(symbol, timeframe, slice, undefined, candleDate);
    if (res.bias === "BUY" || res.bias === "SELL") {
      inTrade = true;
      tradeBias = res.bias;
      entry = res.entryZone.mid;
      sl = res.stopLoss;
      tp1 = res.tp1;
      tp2 = res.tp2;
      touchedEntry = false;
      beTriggered = false;
      entryTimeWib = candleDate.toLocaleString("id-ID", {
        timeZone: "Asia/Jakarta",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
      });
    }
  }

  const totalSignals = wins + losses + bes;
  const winratePct =
    totalSignals > 0 ? Math.round((wins / totalSignals) * 1000) / 10 : 0;
  const netPips = wins * 90 - losses * 30;
  const netProfitIdr = wins * 165300 - losses * 55100;

  return {
    totalSignals,
    wins,
    losses,
    bes,
    winratePct,
    netPips,
    netProfitIdr,
    trades: trades.slice(-10).reverse(),
  };
}
