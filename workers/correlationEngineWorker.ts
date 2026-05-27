/// <reference lib="webworker" />
// Correlation Intelligence Engine v2 — 4 raciocínios matemáticos no Worker

import type {
    CIWorkerInMsg, CIWorkerOutMsg, PairIntelligence, CorrConfig,
    DynamicLagResult, CorrMACDResult, ZSpreadResult, GrangerResult,
} from '../config/corrIntelligenceConfig';

// ── Primitivas matemáticas ────────────────────────────────────────────────────

function pearson(a: number[], b: number[]): number {
    const n = a.length;
    if (n < 4) return 0;
    let sumA = 0, sumB = 0;
    for (let i = 0; i < n; i++) { sumA += a[i]; sumB += b[i]; }
    const mA = sumA / n, mB = sumB / n;
    let num = 0, vA = 0, vB = 0;
    for (let i = 0; i < n; i++) {
        const da = a[i] - mA, db = b[i] - mB;
        num += da * db; vA += da * da; vB += db * db;
    }
    const d = Math.sqrt(vA * vB);
    return d < 1e-12 ? 0 : num / d;
}

function ema(series: number[], period: number): number[] {
    if (series.length === 0) return [];
    const k = 2 / (period + 1);
    const out = [series[0]];
    for (let i = 1; i < series.length; i++) out.push(series[i] * k + out[i - 1] * (1 - k));
    return out;
}

function rollingCorr(a: number[], b: number[], win: number): number[] {
    const out: number[] = [];
    const n = Math.min(a.length, b.length);
    for (let i = win - 1; i < n; i++) {
        out.push(pearson(a.slice(i - win + 1, i + 1), b.slice(i - win + 1, i + 1)));
    }
    return out;
}

function rollingMean(arr: number[], win: number): number[] {
    return arr.map((_, i) => {
        const sl = arr.slice(Math.max(0, i - win + 1), i + 1);
        return sl.reduce((s, v) => s + v, 0) / sl.length;
    });
}

function rollingStd(arr: number[], win: number, means: number[]): number[] {
    return arr.map((_, i) => {
        const sl = arr.slice(Math.max(0, i - win + 1), i + 1);
        const m = means[i];
        return Math.sqrt(sl.reduce((s, v) => s + (v - m) ** 2, 0) / sl.length);
    });
}

function linSlope(arr: number[]): number {
    const n = arr.length;
    if (n < 2) return 0;
    let sx = 0, sy = 0, sxy = 0, sx2 = 0;
    for (let i = 0; i < n; i++) { sx += i; sy += arr[i]; sxy += i * arr[i]; sx2 += i * i; }
    const d = n * sx2 - sx * sx;
    return Math.abs(d) < 1e-12 ? 0 : (n * sxy - sx * sy) / d;
}

function bestLag(rA: number[], rB: number[], maxL: number): number {
    let best = -Infinity, lag = 0;
    const n = rA.length;
    for (let L = -maxL; L <= maxL; L++) {
        const abs = Math.abs(L);
        if (n - abs < 10) continue;
        const a = L >= 0 ? rA.slice(L)       : rA.slice(0, n + L);
        const b = L >= 0 ? rB.slice(0, n - L) : rB.slice(-L);
        const c = pearson(a, b);
        if (c > best) { best = c; lag = L; }
    }
    return lag;
}

// ── Raciocínio 1: Lag Dinâmico ────────────────────────────────────────────────

