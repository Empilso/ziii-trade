// Correlation Intelligence Engine v2 — tipos, config e constantes

export interface CorrConfig {
    // universo
    symbols: string[];
    anchorAsset: string;
    interval: '5m' | '15m' | '1h' | '4h' | '1d';
    candleLimit: number;

    // lag dinâmico
    maxLag: number;
    lagRollingWindow: number;
    lagTrendWindow: number;

    // correlation MACD
    corrShortWindow: number;
    corrLongWindow: number;
    corrSignalPeriod: number;

    // z-spread
    zscoreWindow: number;
    zThresholdHigh: number;
    zThresholdLow: number;
    spreadMAperiod: number;

    // granger
    grangerMaxLag: number;
    grangerMinScore: number;

    // pesos (devem somar 1.0)
    weights: {
        lag: number;
        macd: number;
        zspread: number;
        granger: number;
    };

    // filtros
    minCompositeScore: number;
    minPearsonCorr: number;
    actionSignalFilter: string[];

    // alertas
    alertOnStrongFollow: boolean;
    alertOnMeanReversion: boolean;
    alertMinScore: number;
    cooldownMinutes: number;

    // scan
    autoScanInterval: number;
    maxPairs: number;
}

// ── Resultados dos 4 raciocínios ──────────────────────────────────────────────

export interface DynamicLagResult {
    currentLag: number;
    currentLagHours: number;
    lagHistory: number[];
    lagTrend: 'DECREASING' | 'STABLE' | 'INCREASING';
    lagSlope: number;
    lagSignalStrength: number;
}

export interface CorrMACDResult {
    corrShort: number[];
    corrLong: number[];
    macdLine: number[];
    signalLine: number[];
    histogram: number[];
    currentSignal: 'BULLISH_CROSS' | 'BEARISH_CROSS' | 'STRENGTHENING' | 'WEAKENING' | 'NEUTRAL';
    lastCrossoverIndex: number;
    momentum: number;
}

export interface ZSpreadResult {
    zscoreA: number[];
    zscoreB: number[];
    spread: number[];
    spreadMA: number[];
    currentSpread: number;
    regime: 'A_OVERBOUGHT' | 'B_OVERBOUGHT' | 'MEAN_REVERSION_UP' | 'MEAN_REVERSION_DOWN' | 'NEUTRAL';
    meanReversionProb: number;
    historicalReversionAvgCandles: number;
}

export interface GrangerResult {
    grangerScore: number;
    bestGrangerLag: number;
    direction: 'A_CAUSES_B' | 'B_CAUSES_A' | 'BIDIRECTIONAL' | 'NONE';
    lagCorrelations: number[];
    isStatisticallySignificant: boolean;
}

export interface PairIntelligence {
    symbolA: string;
    symbolB: string;
    interval: string;
    analyzedAt: number;
    dynamicLag: DynamicLagResult;
    corrMACD: CorrMACDResult;
    zSpread: ZSpreadResult;
    granger: GrangerResult;
    compositeScore: number;
    primaryInsight: string;
    actionSignal: 'STRONG_FOLLOW' | 'LIKELY_FOLLOW' | 'WATCH' | 'DIVERGING' | 'NEUTRAL';
    actionConfidence: number;
    pearsonCorr: number;
    pinned?: boolean;
    dismissed?: boolean;
}

// ── Worker messages ───────────────────────────────────────────────────────────

export interface CIWorkerAnalyzeMsg {
    type: 'ANALYZE';
    symbolA: string;
    symbolB: string;
    closesA: number[];
    closesB: number[];
    returnsA: number[];
    returnsB: number[];
    config: CorrConfig;
    intervalMinutes: number;
}

export interface CIWorkerResultMsg { type: 'RESULT'; result: PairIntelligence; }
export interface CIWorkerDoneMsg   { type: 'DONE'; }
export type CIWorkerInMsg  = CIWorkerAnalyzeMsg | { type: 'STOP' };
export type CIWorkerOutMsg = CIWorkerResultMsg | CIWorkerDoneMsg;

// ── Constantes visuais ────────────────────────────────────────────────────────

export const CI_ACTION_COLOR: Record<PairIntelligence['actionSignal'], string> = {
    STRONG_FOLLOW: '#FF4444',
    LIKELY_FOLLOW: '#FFB800',
    WATCH:         '#888888',
    DIVERGING:     '#00FF88',
    NEUTRAL:       '#555e6e',
};

export const CI_ACTION_LABEL: Record<PairIntelligence['actionSignal'], string> = {
    STRONG_FOLLOW: 'STRONG',
    LIKELY_FOLLOW: 'LIKELY',
    WATCH:         'WATCH',
    DIVERGING:     'DIVERG',
    NEUTRAL:       'NEUTRAL',
};

export const CI_INTERVAL_MINUTES: Record<string, number> = {
    '1m': 1, '3m': 3, '5m': 5, '15m': 15, '30m': 30,
    '1h': 60, '2h': 120, '4h': 240, '6h': 360, '8h': 480, '12h': 720, '1d': 1440,
};

