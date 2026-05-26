/// <reference lib="webworker" />
// Web Worker — Double Break Reversal Detector
// Recebe: DBWorkerAnalyzeMsg  |  Envia: DBWorkerResultMsg | DBWorkerDoneMsg
//
// BULL_TRAP: range com higher-highs → 2 quebras acima da resistência → recuo abrupto
// BEAR_TRAP: range com lower-lows  → 2 quebras abaixo do suporte    → recuperação abrupta

import type {
    DBWorkerInMsg,
    DBWorkerOutMsg,
    DoubleBreakConfig,
    DoubleBreakPattern,
} from '../config/doubleBreakConfig';
import type { OHLCVPoint } from '../config/leadLagConfig';

// ─────────────────────────────────────────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────────────────────────────────────────

/** Média aritmética. Retorna 0 para arrays vazios. */
function avg(arr: number[]): number {
    if (arr.length === 0) return 0;
    let sum = 0;
    for (let i = 0; i < arr.length; i++) sum += arr[i];
    return sum / arr.length;
}

/**
 * Regressão linear simples — retorna a inclinação (slope).
 * xs e ys devem ter o mesmo comprimento e pelo menos 2 elementos.
 * Retorna 0 se houver divisão por zero.
 */
function linearSlope(xs: number[], ys: number[]): number {
    const n = xs.length;
    if (n < 2 || n !== ys.length) return 0;
    let sumX = 0, sumY = 0, sumXY = 0, sumXX = 0;
    for (let i = 0; i < n; i++) {
        sumX  += xs[i];
        sumY  += ys[i];
        sumXY += xs[i] * ys[i];
        sumXX += xs[i] * xs[i];
    }
    const denom = n * sumXX - sumX * sumX;
    if (Math.abs(denom) < 1e-12) return 0;
    return (n * sumXY - sumX * sumY) / denom;
}

/**
 * Encontra picos locais em um array de valores.
 * Um índice i é pico local se values[i] > values[i-1] e values[i] > values[i+1]
 * (com a distância mínima `minDistance` entre picos consecutivos).
 * Retorna lista ordenada por índice.
 */
function findLocalPeaks(
    values: number[],
    minDistance = 2,
): { idx: number; value: number }[] {
    const peaks: { idx: number; value: number }[] = [];
    if (values.length < 3) return peaks;

    let lastPeakIdx = -Infinity;

    for (let i = 1; i < values.length - 1; i++) {
        if (
            values[i] > values[i - 1] &&
            values[i] > values[i + 1] &&
            i - lastPeakIdx >= minDistance
        ) {
            peaks.push({ idx: i, value: values[i] });
            lastPeakIdx = i;
        }
    }
    return peaks;
}

/**
 * Encontra vales locais em um array de valores (mínimos locais).
 * Espelho de findLocalPeaks mas com condição invertida.
 */
function findLocalTroughs(
    values: number[],
    minDistance = 2,
): { idx: number; value: number }[] {
    const troughs: { idx: number; value: number }[] = [];
    if (values.length < 3) return troughs;

    let lastTroughIdx = -Infinity;

    for (let i = 1; i < values.length - 1; i++) {
        if (
            values[i] < values[i - 1] &&
            values[i] < values[i + 1] &&
            i - lastTroughIdx >= minDistance
        ) {
            troughs.push({ idx: i, value: values[i] });
            lastTroughIdx = i;
        }
    }
    return troughs;
}

/** Gera um ID de padrão determinístico. */
function makePatternId(symbol: string, detectedAt: number): string {
    return `${symbol}_${detectedAt}`;
}

// ─────────────────────────────────────────────────────────────────────────────
// BULL TRAP DETECTOR
// ─────────────────────────────────────────────────────────────────────────────

