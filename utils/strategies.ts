import { CandleData } from '../types';
import {
    calculateEMA, calculateBollingerBands, calculateADX,
    calculateDidiIndex, calculateVolumeSMA, calculateRSI, calculateRVOL
} from './indicators';

export type StrategyType =
    | 'MOMENTUM'
    | 'PULLBACK'
    | 'REVERSION'
    | 'FALSE_BREAK'
    | 'VOLUME_SPIKE'
    | 'RSI_DIVERGENCE'
    | 'SQUEEZE'
    | 'BREAKOUT'
    | 'INSIDE_BAR'
    | 'ENGULFING'
    | 'AGULHADA_FULL'
    | 'TRIX_CROSS'
    | 'BB_EXPANSION'
    | 'AGULHADA_BB_PULLBACK'
    | 'KIM_MASTER';

// Parâmetros configuráveis por estratégia — defaults = calibração Kim Paloschi
export interface StrategyParams {
    adxPeriod: number;
    bbPeriod: number;
    bbDev: number;
    trixPeriod: number;
    trixSignal: number;
    rsiPeriod: number;
    stochPeriod: number;
    stochSmooth: number;
}

export const KIM_DEFAULTS: StrategyParams = {
    adxPeriod:  8,
    bbPeriod:   8,
    bbDev:      2,
    trixPeriod: 9,
    trixSignal: 4,
    rsiPeriod:  7,
    stochPeriod: 8,
    stochSmooth: 3,
};

export interface StrategyDef {
    id: StrategyType;
    name: string;
    description: string;
    indicators: string[];
    defaultParams?: Partial<StrategyParams>;  // só estratégias Kim expõem isso
    checkSignal: (
        index: number,
        candles: CandleData[],
        indicators: any
    ) => { type: 'BUY' | 'SELL'; price: number; stopLoss: number; takeProfit: number } | null;
    prepareIndicators: (candles: CandleData[], volume: any[], params?: Partial<StrategyParams>) => any;
}

// ─── HELPERS INTERNOS ─────────────────────────────────────────────────────────

// ATR Wilder real (mesmo cálculo do riskEngine, inline para evitar deps circulares)
const calcATR = (candles: CandleData[], period = 14): number[] => {
    const result = new Array(candles.length).fill(0);
    if (candles.length < period + 1) return result;
    const trs: number[] = [0];
    for (let i = 1; i < candles.length; i++) {
        trs.push(Math.max(
            candles[i].high - candles[i].low,
            Math.abs(candles[i].high - candles[i - 1].close),
            Math.abs(candles[i].low  - candles[i - 1].close)
        ));
    }
    let atr = trs.slice(1, period + 1).reduce((s, v) => s + v, 0) / period;
    result[period] = atr;
    for (let i = period + 1; i < candles.length; i++) {
        atr = (atr * (period - 1) + trs[i]) / period;
        result[i] = atr;
    }
    return result;
};

// RSI como array indexado igual aos candles (sem os gaps do LineData[])
const calcRSIArr = (candles: CandleData[], period = 14): number[] => {
    const result = new Array(candles.length).fill(50);
    if (candles.length < period + 1) return result;
    let gainSum = 0, lossSum = 0;
    for (let i = 1; i <= period; i++) {
        const d = candles[i].close - candles[i - 1].close;
        if (d > 0) gainSum += d; else lossSum -= d;
    }
    let avgGain = gainSum / period;
    let avgLoss = lossSum / period;
    result[period] = avgLoss === 0 ? 100 : 100 - (100 / (1 + avgGain / avgLoss));
    for (let i = period + 1; i < candles.length; i++) {
        const d = candles[i].close - candles[i - 1].close;
        avgGain = (avgGain * (period - 1) + (d > 0 ? d : 0)) / period;
        avgLoss = (avgLoss * (period - 1) + (d < 0 ? -d : 0)) / period;
        result[i] = avgLoss === 0 ? 100 : 100 - (100 / (1 + avgGain / avgLoss));
    }
    return result;
};

// Volatilidade normalizada (desvio padrão dos retornos)
const calcStddev = (values: number[], period: number, idx: number): number => {
    if (idx < period) return 0;
    const slice = values.slice(idx - period + 1, idx + 1);
    const mean = slice.reduce((s, v) => s + v, 0) / period;
    const variance = slice.reduce((s, v) => s + (v - mean) ** 2, 0) / period;
    return Math.sqrt(variance);
};

// ─────────────────────────────────────────────────────────────────────────────
// ESTRATÉGIA 1 — AGULHADA DE MOMENTUM (corrigida)
// ─────────────────────────────────────────────────────────────────────────────
const strategyMomentum: StrategyDef = {
    id: 'MOMENTUM',
    name: 'Agulhada de Momentum',
    description: 'Explosão de tendência quando médias curtas cruzam perto do zero com ADX crescente e volume confirmando. ATR real para SL/TP adaptativos.',
    indicators: ['Didi', 'ADX', 'BB'],
    prepareIndicators: (candles, volume) => ({
        didi:   calculateDidiIndex(candles),
        adx:    calculateADX(candles, 14),
        atr:    calcATR(candles, 14),
        volRaw: volume.map((v: any) => typeof v === 'number' ? v : v.value),
        volSMA: calculateVolumeSMA(volume, 20),
    }),
    checkSignal: (i, candles, { didi, adx, atr, volRaw, volSMA }) => {
        if (i < 22) return null;
        const mc = didi.rawShort[i], ml = didi.rawLong[i];
        const pmc = didi.rawShort[i - 1], pml = didi.rawLong[i - 1];
        if (isNaN(mc) || isNaN(ml)) return null;

        const isBuy  = pmc <= pml && mc > ml;
        const isSell = pmc >= pml && mc < ml;
        if (!isBuy && !isSell) return null;

        // ADX > 20 e crescendo (tendência viva, não apenas forte)
        if (adx.rawAdx[i] < 20) return null;
        if (adx.rawAdx[i] < adx.rawAdx[i - 2]) return null;

        // Threshold adaptativo: agulhada válida quando mc está dentro de 1.2× ATR do zero
        const threshold = atr[i] * 1.2;
        if (Math.abs(mc) > threshold) return null;

        // Volume acima da média (confirmação de força)
        if (volRaw[i] < volSMA[i] * 1.0) return null; // pelo menos na média

        const close = candles[i].close;
        const a = atr[i] > 0 ? atr[i] : close * 0.012;
        return {
            type:       isBuy ? 'BUY' : 'SELL',
            price:      close,
            stopLoss:   isBuy ? close - a * 2.0 : close + a * 2.0,
            takeProfit: isBuy ? close + a * 3.5 : close - a * 3.5,
        };
    },
};

