// Motor de Risco Enterprise
// Kelly Criterion, Portfolio Heat, VaR, Sharpe, Monte Carlo

import { TradeResult } from './signals';

// ─── TIPOS ────────────────────────────────────────────────────────────────────

export interface PositionRisk {
    id: string;
    symbol: string;
    entryPrice: number;
    currentPrice: number;
    stopLoss: number;
    size: number;          // tamanho da posição em USDT
    direction: 'BUY' | 'SELL';
}

export interface PortfolioHeat {
    totalHeatPct: number;       // % total de capital em risco
    positionCount: number;
    positions: { symbol: string; riskPct: number; riskUSD: number }[];
    status: 'SAFE' | 'WARNING' | 'DANGER' | 'OVERLOADED';
    maxAllowedNewRiskPct: number;
}

export interface VaRResult {
    var95: number;    // pior perda em 95% dos dias (%)
    var99: number;    // pior perda em 99% dos dias (%)
    cvar95: number;   // expected shortfall — perda média além do VaR95 (%)
}

export interface MonteCarloResult {
    simulations: number;
    p5: number;       // 5o percentil de resultado final (pessimista)
    p25: number;
    p50: number;      // mediana
    p75: number;
    p95: number;      // 95o percentil (otimista)
    maxDD_p50: number;    // drawdown mediano
    maxDD_p95: number;    // drawdown pessimista (95%)
    ruinProbability: number;  // % de simulações que foram a -50% ou pior
    positiveProb: number;     // % de simulações lucrativas
}

export interface RiskMetrics {
    sharpe: number;
    calmar: number;       // retorno / max drawdown
    sortinoRatio: number; // como Sharpe mas penaliza só downside
    expectancy: number;   // $ esperado por trade
    rMultiple: number;    // reward/risk ratio médio
}

// ─── KELLY CRITERION ─────────────────────────────────────────────────────────

/**
 * Fração de capital a arriscar por trade.
 * Usa 1/4 Kelly (mais conservador — full Kelly pode fazer conta zerar).
 */
export const kellyFraction = (
    winRate: number,
    avgWinPct: number,
    avgLossPct: number
): number => {
    if (avgLossPct <= 0 || winRate <= 0 || winRate >= 1) return 0.01;
    const b = avgWinPct / avgLossPct;    // razão ganho/perda
    const p = winRate;
    const q = 1 - p;
    const fullKelly = (b * p - q) / b;
    const quarterKelly = Math.max(0, fullKelly * 0.25);
    return Math.min(quarterKelly, 0.05); // nunca mais de 5% por trade
};

/**
 * Calcula tamanho da posição em USDT dado ATR e risco desejado.
 * Faz com que um movimento de 1 ATR (o SL) valha exatamente riskAmountUSD.
 */
export const positionSizeFromATR = (
    accountBalance: number,
    riskFractionPct: number,   // ex: 1.0 para 1% de risco por trade
    entryPrice: number,
    stopPrice: number
): {
    positionUSDT: number;
    units: number;
    riskUSDT: number;
} => {
    const riskUSDT = accountBalance * (riskFractionPct / 100);
    const stopDistancePct = Math.abs(entryPrice - stopPrice) / entryPrice;
    if (stopDistancePct <= 0) return { positionUSDT: 0, units: 0, riskUSDT };
    const positionUSDT = riskUSDT / stopDistancePct;
    const units = positionUSDT / entryPrice;
    return { positionUSDT: Math.min(positionUSDT, accountBalance * 0.25), units, riskUSDT };
};

// ─── PORTFOLIO HEAT ───────────────────────────────────────────────────────────

const HEAT_LIMITS = { safe: 4, warning: 6, danger: 8, max: 10 };

export const calculatePortfolioHeat = (
    positions: PositionRisk[],
    accountBalance: number
): PortfolioHeat => {
    const positionRisks = positions.map(p => {
        const stopDist = Math.abs(p.entryPrice - p.stopLoss) / p.entryPrice;
        const riskUSD = p.size * stopDist;
        const riskPct = (riskUSD / accountBalance) * 100;
        return { symbol: p.symbol, riskPct, riskUSD };
    });

    const totalHeatPct = positionRisks.reduce((s, p) => s + p.riskPct, 0);
    const status: PortfolioHeat['status'] =
        totalHeatPct >= HEAT_LIMITS.max     ? 'OVERLOADED' :
        totalHeatPct >= HEAT_LIMITS.danger  ? 'DANGER' :
        totalHeatPct >= HEAT_LIMITS.warning ? 'WARNING' : 'SAFE';

    const maxAllowedNewRiskPct = Math.max(0, HEAT_LIMITS.warning - totalHeatPct);

    return { totalHeatPct, positionCount: positions.length, positions: positionRisks, status, maxAllowedNewRiskPct };
};