function detectBullTraps(
    candles: OHLCVPoint[],
    symbol: string,
    interval: string,
    cfg: DoubleBreakConfig,
): DoubleBreakPattern[] {
    const patterns: DoubleBreakPattern[] = [];

    // Mínimo absoluto de candles necessários para o algoritmo
    const minRequired =
        cfg.rangeLookback +
        cfg.maxCandlesBetweenBreaks * 2 +
        cfg.maxCandlesForDrop +
        5;
    if (candles.length < minRequired) return patterns;

    // Índice a partir do qual buscamos (janela completa disponível antes)
    const windowStart = cfg.rangeLookback;
    // Índice máximo de windowEnd: precisa de espaço para as quebras e correção depois
    const windowEndMax =
        candles.length -
        cfg.maxCandlesBetweenBreaks * 2 -
        cfg.maxCandlesForDrop -
        5;

    // Rastrea o último windowEnd onde emitimos padrão (para deduplicação)
    let lastEmittedWindowEnd = -Infinity;

    for (let windowEnd = windowStart; windowEnd <= windowEndMax; windowEnd++) {
        // Deduplicação: pula janelas sobrepostas com o último padrão emitido
        if (windowEnd - lastEmittedWindowEnd < cfg.rangeLookback) continue;

        const winStartIdx = windowEnd - cfg.rangeLookback;
        const window = candles.slice(winStartIdx, windowEnd);

        if (window.length < cfg.minRangeCandles) continue;

        // ── 1. VALIDAÇÃO DO RANGE ─────────────────────────────────────────────

        let rangeHigh = -Infinity;
        let rangeLow  =  Infinity;
        const bodies: number[] = [];

        for (const c of window) {
            if (c.high > rangeHigh) rangeHigh = c.high;
            if (c.low  < rangeLow)  rangeLow  = c.low;
            bodies.push(Math.abs(c.close - c.open));
        }

        if (!isFinite(rangeHigh) || !isFinite(rangeLow)) continue;

        const rangeSize = rangeHigh - rangeLow;
        if (rangeSize <= 0) continue;

        const avgBody = avg(bodies);
        // Range deve ser PEQUENO em relação aos corpos (é um range, não tendência)
        if (avgBody > 0 && rangeSize >= avgBody * cfg.rangeMultiplier) continue;

        // ── 2. HIGHER HIGHS dentro do range ──────────────────────────────────

        const windowHighs = window.map(c => c.high);
        const localPeaks  = findLocalPeaks(windowHighs, 2);

        if (localPeaks.length < cfg.minHigherHighs) continue;

        // Apenas os últimos N picos (minHigherHighs) para a regressão
        const relevantPeaks = localPeaks.slice(-cfg.minHigherHighs);
        const peakXs = relevantPeaks.map(p => p.idx);
        const peakYs = relevantPeaks.map(p => p.value);

        const slope = linearSlope(peakXs, peakYs);
        if (slope <= cfg.minSlope) continue;

        // ── 3. BREAK 1 ────────────────────────────────────────────────────────

        const resistance = rangeHigh;

        // Volume médio nos últimos volumeLookback candles antes de windowEnd
        const volLookbackStart = Math.max(0, windowEnd - cfg.volumeLookback);
        const avgVol = avg(
            candles.slice(volLookbackStart, windowEnd).map(c => c.volume),
        );

        let break1Idx = -1;
        let break1Price = 0;
        let break1Vol   = 0;

        const break1SearchEnd = Math.min(
            windowEnd + cfg.maxCandlesBetweenBreaks + 5,
            candles.length - 1,
        );

        for (let j = windowEnd; j <= break1SearchEnd; j++) {
            const c = candles[j];
            const breakPrice = cfg.breakMustCloseAbove ? c.close : c.high;
            if (breakPrice > resistance * (1 + cfg.breakThreshold / 100)) {
                // Confirmação de volume
                if (cfg.requireVolumeConfirm && avgVol > 0) {
                    if (c.volume < avgVol * cfg.minVolumeMultiplier) continue;
                }
                break1Idx   = j;
                break1Price = breakPrice;
                break1Vol   = c.volume;
                break;
            }
        }

        if (break1Idx === -1) continue;

        // ── 4. BREAK 2 ────────────────────────────────────────────────────────

        let break2Idx = -1;
        let break2Price = 0;
        let break2Vol   = 0;

        const break2SearchEnd = Math.min(
            break1Idx + cfg.maxCandlesBetweenBreaks,
            candles.length - 1,
        );

        for (let j = break1Idx + 1; j <= break2SearchEnd; j++) {
            const c = candles[j];
            const breakPrice = cfg.breakMustCloseAbove ? c.close : c.high;
            if (breakPrice > resistance * (1 + cfg.breakThreshold / 100)) {
                if (cfg.requireVolumeConfirm && avgVol > 0) {
                    if (c.volume < avgVol * cfg.minVolumeMultiplier) continue;
                }
                break2Idx   = j;
                break2Price = breakPrice;
                break2Vol   = c.volume;
                break;
            }
        }

        if (break2Idx === -1) continue;

        const candlesBetweenBreaks = break2Idx - break1Idx;

        // ── 5. CORREÇÃO (recuo após Break 2) ─────────────────────────────────

        // Máxima de referência: candle do break2 e o seguinte
        const refHighIdx = Math.min(break2Idx + 1, candles.length - 1);
        const correctionHigh = Math.max(
            candles[break2Idx].high,
            candles[refHighIdx].high,
        );

        if (correctionHigh <= 0) continue;

        let correctionLow      = Infinity;
        let correctionCandles  = 0;
        let foundCorrection    = false;

        const corrSearchEnd = Math.min(
            break2Idx + cfg.maxCandlesForDrop,
            candles.length - 1,
        );

        for (let j = break2Idx + 1; j <= corrSearchEnd; j++) {
            const c = candles[j];
            const drop = ((correctionHigh - c.low) / correctionHigh) * 100;
            if (drop > cfg.correctionThreshold) {
                correctionLow     = c.low;
                correctionCandles = j - break2Idx;
                foundCorrection   = true;
                break;
            }
        }

        if (!foundCorrection || !isFinite(correctionLow)) continue;

        const correctionPct = ((correctionHigh - correctionLow) / correctionHigh) * 100;

        // ── 6. SCORE e CONFIANÇA ──────────────────────────────────────────────

        const volumeMultiplier = avgVol > 0
            ? (break1Vol + break2Vol) / 2 / avgVol
            : 1;

        const slopeScore = Math.min(slope / (cfg.minSlope * 10), 1) * 30;
        const corrScore  = Math.min(correctionPct / (cfg.correctionThreshold * 3), 1) * 30;
        const volScore   = Math.min(volumeMultiplier / (cfg.minVolumeMultiplier * 2), 1) * 20;
        const speedScore = Math.max(
            0,
            1 - candlesBetweenBreaks / cfg.maxCandlesBetweenBreaks,
        ) * 20;

        const score = slopeScore + corrScore + volScore + speedScore;
        const confidence: DoubleBreakPattern['confidence'] =
            score > 70 ? 'HIGH' : score > 45 ? 'MEDIUM' : 'LOW';

        // ── 7. EMITE PADRÃO ───────────────────────────────────────────────────

        const detectedAt = candles[break2Idx + correctionCandles].time;

        const pattern: DoubleBreakPattern = {
            id:                   makePatternId(symbol, detectedAt),
            symbol,
            interval,
            patternType:          'BULL_TRAP',
            detectedAt,
            // Range
            rangeStart:           candles[winStartIdx].time,
            rangeEnd:             candles[windowEnd - 1].time,
            rangeHigh,
            rangeLow,
            rangeCandles:         window.length,
            // Trend
            higherHighs:          relevantPeaks.map(p => p.value),
            slopeAngle:           slope,
            // Breaks
            break1Time:           candles[break1Idx].time,
            break1Price,
            break1Volume:         break1Vol,
            break2Time:           candles[break2Idx].time,
            break2Price,
            break2Volume:         break2Vol,
            candlesBetweenBreaks,
            // Correction
            correctionHigh,
            correctionLow,
            correctionPct:        parseFloat(correctionPct.toFixed(3)),
            correctionCandles,
            // Quality
            confidence,
            score:                parseFloat(score.toFixed(1)),
            volumeMultiplier:     parseFloat(volumeMultiplier.toFixed(3)),
        };

        patterns.push(pattern);
        lastEmittedWindowEnd = windowEnd;
    }

    return patterns;
}