// ─────────────────────────────────────────────────────────────────────────────
// ESTRATÉGIA 2 — PULLBACK EM TENDÊNCIA (corrigida)
// ─────────────────────────────────────────────────────────────────────────────
const strategyPullback: StrategyDef = {
    id: 'PULLBACK',
    name: 'Pullback de Tendência',
    description: 'Entrada na correção de uma tendência sólida (EMA20 > EMA50 > EMA200). RSI em zona de pullback saudável e volume decrescente confirmam a qualidade da correção.',
    indicators: ['EMA20', 'EMA50'],
    prepareIndicators: (candles) => {
        const closes = candles.map(c => c.close);
        return {
            ema20: calculateEMA(closes, 20),
            ema50: calculateEMA(closes, 50),
            ema200: calculateEMA(closes, 200),
            rsi:   calcRSIArr(candles, 14),
            atr:   calcATR(candles, 14),
        };
    },
    checkSignal: (i, candles, { ema20, ema50, ema200, rsi, atr }) => {
        if (i < 205) return null;
        const c = candles[i];
        const e20 = ema20[i], e50 = ema50[i], e200 = ema200[i];
        const a = atr[i] > 0 ? atr[i] : c.close * 0.012;

        // Tendência de alta: EMA20 > EMA50 > EMA200
        if (e20 > e50 && e50 > e200) {
            // Pullback: preço tocou EMA20 e fechou acima dela com vela de alta
            if (c.low <= e20 + a * 0.3 && c.close > e20 && c.close > c.open) {
                // RSI em zona de pullback saudável (40–60): evita entrar em reversão
                if (rsi[i] < 38 || rsi[i] > 62) return null;
                // Volume decrescente nos últimos 2 candles (pullback saudável)
                const volDecl = (candles[i].volume ?? 0) < (candles[i - 1].volume ?? 0);
                if (!volDecl) return null;
                return {
                    type:       'BUY',
                    price:      c.close,
                    stopLoss:   e50 - a * 0.5,
                    takeProfit: c.close + a * 3.5,
                };
            }
        }

        // Tendência de baixa: EMA20 < EMA50 < EMA200
        if (e20 < e50 && e50 < e200) {
            if (c.high >= e20 - a * 0.3 && c.close < e20 && c.close < c.open) {
                if (rsi[i] > 62 || rsi[i] < 38) return null;
                const volDecl = (candles[i].volume ?? 0) < (candles[i - 1].volume ?? 0);
                if (!volDecl) return null;
                return {
                    type:       'SELL',
                    price:      c.close,
                    stopLoss:   e50 + a * 0.5,
                    takeProfit: c.close - a * 3.5,
                };
            }
        }
        return null;
    },
};

// ─────────────────────────────────────────────────────────────────────────────
// ESTRATÉGIA 3 — EXAUSTÃO DE TENDÊNCIA (corrigida)
// ─────────────────────────────────────────────────────────────────────────────
const strategyReversion: StrategyDef = {
    id: 'REVERSION',
    name: 'Exaustão de Tendência',
    description: 'Reversão em zonas extremas: RSI ultrapassou 75/25, preço fechou além da banda de Bollinger e retornou. Detecta divergência RSI/preço para maior precisão.',
    indicators: ['RSI', 'BB'],
    prepareIndicators: (candles) => ({
        rsi: calcRSIArr(candles, 14),
        bb:  calculateBollingerBands(candles, 20, 2),
        atr: calcATR(candles, 14),
    }),
    checkSignal: (i, candles, { rsi, bb, atr }) => {
        if (i < 22) return null;
        const c = candles[i], p = candles[i - 1];
        const a = atr[i] > 0 ? atr[i] : c.close * 0.01;
        const rsiNow = rsi[i];

        // Venda por exaustão: RSI > 75, candle anterior fora da banda superior, atual fechou dentro
        if (rsiNow > 75 && p.close > bb.rawUpper[i - 1] && c.close < bb.rawUpper[i]) {
            // Divergência bearish bônus: RSI caindo enquanto preço subiu nos últimos 5 candles
            const priceUp = c.close > candles[i - 5].close;
            const rsiDown = rsi[i] < rsi[i - 5];
            const bonus = priceUp && rsiDown; // divergência = setup mais forte
            if (!bonus && rsiNow < 78) return null; // sem divergência exige RSI mais extremo
            return {
                type:       'SELL',
                price:      c.close,
                stopLoss:   c.high + a * 0.5,
                takeProfit: bb.rawMiddle[i],
            };
        }

        // Compra por exaustão: RSI < 25, candle anterior fora da banda inferior, atual fechou dentro
        if (rsiNow < 25 && p.close < bb.rawLower[i - 1] && c.close > bb.rawLower[i]) {
            const priceDown = c.close < candles[i - 5].close;
            const rsiUp = rsi[i] > rsi[i - 5];
            const bonus = priceDown && rsiUp;
            if (!bonus && rsiNow > 22) return null;
            return {
                type:       'BUY',
                price:      c.close,
                stopLoss:   c.low - a * 0.5,
                takeProfit: bb.rawMiddle[i],
            };
        }
        return null;
    },
};

// ─────────────────────────────────────────────────────────────────────────────
// ESTRATÉGIA 4 — ARMADILHA DE ROMPIMENTO (corrigida)
// ─────────────────────────────────────────────────────────────────────────────
const strategyFalseBreak: StrategyDef = {
    id: 'FALSE_BREAK',
    name: 'Armadilha de Rompimento',
    description: 'Captura traders presos após falso rompimento de máxima/mínima recente (20 candles). Requer spike de volume — o sinal de que smart money atraiu o varejo.',
    indicators: ['Fractals'],
    prepareIndicators: (candles, volume) => ({
        atr:    calcATR(candles, 14),
        volRaw: volume.map((v: any) => typeof v === 'number' ? v : v.value),
        volSMA: calculateVolumeSMA(volume, 20),
    }),
    checkSignal: (i, candles, { atr, volRaw, volSMA }) => {
        if (i < 25) return null;
        const c = candles[i];
        const a = atr[i] > 0 ? atr[i] : c.close * 0.012;

        // Lookback de 20 candles para nível relevante
        let recentHigh = -Infinity, recentLow = Infinity;
        for (let j = 3; j <= 20; j++) {
            if (candles[i - j].high > recentHigh) recentHigh = candles[i - j].high;
            if (candles[i - j].low < recentLow)   recentLow  = candles[i - j].low;
        }

        // Volume precisa ser elevado (smart money movendo)
        if (volRaw[i] < volSMA[i] * 1.3) return null;

        // Bear trap: rompeu mínima mas fechou acima — longs vão subir
        if (c.low < recentLow && c.close > recentLow && c.close > c.open) {
            // Rompimento deve ter sido significativo (evitar noise)
            if ((recentLow - c.low) < a * 0.2) return null;
            return {
                type:       'BUY',
                price:      c.close,
                stopLoss:   c.low - a * 0.3,
                takeProfit: c.close + (c.close - c.low) * 3,
            };
        }

        // Bull trap: rompeu máxima mas fechou abaixo — shorts vão cair
        if (c.high > recentHigh && c.close < recentHigh && c.close < c.open) {
            if ((c.high - recentHigh) < a * 0.2) return null;
            return {
                type:       'SELL',
                price:      c.close,
                stopLoss:   c.high + a * 0.3,
                takeProfit: c.close - (c.high - c.close) * 3,
            };
        }
        return null;
    },
};

// ─────────────────────────────────────────────────────────────────────────────
// ESTRATÉGIA 5 — SPIKE DE VOLUME + REJEIÇÃO (corrigida)
// ─────────────────────────────────────────────────────────────────────────────
const strategyVolumeSpike: StrategyDef = {
    id: 'VOLUME_SPIKE',
    name: 'Spike de Volume + Rejeição',
    description: 'Exaustão de movimento com volume ≥ 2.5× médio e vela de rejeição (pavio > 45% do range total). Exige contexto de tendência prévia para filtrar falsos positivos.',
    indicators: ['VolumeSMA'],
    prepareIndicators: (candles, volume) => ({
        atr:    calcATR(candles, 14),
        volRaw: volume.map((v: any) => typeof v === 'number' ? v : v.value),
        volSMA: calculateVolumeSMA(volume, 20),
    }),
    checkSignal: (i, candles, { atr, volRaw, volSMA }) => {
        if (i < 22) return null;
        const c = candles[i];
        const a = atr[i] > 0 ? atr[i] : c.close * 0.012;

        // Volume explosivo
        if (volRaw[i] < volSMA[i] * 2.5) return null;

        const body      = Math.abs(c.close - c.open);
        const total     = c.high - c.low;
        const upperWick = c.high - Math.max(c.open, c.close);
        const lowerWick = Math.min(c.open, c.close) - c.low;

        if (total < a * 0.5) return null; // vela muito pequena = noise

        // Contexto de tendência prévia (look back 8 candles)
        const prevClose8 = candles[i - 8].close;
        const priorBullish = c.close > prevClose8;
        const priorBearish = c.close < prevClose8;

        // Rejection topo: pavio superior > 45% do range e vela veio de alta
        if (upperWick / total > 0.45 && priorBullish) {
            return {
                type:       'SELL',
                price:      c.close,
                stopLoss:   c.high + a * 0.3,
                takeProfit: c.close - upperWick * 1.8,
            };
        }

        // Rejection fundo: pavio inferior > 45% do range e vela veio de baixa
        if (lowerWick / total > 0.45 && priorBearish) {
            return {
                type:       'BUY',
                price:      c.close,
                stopLoss:   c.low - a * 0.3,
                takeProfit: c.close + lowerWick * 1.8,
            };
        }
        return null;
    },
};

