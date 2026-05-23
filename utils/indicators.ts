import { CandleData, VolumeData } from '../types';

export interface LineData {
  time: number;
  value: number;
}

export interface BollingerBandsData {
  upper: LineData[];
  middle: LineData[];
  lower: LineData[];
  rawUpper: number[]; // For internal O(1) checks
  rawMiddle: number[];
  rawLower: number[];
}

export interface DidiIndexData {
  short: LineData[]; // mc (SMA3 - SMA8)
  long: LineData[];  // ml (SMA20 - SMA8)
  rawShort: number[]; // For internal calculation
  rawLong: number[]; // For internal calculation
}

export interface ADXData {
  adx: LineData[];
  pdi: LineData[]; // +DI
  ndi: LineData[]; // -DI
  rawAdx: number[];
  rawPdi: number[];
  rawNdi: number[];
}

export interface StochasticData {
    k: LineData[];
    d: LineData[];
}

export interface MACDData {
    histogram: LineData[];
    macd: LineData[];
    signal: LineData[];
}

export interface TrixData {
    trix: LineData[];
    signal: LineData[];
    histogram: LineData[];
}

// Simple Moving Average
export const calculateSMA = (data: CandleData[] | number[], period: number): number[] => {
  const source = data.length > 0 && typeof data[0] === 'object' 
    ? (data as CandleData[]).map(d => d.close) 
    : (data as number[]);
    
  const sma: number[] = new Array(source.length).fill(NaN);
  if (source.length < period) return sma;
  
  let sum = 0;
  for (let i = 0; i < period; i++) {
    sum += source[i];
  }
  sma[period - 1] = sum / period;

  for (let i = period; i < source.length; i++) {
    sum = sum - source[i - period] + source[i];
    sma[i] = sum / period;
  }
  return sma;
};

// Exponential Moving Average
export const calculateEMA = (data: number[], period: number): number[] => {
    const ema: number[] = new Array(data.length).fill(NaN);
    
    // Find first valid number index (skip initial NaNs)
    let firstValidIdx = -1;
    for(let i = 0; i < data.length; i++) {
        if(!isNaN(data[i])) {
            firstValidIdx = i;
            break;
        }
    }

    // Not enough data
    if (firstValidIdx === -1 || (data.length - firstValidIdx) < period) return ema;

    const k = 2 / (period + 1);
    
    // Initial SMA as first EMA
    let sum = 0;
    for(let i = 0; i < period; i++) {
        sum += data[firstValidIdx + i];
    }
    ema[firstValidIdx + period - 1] = sum / period;

    for(let i = firstValidIdx + period; i < data.length; i++) {
        const val = data[i];
        const prev = ema[i-1];
        
        if (isNaN(val) || isNaN(prev)) {
             ema[i] = NaN;
        } else {
             ema[i] = (val * k) + (prev * (1-k));
        }
    }
    return ema;
}

export const calculateVolumeSMA = (data: VolumeData[], period: number): number[] => {
    const volumes = data.map(d => d.value);
    return calculateSMA(volumes, period);
};

// NEW: RELATIVE VOLUME (RVOL)
export const calculateRVOL = (volume: VolumeData[], period: number = 20): number[] => {
    const volSMA = calculateVolumeSMA(volume, period);
    const rvol: number[] = new Array(volume.length).fill(NaN);
    
    for(let i = 0; i < volume.length; i++) {
        if (!isNaN(volSMA[i]) && volSMA[i] > 0) {
            rvol[i] = volume[i].value / volSMA[i];
        }
    }
    return rvol;
};

// Standard Deviation
const calculateStdDev = (data: CandleData[], period: number, smaValues: number[]): number[] => {
  const stdDevs: number[] = new Array(data.length).fill(NaN);
  
  for (let i = period - 1; i < data.length; i++) {
    const mean = smaValues[i];
    if (isNaN(mean)) continue;

    let sumSqDiff = 0;
    for (let j = 0; j < period; j++) {
       const val = data[i - j].close;
       sumSqDiff += Math.pow(val - mean, 2);
    }
    stdDevs[i] = Math.sqrt(sumSqDiff / period);
  }
  return stdDevs;
};

