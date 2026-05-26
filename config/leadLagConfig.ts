// ── Lead-Lag Scanner — tipos, defaults e constantes ──────────────────────────

export interface OHLCVPoint {
    time: number;
    open: number;
    high: number;
    low: number;
    close: number;
    volume: number;
    returns: number; // close[i]/close[i-1] - 1  (0 para o primeiro ponto)
}

export interface LagResult {
    lag: number;         // candles (positivo = B lidera A)
    correlation: number; // Pearson -1..1
}

export interface PairAnalysis {
    symbolA: string;          // ativo âncora
    symbolB: string;          // ativo analisado
    bestLag: number;          // candles com maior |corr|
    bestLagHours: number;     // bestLag × minutosDoInterval / 60
    peakCorrelation: number;  // correlação em bestLag
    beta: number;             // sensibilidade: quanto B move por 1% de A
    rollingCorr: number[];    // janela deslizante de correlação (últimos N pontos)
    lagResults: LagResult[];  // varredura completa -maxLag..+maxLag
    lagDirection: 'B_LEADS' | 'A_LEADS' | 'SIMULTANEOUS';
    confidence: 'HIGH' | 'MEDIUM' | 'LOW';
    regime: 'TRENDING' | 'RANGING' | 'DIVERGING';
    timestamp: number;
}

export interface ScannerConfig {
    // universo
    universe: string[];
    anchorAsset: string;
    // timeframe
    interval: '15m' | '1h' | '4h' | '1d';
    candleLimit: number;       // 100–1000
    // correlação
    maxLag: number;            // 1–100 candles
    minCorrelation: number;    // 0.10–0.99
    rollingWindow: number;     // 10–200
    // filtros
    minVolume24h: number;
    excludeStablecoins: boolean;
    onlyPositiveCorr: boolean;
    minConfidence: 'HIGH' | 'MEDIUM' | 'LOW';
    // alertas
    alertOnNewLead: boolean;
    alertThreshold: number;    // 0–1
    alertLagMax: number;       // candles
    // performance
    maxPairsToAnalyze: number; // 10–100
    useCache: boolean;
}

// ── Mensagens do Web Worker ───────────────────────────────────────────────────

export interface WorkerAnalyzeMsg {
    type: 'ANALYZE';
    symbolA: string;
    symbolB: string;
    returnsA: number[];
    returnsB: number[];
    maxLag: number;
    rollingWindow: number;
    intervalMinutes: number;
}

export type WorkerInMsg = WorkerAnalyzeMsg;

export interface WorkerResultMsg {
    type: 'RESULT';
    result: PairAnalysis;
}
export interface WorkerDoneMsg {
    type: 'DONE';
}
export type WorkerOutMsg = WorkerResultMsg | WorkerDoneMsg;

// ── Defaults ──────────────────────────────────────────────────────────────────

export const DEFAULT_UNIVERSE = [
    'ETHUSDT', 'BNBUSDT', 'SOLUSDT', 'XRPUSDT', 'ADAUSDT',
    'AVAXUSDT', 'DOTUSDT', 'LINKUSDT', 'MATICUSDT', 'LTCUSDT',
    'ATOMUSDT', 'UNIUSDT', 'AAVEUSDT', 'NEARUSDT', 'APTUSDT',
    'ARBUSDT', 'OPUSDT', 'INJUSDT', 'SUIUSDT', 'FETUSDT',
];

export const DEFAULT_CONFIG: ScannerConfig = {
    universe: DEFAULT_UNIVERSE,
    anchorAsset: 'BTCUSDT',
    interval: '1h',
    candleLimit: 500,
    maxLag: 24,
    minCorrelation: 0.65,
    rollingWindow: 30,
    minVolume24h: 1_000_000,
    excludeStablecoins: true,
    onlyPositiveCorr: false,
    minConfidence: 'MEDIUM',
    alertOnNewLead: true,
    alertThreshold: 0.80,
    alertLagMax: 6,
    maxPairsToAnalyze: 50,
    useCache: true,
};

export const INTERVAL_MINUTES: Record<string, number> = {
    '1m': 1, '3m': 3, '5m': 5, '15m': 15, '30m': 30,
    '1h': 60, '2h': 120, '4h': 240, '6h': 360, '8h': 480,
    '12h': 720, '1d': 1440,
};

export const STABLECOINS = new Set([
    'USDT', 'USDC', 'BUSD', 'DAI', 'TUSD', 'FDUSD', 'USDP', 'GUSD', 'UST',
]);

export const QUICK_SETS: Record<string, string[]> = {
    'Top 10':  ['ETHUSDT','BNBUSDT','SOLUSDT','XRPUSDT','ADAUSDT','AVAXUSDT','DOTUSDT','LINKUSDT','MATICUSDT','LTCUSDT'],
    'Layer 1': ['ETHUSDT','SOLUSDT','ADAUSDT','AVAXUSDT','DOTUSDT','NEARUSDT','APTUSDT','SUIUSDT','INJUSDT','SEIUSDT'],
    'DeFi':    ['UNIUSDT','AAVEUSDT','CRVUSDT','MKRUSDT','COMPUSDT','SNXUSDT','1INCHUSDT','SUSHIUSDT','BALUSDT'],
    'AI':      ['FETUSDT','AGIXUSDT','NEARUSDT','RNDRУСДТ','WLDUSDT','TAOUSDT'],
    'Meme':    ['DOGEUSDT','SHIBUSDT','PEPEUSDT','WIFUSDT','FLOKIUSDT','BONKUSDT'],
};

export const CONFIDENCE_COLOR: Record<PairAnalysis['confidence'], string> = {
    HIGH:   '#C6FF00',
    MEDIUM: '#FF9800',
    LOW:    '#787b86',
};

export const REGIME_COLOR: Record<PairAnalysis['regime'], string> = {
    TRENDING:  '#00E5FF',
    RANGING:   '#FF9800',
    DIVERGING: '#F23645',
};