// ─────────────────────────────────────────────────────────────────────────────
// BEAR TRAP DETECTOR (espelho do BULL_TRAP)
// ─────────────────────────────────────────────────────────────────────────────

function detectBearTraps(
    candles: OHLCVPoint[],
    symbol: string,
    interval: string,
    cfg: DoubleBreakConfig,
): DoubleBreakPattern[] {
    const patterns: DoubleBreakPattern[] = [];

    const minRequired =
        cfg.rangeLookback +
        cfg.maxCandlesBetweenBreaks * 2 +
        cfg.maxCandlesForDrop +
        5;
    if (candles.length < minRequired) return patterns;

    const windowStart  = cfg.rangeLookback;
    const windowEndMax =
        candles.length -
        cfg.maxCandlesBetweenBreaks * 2 -
        cfg.maxCandlesForDrop -
        5;

    let lastEmittedWindowEnd = -Infinity;

    for (let windowEnd = windowStart; windowEnd <= windowEndMax; windowEnd++) {
        if (windowEnd - lastEmittedWindowEnd < cfg.rangeLookback) continue;

        const winStartIdx = windowEnd - cfg.rangeLookback;
        const window = candles.slice(winStartIdx, windowEnd);

        if (window.length < cfg.minRangeCandles) continue;

        // ── 1. VALIDAÇÃO DO RANGE ─────────────────────────────────────────────

        let rangeHigh = -Infinity;
        let rangeLow  =  Infinity;
        const bodies: number[] = [];

        for (const c of window) {
            if (c.high > rangeHigh) rangeHigh = c.high;
            if (c.low  < rangeLow)  rangeLow  = c.low;
            bodies.push(Math.abs(c.close - c.open));
        }

        if (!isFinite(rangeHigh) || !isFinite(rangeLow)) continue;

        const rangeSize = rangeHigh - rangeLow;
        if (rangeSize <= 0) continue;

        const avgBody = avg(bodies);
        if (avgBody > 0 && rangeSize >= avgBody * cfg.rangeMultiplier) continue;

        // ── 2. LOWER LOWS dentro do range ────────────────────────────────────

        const windowLows  = window.map(c => c.low);
        const localTroughs = findLocalTroughs(windowLows, 2);

        if (localTroughs.length < cfg.minHigherHighs) continue;

        // Apenas os últimos N vales para a regressão
        const relevantTroughs = localTroughs.slice(-cfg.minHigherHighs);
        const troughXs = relevantTroughs.map(t => t.idx);
        const troughYs = relevantTroughs.map(t => t.value);

        // Para BEAR_TRAP: slope deve ser NEGATIVO (vales descendo)
        const slope = linearSlope(troughXs, troughYs);
        if (slope >= -cfg.minSlope) continue;  // must be negative and steep enough

        // ── 3. BREAK 1 (quebra ABAIXO do suporte) ────────────────────────────

        const support = rangeLow;

        const volLookbackStart = Math.max(0, windowEnd - cfg.volumeLookback);
        const avgVol = avg(
            candles.slice(volLookbackStart, windowEnd).map(c => c.volume),
        );

        let break1Idx = -1;
        let break1Price = 0;
        let break1Vol   = 0;

        const break1SearchEnd = Math.min(
            windowEnd + cfg.maxCandlesBetweenBreaks + 5,
            candles.length - 1,
        );

        for (let j = windowEnd; j <= break1SearchEnd; j++) {
            const c = candles[j];
            // Para bear: exige fechamento abaixo do suporte (ou apenas low se breakMustCloseAbove=false)
            const breakPrice = cfg.breakMustCloseAbove ? c.close : c.low;
            if (breakPrice < support * (1 - cfg.breakThreshold / 100)) {
                if (cfg.requireVolumeConfirm && avgVol > 0) {
                    if (c.volume < avgVol * cfg.minVolumeMultiplier) continue;
                }
                break1Idx   = j;
                break1Price = breakPrice;
                break1Vol   = c.volume;
                break;
            }
        }

        if (break1Idx === -1) continue;

        // ── 4. BREAK 2 ────────────────────────────────────────────────────────

        let break2Idx = -1;
        let break2Price = 0;
        let break2Vol   = 0;

        const break2SearchEnd = Math.min(
            break1Idx + cfg.maxCandlesBetweenBreaks,
            candles.length - 1,
        );

        for (let j = break1Idx + 1; j <= break2SearchEnd; j++) {
            const c = candles[j];
            const breakPrice = cfg.breakMustCloseAbove ? c.close : c.low;
            if (breakPrice < support * (1 - cfg.breakThreshold / 100)) {
                if (cfg.requireVolumeConfirm && avgVol > 0) {
                    if (c.volume < avgVol * cfg.minVolumeMultiplier) continue;
                }
                break2Idx   = j;
                break2Price = breakPrice;
                break2Vol   = c.volume;
                break;
            }
        }

        if (break2Idx === -1) continue;

        const candlesBetweenBreaks = break2Idx - break1Idx;

        // ── 5. CORREÇÃO (recuperação após Break 2) ────────────────────────────

        // Mínima de referência: candle do break2 e o seguinte
        const refLowIdx = Math.min(break2Idx + 1, candles.length - 1);
        const correctionLowRef = Math.min(
            candles[break2Idx].low,
            candles[refLowIdx].low,
        );

        if (correctionLowRef <= 0) continue;

        let correctionHighResult = -Infinity;
        let correctionCandles   = 0;
        let foundRecovery       = false;

        const corrSearchEnd = Math.min(
            break2Idx + cfg.maxCandlesForDrop,
            candles.length - 1,
        );

        for (let j = break2Idx + 1; j <= corrSearchEnd; j++) {
            const c = candles[j];
            const rise = ((c.high - correctionLowRef) / correctionLowRef) * 100;
            if (rise > cfg.correctionThreshold) {
                correctionHighResult = c.high;
                correctionCandles    = j - break2Idx;
                foundRecovery        = true;
                break;
            }
        }

        if (!foundRecovery || !isFinite(correctionHighResult)) continue;

        const correctionPct =
            ((correctionHighResult - correctionLowRef) / correctionLowRef) * 100;

        // ── 6. SCORE e CONFIANÇA ──────────────────────────────────────────────

        const slopeAbs = Math.abs(slope);

        const volumeMultiplier = avgVol > 0
            ? (break1Vol + break2Vol) / 2 / avgVol
            : 1;

        const slopeScore = Math.min(slopeAbs / (cfg.minSlope * 10), 1) * 30;
        const corrScore  = Math.min(correctionPct / (cfg.correctionThreshold * 3), 1) * 30;
        const volScore   = Math.min(volumeMultiplier / (cfg.minVolumeMultiplier * 2), 1) * 20;
        const speedScore = Math.max(
            0,
            1 - candlesBetweenBreaks / cfg.maxCandlesBetweenBreaks,
        ) * 20;

        const score = slopeScore + corrScore + volScore + speedScore;
        const confidence: DoubleBreakPattern['confidence'] =
            score > 70 ? 'HIGH' : score > 45 ? 'MEDIUM' : 'LOW';

        // ── 7. EMITE PADRÃO ───────────────────────────────────────────────────

        const detectedAt = candles[break2Idx + correctionCandles].time;

        const pattern: DoubleBreakPattern = {
            id:                   makePatternId(symbol, detectedAt),
            symbol,
            interval,
            patternType:          'BEAR_TRAP',
            detectedAt,
            // Range
            rangeStart:           candles[winStartIdx].time,
            rangeEnd:             candles[windowEnd - 1].time,
            rangeHigh,
            rangeLow,
            rangeCandles:         window.length,
            // Trend
            higherHighs:          relevantTroughs.map(t => t.value),  // lower lows stored here
            slopeAngle:           slope,
            // Breaks
            break1Time:           candles[break1Idx].time,
            break1Price,
            break1Volume:         break1Vol,
            break2Time:           candles[break2Idx].time,
            break2Price,
            break2Volume:         break2Vol,
            candlesBetweenBreaks,
            // Correction — note semantics are inverted for bear trap:
            //   correctionHigh = the recovered high (price went UP)
            //   correctionLow  = the low after break 2 (lowest point of trap)
            correctionHigh:       correctionHighResult,
            correctionLow:        correctionLowRef,
            correctionPct:        parseFloat(correctionPct.toFixed(3)),
            correctionCandles,
            // Quality
            confidence,
            score:                parseFloat(score.toFixed(1)),
            volumeMultiplier:     parseFloat(volumeMultiplier.toFixed(3)),
        };

        patterns.push(pattern);
        lastEmittedWindowEnd = windowEnd;
    }

    return patterns;
}

// ─────────────────────────────────────────────────────────────────────────────
// Worker handler
// ─────────────────────────────────────────────────────────────────────────────

self.onmessage = (event: MessageEvent<DBWorkerInMsg>) => {
    const msg = event.data;
    if (msg.type !== 'ANALYZE') return;

    const { symbol, interval, candles, config } = msg;

    // Sanity-check: precisa de pelo menos o mínimo de candles
    if (!Array.isArray(candles) || candles.length < config.rangeLookback + 10) {
        const out: DBWorkerOutMsg = { type: 'RESULT', patterns: [], symbol };
        self.postMessage(out);
        return;
    }

    const patterns: DoubleBreakPattern[] = [];

    if (config.direction !== 'BEAR_TRAP') {
        patterns.push(...detectBullTraps(candles, symbol, interval, config));
    }
    if (config.direction !== 'BULL_TRAP') {
        patterns.push(...detectBearTraps(candles, symbol, interval, config));
    }

    // Mais recente primeiro
    patterns.sort((a, b) => b.detectedAt - a.detectedAt);

    const out: DBWorkerOutMsg = { type: 'RESULT', patterns, symbol };
    self.postMessage(out);
};

export {};