// Bollinger Bands (Period 20, Dev 2 - or Period 8 for "Director of Timing")
export const calculateBollingerBands = (data: CandleData[], period: number = 20, multiplier: number = 2): BollingerBandsData => {
  const sma = calculateSMA(data, period);
  const stdDev = calculateStdDev(data, period, sma);
  
  const upper: LineData[] = [];
  const middle: LineData[] = [];
  const lower: LineData[] = [];
  
  const rawUpper: number[] = new Array(data.length).fill(NaN);
  const rawMiddle: number[] = new Array(data.length).fill(NaN);
  const rawLower: number[] = new Array(data.length).fill(NaN);

  for (let i = 0; i < data.length; i++) {
    if (!isNaN(sma[i]) && !isNaN(stdDev[i])) {
        const time = data[i].time;
        const u = sma[i] + (stdDev[i] * multiplier);
        const m = sma[i];
        const l = sma[i] - (stdDev[i] * multiplier);
        
        upper.push({ time, value: u });
        middle.push({ time, value: m });
        lower.push({ time, value: l });
        
        rawUpper[i] = u;
        rawMiddle[i] = m;
        rawLower[i] = l;
    }
  }

  return { upper, middle, lower, rawUpper, rawMiddle, rawLower };
};

// RSI (Relative Strength Index)
export const calculateRSI = (data: CandleData[], period: number = 14): LineData[] => {
  if (data.length <= period) return [];

  const rsi: LineData[] = [];
  let gains = 0;
  let losses = 0;

  for (let i = 1; i <= period; i++) {
    const change = data[i].close - data[i - 1].close;
    if (change > 0) gains += change;
    else losses += Math.abs(change);
  }

  let avgGain = gains / period;
  let avgLoss = losses / period;

  let rs = avgLoss === 0 ? 100 : avgGain / avgLoss;
  let rsiValue = 100 - (100 / (1 + rs));
  rsi.push({ time: data[period].time, value: rsiValue });

  for (let i = period + 1; i < data.length; i++) {
    const change = data[i].close - data[i - 1].close;
    const gain = change > 0 ? change : 0;
    const loss = change < 0 ? Math.abs(change) : 0;

    avgGain = ((avgGain * (period - 1)) + gain) / period;
    avgLoss = ((avgLoss * (period - 1)) + loss) / period;

    rs = avgLoss === 0 ? 100 : avgGain / avgLoss;
    rsiValue = 100 - (100 / (1 + rs));
    
    rsi.push({ time: data[i].time, value: rsiValue });
  }

  return rsi;
};

// Didi Index Normalized (SMA3-SMA8, SMA20-SMA8)
export const calculateDidiIndex = (data: CandleData[]): DidiIndexData => {
  const periodRef = 8;
  const periodShort = 3;
  const periodLong = 20;
  
  const shortLineData: LineData[] = [];
  const longLineData: LineData[] = [];
  
  const mcValues: number[] = new Array(data.length).fill(NaN);
  const mlValues: number[] = new Array(data.length).fill(NaN);

  if (data.length < periodLong) return { short: [], long: [], rawShort: [], rawLong: [] };

  const smaRef = calculateSMA(data, periodRef);
  const smaShort = calculateSMA(data, periodShort);
  const smaLong = calculateSMA(data, periodLong);

  for (let i = periodLong; i < data.length; i++) {
      if (isNaN(smaRef[i]) || isNaN(smaShort[i]) || isNaN(smaLong[i])) continue;

      const time = data[i].time;
      
      // Normalized: Subtracting the Reference SMA(8) makes it a zero-line oscillator
      const mc = smaShort[i] - smaRef[i]; 
      const ml = smaLong[i] - smaRef[i];  
      
      mcValues[i] = mc;
      mlValues[i] = ml;

      shortLineData.push({ time, value: mc });
      longLineData.push({ time, value: ml });
  }

  return { short: shortLineData, long: longLineData, rawShort: mcValues, rawLong: mlValues };
};