// ── Defaults ──────────────────────────────────────────────────────────────────

export const CI_DEFAULT_SYMBOLS = [
    'ETHUSDT', 'BNBUSDT', 'SOLUSDT', 'XRPUSDT', 'ADAUSDT',
    'AVAXUSDT', 'DOTUSDT', 'LINKUSDT', 'MATICUSDT', 'LTCUSDT',
    'ATOMUSDT', 'UNIUSDT', 'AAVEUSDT', 'NEARUSDT', 'APTUSDT',
    'ARBUSDT', 'OPUSDT', 'INJUSDT', 'SUIUSDT', 'FETUSDT',
];

export const CI_DEFAULT_CONFIG: CorrConfig = {
    symbols: CI_DEFAULT_SYMBOLS,
    anchorAsset: 'BTCUSDT',
    interval: '1h',
    candleLimit: 500,
    maxLag: 24,
    lagRollingWindow: 50,
    lagTrendWindow: 10,
    corrShortWindow: 8,
    corrLongWindow: 50,
    corrSignalPeriod: 9,
    zscoreWindow: 50,
    zThresholdHigh: 1.5,
    zThresholdLow: 0.5,
    spreadMAperiod: 10,
    grangerMaxLag: 10,
    grangerMinScore: 30,
    weights: { lag: 0.25, macd: 0.25, zspread: 0.25, granger: 0.25 },
    minCompositeScore: 20,
    minPearsonCorr: 0.30,
    actionSignalFilter: ['STRONG_FOLLOW', 'LIKELY_FOLLOW', 'WATCH'],
    alertOnStrongFollow: true,
    alertOnMeanReversion: true,
    alertMinScore: 75,
    cooldownMinutes: 60,
    autoScanInterval: 300,
    maxPairs: 50,
};

// ── Estratégias pré-configuradas ──────────────────────────────────────────────

export interface CIStrategy {
    id: string;
    name: string;
    description: string;
    config: Partial<CorrConfig>;
}

export const CI_STRATEGIES: CIStrategy[] = [
    {
        id: 'broad_scan',
        name: 'Broad',
        description: 'Scan amplo — mostra tudo com score mínimo, ideal para exploração',
        config: {
            minCompositeScore: 15,
            minPearsonCorr: 0.30,
            actionSignalFilter: ['STRONG_FOLLOW', 'LIKELY_FOLLOW', 'WATCH', 'DIVERGING', 'NEUTRAL'],
            weights: { lag: 0.25, macd: 0.25, zspread: 0.25, granger: 0.25 },
        },
    },
    {
        id: 'btc_lag',
        name: 'BTC Lag',
        description: 'Altcoins que seguem BTC com atraso — foco no lag dinâmico',
        config: {
            anchorAsset: 'BTCUSDT',
            minPearsonCorr: 0.55,
            weights: { lag: 0.50, macd: 0.25, zspread: 0.10, granger: 0.15 },
            minCompositeScore: 25,
            actionSignalFilter: ['STRONG_FOLLOW', 'LIKELY_FOLLOW', 'WATCH'],
        },
    },
    {
        id: 'mean_rev',
        name: 'Mean Rev',
        description: 'Pares com spread alto e alta probabilidade de reversão à média',
        config: {
            zThresholdHigh: 1.0,
            weights: { lag: 0.10, macd: 0.15, zspread: 0.60, granger: 0.15 },
            minCompositeScore: 30,
            actionSignalFilter: ['STRONG_FOLLOW', 'LIKELY_FOLLOW', 'WATCH', 'DIVERGING'],
        },
    },
    {
        id: 'granger',
        name: 'Granger',
        description: 'Causalidade estatística forte (A→B ou B→A confirmado)',
        config: {
            grangerMinScore: 35,
            weights: { lag: 0.15, macd: 0.10, zspread: 0.10, granger: 0.65 },
            minCompositeScore: 25,
            actionSignalFilter: ['STRONG_FOLLOW', 'LIKELY_FOLLOW', 'WATCH'],
        },
    },
    {
        id: 'eth_alts',
        name: 'ETH Alts',
        description: 'Alts correlacionadas com ETH como âncora',
        config: {
            anchorAsset: 'ETHUSDT',
            minPearsonCorr: 0.45,
            minCompositeScore: 25,
            weights: { lag: 0.30, macd: 0.25, zspread: 0.25, granger: 0.20 },
            actionSignalFilter: ['STRONG_FOLLOW', 'LIKELY_FOLLOW', 'WATCH'],
        },
    },
    {
        id: 'macd_momentum',
        name: 'MACD Mom',
        description: 'Foco em pares com momentum de correlação crescente ou cruzamentos',
        config: {
            weights: { lag: 0.10, macd: 0.65, zspread: 0.15, granger: 0.10 },
            minCompositeScore: 30,
            actionSignalFilter: ['STRONG_FOLLOW', 'LIKELY_FOLLOW'],
        },
    },
];

export const CI_LS_KEY = 'corr_intelligence_config_v3';