// ─── CORRELAÇÃO (Pearson) ─────────────────────────────────────────────────────

export const pearsonCorrelation = (a: number[], b: number[]): number => {
    const n = Math.min(a.length, b.length);
    if (n < 3) return 0;
    const meanA = a.slice(0, n).reduce((s, x) => s + x, 0) / n;
    const meanB = b.slice(0, n).reduce((s, x) => s + x, 0) / n;
    const num = a.slice(0, n).reduce((s, x, i) => s + (x - meanA) * (b[i] - meanB), 0);
    const denA = Math.sqrt(a.slice(0, n).reduce((s, x) => s + (x - meanA) ** 2, 0));
    const denB = Math.sqrt(b.slice(0, n).reduce((s, x) => s + (x - meanB) ** 2, 0));
    return denA * denB === 0 ? 0 : num / (denA * denB);
};

// ─── VAR (Historical Simulation) ─────────────────────────────────────────────

export const calculateVaR = (dailyReturnsPct: number[]): VaRResult => {
    if (dailyReturnsPct.length < 10) return { var95: 0, var99: 0, cvar95: 0 };
    const sorted = [...dailyReturnsPct].sort((a, b) => a - b);
    const n = sorted.length;
    const idx95 = Math.floor(0.05 * n);
    const idx99 = Math.floor(0.01 * n);
    const var95 = Math.abs(sorted[idx95]);
    const var99 = Math.abs(sorted[idx99]);
    const cvar95 = Math.abs(sorted.slice(0, idx95).reduce((s, x) => s + x, 0) / (idx95 || 1));
    return { var95, var99, cvar95 };
};

// ─── MONTE CARLO ──────────────────────────────────────────────────────────────

export const runMonteCarlo = (
    trades: TradeResult[],
    simulations = 5000
): MonteCarloResult => {
    const returns = trades.map(t => t.profitPercent / 100);
    if (returns.length < 3) {
        return { simulations, p5: 100, p25: 100, p50: 100, p75: 100, p95: 100, maxDD_p50: 0, maxDD_p95: 0, ruinProbability: 0, positiveProb: 0 };
    }

    const results: { final: number; maxDD: number }[] = [];

    for (let sim = 0; sim < simulations; sim++) {
        // Embaralha ordem dos trades aleatoriamente
        const shuffled = [...returns].sort(() => Math.random() - 0.5);
        let equity = 100;
        let peak = 100;
        let maxDD = 0;

        for (const r of shuffled) {
            equity *= (1 + r);
            if (equity > peak) peak = equity;
            const dd = (peak - equity) / peak;
            if (dd > maxDD) maxDD = dd;
        }

        results.push({ final: equity, maxDD });
    }

    const finals = results.map(r => r.final).sort((a, b) => a - b);
    const dds = results.map(r => r.maxDD).sort((a, b) => a - b);
    const n = simulations;

    return {
        simulations,
        p5:  finals[Math.floor(0.05 * n)],
        p25: finals[Math.floor(0.25 * n)],
        p50: finals[Math.floor(0.50 * n)],
        p75: finals[Math.floor(0.75 * n)],
        p95: finals[Math.floor(0.95 * n)],
        maxDD_p50: dds[Math.floor(0.50 * n)] * 100,
        maxDD_p95: dds[Math.floor(0.95 * n)] * 100,
        ruinProbability: (results.filter(r => r.final < 50).length / n) * 100,
        positiveProb: (results.filter(r => r.final > 100).length / n) * 100,
    };
};

// ─── MÉTRICAS DE PERFORMANCE ──────────────────────────────────────────────────

