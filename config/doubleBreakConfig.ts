// ── Double Break Reversal Detector — tipos, defaults e constantes ─────────────

import type { OHLCVPoint } from './leadLagConfig';

// Re-export so consumers can import OHLCVPoint from this file if convenient
export type { OHLCVPoint };

// ── Config principal ──────────────────────────────────────────────────────────

export interface DoubleBreakConfig {
    // RANGE DETECTION
    /** Candles usados para definir o range antes das quebras. default: 20, range 5-100 */
    rangeLookback: number;
    /** rangeSize < avgBody * rangeMultiplier para qualificar como range. default: 3.0, range 1.5-8.0 */
    rangeMultiplier: number;
    /** Número mínimo de candles dentro do range para ser válido. default: 8, range 3-30 */
    minRangeCandles: number;

    // HIGHER HIGHS (BULL_TRAP) / LOWER LOWS (BEAR_TRAP)
    /** Picos locais ascendentes mínimos dentro do range. default: 2, range 2-5 */
    minHigherHighs: number;
    /** Inclinação mínima da regressão linear dos picos. default: 0.0001 */
    minSlope: number;

    // BREAKS
    /** % acima/abaixo da resistência/suporte para confirmar quebra. default: 0.20 */
    breakThreshold: number;
    /** Candles máximos entre a 1ª e a 2ª quebra. default: 5, range 1-20 */
    maxCandlesBetweenBreaks: number;
    /** Se true, exige fechamento acima da resistência (não apenas wick). default: true */
    breakMustCloseAbove: boolean;

    // CORRECTION
    /** % de recuo mínimo após a 2ª quebra para confirmar armadilha. default: 1.5 */
    correctionThreshold: number;
    /** Candles máximos para o recuo ocorrer. default: 3, range 1-10 */
    maxCandlesForDrop: number;
    /** Se true, calcula recuo a partir da máxima após a 2ª quebra. default: true */
    correctionFromHigh: boolean;

    // VOLUME
    /** Exige volume acima da média nos candles de quebra. default: true */
    requireVolumeConfirm: boolean;
    /** Multiplicador mínimo sobre o volume médio. default: 1.5 */
    minVolumeMultiplier: number;
    /** Janela de candles para calcular o volume médio. default: 20 */
    volumeLookback: number;

    // FILTERS
    /** Tamanho mínimo do corpo do candle como fração do range total. default: 0.1 */
    minBodySize: number;
    /** Ignora quebras que ocorrem apenas em wick (sem fechamento). default: true */
    excludeWickBreaks: boolean;

    // DIRECTION
    /** Tipo de padrão a detectar. default: 'BOTH' */
    direction: 'BULL_TRAP' | 'BEAR_TRAP' | 'BOTH';

    // ALERTS
    /** Emite alerta ao detectar padrão. default: true */
    alertOnDetection: boolean;
    /** Toca som no alerta. default: true */
    alertSound: boolean;
    /** Confiança mínima para disparar alerta. default: 'MEDIUM' */
    alertMinConfidence: 'HIGH' | 'MEDIUM' | 'LOW';
    /** Cooldown em minutos entre alertas do mesmo símbolo. default: 60 */
    cooldownMinutes: number;

    // SCAN
    /** Símbolos a escanear. */
    symbols: string[];
    /** Timeframe das velas. default: '1h' */
    interval: '5m' | '15m' | '1h' | '4h' | '1d';
    /** Número de velas a buscar por símbolo. default: 200 */
    candleLimit: number;
    /** Intervalo de scan automático em segundos (0 = desabilitado). default: 300 */
    autoScanInterval: number;

    // VISUAL
    /** Cor do marcador HIGH confidence. default: '#FF4444' */
    colorHigh: string;
    /** Cor do marcador MEDIUM confidence. default: '#FFB800' */
    colorMedium: string;
    /** Cor do marcador LOW confidence. default: '#888888' */
    colorLow: string;
    /** Cor do retângulo de range no chart. default: 'rgba(0,255,136,0.12)' */
    colorRange: string;
    /** Cor da linha de tendência dos picos/vales. default: '#FF6B00' */
    colorTrendLine: string;
    /** Cor do marcador da quebra. default: '#FF4444' */
    colorBreakMarker: string;
    /** Cor do marcador da correção. default: '#00FF88' */
    colorCorrectionMarker: string;
}

// ── Padrão detectado ──────────────────────────────────────────────────────────

export interface DoubleBreakPattern {
    /** Identificador único: `${symbol}_${detectedAt}` */
    id: string;
    symbol: string;
    interval: string;
    /** Direção da armadilha detectada. */
    patternType: 'BULL_TRAP' | 'BEAR_TRAP';
    /** Timestamp do candle de confirmação (último candle envolvido no padrão). */
    detectedAt: number;