// ADX - STRICT WILDER IMPLEMENTATION
export const calculateADX = (data: CandleData[], period: number = 14): ADXData => {
    if (data.length < period * 2) {
        return { adx: [], pdi: [], ndi: [], rawAdx: [], rawPdi: [], rawNdi: [] };
    }

    const tr: number[] = new Array(data.length).fill(0);
    const pdm: number[] = new Array(data.length).fill(0); 
    const ndm: number[] = new Array(data.length).fill(0); 

    for (let i = 1; i < data.length; i++) {
        const h = data[i].high;
        const l = data[i].low;
        const prevC = data[i-1].close;
        const prevH = data[i-1].high;
        const prevL = data[i-1].low;

        const hl = h - l;
        const hpc = Math.abs(h - prevC);
        const lpc = Math.abs(l - prevC);
        tr[i] = Math.max(hl, hpc, lpc);

        const up = h - prevH;
        const down = prevL - l;

        if (up > down && up > 0) {
            pdm[i] = up;
        } else {
            pdm[i] = 0;
        }

        if (down > up && down > 0) {
            ndm[i] = down;
        } else {
            ndm[i] = 0;
        }
    }

    const smoothTR: number[] = new Array(data.length).fill(0);
    const smoothPDM: number[] = new Array(data.length).fill(0);
    const smoothNDM: number[] = new Array(data.length).fill(0);

    let sumTR = 0, sumPDM = 0, sumNDM = 0;
    for (let i = 1; i <= period; i++) {
        sumTR += tr[i];
        sumPDM += pdm[i];
        sumNDM += ndm[i];
    }

    smoothTR[period] = sumTR;
    smoothPDM[period] = sumPDM;
    smoothNDM[period] = sumNDM;

    for (let i = period + 1; i < data.length; i++) {
        smoothTR[i] = smoothTR[i-1] - (smoothTR[i-1] / period) + tr[i];
        smoothPDM[i] = smoothPDM[i-1] - (smoothPDM[i-1] / period) + pdm[i];
        smoothNDM[i] = smoothNDM[i-1] - (smoothNDM[i-1] / period) + ndm[i];
    }

    const adx: LineData[] = [];
    const pdi: LineData[] = [];
    const ndi: LineData[] = [];
    const rawAdx: number[] = new Array(data.length).fill(NaN);
    const rawPdi: number[] = new Array(data.length).fill(NaN);
    const rawNdi: number[] = new Array(data.length).fill(NaN);

    const dx: number[] = new Array(data.length).fill(0);

    for (let i = period; i < data.length; i++) {
        if (smoothTR[i] === 0) continue;

        const valPdi = (smoothPDM[i] / smoothTR[i]) * 100;
        const valNdi = (smoothNDM[i] / smoothTR[i]) * 100;
        
        rawPdi[i] = valPdi;
        rawNdi[i] = valNdi;
        
        pdi.push({ time: data[i].time, value: valPdi });
        ndi.push({ time: data[i].time, value: valNdi });

        const sumDI = valPdi + valNdi;
        if (sumDI !== 0) {
            dx[i] = (Math.abs(valPdi - valNdi) / sumDI) * 100;
        }
    }

    let sumDX = 0;
    const startADX = period * 2 - 1;
    if (startADX < data.length) {
        for (let i = period; i < period * 2; i++) {
             sumDX += dx[i];
        }
        const firstADX = sumDX / period;
        rawAdx[startADX] = firstADX;
        adx.push({ time: data[startADX].time, value: firstADX });

        for (let i = startADX + 1; i < data.length; i++) {
            const prevADX = rawAdx[i-1];
            const currentADX = ((prevADX * (period - 1)) + dx[i]) / period;
            rawAdx[i] = currentADX;
            adx.push({ time: data[i].time, value: currentADX });
        }
    }

    return { adx, pdi, ndi, rawAdx, rawPdi, rawNdi };
};