export const calculateRiskMetrics = (trades: TradeResult[], maxDrawdownPct: number): RiskMetrics => {
    if (trades.length === 0) return { sharpe: 0, calmar: 0, sortinoRatio: 0, expectancy: 0, rMultiple: 0 };

    const returns = trades.map(t => t.profitPercent / 100);
    const n = returns.length;
    const mean = returns.reduce((s, x) => s + x, 0) / n;
    const std = Math.sqrt(returns.reduce((s, x) => s + (x - mean) ** 2, 0) / n);

    // Sharpe anualizado (assumindo ~1 trade/dia em média)
    const sharpe = std > 0 ? (mean / std) * Math.sqrt(252) : 0;

    // Calmar = retorno total / max drawdown
    const totalReturn = returns.reduce((acc, r) => acc * (1 + r), 1) - 1;
    const calmar = maxDrawdownPct > 0 ? (totalReturn * 100) / maxDrawdownPct : 0;

    // Sortino = penaliza apenas downside deviation
    const downside = returns.filter(r => r < 0);
    const downsideStd = downside.length > 0
        ? Math.sqrt(downside.reduce((s, r) => s + r ** 2, 0) / downside.length)
        : 0;
    const sortinoRatio = downsideStd > 0 ? (mean / downsideStd) * Math.sqrt(252) : 0;

    // Expectancy por trade
    const wins = trades.filter(t => t.profitPercent > 0);
    const losses = trades.filter(t => t.profitPercent <= 0);
    const avgWin = wins.length > 0 ? wins.reduce((s, t) => s + t.profitPercent, 0) / wins.length : 0;
    const avgLoss = losses.length > 0 ? Math.abs(losses.reduce((s, t) => s + t.profitPercent, 0) / losses.length) : 0;
    const wr = trades.length > 0 ? wins.length / trades.length : 0;
    const expectancy = wr * avgWin - (1 - wr) * avgLoss;
    const rMultiple = avgLoss > 0 ? avgWin / avgLoss : 0;

    return { sharpe, calmar, sortinoRatio, expectancy, rMultiple };
};

// ─── REGIME DETECTION — QI220 (probabilístico, confiança suave) ──────────────

export type MarketRegime = 'STRONG_TREND' | 'WEAK_TREND' | 'RANGING' | 'HIGH_VOL' | 'UNKNOWN';

export interface RegimeResult {
    regime: MarketRegime;
    /** 0–1: certeza da classificação; <0.4 = zona de incerteza, >0.7 = convicção alta */
    confidence: number;
}

export const detectRegime = (
    adxValues: number[],
    atrPctValues: number[]
): RegimeResult => {
    if (adxValues.length < 5) return { regime: 'UNKNOWN', confidence: 0 };

    const n14 = Math.min(14, adxValues.length);
    const avgADX = adxValues.slice(-n14).reduce((s, x) => s + x, 0) / n14;
    const avgATRpct = atrPctValues.slice(-n14).reduce((s, x) => s + x, 0) / n14;
    const longAvgATR = atrPctValues.slice(-50).reduce((s, x) => s + x, 0) / Math.min(50, atrPctValues.length);

    const volRatio = longAvgATR > 0 ? avgATRpct / longAvgATR : 1;
    const volExpanded = volRatio > 1.5;

    let regime: MarketRegime;
    let confidence: number;

    if (volExpanded && avgADX > 30) {
        regime = 'HIGH_VOL';
        // Confiança sobe com ADX acima de 30 e vol muito acima da média
        const adxConf = Math.min((avgADX - 30) / 20, 1);
        const volConf = Math.min((volRatio - 1.5) / 1.0, 1);
        confidence = (adxConf + volConf) / 2;
    } else if (avgADX > 30) {
        regime = 'STRONG_TREND';
        // Plena convicção em ADX=50 (0.5→1.0 linear entre 30 e 50)
        confidence = Math.min((avgADX - 30) / 20, 1);
    } else if (avgADX > 20) {
        regime = 'WEAK_TREND';
        // Máximo no centro da faixa (ADX=25), cai nas bordas
        confidence = 1 - Math.abs(avgADX - 25) / 5;
    } else {
        regime = 'RANGING';
        // Mais longe do limiar 20 → mais certeza de lateral
        confidence = Math.min((20 - avgADX) / 15, 1);
    }

    return { regime, confidence: Math.max(0, Math.min(confidence, 1)) };
};

// ─── ATR REAL (Wilder's 14 períodos) ─────────────────────────────────────────

export interface ATRResult {
    atr14: number[];    // valores absolutos
    atr14Pct: number[]; // como % do preço (normalizado)
    current: number;
    currentPct: number;
    volTier: 'ULTRA_LOW' | 'LOW' | 'MEDIUM' | 'HIGH' | 'EXTREME';
}

