
import { CandleData, VolumeData } from '../types';

// ==========================================
// CONFIGURATION CONSTANTS
// ==========================================
const SWING_LOOKBACK = 2; // N=2 (Fractals) for more sensitivity

// ==========================================
// 1. VOLUME INDICATORS
// ==========================================

export const calculateVolumeMM20 = (volume: VolumeData[]): number => {
    // Volume array assumed Newest First [0..]
    const slice = volume.slice(0, 20);
    if (slice.length === 0) return 0;
    return slice.reduce((sum, v) => sum + v.value, 0) / slice.length;
};

export const isVolumeHigh = (currentVol: number, mm20Vol: number): boolean => {
    return currentVol > mm20Vol;
};

export const calculateConsecutiveVolume = (volume: VolumeData[]): number => {
    let count = 0;
    for (let i = 0; i < volume.length; i++) {
        const currentVol = volume[i].value;
        const slice = volume.slice(i, i + 20);
        if (slice.length < 20) break;
        const mm20 = slice.reduce((s, v) => s + v.value, 0) / slice.length;
        if (currentVol > mm20) count++;
        else break;
    }
    return count;
};

// ==========================================
// 2. STRUCTURE INDICATORS (SWING HIGH/LOW)
// ==========================================

export const findSwings = (candles: CandleData[], n = SWING_LOOKBACK) => {
    // Candles: Newest First. 
    // Swing Low at index i: Low[i] < Low[i-k] for k=1..n AND Low[i] < Low[i+k] for k=1..n
    // We need look ahead (newer candles) and look behind (older).
    // In reversed array: i is "current checking". i-k are NEWER. i+k are OLDER.

    let lastHighRef: number | null = null;
    let lastLowRef: number | null = null;
    let highIdx = -1;
    let lowIdx = -1;

    // We search starting from index 'n' because we need 'n' newer candles to confirm a swing
    // But for the purpose of "Reference", we usually want the MOST RECENT valid swing.
    // So we iterate i from n to length-n
    for (let i = n; i < candles.length - n; i++) {
        const current = candles[i];

        // Check Swing Low
        let isSwingLow = true;
        for (let k = 1; k <= n; k++) {
            if (candles[i - k].low <= current.low || candles[i + k].low <= current.low) {
                isSwingLow = false;
                break;
            }
        }
        if (isSwingLow && lastLowRef === null) {
            lastLowRef = current.low;
            lowIdx = i;
        }

        // Check Swing High
        let isSwingHigh = true;
        for (let k = 1; k <= n; k++) {
            if (candles[i - k].high >= current.high || candles[i + k].high >= current.high) {
                isSwingHigh = false;
                break;
            }
        }
        if (isSwingHigh && lastHighRef === null) {
            lastHighRef = current.high;
            highIdx = i;
        }

        if (lastLowRef !== null && lastHighRef !== null) break; // Found both most recent
    }

    return { lastHighRef, lastLowRef, highIdx, lowIdx };
};

// ==========================================
// 3. FIBONACCI INDICATORS
// ==========================================

export const calculateFibo = (close: number, lowRef: number, highRef: number) => {
    const range = highRef - lowRef;
    if (range <= 0) return { retracement: null, inZone: false };

    const retracement = (close - lowRef) / range;
    // Zone: 0.618 to 0.786
    const inZone = retracement >= 0.618 && retracement <= 0.786;

    return { retracement, inZone };
};

// ==========================================
// 4. CANDLE PRICE ACTION
// ==========================================

export const analyzeCandlePattern = (current: CandleData, prev: CandleData) => {
    const body = Math.abs(current.close - current.open);
    const lowerWick = Math.min(current.open, current.close) - current.low;
    const upperWick = current.high - Math.max(current.open, current.close);

    const isHammer = lowerWick >= 2 * body && upperWick <= 0.25 * body;

    let isBearishEngulfing = false;
    if (prev) {
        const prevOpen = prev.open;
        const prevClose = prev.close;
        const currOpen = current.open;
        const currClose = current.close;

        // Prev: Bullish (Close > Open)
        const prevBullish = prevClose > prevOpen;
        // Curr: Bearish (Close < Open)
        const currBearish = currClose < currOpen;

        if (prevBullish && currBearish) {
            if (currOpen >= prevClose && currClose <= prevOpen) {
                isBearishEngulfing = true;
            }
        }
    }

    return { isHammer, isBearishEngulfing };
};

// ==========================================
// MAIN ANALYSIS FUNCTION
// ==========================================

export interface EngineResult {
    // 1. Volume
    volMM20: number;
    volAboveAvg: boolean;
    consecutiveVol: number;

    // 2. Structure
    swingHigh: number | null;
    swingLow: number | null;
    trend: 'UP' | 'DOWN' | 'NEUTRAL';

    // 3. Fibo
    retracement: number | null;
    inFiboZone: boolean;

    // 4. Price Action
    isHammer: boolean;
    isBearishEngulfing: boolean;

    // 5. Setup
    setupValid: boolean;
    score: number;
}

export const analyzePatterns = (
    candles: CandleData[],
    volume: VolumeData[]
): EngineResult => {
    // Mocks for safety
    if (!candles.length || !volume.length) {
        return {
            volMM20: 0, volAboveAvg: false, consecutiveVol: 0,
            swingHigh: null, swingLow: null, trend: 'NEUTRAL',
            retracement: null, inFiboZone: false,
            isHammer: false, isBearishEngulfing: false,
            setupValid: false, score: 0
        };
    }

    // 1. Volume
    const volMM20 = calculateVolumeMM20(volume);
    const volAboveAvg = isVolumeHigh(volume[0].value, volMM20);
    const consecutiveVol = calculateConsecutiveVolume(volume);

    // 2. Structure
    const { lastHighRef, lastLowRef, highIdx, lowIdx } = findSwings(candles);
    let trend: 'UP' | 'DOWN' | 'NEUTRAL' = 'NEUTRAL';
    if (lastHighRef !== null && lastLowRef !== null) {
        // Reversed array: Smaller index = Newer
        // If HighIdx < LowIdx, High is NEWER than Low => Upward Impulse (making a High after a Low)
        // Wait: User said "Se HIGH_REF ocorreu depois de LOW_REF -> tendência de alta"
        // "Depois" (timewise) means Index is SMALLER (Newer).
        if (highIdx < lowIdx) trend = 'UP';
        else trend = 'DOWN';
    }

    // 3. Fibo
    let retracement = null;
    let inFiboZone = false;
    if (lastHighRef !== null && lastLowRef !== null) {
        const f = calculateFibo(candles[0].close, lastLowRef, lastHighRef);
        retracement = f.retracement;
        inFiboZone = f.inZone;
    }

    // 4. Candles
    const { isHammer, isBearishEngulfing } = analyzeCandlePattern(candles[0], candles[1]);

    // 5. Setup Institutional
    // Rule: IN_FIBO_ZONE && CONSECUTIVE >= 3 && (HAMMER || ENGULFING)
    const setupValid = inFiboZone && consecutiveVol >= 3 && (isHammer || isBearishEngulfing);

    // Score Calculation
    let score = 0;
    if (volAboveAvg) score += 10;
    if (consecutiveVol >= 3) score += 20;
    if (inFiboZone) score += 30;
    if (isHammer || isBearishEngulfing) score += 20;
    if (setupValid) score += 20; // Bonus

    return {
        volMM20,
        volAboveAvg,
        consecutiveVol,
        swingHigh: lastHighRef,
        swingLow: lastLowRef,
        trend,
        retracement,
        inFiboZone,
        isHammer,
        isBearishEngulfing,
        setupValid,
        score
    };
};