    // Range
    /** Timestamp do primeiro candle do range. */
    rangeStart: number;
    /** Timestamp do último candle do range. */
    rangeEnd: number;
    rangeHigh: number;
    rangeLow: number;
    /** Número de candles no range. */
    rangeCandles: number;

    // Trend dentro do range
    /** Valores dos picos locais (BULL_TRAP) ou vales locais (BEAR_TRAP). */
    higherHighs: number[];
    /** Inclinação da regressão linear sobre os picos/vales. */
    slopeAngle: number;

    // Quebras
    break1Time: number;
    break1Price: number;
    break1Volume: number;
    break2Time: number;
    break2Price: number;
    break2Volume: number;
    /** Candles entre a 1ª e a 2ª quebra (inclusive). */
    candlesBetweenBreaks: number;

    // Correção
    /** Máxima após a 2ª quebra (usada como referência de recuo). */
    correctionHigh: number;
    /** Mínima do recuo após a 2ª quebra. */
    correctionLow: number;
    /** Percentual de recuo (número positivo). */
    correctionPct: number;
    /** Candles que o recuo levou. */
    correctionCandles: number;

    // Qualidade
    confidence: 'HIGH' | 'MEDIUM' | 'LOW';
    /** Score composto 0-100. */
    score: number;
    /** Multiplicador de volume na quebra em relação à média. */
    volumeMultiplier: number;

    isPinned?: boolean;
    isDismissed?: boolean;
}

// ── Mensagens do Web Worker ───────────────────────────────────────────────────

export interface DBWorkerAnalyzeMsg {
    type: 'ANALYZE';
    symbol: string;
    interval: string;
    candles: OHLCVPoint[];
    config: DoubleBreakConfig;
}

export interface DBWorkerResultMsg {
    type: 'RESULT';
    patterns: DoubleBreakPattern[];
    symbol: string;
}

export interface DBWorkerDoneMsg {
    type: 'DONE';
}

export type DBWorkerInMsg = DBWorkerAnalyzeMsg;
export type DBWorkerOutMsg = DBWorkerResultMsg | DBWorkerDoneMsg;

// ── Defaults ──────────────────────────────────────────────────────────────────

export const DB_CONFIG_KEY = 'ziii_doublebreak_config';

export const DEFAULT_DB_SYMBOLS: string[] = [
    'ETHUSDT', 'BNBUSDT', 'SOLUSDT', 'XRPUSDT', 'ADAUSDT',
    'AVAXUSDT', 'DOTUSDT', 'LINKUSDT', 'MATICUSDT', 'LTCUSDT',
    'ATOMUSDT', 'UNIUSDT', 'AAVEUSDT', 'NEARUSDT', 'APTUSDT',
    'ARBUSDT', 'OPUSDT', 'INJUSDT', 'SUIUSDT', 'FETUSDT',
];

export const DEFAULT_DB_CONFIG: DoubleBreakConfig = {
    // Range Detection
    rangeLookback:           20,
    rangeMultiplier:         3.0,
    minRangeCandles:         8,
    // Higher Highs / Lower Lows
    minHigherHighs:          2,
    minSlope:                0.0001,
    // Breaks
    breakThreshold:          0.20,
    maxCandlesBetweenBreaks: 5,
    breakMustCloseAbove:     true,
    // Correction
    correctionThreshold:     1.5,
    maxCandlesForDrop:       3,
    correctionFromHigh:      true,
    // Volume
    requireVolumeConfirm:    true,
    minVolumeMultiplier:     1.5,
    volumeLookback:          20,
    // Filters
    minBodySize:             0.1,
    excludeWickBreaks:       true,
    // Direction
    direction:               'BOTH',
    // Alerts
    alertOnDetection:        true,
    alertSound:              true,
    alertMinConfidence:      'MEDIUM',
    cooldownMinutes:         60,
    // Scan
    symbols:                 DEFAULT_DB_SYMBOLS,
    interval:                '1h',
    candleLimit:             200,
    autoScanInterval:        300,
    // Visual
    colorHigh:               '#FF4444',
    colorMedium:             '#FFB800',
    colorLow:                '#888888',
    colorRange:              'rgba(0,255,136,0.12)',
    colorTrendLine:          '#FF6B00',
    colorBreakMarker:        '#FF4444',
    colorCorrectionMarker:   '#00FF88',
};

// ── Utilitários de confiança / visual (usados também no componente) ───────────

export const DB_CONFIDENCE_COLOR: Record<DoubleBreakPattern['confidence'], string> = {
    HIGH:   '#FF4444',
    MEDIUM: '#FFB800',
    LOW:    '#888888',
};

export const DB_PATTERN_LABEL: Record<DoubleBreakPattern['patternType'], string> = {
    BULL_TRAP: 'Bull Trap',
    BEAR_TRAP: 'Bear Trap',
};