export const calculateRealATR = (candles: { high: number; low: number; close: number }[]): ATRResult => {
    const trueRanges: number[] = [];
    for (let i = 1; i < candles.length; i++) {
        const { high, low } = candles[i];
        const prevClose = candles[i - 1].close;
        const tr = Math.max(high - low, Math.abs(high - prevClose), Math.abs(low - prevClose));
        trueRanges.push(tr);
    }

    // Wilder's smoothing: ATR[i] = (ATR[i-1] × 13 + TR[i]) / 14
    const period = 14;
    const atr14: number[] = new Array(candles.length).fill(NaN);
    if (trueRanges.length < period) return { atr14, atr14Pct: atr14, current: 0, currentPct: 0, volTier: 'MEDIUM' };

    let atr = trueRanges.slice(0, period).reduce((s, x) => s + x, 0) / period;
    atr14[period] = atr;

    for (let i = period; i < trueRanges.length; i++) {
        atr = (atr * (period - 1) + trueRanges[i]) / period;
        atr14[i + 1] = atr;
    }

    const atr14Pct = atr14.map((v, i) => (isNaN(v) || candles[i].close <= 0 ? NaN : (v / candles[i].close) * 100));
    const current = atr14[atr14.length - 1] ?? 0;
    const lastClose = candles[candles.length - 1].close;
    const currentPct = lastClose > 0 ? (current / lastClose) * 100 : 0;

    const volTier: ATRResult['volTier'] =
        currentPct > 5  ? 'EXTREME' :
        currentPct > 2  ? 'HIGH' :
        currentPct > 1  ? 'MEDIUM' :
        currentPct > 0.5 ? 'LOW' : 'ULTRA_LOW';

    return { atr14, atr14Pct, current, currentPct, volTier };
};

// ─── SL/TP ADAPTATIVO por volatilidade ───────────────────────────────────────

export const adaptiveSLTP = (
    direction: 'BUY' | 'SELL',
    price: number,
    atr: number,
    volTier: ATRResult['volTier']
): { sl: number; tp: number; slMultiplier: number; tpMultiplier: number } => {
    const multipliers = {
        EXTREME:   { sl: 1.5, tp: 2.5 },
        HIGH:      { sl: 2.0, tp: 3.0 },
        MEDIUM:    { sl: 2.0, tp: 3.5 },
        LOW:       { sl: 2.5, tp: 4.0 },
        ULTRA_LOW: { sl: 3.0, tp: 5.0 },
    };
    const { sl: slMult, tp: tpMult } = multipliers[volTier];
    const slDist = atr * slMult;
    const tpDist = atr * tpMult;

    return {
        sl: direction === 'BUY' ? price - slDist : price + slDist,
        tp: direction === 'BUY' ? price + tpDist : price - tpDist,
        slMultiplier: slMult,
        tpMultiplier: tpMult,
    };
};

// ─── BOOTSTRAP P-VALUE (White's Reality Check simplificado) ──────────────────
// H₀: edge = 0 (retornos são ruído aleatório)
// Resampla trades com reposição 500×, mede se mean observado ≥ distribuição nula

export interface BootstrapResult {
    pValue: number;     // 0–1: menor = mais significativo
    label: 'SIGNIFICANT' | 'MARGINAL' | 'INCONCLUSIVE';
    observedMean: number;
    bootstrapN: number;
}

export const runBootstrapPValue = (
    trades: { profitPercent: number }[],
    iterations = 500
): BootstrapResult => {
    if (trades.length < 5) return { pValue: 1, label: 'INCONCLUSIVE', observedMean: 0, bootstrapN: 0 };

    const returns = trades.map(t => t.profitPercent);
    const n = returns.length;
    const observedMean = returns.reduce((s, x) => s + x, 0) / n;

    // Centra em zero para simular H₀ (sem edge)
    const centered = returns.map(r => r - observedMean);

    let exceedCount = 0;
    for (let i = 0; i < iterations; i++) {
        let bsMean = 0;
        for (let j = 0; j < n; j++) {
            bsMean += centered[Math.floor(Math.random() * n)];
        }
        bsMean /= n;
        if (bsMean >= observedMean) exceedCount++;
    }

    const pValue = exceedCount / iterations;
    const label = pValue < 0.05 ? 'SIGNIFICANT' : pValue < 0.15 ? 'MARGINAL' : 'INCONCLUSIVE';

    return { pValue, label, observedMean, bootstrapN: iterations };
};