// ─────────────────────────────────────────────────────────────────────────────
// ESTRATÉGIA 6 — DIVERGÊNCIA RSI (nova)
// ─────────────────────────────────────────────────────────────────────────────
const strategyRsiDivergence: StrategyDef = {
    id: 'RSI_DIVERGENCE',
    name: 'Divergência RSI / Preço',
    description: 'Bullish: preço faz mínimo mais baixo mas RSI faz mínimo mais alto → reversão. Bearish: inverso. Detecta esgotamento real antes do giro — win rate histórico ~65%.',
    indicators: ['RSI'],
    prepareIndicators: (candles) => ({
        rsi: calcRSIArr(candles, 14),
        atr: calcATR(candles, 14),
    }),
    checkSignal: (i, candles, { rsi, atr }) => {
        if (i < 25) return null;
        const c = candles[i];
        const a = atr[i] > 0 ? atr[i] : c.close * 0.012;

        // Localiza pivot de mínima anterior (5–20 candles atrás)
        let pivotLowIdx = -1, pivotLowVal = Infinity;
        for (let j = i - 5; j >= Math.max(i - 20, 5); j--) {
            if (candles[j].low < pivotLowVal) { pivotLowVal = candles[j].low; pivotLowIdx = j; }
        }

        // BULLISH DIVERGENCE: preço atual < pivot low, RSI atual > RSI do pivot
        if (pivotLowIdx >= 0 && c.low < pivotLowVal * 0.999) {
            const rsiNow   = rsi[i];
            const rsiPivot = rsi[pivotLowIdx];
            if (rsiNow > rsiPivot + 2 && rsiNow < 42) {
                // Confirmação: vela atual é de alta
                if (c.close > c.open) {
                    return {
                        type:       'BUY',
                        price:      c.close,
                        stopLoss:   c.low - a * 0.5,
                        takeProfit: c.close + a * 3.0,
                    };
                }
            }
        }

        // Localiza pivot de máxima anterior
        let pivotHighIdx = -1, pivotHighVal = -Infinity;
        for (let j = i - 5; j >= Math.max(i - 20, 5); j--) {
            if (candles[j].high > pivotHighVal) { pivotHighVal = candles[j].high; pivotHighIdx = j; }
        }

        // BEARISH DIVERGENCE: preço atual > pivot high, RSI atual < RSI do pivot
        if (pivotHighIdx >= 0 && c.high > pivotHighVal * 1.001) {
            const rsiNow   = rsi[i];
            const rsiPivot = rsi[pivotHighIdx];
            if (rsiNow < rsiPivot - 2 && rsiNow > 58) {
                if (c.close < c.open) {
                    return {
                        type:       'SELL',
                        price:      c.close,
                        stopLoss:   c.high + a * 0.5,
                        takeProfit: c.close - a * 3.0,
                    };
                }
            }
        }
        return null;
    },
};

// ─────────────────────────────────────────────────────────────────────────────
// ESTRATÉGIA 7 — SQUEEZE MOMENTUM (nova — Larry Williams / LazyBear)
// ─────────────────────────────────────────────────────────────────────────────
const strategySqueeze: StrategyDef = {
    id: 'SQUEEZE',
    name: 'Squeeze Momentum',
    description: 'BB dentro do Keltner Channel = mercado coiling (comprimindo). Quando BB expande para fora = explosão de volatilidade. Momentum determina direção. Favorito de traders quantitativos para crypto.',
    indicators: ['BB'],
    prepareIndicators: (candles) => {
        const closes  = candles.map(c => c.close);
        const ema20   = calculateEMA(closes, 20);
        const atr     = calcATR(candles, 14);
        const bb      = calculateBollingerBands(candles, 20, 2.0);
        // Keltner: EMA20 ± 1.5 * ATR
        const kcUpper = ema20.map((e, i) => e + 1.5 * atr[i]);
        const kcLower = ema20.map((e, i) => e - 1.5 * atr[i]);
        // Momentum: delta = close - midpoint(highestHigh, lowestLow, EMA20) nos últimos 5
        const momentum: number[] = closes.map((_, i) => {
            if (i < 5) return 0;
            const hi5  = Math.max(...candles.slice(i - 4, i + 1).map(c => c.high));
            const lo5  = Math.min(...candles.slice(i - 4, i + 1).map(c => c.low));
            const mid  = (hi5 + lo5) / 2;
            return closes[i] - ((mid + ema20[i]) / 2);
        });
        return { bb, kcUpper, kcLower, momentum, atr };
    },
    checkSignal: (i, candles, { bb, kcUpper, kcLower, momentum, atr }) => {
        if (i < 22) return null;
        const a = atr[i] > 0 ? atr[i] : candles[i].close * 0.012;

        // Squeeze: BB estava dentro do KC no candle anterior
        const prevSqueeze = bb.rawUpper[i - 1] < kcUpper[i - 1] && bb.rawLower[i - 1] > kcLower[i - 1];
        // Release: BB agora saiu do KC
        const nowFree     = bb.rawUpper[i] >= kcUpper[i] || bb.rawLower[i] <= kcLower[i];

        if (!prevSqueeze || !nowFree) return null;

        // Direção pelo momentum atual e tendência dos últimos 3 candles
        const momNow  = momentum[i];
        const momPrev = momentum[i - 1];
        const momRising  = momNow > momPrev && momNow > 0;
        const momFalling = momNow < momPrev && momNow < 0;

        const c = candles[i];
        if (momRising && c.close > c.open) {
            return {
                type:       'BUY',
                price:      c.close,
                stopLoss:   c.close - a * 2.0,
                takeProfit: c.close + a * 4.0,
            };
        }
        if (momFalling && c.close < c.open) {
            return {
                type:       'SELL',
                price:      c.close,
                stopLoss:   c.close + a * 2.0,
                takeProfit: c.close - a * 4.0,
            };
        }
        return null;
    },
};