function computeDynamicLag(rA: number[], rB: number[], cfg: CorrConfig, intMin: number): DynamicLagResult {
    const { maxLag, lagRollingWindow, lagTrendWindow } = cfg;
    const n = rA.length;
    const lagHistory: number[] = [];

    for (let end = lagRollingWindow; end <= n; end++) {
        lagHistory.push(bestLag(rA.slice(end - lagRollingWindow, end), rB.slice(end - lagRollingWindow, end), maxLag));
    }

    const recent = lagHistory.slice(-lagTrendWindow);
    const slope  = linSlope(recent);
    const trend: DynamicLagResult['lagTrend'] = slope < -0.3 ? 'DECREASING' : slope > 0.3 ? 'INCREASING' : 'STABLE';

    const currentLag = lagHistory.length > 0 ? lagHistory[lagHistory.length - 1] : 0;
    const absMean    = recent.reduce((s, v) => s + Math.abs(v), 0) / (recent.length || 1);

    // Consistency: fraction of recent windows where lag has a dominant direction
    const nonZero    = recent.filter(v => v !== 0);
    const posCount   = nonZero.filter(v => v > 0).length;
    const consistency = nonZero.length > 0
        ? Math.max(posCount, nonZero.length - posCount) / nonZero.length
        : 0.5;
    // 50% = random/no signal → 0; 100% = perfect → 50
    const consistencyScore = Math.min(50, Math.max(0, (consistency - 0.5) * 200));
    // Magnitude: lag relative to maxLag, scaled 6× more generously than before
    const magnitudeScore   = Math.min(50, (absMean / Math.max(1, maxLag)) * 300);

    return {
        currentLag,
        currentLagHours: (currentLag * intMin) / 60,
        lagHistory,
        lagTrend: trend,
        lagSlope: slope,
        lagSignalStrength: Math.min(100, consistencyScore + magnitudeScore),
    };
}

// ── Raciocínio 2: Correlation MACD ───────────────────────────────────────────

function computeCorrMACD(rA: number[], rB: number[], cfg: CorrConfig): CorrMACDResult {
    const { corrShortWindow, corrLongWindow, corrSignalPeriod } = cfg;

    const cShort = rollingCorr(rA, rB, corrShortWindow);
    const cLong  = rollingCorr(rA, rB, corrLongWindow);

    // alinha: cLong é mais curto, trimamos cShort
    const offset = cShort.length - cLong.length;
    const cShortA = cShort.slice(offset);

    const macdLine  = cShortA.map((v, i) => v - cLong[i]);
    const signalLine = ema(macdLine, corrSignalPeriod);
    const histogram  = macdLine.map((v, i) => v - signalLine[i]);

    let signal: CorrMACDResult['currentSignal'] = 'NEUTRAL';
    let lastCross = -1;

    for (let i = cShortA.length - 1; i >= Math.max(1, cShortA.length - 10); i--) {
        const ps = cShortA[i - 1], pl = cLong[i - 1];
        const cs = cShortA[i],    cl = cLong[i];
        if (ps <= pl && cs > cl) { signal = 'BULLISH_CROSS'; lastCross = i; break; }
        if (ps >= pl && cs < cl) { signal = 'BEARISH_CROSS'; lastCross = i; break; }
    }

    if (signal === 'NEUTRAL' && histogram.length > 1) {
        const cur  = histogram[histogram.length - 1];
        const prev = histogram[histogram.length - 2];
        if (cur > 0 && cur > prev) signal = 'STRENGTHENING';
        else if (cur < 0 && cur < prev) signal = 'WEAKENING';
    }

    return {
        corrShort: cShort,
        corrLong: cLong,
        macdLine,
        signalLine,
        histogram,
        currentSignal: signal,
        lastCrossoverIndex: lastCross,
        momentum: histogram.length > 0 ? histogram[histogram.length - 1] : 0,
    };
}

// ── Raciocínio 3: Z-Score Spread ─────────────────────────────────────────────