// FIXED: Stochastic RSI with Robust Array Alignment
export const calculateStochasticRSI = (
    data: CandleData[], 
    rsiPeriod: number = 14, 
    stochPeriod: number = 14, 
    kPeriod: number = 3, 
    dPeriod: number = 3
): StochasticData => {
    if (data.length < rsiPeriod + stochPeriod + kPeriod + dPeriod) {
        return { k: [], d: [] };
    }

    // 1. Calculate RSI Raw Array first (Need raw numbers)
    // We calculate RSI manually here to ensure 100% alignment with `data` indices
    const rsiValues = new Array(data.length).fill(NaN);
    let gains = 0;
    let losses = 0;

    // First RSI point
    for (let i = 1; i <= rsiPeriod; i++) {
        const change = data[i].close - data[i - 1].close;
        if (change > 0) gains += change; else losses += Math.abs(change);
    }
    
    let avgGain = gains / rsiPeriod;
    let avgLoss = losses / rsiPeriod;
    
    if (avgLoss === 0) {
        rsiValues[rsiPeriod] = 100;
    } else {
        const rs = avgGain / avgLoss;
        rsiValues[rsiPeriod] = 100 - (100 / (1 + rs));
    }

    // Subsequent RSI points (Wilder's Smoothing)
    for (let i = rsiPeriod + 1; i < data.length; i++) {
        const change = data[i].close - data[i - 1].close;
        const gain = change > 0 ? change : 0;
        const loss = change < 0 ? Math.abs(change) : 0;
        
        avgGain = ((avgGain * (rsiPeriod - 1)) + gain) / rsiPeriod;
        avgLoss = ((avgLoss * (rsiPeriod - 1)) + loss) / rsiPeriod;
        
        if (avgLoss === 0) {
            rsiValues[i] = 100;
        } else {
            const rs = avgGain / avgLoss;
            rsiValues[i] = 100 - (100 / (1 + rs));
        }
    }

    // 2. Calculate Stoch over RSI
    const stochRsiKRaw: number[] = new Array(data.length).fill(NaN);
    
    // We need 'stochPeriod' worth of valid RSI values to start
    const startStochIdx = rsiPeriod + stochPeriod - 1;

    for (let i = startStochIdx; i < data.length; i++) {
        let minRsi = 101;
        let maxRsi = -1;
        let hasValid = false;

        // Look back window
        for (let j = 0; j < stochPeriod; j++) {
            const val = rsiValues[i - j];
            if (isNaN(val)) continue;
            hasValid = true;
            if (val < minRsi) minRsi = val;
            if (val > maxRsi) maxRsi = val;
        }

        if (!hasValid || maxRsi === minRsi) {
            stochRsiKRaw[i] = 50; 
        } else {
            stochRsiKRaw[i] = ((rsiValues[i] - minRsi) / (maxRsi - minRsi)) * 100;
        }
    }

    // 3. Smooth K (SMA of StochRSI) -> This is the %K Line
    const kValues = calculateSMA(stochRsiKRaw, kPeriod);
    
    // 4. Smooth D (SMA of %K) -> This is the %D Line
    const dValues = calculateSMA(kValues, dPeriod);

    const kLine: LineData[] = [];
    const dLine: LineData[] = [];

    for (let i = 0; i < data.length; i++) {
        const time = data[i].time;
        if (!isNaN(kValues[i])) kLine.push({ time, value: kValues[i] });
        if (!isNaN(dValues[i])) dLine.push({ time, value: dValues[i] });
    }

    return { k: kLine, d: dLine };
};

// NEW: On-Balance Volume (OBV)
export const calculateOBV = (data: CandleData[]): LineData[] => {
    if (data.length === 0) return [];
    
    const obv: LineData[] = [];
    let currentOBV = 0;
    
    // First candle OBV is just its volume (or 0, convention varies, usually 0 or vol)
    // We'll start accumulation from index 1 for comparison
    obv.push({ time: data[0].time, value: 0 }); // Start at 0

    for (let i = 1; i < data.length; i++) {
        const close = data[i].close;
        const prevClose = data[i-1].close;
        const vol = data[i].volume || 0;
        
        if (close > prevClose) {
            currentOBV += vol;
        } else if (close < prevClose) {
            currentOBV -= vol;
        }
        // If equal, OBV stays same
        
        obv.push({ time: data[i].time, value: currentOBV });
    }
    
    return obv;
}

// MACD
export const calculateMACD = (data: CandleData[], fastPeriod: number = 12, slowPeriod: number = 26, signalPeriod: number = 9): MACDData => {
    const closes = data.map(d => d.close);
    
    const emaFast = calculateEMA(closes, fastPeriod);
    const emaSlow = calculateEMA(closes, slowPeriod);
    
    const macdValues: number[] = new Array(data.length).fill(NaN);
    
    for(let i=0; i < data.length; i++) {
        if (!isNaN(emaFast[i]) && !isNaN(emaSlow[i])) {
            macdValues[i] = emaFast[i] - emaSlow[i];
        }
    }
    
    const signalValues = calculateEMA(macdValues, signalPeriod);
    
    const macdLine: LineData[] = [];
    const signalLine: LineData[] = [];
    const histogram: LineData[] = [];
    
    for(let i=0; i < data.length; i++) {
        if (!isNaN(macdValues[i]) && !isNaN(signalValues[i])) {
             const time = data[i].time;
             macdLine.push({ time, value: macdValues[i] });
             signalLine.push({ time, value: signalValues[i] });
             histogram.push({ time, value: macdValues[i] - signalValues[i] });
        }
    }
    
    return { macd: macdLine, signal: signalLine, histogram };
};