// ─────────────────────────────────────────────────────────────────────────────
// ESTRATÉGIA 8 — BREAKOUT REAL COM VOLUME (nova)
// ─────────────────────────────────────────────────────────────────────────────
const strategyBreakout: StrategyDef = {
    id: 'BREAKOUT',
    name: 'Breakout Real com Volume',
    description: 'Identifica períodos de consolidação (ATR comprimido) e captura o rompimento genuíno quando volume ≥ 1.5× médio confirma. Filtro de ADX crescente evita rompimentos falsos.',
    indicators: ['ADX', 'BB'],
    prepareIndicators: (candles, volume) => {
        const atr    = calcATR(candles, 14);
        const adx    = calculateADX(candles, 14);
        const volRaw = volume.map((v: any) => typeof v === 'number' ? v : v.value);
        const volSMA = calculateVolumeSMA(volume, 20);
        // Média do ATR nos últimos 20 períodos (para detectar compressão)
        const atrSMA: number[] = atr.map((_, i) => {
            if (i < 20) return atr[i];
            return atr.slice(i - 19, i + 1).reduce((s, v) => s + v, 0) / 20;
        });
        return { atr, atrSMA, adx, volRaw, volSMA };
    },
    checkSignal: (i, candles, { atr, atrSMA, adx, volRaw, volSMA }) => {
        if (i < 25) return null;
        const c = candles[i];
        const a = atr[i] > 0 ? atr[i] : c.close * 0.012;

        // Consolidação: ATR atual bem abaixo da média histórica
        if (atr[i] > atrSMA[i] * 0.75) return null;

        // Volume confirmando o rompimento
        if (volRaw[i] < volSMA[i] * 1.5) return null;

        // ADX crescendo (tendência nascendo)
        const adxRising = adx.rawAdx[i] > adx.rawAdx[i - 3];

        // Máxima e mínima recentes (20 candles, excluindo últimas 2 para não incluir setup)
        let recentHigh = -Infinity, recentLow = Infinity;
        for (let j = 2; j <= 20; j++) {
            if (candles[i - j].high > recentHigh) recentHigh = candles[i - j].high;
            if (candles[i - j].low  < recentLow)  recentLow  = candles[i - j].low;
        }

        // Rompimento de alta: fecha acima da máxima recente + margem
        if (c.close > recentHigh * 1.002 && c.close > c.open && adxRising) {
            return {
                type:       'BUY',
                price:      c.close,
                stopLoss:   recentHigh - a * 0.5,
                takeProfit: c.close + a * 3.5,
            };
        }

        // Rompimento de baixa: fecha abaixo da mínima recente + margem
        if (c.close < recentLow * 0.998 && c.close < c.open && adxRising) {
            return {
                type:       'SELL',
                price:      c.close,
                stopLoss:   recentLow + a * 0.5,
                takeProfit: c.close - a * 3.5,
            };
        }
        return null;
    },
};

// ─────────────────────────────────────────────────────────────────────────────
// ESTRATÉGIA 9 — INSIDE BAR BREAKOUT (nova — Price Action puro)
// ─────────────────────────────────────────────────────────────────────────────
const strategyInsideBar: StrategyDef = {
    id: 'INSIDE_BAR',
    name: 'Inside Bar Breakout',
    description: 'Inside bar = vela completamente dentro do range da anterior (compressão). Breakout da inside bar sinaliza continuação ou reversão com risco cirúrgico. Muito eficaz em 4h e 1d.',
    indicators: [],
    prepareIndicators: (candles, volume) => ({
        atr:    calcATR(candles, 14),
        volRaw: volume.map((v: any) => typeof v === 'number' ? v : v.value),
        volSMA: calculateVolumeSMA(volume, 20),
    }),
    checkSignal: (i, candles, { atr, volRaw, volSMA }) => {
        if (i < 5) return null;
        const mother   = candles[i - 2]; // vela mãe
        const inside   = candles[i - 1]; // inside bar (deve estar dentro da mãe)
        const current  = candles[i];     // breakout da inside bar
        const a = atr[i] > 0 ? atr[i] : current.close * 0.012;

        // Verifica se candle i-1 é um inside bar de i-2
        if (inside.high >= mother.high || inside.low <= mother.low) return null;

        // Volume atual maior que o da inside bar (mais convicção)
        if ((volRaw[i] ?? 0) < (volRaw[i - 1] ?? 0)) return null;

        // Breakout de alta: fecha acima da máxima da inside bar
        if (current.close > inside.high * 1.001 && current.close > current.open) {
            return {
                type:       'BUY',
                price:      current.close,
                stopLoss:   inside.low - a * 0.2,
                takeProfit: current.close + (mother.high - mother.low) * 2.0,
            };
        }

        // Breakout de baixa: fecha abaixo da mínima da inside bar
        if (current.close < inside.low * 0.999 && current.close < current.open) {
            return {
                type:       'SELL',
                price:      current.close,
                stopLoss:   inside.high + a * 0.2,
                takeProfit: current.close - (mother.high - mother.low) * 2.0,
            };
        }
        return null;
    },
};

// ─────────────────────────────────────────────────────────────────────────────
// ESTRATÉGIA 10 — ENGULFING COM VOLUME (nova — Price Action confirmado)
// ─────────────────────────────────────────────────────────────────────────────
const strategyEngulfing: StrategyDef = {
    id: 'ENGULFING',
    name: 'Engulfing com Volume',
    description: 'Vela que engole completamente o corpo da anterior com volume superior — demonstra que a nova força está dominando a antiga. Padrão com >60% de win rate quando em nível relevante.',
    indicators: [],
    prepareIndicators: (candles, volume) => ({
        atr:    calcATR(candles, 14),
        rsi:    calcRSIArr(candles, 14),
        volRaw: volume.map((v: any) => typeof v === 'number' ? v : v.value),
        volSMA: calculateVolumeSMA(volume, 20),
    }),
    checkSignal: (i, candles, { atr, rsi, volRaw, volSMA }) => {
        if (i < 22) return null;
        const prev = candles[i - 1];
        const curr = candles[i];
        const a = atr[i] > 0 ? atr[i] : curr.close * 0.012;

        // Volume acima da média (mínimo 1.2×)
        if ((volRaw[i] ?? 0) < (volSMA[i] ?? 0) * 1.2) return null;

        const prevBody  = Math.abs(prev.close - prev.open);
        const currBody  = Math.abs(curr.close - curr.open);
        if (prevBody < a * 0.1 || currBody < a * 0.1) return null; // corpos muito pequenos = noise

        // BULLISH ENGULFING: vela anterior vermelha, atual verde e engole o corpo anterior
        const isBullish = prev.close < prev.open             // anterior: vermelha
                       && curr.close > curr.open             // atual: verde
                       && curr.open  <= prev.close           // abre abaixo ou no fechamento anterior
                       && curr.close >= prev.open;           // fecha acima ou na abertura anterior

        // BEARISH ENGULFING: vela anterior verde, atual vermelha e engole
        const isBearish = prev.close > prev.open
                       && curr.close < curr.open
                       && curr.open  >= prev.close
                       && curr.close <= prev.open;

        if (isBullish && rsi[i] < 60) { // evita engulfing em zona de sobrecompra
            return {
                type:       'BUY',
                price:      curr.close,
                stopLoss:   curr.low - a * 0.3,
                takeProfit: curr.close + currBody * 2.5,
            };
        }

        if (isBearish && rsi[i] > 40) { // evita engulfing em zona de sobrevenda
            return {
                type:       'SELL',
                price:      curr.close,
                stopLoss:   curr.high + a * 0.3,
                takeProfit: curr.close - currBody * 2.5,
            };
        }
        return null;
    },
};

// ─── Helpers para novos setups ────────────────────────────────────────────────

// TRIX como arrays indexados (parallel com candles) — 9 períodos, signal 4 (calibração Didi/Kim)
const calcTrixRaw = (candles: CandleData[], period = 9, sigPeriod = 4): { trix: number[]; signal: number[] } => {
    const closes = candles.map(c => c.close);
    const ema1 = calculateEMA(closes, period);
    const ema2 = calculateEMA(ema1, period);
    const ema3 = calculateEMA(ema2, period);
    const trix = new Array(candles.length).fill(NaN);
    for (let i = 1; i < candles.length; i++) {
        if (!isNaN(ema3[i]) && !isNaN(ema3[i - 1]) && ema3[i - 1] !== 0)
            trix[i] = ((ema3[i] - ema3[i - 1]) / ema3[i - 1]) * 100;
    }
    const signal = new Array(candles.length).fill(NaN);
    for (let i = sigPeriod - 1; i < candles.length; i++) {
        const slice = trix.slice(i - sigPeriod + 1, i + 1).filter(v => !isNaN(v));
        if (slice.length === sigPeriod) signal[i] = slice.reduce((s, v) => s + v, 0) / sigPeriod;
    }
    return { trix, signal };
};