function computeZSpread(cA: number[], cB: number[], cfg: CorrConfig): ZSpreadResult {
    const { zscoreWindow, zThresholdHigh, zThresholdLow, spreadMAperiod } = cfg;
    const n = Math.min(cA.length, cB.length);
    const a = cA.slice(0, n), b = cB.slice(0, n);

    const mA = rollingMean(a, zscoreWindow);
    const mB = rollingMean(b, zscoreWindow);
    const sA = rollingStd(a, zscoreWindow, mA);
    const sB = rollingStd(b, zscoreWindow, mB);

    const zA = a.map((v, i) => sA[i] < 1e-12 ? 0 : (v - mA[i]) / sA[i]);
    const zB = b.map((v, i) => sB[i] < 1e-12 ? 0 : (v - mB[i]) / sB[i]);
    const spread    = zA.map((v, i) => v - zB[i]);
    const spreadMA  = ema(spread, spreadMAperiod);

    const cur  = spread[spread.length - 1] ?? 0;
    const prev = spread.length > 1 ? spread[spread.length - 2] : 0;

    let regime: ZSpreadResult['regime'] = 'NEUTRAL';
    if (cur > zThresholdHigh) regime = 'A_OVERBOUGHT';
    else if (cur < -zThresholdHigh) regime = 'B_OVERBOUGHT';
    else if (prev > zThresholdLow && cur <= zThresholdLow && cur >= 0) regime = 'MEAN_REVERSION_DOWN';
    else if (prev < -zThresholdLow && cur >= -zThresholdLow && cur <= 0) regime = 'MEAN_REVERSION_UP';

    // probabilidade histórica de reversão à média
    const lookback = spread.slice(-200);
    let revTotal = 0, revOk = 0, totalC = 0;
    let inRev = false, startI = 0;
    for (let i = 0; i < lookback.length; i++) {
        if (!inRev && Math.abs(lookback[i]) > zThresholdHigh) { inRev = true; revTotal++; startI = i; }
        if (inRev && Math.abs(lookback[i]) < zThresholdLow)   { revOk++; totalC += i - startI; inRev = false; }
    }

    return {
        zscoreA: zA, zscoreB: zB, spread, spreadMA, currentSpread: cur, regime,
        meanReversionProb: revTotal > 0 ? (revOk / revTotal) * 100 : 50,
        historicalReversionAvgCandles: revOk > 0 ? Math.round(totalC / revOk) : 4,
    };
}

// ── Raciocínio 4: Granger Causality (simplificado) ───────────────────────────

function computeGranger(rA: number[], rB: number[], cfg: CorrConfig): GrangerResult {
    const { grangerMaxLag, grangerMinScore } = cfg;
    const n = rA.length;
    const corrAB: number[] = [], corrBA: number[] = [];

    for (let L = 1; L <= grangerMaxLag; L++) {
        if (n - L < 10) { corrAB.push(0); corrBA.push(0); continue; }
        corrAB.push(pearson(rA.slice(0, n - L), rB.slice(L)));
        corrBA.push(pearson(rB.slice(0, n - L), rA.slice(L)));
    }

    const maxAB = Math.max(...corrAB.map(Math.abs));
    const maxBA = Math.max(...corrBA.map(Math.abs));

    let direction: GrangerResult['direction'] = 'NONE';
    let score = 0, lag = 1;
    const threshold = 0.1;

    if (maxAB > maxBA && maxAB > threshold) {
        direction = 'A_CAUSES_B'; score = maxAB * 100;
        lag = corrAB.findIndex(v => Math.abs(v) === maxAB) + 1;
    } else if (maxBA > maxAB && maxBA > threshold) {
        direction = 'B_CAUSES_A'; score = maxBA * 100;
        lag = corrBA.findIndex(v => Math.abs(v) === maxBA) + 1;
    } else if (maxAB > threshold && maxBA > threshold) {
        direction = 'BIDIRECTIONAL'; score = Math.max(maxAB, maxBA) * 100; lag = 1;
    }

    return {
        grangerScore: score, bestGrangerLag: lag, direction,
        lagCorrelations: corrAB,
        isStatisticallySignificant: score > grangerMinScore,
    };
}

// ── Score composto & insight ──────────────────────────────────────────────────

function macdSignalScore(s: CorrMACDResult['currentSignal']): number {
    return s === 'BULLISH_CROSS' ? 85 : s === 'STRENGTHENING' ? 65 :
           s === 'NEUTRAL' ? 45 : s === 'WEAKENING' ? 25 : 10;
}

function zSpreadScore(z: ZSpreadResult, cfg: CorrConfig): number {
    const abs = Math.abs(z.currentSpread);
    if (abs > cfg.zThresholdHigh) return z.meanReversionProb;
    if (abs > cfg.zThresholdLow)  return 50 + (abs - cfg.zThresholdLow) * 20;
    return 30;
}

