/// <reference lib="webworker" />
// Web Worker — toda a matemática pesada roda fora da thread principal
// Recebe: WorkerAnalyzeMsg  |  Envia: WorkerResultMsg | WorkerDoneMsg

import type { WorkerInMsg, WorkerOutMsg, PairAnalysis, LagResult } from '../config/leadLagConfig';

// ── Pearson correlation ───────────────────────────────────────────────────────
function pearson(a: number[], b: number[]): number {
    const n = a.length;
    if (n < 4) return 0;
    let sumA = 0, sumB = 0;
    for (let i = 0; i < n; i++) { sumA += a[i]; sumB += b[i]; }
    const meanA = sumA / n;
    const meanB = sumB / n;
    let num = 0, varA = 0, varB = 0;
    for (let i = 0; i < n; i++) {
        const da = a[i] - meanA;
        const db = b[i] - meanB;
        num  += da * db;
        varA += da * da;
        varB += db * db;
    }
    const denom = Math.sqrt(varA * varB);
    return denom < 1e-12 ? 0 : num / denom;
}

// ── Cross-correlation com lag sweep ──────────────────────────────────────────
// lag > 0 → B lidera A (B se moveu antes, A seguiu depois)
// lag < 0 → A lidera B (A se moveu antes, B seguiu depois)
function crossCorrelation(
    returnsA: number[],
    returnsB: number[],
    maxLag: number,
): LagResult[] {
    const results: LagResult[] = [];
    const n = returnsA.length;

    for (let lag = -maxLag; lag <= maxLag; lag++) {
        const absLag = Math.abs(lag);
        if (n - absLag < 10) continue;

        let a: number[], b: number[];
        if (lag >= 0) {
            // B lidera: B[0..n-lag-1] → A[lag..n-1]
            a = returnsA.slice(lag);
            b = returnsB.slice(0, n - lag);
        } else {
            // A lidera: A[0..n+lag-1] → B[-lag..n-1]
            a = returnsA.slice(0, n + lag);
            b = returnsB.slice(-lag);
        }
        results.push({ lag, correlation: pearson(a, b) });
    }
    return results;
}

// ── Rolling correlation (janela deslizante) ───────────────────────────────────
function rollingCorrelation(a: number[], b: number[], window: number): number[] {
    const result: number[] = [];
    const n = a.length;
    for (let i = window; i <= n; i++) {
        result.push(pearson(a.slice(i - window, i), b.slice(i - window, i)));
    }
    return result;
}

// ── Beta: sensibilidade de B em relação a A ───────────────────────────────────
function calcBeta(returnsA: number[], returnsB: number[]): number {
    const n = returnsA.length;
    if (n < 4) return 1;
    let meanA = 0, meanB = 0;
    for (let i = 0; i < n; i++) { meanA += returnsA[i]; meanB += returnsB[i]; }
    meanA /= n; meanB /= n;
    let cov = 0, varA = 0;
    for (let i = 0; i < n; i++) {
        cov  += (returnsA[i] - meanA) * (returnsB[i] - meanB);
        varA += (returnsA[i] - meanA) ** 2;
    }
    return varA < 1e-12 ? 1 : cov / varA;
}

// ── Regime de mercado baseado na estabilidade da correlação rolante ───────────
function detectRegime(rolling: number[]): PairAnalysis['regime'] {
    if (rolling.length < 5) return 'RANGING';
    const last = rolling.slice(-20);
    const mean = last.reduce((s, v) => s + v, 0) / last.length;
    const variance = last.reduce((s, v) => s + (v - mean) ** 2, 0) / last.length;
    const std = Math.sqrt(variance);
    if (mean < 0.3 || std > 0.3) return 'DIVERGING';
    if (std < 0.12) return 'TRENDING';
    return 'RANGING';
}

// ── Handler de mensagens ──────────────────────────────────────────────────────
self.onmessage = (event: MessageEvent<WorkerInMsg>) => {
    const msg = event.data;
    if (msg.type !== 'ANALYZE') return;

    const { symbolA, symbolB, returnsA, returnsB, maxLag, rollingWindow, intervalMinutes } = msg;

    const lagResults = crossCorrelation(returnsA, returnsB, maxLag);

    // Melhor lag: maior correlação em valor absoluto
    let bestEntry = lagResults[0] ?? { lag: 0, correlation: 0 };
    for (const entry of lagResults) {
        if (Math.abs(entry.correlation) > Math.abs(bestEntry.correlation)) bestEntry = entry;
    }

    const rolling = rollingCorrelation(returnsA, returnsB, rollingWindow);
    const beta    = calcBeta(returnsA, returnsB);
    const regime  = detectRegime(rolling);

    const absBest = Math.abs(bestEntry.correlation);
    const confidence: PairAnalysis['confidence'] = absBest >= 0.8 ? 'HIGH' : absBest >= 0.6 ? 'MEDIUM' : 'LOW';

    let lagDirection: PairAnalysis['lagDirection'];
    if (Math.abs(bestEntry.lag) <= 1) lagDirection = 'SIMULTANEOUS';
    else if (bestEntry.lag > 0) lagDirection = 'B_LEADS';
    else lagDirection = 'A_LEADS';

    const result: PairAnalysis = {
        symbolA,
        symbolB,
        bestLag:         bestEntry.lag,
        bestLagHours:    (bestEntry.lag * intervalMinutes) / 60,
        peakCorrelation: bestEntry.correlation,
        beta:            parseFloat(beta.toFixed(3)),
        rollingCorr:     rolling,
        lagResults,
        lagDirection,
        confidence,
        regime,
        timestamp:       Date.now(),
    };

    const out: WorkerOutMsg = { type: 'RESULT', result };
    self.postMessage(out);
};

export {};