// Estocástico %K/%D clássico — 8 períodos, %D suavizado 3 (calibração Didi/Kim)
const calcStochastic = (candles: CandleData[], period = 8, smooth = 3): { k: number[]; d: number[] } => {
    const n = candles.length;
    const k = new Array(n).fill(NaN);
    for (let i = period - 1; i < n; i++) {
        let lo = Infinity, hi = -Infinity;
        for (let j = i - period + 1; j <= i; j++) {
            if (candles[j].low  < lo) lo = candles[j].low;
            if (candles[j].high > hi) hi = candles[j].high;
        }
        k[i] = hi > lo ? (candles[i].close - lo) / (hi - lo) * 100 : 50;
    }
    const d = new Array(n).fill(NaN);
    for (let i = period + smooth - 2; i < n; i++) {
        const sl = k.slice(i - smooth + 1, i + 1).filter(v => !isNaN(v));
        if (sl.length === smooth) d[i] = sl.reduce((s, v) => s + v, 0) / smooth;
    }
    return { k, d };
};

// ─────────────────────────────────────────────────────────────────────────────
// ESTRATÉGIA 11 — AGULHADA DIDI COMPLETA
// Regras fiéis ao método Kim Paloschi / Didi Aguiar:
//   Presidende (ADX 8p): ADX > 32 OU crescente  →  COM tendência
//   Agulhada Didi (3/8/20): cruzamento perto do zero → entra na 2ª barra após
//   Bollinger 8/2: boca abrindo confirma o timing de entrada
//   TRIX 9/4: mesma direção como filtro extra
//   IFR 7p: evita zonas extremas (não é para divergência aqui)
// ─────────────────────────────────────────────────────────────────────────────
const strategyAgulhadaFull: StrategyDef = {
    id: 'AGULHADA_FULL',
    name: 'Agulhada Didi Completa',
    description: 'ADX(8) mostra que há tendência → Agulhada Didi cruza perto do zero (início de impulso) → Bandas de Bollinger(8) abrindo como "boca de jacaré" (volatilidade entrando) → TRIX(9) no mesmo sentido (momentum confirmando) → IFR(7) fora de zona extrema. Entra na 2ª barra após o cruzamento.',
    indicators: ['Didi', 'ADX', 'TRIX', 'BB', 'IFR'],
    defaultParams: { adxPeriod: 8, bbPeriod: 8, bbDev: 2, trixPeriod: 9, trixSignal: 4, rsiPeriod: 7 },
    prepareIndicators: (candles, _volume, params) => {
        const p = { ...KIM_DEFAULTS, ...params };
        return {
            didi: calculateDidiIndex(candles),
            adx:  calculateADX(candles, p.adxPeriod),
            trix: calcTrixRaw(candles, p.trixPeriod, p.trixSignal),
            bb:   calculateBollingerBands(candles, p.bbPeriod, p.bbDev),
            rsi:  calcRSIArr(candles, p.rsiPeriod),
            atr:  calcATR(candles, 14),
        };
    },
    checkSignal: (i, candles, { didi, adx, trix, bb, rsi, atr }) => {
        if (i < 35) return null;
        const c = candles[i];
        const a = atr[i] > 0 ? atr[i] : c.close * 0.012;

        // ── 1. PRESIDENTE — lógica exata Kim Paloschi ───────────────────────
        // SEM tendência: ADX abaixo de ambos AD+/AD−  OU  (ADX ≤ 32 E decrescente)
        const adxNow  = adx.rawAdx[i]     ?? 0;
        const adxPrev = adx.rawAdx[i - 1] ?? 0;
        const pdiNow  = adx.rawPdi[i]     ?? 0;
        const ndiNow  = adx.rawNdi[i]     ?? 0;
        const adxBelowBoth = adxNow < pdiNow && adxNow < ndiNow;
        const adxFalling   = adxNow < adxPrev;
        if (adxBelowBoth || (adxNow <= 32 && adxFalling)) return null;

        // ── 2. AGULHADA DIDI — cruzamento ocorreu na barra i-1 (2ª barra = i) ──
        // rawShort = SMA(3) − SMA(8)  /  rawLong = SMA(20) − SMA(8)
        const mc1 = didi.rawShort[i - 1], ml1 = didi.rawLong[i - 1];
        const mc2 = didi.rawShort[i - 2], ml2 = didi.rawLong[i - 2];
        if (isNaN(mc1) || isNaN(ml1) || isNaN(mc2) || isNaN(ml2)) return null;

        const didiBuy  = mc2 <= ml2 && mc1 > ml1;
        const didiSell = mc2 >= ml2 && mc1 < ml1;
        if (!didiBuy && !didiSell) return null;

        // Perto do zero: agulhada verdadeira
        const threshold = a * 2.0;
        if (Math.abs(mc2) > threshold || Math.abs(ml2) > threshold) return null;

        // AD+/AD− confirma a direção do sinal (Kim: DI dominante deve concordar)
        if (didiBuy  && pdiNow < ndiNow) return null;
        if (didiSell && ndiNow < pdiNow) return null;

        // ── 3. BB 8/2 — boca de jacaré abrindo ───────────────────────────────
        const w0 = (bb.rawUpper[i]     ?? 0) - (bb.rawLower[i]     ?? 0);
        const w1 = (bb.rawUpper[i - 1] ?? 0) - (bb.rawLower[i - 1] ?? 0);
        if (w0 <= w1 * 1.002) return null;

        // ── 4. TRIX 9/4 — direção concordando ────────────────────────────────
        const tx  = trix.trix[i],     sig  = trix.signal[i];
        const trixBull = !isNaN(tx) && !isNaN(sig) && tx > sig;
        const trixBear = !isNaN(tx) && !isNaN(sig) && tx < sig;

        // ── 5. IFR 7p — zona não extrema ─────────────────────────────────────
        const rsiBuy  = rsi[i] > 25 && rsi[i] < 70;
        const rsiSell = rsi[i] < 75 && rsi[i] > 30;

        if (didiBuy  && trixBull && rsiBuy) {
            return { type: 'BUY',  price: c.close, stopLoss: c.close - a * 2.0, takeProfit: c.close + a * 4.5 };
        }
        if (didiSell && trixBear && rsiSell) {
            return { type: 'SELL', price: c.close, stopLoss: c.close + a * 2.0, takeProfit: c.close - a * 4.5 };
        }
        return null;
    },
};