function buildInsight(sA: string, sB: string, lag: DynamicLagResult, macd: CorrMACDResult, z: ZSpreadResult, g: GrangerResult): string {
    const a = sA.replace('USDT', ''), b = sB.replace('USDT', '');
    if (lag.lagTrend === 'DECREASING' && lag.lagSignalStrength > 40)
        return `${b} está ${Math.abs(lag.currentLagHours).toFixed(1)}h atrás de ${a} — lag diminuindo (slope ${lag.lagSlope.toFixed(2)}/c), seguimento iminente`;
    if (macd.currentSignal === 'BULLISH_CROSS')
        return `Corr MACD cruzou para cima — sincronização ${a}/${b} acelerando`;
    if (z.regime === 'A_OVERBOUGHT' || z.regime === 'B_OVERBOUGHT') {
        const who = z.regime === 'A_OVERBOUGHT' ? a : b;
        return `Spread Z em ${z.currentSpread.toFixed(2)}σ — ${who} esticado, mean reversion ${z.meanReversionProb.toFixed(0)}% (avg ${z.historicalReversionAvgCandles}c)`;
    }
    if (g.isStatisticallySignificant && (g.direction === 'A_CAUSES_B' || g.direction === 'B_CAUSES_A')) {
        const from = g.direction === 'A_CAUSES_B' ? a : b;
        const to   = g.direction === 'A_CAUSES_B' ? b : a;
        return `Granger ${g.grangerScore.toFixed(0)}/100: ${from} causa ${to} com lag ${g.bestGrangerLag}c`;
    }
    if (macd.currentSignal === 'STRENGTHENING')
        return `Correlação ${a}/${b} em fortalecimento — momentum ${(macd.momentum * 100).toFixed(1)}%`;
    return `${a}/${b} em regime ${z.regime.replace('_', ' ')} — monitorando convergência`;
}

function actionSignal(score: number, lag: DynamicLagResult, macd: CorrMACDResult, z: ZSpreadResult, g: GrangerResult, minScore: number) {
    const strong = [
        lag.lagTrend === 'DECREASING' && lag.lagSignalStrength > 40,
        macd.currentSignal === 'BULLISH_CROSS' || macd.currentSignal === 'STRENGTHENING',
        Math.abs(z.currentSpread) > 1.2 && z.meanReversionProb > 50,
        g.isStatisticallySignificant && g.direction !== 'NONE',
    ].filter(Boolean).length;

    if (score >= 65 && strong >= 2) return { signal: 'STRONG_FOLLOW' as const, conf: score };
    if (score >= 48 && strong >= 1) return { signal: 'LIKELY_FOLLOW' as const, conf: score };
    if (score >= minScore)          return { signal: 'WATCH'          as const, conf: score };
    if (macd.currentSignal === 'BEARISH_CROSS' || macd.currentSignal === 'WEAKENING')
                                    return { signal: 'DIVERGING'       as const, conf: 100 - score };
    return { signal: 'NEUTRAL' as const, conf: score };
}

// ── Handler ───────────────────────────────────────────────────────────────────

self.onmessage = (evt: MessageEvent<CIWorkerInMsg>) => {
    const msg = evt.data;
    if (msg.type !== 'ANALYZE') return;

    const { symbolA, symbolB, closesA, closesB, returnsA, returnsB, config, intervalMinutes } = msg;

    try {
        const dynLag = computeDynamicLag(returnsA, returnsB, config, intervalMinutes);
        const cMacd  = computeCorrMACD(returnsA, returnsB, config);
        const zSpr   = computeZSpread(closesA, closesB, config);
        const gran   = computeGranger(returnsA, returnsB, config);

        const w = config.weights;
        const composite = Math.min(100, Math.max(0,
            dynLag.lagSignalStrength  * w.lag    +
            macdSignalScore(cMacd.currentSignal) * w.macd   +
            zSpreadScore(zSpr, config)           * w.zspread +
            gran.grangerScore                    * w.granger,
        ));

        const pearsonCorr = pearson(returnsA, returnsB);
        const insight     = buildInsight(symbolA, symbolB, dynLag, cMacd, zSpr, gran);
        const { signal, conf } = actionSignal(composite, dynLag, cMacd, zSpr, gran, config.minCompositeScore);

        const result: PairIntelligence = {
            symbolA, symbolB, interval: '',
            analyzedAt: Date.now(),
            dynamicLag: dynLag, corrMACD: cMacd, zSpread: zSpr, granger: gran,
            compositeScore: composite,
            primaryInsight: insight,
            actionSignal: signal,
            actionConfidence: conf,
            pearsonCorr,
        };

        self.postMessage({ type: 'RESULT', result } satisfies CIWorkerOutMsg);
    } catch (e) {
        console.error('[corrEngineWorker]', e);
    }
};