// TRIX (Triple Exponential Average)
export const calculateTRIX = (data: CandleData[], period: number = 9, signalPeriod: number = 4): TrixData => {
    const closes = data.map(d => d.close);
    
    // 1. Triple Smoothing
    const ema1 = calculateEMA(closes, period);
    const ema2 = calculateEMA(ema1, period);
    const ema3 = calculateEMA(ema2, period);
    
    const trixValues: number[] = new Array(data.length).fill(NaN);
    
    // 2. Rate of Change (1-period percentage change of EMA3)
    // Start from index 1 because we need i-1
    for (let i = 1; i < data.length; i++) {
        if (!isNaN(ema3[i]) && !isNaN(ema3[i-1]) && ema3[i-1] !== 0) {
            trixValues[i] = ((ema3[i] - ema3[i-1]) / ema3[i-1]) * 100;
        }
    }

    // 3. Signal Line (SMA of TRIX)
    // TRIX uses SMA for Signal by default (some platforms use EMA, but SMA is standard)
    const signalValues = calculateSMA(trixValues, signalPeriod);
    
    const trixLine: LineData[] = [];
    const signalLine: LineData[] = [];
    const histogram: LineData[] = [];
    
    for (let i = 0; i < data.length; i++) {
        if (!isNaN(trixValues[i])) {
            trixLine.push({ time: data[i].time, value: trixValues[i] });
        }
        if (!isNaN(signalValues[i])) {
            signalLine.push({ time: data[i].time, value: signalValues[i] });
        }
        if (!isNaN(trixValues[i]) && !isNaN(signalValues[i])) {
            histogram.push({ time: data[i].time, value: trixValues[i] - signalValues[i] });
        }
    }
    
    return { trix: trixLine, signal: signalLine, histogram };
};

// ─── CVD — Cumulative Volume Delta ────────────────────────────────────────────
// Diferença acumulada entre volume comprador agressivo e vendedor.
// Divergência CVD vs preço é um dos sinais mais usados por market makers.

export interface CVDData {
    cvd: LineData[];         // valor absoluto acumulado
    delta: LineData[];       // delta por candle (buy - sell volume)
    normalizedCVD: LineData[]; // CVD normalizado como z-score (100 períodos)
    divergenceBullish: boolean; // preço caiu mas CVD subiu
    divergenceBearish: boolean; // preço subiu mas CVD caiu
}

export const calculateCVD = (candles: CandleData[]): CVDData => {
    if (!candles.length) return { cvd: [], delta: [], normalizedCVD: [], divergenceBullish: false, divergenceBearish: false };

    const cvdValues: LineData[] = [];
    const deltaValues: LineData[] = [];
    let cumulative = 0;

    for (const c of candles) {
        const buyVol = c.buyVolume ?? (c.volume ?? 0) * 0.5;
        const totalVol = c.volume ?? buyVol * 2;
        const sellVol = totalVol - buyVol;
        const delta = buyVol - sellVol;
        cumulative += delta;
        cvdValues.push({ time: c.time, value: cumulative });
        deltaValues.push({ time: c.time, value: delta });
    }

    // Z-score normalizado nos últimos 100 períodos
    const window = 100;
    const normalizedCVD: LineData[] = cvdValues.map((p, i) => {
        const slice = cvdValues.slice(Math.max(0, i - window + 1), i + 1).map(v => v.value);
        const mean = slice.reduce((s, x) => s + x, 0) / slice.length;
        const std = Math.sqrt(slice.reduce((s, x) => s + (x - mean) ** 2, 0) / slice.length) || 1;
        return { time: p.time, value: (p.value - mean) / std };
    });

    // Detecta divergência nos últimos 20 candles
    const lookback = Math.min(20, candles.length - 1);
    const priceChange = candles[candles.length - 1].close - candles[candles.length - 1 - lookback].close;
    const cvdChange = cvdValues[cvdValues.length - 1].value - cvdValues[cvdValues.length - 1 - lookback].value;
    const divergenceBullish = priceChange < 0 && cvdChange > 0; // preço caiu, mas compradores acumularam
    const divergenceBearish = priceChange > 0 && cvdChange < 0; // preço subiu, mas vendedores acumularam

    return { cvd: cvdValues, delta: deltaValues, normalizedCVD, divergenceBullish, divergenceBearish };
};