// ─────────────────────────────────────────────────────────────────────────────
// ESTRATÉGIA 12 — TRIX CROSS (Especialista em mercado SEM tendência)
// Regras fiéis ao método Kim:
//   SEM tendência: ADX 8p < AD+ E ADX < AD− simultaneamente, OU ADX ≤ 32 e decrescente
//   Sinal: cruzamento TRIX 9/4 (linha cheia × tracejada)
//   Timing: Estocástico 8/3 confirma — compra perto de 20, vende perto de 80
//   "Martelo" no teto (≥90) ou fundo (≤10) sinaliza tendência emergente
// ─────────────────────────────────────────────────────────────────────────────
const strategyTrixCross: StrategyDef = {
    id: 'TRIX_CROSS',
    name: 'TRIX Cross (Lateral)',
    description: 'ADX(8) abaixo dos dois DIs (AD+/AD−) ou caindo = mercado lateral → TRIX(9) cruza sua linha tracejada (signal) = mudança de direção dentro do range → Estocástico(8) confirma: cruza perto do fundo (≤20) para compra, perto do teto (≥80) para venda.',
    indicators: ['TRIX', 'ADX', 'Estocástico'],
    defaultParams: { adxPeriod: 8, trixPeriod: 9, trixSignal: 4, stochPeriod: 8, stochSmooth: 3 },
    prepareIndicators: (candles, _volume, params) => {
        const p = { ...KIM_DEFAULTS, ...params };
        return {
            trix:  calcTrixRaw(candles, p.trixPeriod, p.trixSignal),
            adx:   calculateADX(candles, p.adxPeriod),
            stoch: calcStochastic(candles, p.stochPeriod, p.stochSmooth),
            atr:   calcATR(candles, 14),
        };
    },
    checkSignal: (i, candles, { trix, adx, stoch, atr }) => {
        if (i < 25) return null;
        const c = candles[i];
        const a = atr[i] > 0 ? atr[i] : c.close * 0.012;

        // ── 1. PRESIDENTE — SEM tendência ────────────────────────────────────
        // SEM tendência: (ADX < AD+ E ADX < AD−) OU (ADX ≤ 32 E decrescente)
        const adxNow  = adx.rawAdx[i] ?? 0;
        const pdiNow  = adx.rawPdi[i] ?? 0;
        const ndiNow  = adx.rawNdi[i] ?? 0;
        const adxPrev = adx.rawAdx[i - 2] ?? 0;
        const adxDecreasing = adxNow < adxPrev;
        const noTrend = (adxNow < pdiNow && adxNow < ndiNow) || (adxNow <= 32 && adxDecreasing);
        if (!noTrend) return null;

        // ── 2. TRIX 9/4 — cruzamento da linha cheia com a tracejada ──────────
        const tx  = trix.trix[i],     sig  = trix.signal[i];
        const txP = trix.trix[i - 1], sigP = trix.signal[i - 1];
        if (isNaN(tx) || isNaN(sig) || isNaN(txP) || isNaN(sigP)) return null;
        const trixBullCross = txP <= sigP && tx > sig;
        const trixBearCross = txP >= sigP && tx < sig;

        // ── 3. Estocástico 8/3 — zona favorável ──────────────────────────────
        const sk = stoch.k[i] ?? 50;
        const sd = stoch.d[i] ?? 50;

        // "Martelo" no fundo (≤10): tendência emergente de alta — ignora aqui
        // Opera ciclos laterais: compra perto de 20, vende perto de 80
        const stochOB = sk > 75 && sd > 75; // sobrecomprado — favorável a venda
        const stochOS = sk < 25 && sd < 25; // sobrevendido — favorável a compra

        if (trixBullCross && stochOS) {
            return { type: 'BUY',  price: c.close, stopLoss: c.close - a * 1.5, takeProfit: c.close + a * 3.0 };
        }
        if (trixBearCross && stochOB) {
            return { type: 'SELL', price: c.close, stopLoss: c.close + a * 1.5, takeProfit: c.close - a * 3.0 };
        }
        return null;
    },
};

// ─────────────────────────────────────────────────────────────────────────────
// ESTRATÉGIA 13 — BB EXPANSION (boca de jacaré — timing de entrada/saída)
// Regras fiéis ao método Kim:
//   Entrada: bandas começam a se abrir (ângulo crescente, boca de animal com fome)
//   Saída implícita: primeiro fechamento das bandas
//   BB 8 períodos, desvio 2 (calibração Kim)
//   ADX 8p crescente valida que não é sinal falso
//   Direção: preço acima/abaixo da média + IFR 7p confirma
// ─────────────────────────────────────────────────────────────────────────────
const strategyBBExpansion: StrategyDef = {
    id: 'BB_EXPANSION',
    name: 'BB Expansão (Boca de Jacaré)',
    description: 'Bandas de Bollinger(8) se abrindo em sequência = volatilidade saindo de compressão, boca de jacaré abrindo → ADX(8) crescendo = tendência nascendo → preço do lado certo da média + IFR(7) em zona razoável. Quanto maior o ângulo de abertura, mais violento o movimento esperado.',
    indicators: ['BB', 'ADX', 'IFR'],
    defaultParams: { adxPeriod: 8, bbPeriod: 8, bbDev: 2, rsiPeriod: 7 },
    prepareIndicators: (candles, _volume, params) => {
        const p = { ...KIM_DEFAULTS, ...params };
        return {
            bb:  calculateBollingerBands(candles, p.bbPeriod, p.bbDev),
            adx: calculateADX(candles, p.adxPeriod),
            rsi: calcRSIArr(candles, p.rsiPeriod),
            atr: calcATR(candles, 14),
        };
    },
    checkSignal: (i, candles, { bb, adx, rsi, atr }) => {
        if (i < 20) return null;
        const c = candles[i];
        const a = atr[i] > 0 ? atr[i] : c.close * 0.012;

        // BB 8/2 abrindo há pelo menos 2 barras consecutivas (boca de jacaré)
        const w0 = (bb.rawUpper[i]     ?? 0) - (bb.rawLower[i]     ?? 0);
        const w1 = (bb.rawUpper[i - 1] ?? 0) - (bb.rawLower[i - 1] ?? 0);
        const w2 = (bb.rawUpper[i - 2] ?? 0) - (bb.rawLower[i - 2] ?? 0);
        if (!(w0 > w1 && w1 > w2)) return null; // abertura deve ser contínua

        // Expansão mínima de 1% em relação a 2 barras atrás
        if (w2 > 0 && w0 / w2 < 1.01) return null;

        // ADX 8p crescendo — confirma que não é falso rompimento
        if ((adx.rawAdx[i] ?? 0) <= (adx.rawAdx[i - 2] ?? 0)) return null;

        const mid = bb.rawMiddle[i] ?? c.close;

        // Direção: preço deve estar do lado favorável da média + vela confirmando
        if (c.close > mid && c.close > c.open && rsi[i] < 72 && rsi[i] > 25) {
            return { type: 'BUY',  price: c.close, stopLoss: mid - a * 0.5, takeProfit: c.close + a * 4.0 };
        }
        if (c.close < mid && c.close < c.open && rsi[i] > 28 && rsi[i] < 75) {
            return { type: 'SELL', price: c.close, stopLoss: mid + a * 0.5, takeProfit: c.close - a * 4.0 };
        }
        return null;
    },
};

