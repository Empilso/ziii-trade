// DNA da Moeda — perfil completo de volatilidade, correlação e comportamento
// Calculado de dados históricos longos (90d+) e atualizado a cada 24h

import { CandleData } from '../types';
import { calculateRealATR, ATRResult, pearsonCorrelation } from './riskEngine';

// ─── TIPOS ────────────────────────────────────────────────────────────────────

export type MarketCapTier = 'MEGA' | 'LARGE' | 'MID' | 'SMALL' | 'MICRO';
export type VolatilityTier = 'ULTRA_LOW' | 'LOW' | 'MEDIUM' | 'HIGH' | 'EXTREME';

export interface SignalPerformanceEntry {
    key: string;           // ex: "MOMENTUM_1h"
    totalSignals: number;
    wins: number;
    losses: number;
    winRate: number;
    avgGainPct: number;
    avgLossPct: number;
    profitFactor: number;
    expectancy: number;
    lastUpdated: number;
}

export interface CoinDNA {
    symbol: string;

    // Volatilidade (calculada do histórico 1h de 90d)
    atr14_1h: number;           // ATR(14) em 1h, valor absoluto
    atr14_1h_pct: number;       // ATR(14) como % do preço
    atr14_4h_pct: number;
    atr14_1d_pct: number;
    dailyRange_pct: number;     // Média (max-min)/open dos últimos 90 dias
    histVol_30d: number;        // Std dev dos retornos diários × √365 (HV anualizado)
    volTier: VolatilityTier;

    // Mercado
    marketCapTier: MarketCapTier;
    marketCapUSD: number;
    volume24hUSD: number;
    liquidityRatio: number;     // vol24h / marketCap
    listingAgeDays: number;

    // Comportamento
    betaBTC: number;            // correlação com retornos do BTC (-1 a +1)
    meanReversionScore: number; // 0=puro trend, 100=puro mean reversion

    // SL/TP adaptativos por TF
    adaptiveSLTP: Record<string, { slMultiplier: number; tpMultiplier: number; atr: number; atrPct: number }>;

    // Performance histórica de sinais (atualizado pelo Signal Database)
    signalPerformance: Record<string, SignalPerformanceEntry>;

    lastCalculated: number;
}

// ─── MARKET CAP TIER ─────────────────────────────────────────────────────────

export const getMarketCapTier = (marketCapUSD: number): MarketCapTier => {
    if (marketCapUSD >= 100e9) return 'MEGA';    // > $100B
    if (marketCapUSD >= 10e9)  return 'LARGE';   // $10B-100B
    if (marketCapUSD >= 1e9)   return 'MID';     // $1B-10B
    if (marketCapUSD >= 100e6) return 'SMALL';   // $100M-1B
    return 'MICRO';                              // < $100M
};

// ─── CALCULADORA DE DNA ───────────────────────────────────────────────────────

interface TimeframeCandles {
    '1h': CandleData[];
    '4h': CandleData[];
    '1d': CandleData[];
}