// ─────────────────────────────────────────────────────────────────────────────
// ESTRATÉGIA 14 — AGULHADA BB PULLBACK
// Duas fases:
//   SETUP   → Agulhada Didi cruzou nas últimas 8 barras (direção definida)
//   GATILHO → Candle atual FECHA tocando/batendo na Banda de Bollinger (8/2)
//             inferior (BUY) ou superior (SELL)
// Confirmações: Didi ainda alinhado + ADX(8) ≥ 15 + RSI(7) não extremo
// Filtro HTF (4h): aplicado externamente no hook, não aqui
// ─────────────────────────────────────────────────────────────────────────────
const strategyAgulhadaBBPullback: StrategyDef = {
    id: 'AGULHADA_BB_PULLBACK',
    name: 'Agulhada BB Pullback',
    description: 'SETUP: Agulhada Didi cruzou nas últimas 8 barras (direção definida). GATILHO: preço fecha batendo na Banda de Bollinger(8) inferior (compra) ou superior (venda) — pullback ao suporte/resistência da banda. CONFIRMAÇÃO: Didi ainda alinhado (força mantida) + ADX(8) ≥ 15 (não está morto) + IFR(7) fora de zona esgotada. FILTRO: tendência no 4h (EMA20) deve concordar.',
    indicators: ['Didi', 'BB', 'ADX', 'IFR'],
    defaultParams: { adxPeriod: 8, bbPeriod: 8, bbDev: 2, rsiPeriod: 7 },
    prepareIndicators: (candles, _volume, params) => {
        const p = { ...KIM_DEFAULTS, ...params };
        return {
            didi: calculateDidiIndex(candles),
            bb:   calculateBollingerBands(candles, p.bbPeriod, p.bbDev),
            adx:  calculateADX(candles, p.adxPeriod),
            rsi:  calcRSIArr(candles, p.rsiPeriod),
            atr:  calcATR(candles, 14),
        };
    },
    checkSignal: (i, candles, { didi, bb, adx, rsi, atr }) => {
        if (i < 35) return null;
        const c = candles[i];
        const a = atr[i] > 0 ? atr[i] : c.close * 0.012;

        // ── 1. ADX(8) mínimo — algum momentum existe ─────────────────────────
        if ((adx.rawAdx[i] ?? 0) < 15) return null;

        // ── 2. SETUP: cruzamento Agulhada nas últimas 8 barras ───────────────
        let agulhadaDir: 'BUY' | 'SELL' | null = null;
        for (let k = 1; k <= 8 && k <= i; k++) {
            const ki  = i - k;
            const ki1 = i - k - 1;
            if (ki1 < 0) break;
            const mc  = didi.rawShort[ki],  ml  = didi.rawLong[ki];
            const mc1 = didi.rawShort[ki1], ml1 = didi.rawLong[ki1];
            if (isNaN(mc) || isNaN(ml) || isNaN(mc1) || isNaN(ml1)) continue;
            if (mc1 <= ml1 && mc > ml)  { agulhadaDir = 'BUY';  break; }
            if (mc1 >= ml1 && mc < ml)  { agulhadaDir = 'SELL'; break; }
        }
        if (!agulhadaDir) return null;

        // ── 3. GATILHO: candle fecha BATENDO na banda ─────────────────────────
        const lowerBB = bb.rawLower[i] ?? 0;
        const upperBB = bb.rawUpper[i] ?? 0;
        if (lowerBB <= 0 || upperBB <= 0) return null;
        if (agulhadaDir === 'BUY'  && c.close > lowerBB) return null;
        if (agulhadaDir === 'SELL' && c.close < upperBB) return null;

        // ── 4. DIDI ainda alinhado na direção do setup ───────────────────────
        const mcNow = didi.rawShort[i] ?? 0;
        const mlNow = didi.rawLong[i]  ?? 0;
        if (agulhadaDir === 'BUY'  && mcNow <= mlNow) return null;
        if (agulhadaDir === 'SELL' && mcNow >= mlNow) return null;

        // ── 5. RSI(7) — zona razoável (não esgotado na direção errada) ────────
        if (agulhadaDir === 'BUY'  && rsi[i] > 75) return null;
        if (agulhadaDir === 'SELL' && rsi[i] < 25) return null;

        const sl = agulhadaDir === 'BUY'  ? c.close - a * 2.0 : c.close + a * 2.0;
        const tp = agulhadaDir === 'BUY'  ? c.close + a * 4.5 : c.close - a * 4.5;
        return { type: agulhadaDir, price: c.close, stopLoss: sl, takeProfit: tp };
    },
};

// ─────────────────────────────────────────────────────────────────────────────
// ESTRATÉGIA 15 — KIM MASTER (método Kim Paloschi unificado)
// Presidente detecta regime → dois modos:
//   TENDÊNCIA  : Agulhada Didi (8 barras) + BB(8/2) abrindo + TRIX(9/4) concordando + DI direção
//   LATERAL    : Cruzamento TRIX(9/4) + Estocástico(8/3) em zona favorável
// Kick: ADX sobe de i-2→i-1 depois cai i-1→i = topo/fundo iminente → ignora sinal
// Martelo Estocástico (≥85 ou ≤15): mercado saindo do lateral → bloqueia modo LATERAL
// ─────────────────────────────────────────────────────────────────────────────
const strategyKimMaster: StrategyDef = {
    id: 'KIM_MASTER',
    name: 'Kim Master (Unificado)',
    description: 'PRESIDENTE: ADX(8) decide o regime. COM TENDÊNCIA → Agulhada Didi cruzou (impulso nascendo) + Bandas(8) abrindo (jacaré com fome) + TRIX(9) no mesmo sentido + DI dominante confirma → entrada. SEM TENDÊNCIA → TRIX(9) cruza sua signal + Estocástico(8) em zona favorável (fundo/teto do range) → entrada lateral. KICK: ADX sobe depois cai de repente = topo/fundo iminente, não entra.',
    indicators: ['Didi', 'ADX', 'TRIX', 'BB', 'Estocástico', 'IFR'],
    defaultParams: { adxPeriod: 8, bbPeriod: 8, bbDev: 2, trixPeriod: 9, trixSignal: 4, rsiPeriod: 7, stochPeriod: 8, stochSmooth: 3 },
    prepareIndicators: (candles, _volume, params) => {
        const p = { ...KIM_DEFAULTS, ...params };
        return {
            didi:  calculateDidiIndex(candles),
            adx:   calculateADX(candles, p.adxPeriod),
            trix:  calcTrixRaw(candles, p.trixPeriod, p.trixSignal),
            bb:    calculateBollingerBands(candles, p.bbPeriod, p.bbDev),
            stoch: calcStochastic(candles, p.stochPeriod, p.stochSmooth),
            rsi:   calcRSIArr(candles, p.rsiPeriod),
            atr:   calcATR(candles, 14),
        };
    },
    checkSignal: (i, candles, { didi, adx, trix, bb, stoch, rsi, atr }) => {
        if (i < 35) return null;
        const c = candles[i];
        const a = atr[i] > 0 ? atr[i] : c.close * 0.012;

        // ── 1. PRESIDENTE — determina regime ─────────────────────────────────
        const adxNow  = adx.rawAdx[i]     ?? 0;
        const adxPrev = adx.rawAdx[i - 1] ?? 0;
        const adxPrev2 = adx.rawAdx[i - 2] ?? 0;
        const pdiNow  = adx.rawPdi[i]     ?? 0;
        const ndiNow  = adx.rawNdi[i]     ?? 0;
        const adxBelowBoth = adxNow < pdiNow && adxNow < ndiNow;
        const adxFalling   = adxNow < adxPrev;
        const hasTrend = !(adxBelowBoth || (adxNow <= 32 && adxFalling));

        // ── 2. KICK — ADX subiu [i-2→i-1] depois caiu [i-1→i]: topo/fundo iminente ─
        if (adxPrev2 < adxPrev && adxPrev > adxNow) return null;

        if (hasTrend) {
            // ── MODO TENDÊNCIA ────────────────────────────────────────────────

            // Agulhada Didi nas últimas 8 barras
            let agulhadaDir: 'BUY' | 'SELL' | null = null;
            for (let k = 1; k <= 8 && k <= i; k++) {
                const ki  = i - k, ki1 = i - k - 1;
                if (ki1 < 0) break;
                const mc  = didi.rawShort[ki],  ml  = didi.rawLong[ki];
                const mc1 = didi.rawShort[ki1], ml1 = didi.rawLong[ki1];
                if (isNaN(mc) || isNaN(ml) || isNaN(mc1) || isNaN(ml1)) continue;
                if (mc1 <= ml1 && mc > ml)  { agulhadaDir = 'BUY';  break; }
                if (mc1 >= ml1 && mc < ml)  { agulhadaDir = 'SELL'; break; }
            }
            if (!agulhadaDir) return null;

            // Didi ainda alinhado na direção do setup
            const mcNow = didi.rawShort[i] ?? 0;
            const mlNow = didi.rawLong[i]  ?? 0;
            if (agulhadaDir === 'BUY'  && mcNow <= mlNow) return null;
            if (agulhadaDir === 'SELL' && mcNow >= mlNow) return null;

            // BB(8/2) boca abrindo
            const w0 = (bb.rawUpper[i] ?? 0) - (bb.rawLower[i] ?? 0);
            const w1 = (bb.rawUpper[i - 1] ?? 0) - (bb.rawLower[i - 1] ?? 0);
            if (w0 <= w1 * 1.002) return null;

            // TRIX(9/4) concordando com a direção
            const tx = trix.trix[i], tSig = trix.signal[i];
            const trixBull = !isNaN(tx) && !isNaN(tSig) && tx > tSig;
            const trixBear = !isNaN(tx) && !isNaN(tSig) && tx < tSig;

            // DI dominante confirma direção
            if (agulhadaDir === 'BUY'  && pdiNow < ndiNow) return null;
            if (agulhadaDir === 'SELL' && ndiNow < pdiNow) return null;

            // RSI(7) zona razoável
            if (agulhadaDir === 'BUY'  && (rsi[i] < 25 || rsi[i] > 75)) return null;
            if (agulhadaDir === 'SELL' && (rsi[i] < 25 || rsi[i] > 75)) return null;

            if (agulhadaDir === 'BUY'  && trixBull) {
                return { type: 'BUY',  price: c.close, stopLoss: c.close - a * 2.0, takeProfit: c.close + a * 4.5 };
            }
            if (agulhadaDir === 'SELL' && trixBear) {
                return { type: 'SELL', price: c.close, stopLoss: c.close + a * 2.0, takeProfit: c.close - a * 4.5 };
            }
            return null;

        } else {
            // ── MODO LATERAL ──────────────────────────────────────────────────

            // Martelo no teto/fundo (≥85 ou ≤15): mercado formando tendência → bloqueia
            const sk = stoch.k[i] ?? 50;
            const sd = stoch.d[i] ?? 50;
            if (sk >= 85 || sk <= 15) return null;

            // Cruzamento TRIX(9/4)
            const tx   = trix.trix[i],     tSig   = trix.signal[i];
            const txP  = trix.trix[i - 1], tSigP  = trix.signal[i - 1];
            if (isNaN(tx) || isNaN(tSig) || isNaN(txP) || isNaN(tSigP)) return null;
            const trixBullCross = txP <= tSigP && tx > tSig;
            const trixBearCross = txP >= tSigP && tx < tSig;

            // Estocástico(8/3) zona favorável
            const stochOS = sk < 25 && sd < 25;
            const stochOB = sk > 75 && sd > 75;

            if (trixBullCross && stochOS) {
                return { type: 'BUY',  price: c.close, stopLoss: c.close - a * 1.5, takeProfit: c.close + a * 3.0 };
            }
            if (trixBearCross && stochOB) {
                return { type: 'SELL', price: c.close, stopLoss: c.close + a * 1.5, takeProfit: c.close - a * 3.0 };
            }
            return null;
        }
    },
};