export const calculateCoinDNA = (
    symbol: string,
    candles: TimeframeCandles,
    btcCandles1d: CandleData[],
    marketCapUSD: number,
    volume24hUSD: number,
    listingDate?: number
): CoinDNA => {
    // ── ATR real por TF ──
    const atr1h = calculateRealATR(candles['1h']);
    const atr4h = calculateRealATR(candles['4h']);
    const atr1d = calculateRealATR(candles['1d']);

    // ── Daily Range (últimos 90 dias) ──
    const daily = candles['1d'].slice(-90);
    const dailyRanges = daily.map(c => c.open > 0 ? (c.high - c.low) / c.open * 100 : 0);
    const dailyRange_pct = dailyRanges.reduce((s, x) => s + x, 0) / (dailyRanges.length || 1);

    // ── Historical Volatility (30d) ──
    const returns30d = candles['1d'].slice(-31).map((c, i, arr) => {
        if (i === 0) return 0;
        return arr[i - 1].close > 0 ? Math.log(c.close / arr[i - 1].close) : 0;
    }).slice(1);
    const meanRet = returns30d.reduce((s, x) => s + x, 0) / returns30d.length;
    const variance = returns30d.reduce((s, x) => s + (x - meanRet) ** 2, 0) / returns30d.length;
    const histVol_30d = Math.sqrt(variance) * Math.sqrt(365) * 100;

    // ── Beta BTC ──
    const coinReturns = candles['1d'].slice(-60).map((c, i, arr) =>
        i === 0 || arr[i - 1].close <= 0 ? 0 : (c.close - arr[i - 1].close) / arr[i - 1].close
    ).slice(1);

    const btcReturns = btcCandles1d.slice(-59).map((c, i, arr) =>
        i === 0 || arr[i - 1].close <= 0 ? 0 : (c.close - arr[i - 1].close) / arr[i - 1].close
    ).slice(1);

    const len = Math.min(coinReturns.length, btcReturns.length);
    const betaBTC = len >= 10 ? pearsonCorrelation(coinReturns.slice(-len), btcReturns.slice(-len)) : 0.7;

    // ── Mean Reversion Score ──
    // Conta quantas vezes o preço reverte para EMA20 vs continua tendência
    const closes = candles['1d'].map(c => c.close);
    let reversionCount = 0;
    const ema20 = (() => {
        const k = 2 / (20 + 1);
        let ema = closes[0];
        return closes.map(c => { ema = c * k + ema * (1 - k); return ema; });
    })();
    for (let i = 2; i < closes.length; i++) {
        const prev = closes[i - 1] > ema20[i - 1] ? 1 : -1;
        const curr = closes[i] > ema20[i] ? 1 : -1;
        if (prev !== curr) reversionCount++;
    }
    const meanReversionScore = closes.length > 2 ? (reversionCount / (closes.length - 2)) * 100 : 50;

    // ── Multipliers adaptativos ──
    const slTpMultipliers = (volTier: VolatilityTier): { slMultiplier: number; tpMultiplier: number } => {
        const map = { EXTREME: { slMultiplier: 1.5, tpMultiplier: 2.5 }, HIGH: { slMultiplier: 2.0, tpMultiplier: 3.0 }, MEDIUM: { slMultiplier: 2.0, tpMultiplier: 3.5 }, LOW: { slMultiplier: 2.5, tpMultiplier: 4.0 }, ULTRA_LOW: { slMultiplier: 3.0, tpMultiplier: 5.0 } };
        return map[volTier];
    };

    const adaptiveSLTP: CoinDNA['adaptiveSLTP'] = {
        '1h': { ...slTpMultipliers(atr1h.volTier), atr: atr1h.current, atrPct: atr1h.currentPct },
        '4h': { ...slTpMultipliers(atr4h.volTier), atr: atr4h.current, atrPct: atr4h.currentPct },
        '1d': { ...slTpMultipliers(atr1d.volTier), atr: atr1d.current, atrPct: atr1d.currentPct },
    };

    const now = Date.now();
    const listingAgeDays = listingDate ? Math.floor((now - listingDate) / 86400000) : 365;

    return {
        symbol,
        atr14_1h: atr1h.current,
        atr14_1h_pct: atr1h.currentPct,
        atr14_4h_pct: atr4h.currentPct,
        atr14_1d_pct: atr1d.currentPct,
        dailyRange_pct,
        histVol_30d,
        volTier: atr1h.volTier,
        marketCapTier: getMarketCapTier(marketCapUSD),
        marketCapUSD,
        volume24hUSD,
        liquidityRatio: marketCapUSD > 0 ? volume24hUSD / marketCapUSD : 0,
        listingAgeDays,
        betaBTC,
        meanReversionScore,
        adaptiveSLTP,
        signalPerformance: {},
        lastCalculated: now,
    };
};

// ─── INTERPRETAÇÃO (para UI) ──────────────────────────────────────────────────

export const dnaInterpretation = (dna: CoinDNA) => ({
    volatilityLabel: {
        ULTRA_LOW: 'Muito Estável',
        LOW: 'Estável',
        MEDIUM: 'Moderada',
        HIGH: 'Alta Volatilidade',
        EXTREME: 'Extremamente Volátil',
    }[dna.volTier],

    behaviorLabel: dna.meanReversionScore > 65
        ? 'Mean Reversion (opera reversões)'
        : dna.meanReversionScore < 35
        ? 'Trend Following (opera tendências)'
        : 'Misto',

    btcCouplingLabel: dna.betaBTC > 0.8 ? 'Alto acoplamanto BTC' :
        dna.betaBTC > 0.5 ? 'Médio acoplamento BTC' :
        dna.betaBTC > 0.2 ? 'Baixo acoplamento BTC' : 'Independente do BTC',

    liquidityLabel: dna.liquidityRatio > 0.15 ? 'Alta liquidez' :
        dna.liquidityRatio > 0.05 ? 'Média liquidez' : 'Baixa liquidez',

    bestStrategies: dna.meanReversionScore > 65
        ? ['REVERSION', 'VOLUME_SPIKE']
        : dna.meanReversionScore < 35
        ? ['KIM_MASTER', 'PULLBACK']
        : ['PULLBACK', 'FALSE_BREAK'],
});