// ─────────────────────────────────────────────────────────────────────────────
// EXPORTS
// ─────────────────────────────────────────────────────────────────────────────

export const STRATEGIES: Record<StrategyType, StrategyDef> = {
    MOMENTUM:       strategyMomentum,
    PULLBACK:       strategyPullback,
    REVERSION:      strategyReversion,
    FALSE_BREAK:    strategyFalseBreak,
    VOLUME_SPIKE:   strategyVolumeSpike,
    RSI_DIVERGENCE: strategyRsiDivergence,
    SQUEEZE:        strategySqueeze,
    BREAKOUT:       strategyBreakout,
    INSIDE_BAR:     strategyInsideBar,
    ENGULFING:      strategyEngulfing,
    AGULHADA_FULL:          strategyAgulhadaFull,
    TRIX_CROSS:             strategyTrixCross,
    BB_EXPANSION:           strategyBBExpansion,
    AGULHADA_BB_PULLBACK:   strategyAgulhadaBBPullback,
    KIM_MASTER:             strategyKimMaster,
};

export const STRATEGY_LIST = Object.values(STRATEGIES);

// ─── Snapshot de indicadores no momento do sinal ──────────────────────────────
// Captura os valores brutos de TODOS os indicadores que caracterizam o sinal.
// Usado para preservar "por que virou sinal" no trade e em todo lugar da UI.

export interface IndicatorSnapshot {
    adxNow: number;
    adxTrend: 'rising' | 'falling' | 'flat';
    pdiNow: number;
    ndiNow: number;
    didiCrossedBarsAgo: number;
    didiAligned: boolean;
    bbIsOpening: boolean;
    bbWidthPct: number;
    trixLine: number;
    trixSignalLine: number;
    trixAboveSignal: boolean;
    stochK: number;
    stochD: number;
    rsiNow: number;
    rvolNow: number;
}

export function buildIndicatorSnapshot(
    candles: CandleData[],
    volume: Array<{ value: number }>,
    direction: 'BUY' | 'SELL' | null
): IndicatorSnapshot {
    const idx = candles.length - 1;
    const adx   = calculateADX(candles, 8);
    const didi  = calculateDidiIndex(candles);
    const bb    = calculateBollingerBands(candles, 20, 2);
    const trix  = calcTrixRaw(candles, 9, 4);
    const stoch = calcStochastic(candles, 8, 3);
    const rsi   = calcRSIArr(candles, 14);
    const rvolArr = calculateRVOL(volume as any, 20);

    const adxNow  = adx.rawAdx[idx] ?? 0;
    const adxPrev = adx.rawAdx[idx - 1] ?? 0;
    const adxTrend: 'rising' | 'falling' | 'flat' =
        adxNow > adxPrev ? 'rising' : adxNow < adxPrev ? 'falling' : 'flat';

    let didiCrossedBarsAgo = 0;
    for (let k = 1; k <= 8 && k <= idx; k++) {
        const ki = idx - k, ki1 = idx - k - 1;
        if (ki1 < 0) break;
        const mc  = didi.rawShort[ki],  ml  = didi.rawLong[ki];
        const mc1 = didi.rawShort[ki1], ml1 = didi.rawLong[ki1];
        if (isNaN(mc) || isNaN(ml) || isNaN(mc1) || isNaN(ml1)) continue;
        const crossed =
            (direction === 'BUY'  && mc1 <= ml1 && mc > ml) ||
            (direction === 'SELL' && mc1 >= ml1 && mc < ml) ||
            (direction === null   && (mc1 <= ml1 && mc > ml || mc1 >= ml1 && mc < ml));
        if (crossed) { didiCrossedBarsAgo = k; break; }
    }
    const mcNow = didi.rawShort[idx] ?? 0;
    const mlNow = didi.rawLong[idx]  ?? 0;
    const didiAligned = direction === 'BUY' ? mcNow > mlNow : direction === 'SELL' ? mcNow < mlNow : false;

    const w0   = (bb.rawUpper[idx] ?? 0) - (bb.rawLower[idx] ?? 0);
    const w1   = (bb.rawUpper[idx - 1] ?? 0) - (bb.rawLower[idx - 1] ?? 0);
    const midBB = bb.rawMiddle[idx] ?? 1;
    const bbIsOpening = w0 > w1 * 1.002;
    const bbWidthPct  = midBB > 0 ? (w0 / midBB) * 100 : 0;

    const trixLine       = trix.trix[idx]   ?? 0;
    const trixSignalLine = trix.signal[idx] ?? 0;

    const rv = rvolArr[rvolArr.length - 1];

    return {
        adxNow,
        adxTrend,
        pdiNow:          adx.rawPdi[idx] ?? 0,
        ndiNow:          adx.rawNdi[idx] ?? 0,
        didiCrossedBarsAgo,
        didiAligned,
        bbIsOpening,
        bbWidthPct,
        trixLine,
        trixSignalLine,
        trixAboveSignal: trixLine > trixSignalLine,
        stochK:          stoch.k[idx] ?? 50,
        stochD:          stoch.d[idx] ?? 50,
        rsiNow:          rsi[idx] ?? 50,
        rvolNow:         !isNaN(rv) ? rv : 1,
    };
}
