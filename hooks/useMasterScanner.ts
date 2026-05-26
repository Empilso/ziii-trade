// useMasterScanner — Kim Paloschi "Sinal Mestre" multi-timeframe
// Para cada símbolo, roda KIM_MASTER em até 4 TFs simultaneamente.
// Conta quantos TFs convergem (mesma direção, sinal disparado) e emite badge:
//   GRAND_MASTER → 4 TFs   MASTER → 3 TFs   SETUP → 2 TFs
// Captura valores de cada indicador + RVOL para exibir explicação legível na UI.

import { useState, useCallback, useRef } from 'react';
import { fetchHistoricalData } from '../services/binanceService';
import { STRATEGIES } from '../utils/strategies';
import { calculateRealATR, adaptiveSLTP } from '../utils/riskEngine';
import { calculateRVOL } from '../utils/indicators';

export type MasterBadge = 'GRAND_MASTER' | 'MASTER' | 'SETUP';

export interface TFIndicatorDetail {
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
    rvolNow: number;       // volume relativo (atual / SMA20) — 1.0 = na média
    volCurrentUSDT: number; // volume do candle atual em USDT
    volSMA20USDT: number;   // média 20 candles de volume em USDT
    bandTouched: boolean;   // low tocou BB inferior (BUY) ou high tocou BB superior (SELL) nos últimos 3 candles
}

export interface TFResult {
    tf: string;
    fired: boolean;
    direction: 'BUY' | 'SELL' | null;
    regime: 'TREND' | 'LATERAL';
    kick: boolean;
    detail: TFIndicatorDetail;
}

export interface MasterSignal {
    symbol: string;
    badge: MasterBadge;
    direction: 'BUY' | 'SELL';
    price: number;
    tfResults: TFResult[];
    convergenceCount: number;
    maxRvol: number;       // maior RVOL entre os TFs que dispararam
    slPct: number;
    tpPct: number;
    atrPct: number;
    kellySuggestion?: number;
    foundAt: number;
}

const TFS: string[] = ['15m', '1h', '4h', '1d'];

const extractDetail = (
    indicators: any,
    volume: any[],
    idx: number,
    dir: 'BUY' | 'SELL' | null,
    closePrice = 0,
    candles: any[] = [],
): TFIndicatorDetail => {
    const adxNow   = indicators.adx.rawAdx[idx]     ?? 0;
    const adxPrev  = indicators.adx.rawAdx[idx - 1] ?? 0;
    const pdiNow   = indicators.adx.rawPdi[idx]     ?? 0;
    const ndiNow   = indicators.adx.rawNdi[idx]     ?? 0;
    const adxTrend: 'rising' | 'falling' | 'flat' =
        adxNow > adxPrev ? 'rising' : adxNow < adxPrev ? 'falling' : 'flat';

    let didiCrossedBarsAgo = 0;
    for (let k = 1; k <= 8 && k <= idx; k++) {
        const ki  = idx - k, ki1 = idx - k - 1;
        if (ki1 < 0) break;
        const mc  = indicators.didi.rawShort[ki],  ml  = indicators.didi.rawLong[ki];
        const mc1 = indicators.didi.rawShort[ki1], ml1 = indicators.didi.rawLong[ki1];
        if (isNaN(mc) || isNaN(ml) || isNaN(mc1) || isNaN(ml1)) continue;
        const crossed = (dir === 'BUY'  && mc1 <= ml1 && mc > ml) ||
                        (dir === 'SELL' && mc1 >= ml1 && mc < ml) ||
                        (dir === null   && (mc1 <= ml1 && mc > ml || mc1 >= ml1 && mc < ml));
        if (crossed) { didiCrossedBarsAgo = k; break; }
    }
    const mcNow = indicators.didi.rawShort[idx] ?? 0;
    const mlNow = indicators.didi.rawLong[idx]  ?? 0;
    const didiAligned = dir === 'BUY' ? mcNow > mlNow : dir === 'SELL' ? mcNow < mlNow : false;

    const w0 = (indicators.bb.rawUpper[idx] ?? 0) - (indicators.bb.rawLower[idx] ?? 0);
    const w1 = (indicators.bb.rawUpper[idx - 1] ?? 0) - (indicators.bb.rawLower[idx - 1] ?? 0);
    const midBB = indicators.bb.rawMiddle[idx] ?? 1;
    const bbIsOpening = w0 > w1 * 1.002;
    const bbWidthPct  = midBB > 0 ? (w0 / midBB) * 100 : 0;

    const trixLine       = indicators.trix.trix[idx]   ?? 0;
    const trixSignalLine = indicators.trix.signal[idx] ?? 0;
    const trixAboveSignal = trixLine > trixSignalLine;

    const stochK = indicators.stoch.k[idx] ?? 50;
    const stochD = indicators.stoch.d[idx] ?? 50;
    const rsiNow = indicators.rsi[idx]     ?? 50;

    // RVOL + volume absoluto
    let rvolNow = 1;
    let volCurrentUSDT = 0;
    let volSMA20USDT = 0;
    if (volume.length > 0) {
        const rvolArr = calculateRVOL(volume, 20);
        const rv = rvolArr[rvolArr.length - 1];
        if (!isNaN(rv)) rvolNow = rv;

        const p = closePrice > 0 ? closePrice : 1;
        volCurrentUSDT = (volume[idx]?.value ?? 0) * p;
        const slice = volume.slice(Math.max(0, idx - 19), idx + 1);
        const avg = slice.length > 0 ? slice.reduce((s: number, v: any) => s + (v.value ?? 0), 0) / slice.length : 0;
        volSMA20USDT = avg * p;
    }

    // Band touch: check last 3 candles for low≤BB_lower (BUY) or high≥BB_upper (SELL)
    let bandTouched = false;
    if (dir && candles.length > 0) {
        for (let k = 0; k <= 2 && idx - k >= 0; k++) {
            const ci = idx - k;
            const bbL = indicators.bb.rawLower[ci] ?? 0;
            const bbU = indicators.bb.rawUpper[ci] ?? 0;
            if (dir === 'BUY'  && (candles[ci]?.low  ?? Infinity) <= bbL * 1.005) { bandTouched = true; break; }
            if (dir === 'SELL' && (candles[ci]?.high ?? 0)        >= bbU * 0.995) { bandTouched = true; break; }
        }
    }

    return {
        adxNow, adxTrend, pdiNow, ndiNow,
        didiCrossedBarsAgo, didiAligned,
        bbIsOpening, bbWidthPct,
        trixLine, trixSignalLine, trixAboveSignal,
        stochK, stochD, rsiNow, rvolNow,
        volCurrentUSDT, volSMA20USDT,
        bandTouched,
    };
};

const detectRegimeAndKick = (adx: any, i: number): { regime: 'TREND' | 'LATERAL'; kick: boolean } => {
    const adxNow   = adx.rawAdx[i]     ?? 0;
    const adxPrev  = adx.rawAdx[i - 1] ?? 0;
    const adxPrev2 = adx.rawAdx[i - 2] ?? 0;
    const pdiNow   = adx.rawPdi[i]     ?? 0;
    const ndiNow   = adx.rawNdi[i]     ?? 0;
    const adxBelowBoth = adxNow < pdiNow && adxNow < ndiNow;
    const adxFalling   = adxNow < adxPrev;
    const hasTrend = !(adxBelowBoth || (adxNow <= 32 && adxFalling));
    const kick = adxPrev2 < adxPrev && adxPrev > adxNow;
    return { regime: hasTrend ? 'TREND' : 'LATERAL', kick };
};

const emptyDetail: TFIndicatorDetail = {
    adxNow: 0, adxTrend: 'flat', pdiNow: 0, ndiNow: 0,
    didiCrossedBarsAgo: 0, didiAligned: false,
    bbIsOpening: false, bbWidthPct: 0,
    trixLine: 0, trixSignalLine: 0, trixAboveSignal: false,
    stochK: 50, stochD: 50, rsiNow: 50, rvolNow: 1,
    volCurrentUSDT: 0, volSMA20USDT: 0,
    bandTouched: false,
};

export interface MasterIndicatorFilter {
    minAdx: number;        // 0 = disabled
    requireDidi: boolean;  // require recent Didi cross
    maxDidiAgo: number;    // max bars since cross
    requireBBOpen: boolean; // require BB opening
    stochBuyMax: number;   // 100 = disabled; buy only if stochK < this
    stochSellMin: number;  // 0 = disabled; sell only if stochK > this
    rsiBuyMax: number;     // 100 = disabled; buy only if rsi < this
    rsiSellMin: number;    // 0 = disabled; sell only if rsi > this
    minRvolConv: number;   // 1 = disabled; min RVOL for convergence TFs
}

export const useMasterScanner = () => {
    const [signals, setSignals] = useState<MasterSignal[]>([]);
    const [isRunning, setIsRunning] = useState(false);
    const [progress, setProgress] = useState(0);
    const [log, setLog] = useState('');
    const isRunningRef = useRef(false);
    const foundCountRef = useRef(0);

    const run = useCallback(async (
        watchlist: { symbol: string }[],
        capital: number,
        minConvergence: 2 | 3 | 4 = 2,
        includeVolumeSignals: boolean = false,
        pullbackBand: boolean = false,
        minRvolThreshold: number = 2.5,
        indicatorFilters?: MasterIndicatorFilter
    ) => {
        if (isRunningRef.current) {
            isRunningRef.current = false;
            setIsRunning(false);
            return;
        }

        isRunningRef.current = true;
        foundCountRef.current = 0;
        setIsRunning(true);
        setSignals([]);
        setProgress(0);
        setLog('Iniciando varredura Mestre + Volume...');

        const strategy = STRATEGIES.KIM_MASTER;
        const BATCH = 2;

        for (let i = 0; i < watchlist.length; i += BATCH) {
            if (!isRunningRef.current) break;
            const batch = watchlist.slice(i, i + BATCH);
            setLog(`${batch.map(b => b.symbol.replace('USDT', '')).join(' · ')} (${i + 1}/${watchlist.length})`);

            await Promise.all(batch.map(async ({ symbol }) => {
                try {
                    const fetches = await Promise.all(
                        TFS.map(tf => fetchHistoricalData(symbol, tf, 100).catch(() => null))
                    );

                    const tfResults: TFResult[] = [];
                    let refCandles: any[] | null = null;

                    for (let ti = 0; ti < TFS.length; ti++) {
                        const tf = TFS[ti];
                        const data = fetches[ti];
                        if (!data || data.candles.length < 40) {
                            tfResults.push({ tf, fired: false, direction: null, regime: 'LATERAL', kick: false, detail: emptyDetail });
                            continue;
                        }

                        const { candles, volume } = data;
                        const indicators = strategy.prepareIndicators(candles, []);
                        const idx = candles.length - 1;
                        const signal = strategy.checkSignal(idx, candles, indicators);

                        const { regime, kick } = detectRegimeAndKick(indicators.adx, idx);
                        const closePrice = candles[idx]?.close ?? 0;
                        const detail = extractDetail(indicators, volume, idx, signal?.type ?? null, closePrice, candles);

                        let fired = !!signal;
                        // Apply indicator-level post-filters
                        if (fired && indicatorFilters && signal) {
                            const d = detail;
                            const isBuy = signal.type === 'BUY';
                            if (indicatorFilters.minAdx > 0 && d.adxNow < indicatorFilters.minAdx) fired = false;
                            if (fired && indicatorFilters.requireDidi && d.didiCrossedBarsAgo === 0) fired = false;
                            if (fired && indicatorFilters.requireDidi && d.didiCrossedBarsAgo > indicatorFilters.maxDidiAgo) fired = false;
                            if (fired && indicatorFilters.requireBBOpen && !d.bbIsOpening) fired = false;
                            if (fired && isBuy  && indicatorFilters.stochBuyMax  < 100 && d.stochK > indicatorFilters.stochBuyMax)  fired = false;
                            if (fired && !isBuy && indicatorFilters.stochSellMin > 0   && d.stochK < indicatorFilters.stochSellMin) fired = false;
                            if (fired && isBuy  && indicatorFilters.rsiBuyMax    < 100 && d.rsiNow > indicatorFilters.rsiBuyMax)    fired = false;
                            if (fired && !isBuy && indicatorFilters.rsiSellMin   > 0   && d.rsiNow < indicatorFilters.rsiSellMin)   fired = false;
                            if (fired && indicatorFilters.minRvolConv > 1 && d.rvolNow < indicatorFilters.minRvolConv) fired = false;
                        }

                        tfResults.push({ tf, fired, direction: fired ? (signal?.type ?? null) : null, regime, kick, detail });

                        if (tf === '1h' && (fired || !refCandles)) refCandles = candles;
                    }

                    const firedBuy  = tfResults.filter(r => r.fired && r.direction === 'BUY').length;
                    const firedSell = tfResults.filter(r => r.fired && r.direction === 'SELL').length;
                    const best = firedBuy >= firedSell
                        ? { dir: 'BUY' as const, count: firedBuy }
                        : { dir: 'SELL' as const, count: firedSell };

                    // Maior RVOL entre todos os TFs analisados
                    const maxRvol = Math.max(0, ...tfResults.map(r => r.detail.rvolNow));

                    // Critério de inclusão: Convergência técnica OU (se habilitado) Volume Explosivo
                    const hasConvergence = best.count >= minConvergence;
                    const hasExplosiveVolume = includeVolumeSignals && maxRvol >= minRvolThreshold;

                    if (!hasConvergence && !hasExplosiveVolume) return;

                    // Filtro Pullback na Banda: ao menos um TF disparado deve ter tocado a BB
                    if (pullbackBand) {
                        const hasBandTouch = tfResults.some(
                            r => r.fired && r.direction === best.dir && r.detail.bandTouched
                        );
                        if (!hasBandTouch) return;
                    }

                    const badge: MasterBadge =
                        best.count >= 4 ? 'GRAND_MASTER' :
                        best.count >= 3 ? 'MASTER' : 'SETUP';

                    const ref1h = fetches[TFS.indexOf('1h')];
                    const src = ref1h?.candles ?? refCandles;
                    const signalPrice = src ? src[src.length - 1].close : 0;
                    if (!signalPrice || !refCandles) return;

                    const atrResult = calculateRealATR(refCandles);
                    const { sl, tp } = adaptiveSLTP(best.dir, signalPrice, atrResult.current, atrResult.volTier);
                    const slPct = Math.abs(sl - signalPrice) / signalPrice * 100;
                    const tpPct = Math.abs(tp - signalPrice) / signalPrice * 100;
                    const kellySuggestion = slPct > 0
                        ? Math.round((capital * 0.01) / (slPct / 100))
                        : undefined;

                    foundCountRef.current++;
                    setSignals(prev => [...prev, {
                        symbol, badge, direction: best.dir, price: signalPrice,
                        tfResults, convergenceCount: best.count,
                        maxRvol, slPct, tpPct, atrPct: atrResult.currentPct,
                        kellySuggestion, foundAt: Date.now(),
                    }].sort((a, b) => {
                        // Prioriza convergência, depois volume
                        if (b.convergenceCount !== a.convergenceCount) return b.convergenceCount - a.convergenceCount;
                        return b.maxRvol - a.maxRvol;
                    }));

                } catch { /* símbolo sem dados — ignora */ }
            }));

            setProgress(Math.round(((i + batch.length) / watchlist.length) * 100));
            await new Promise(r => setTimeout(r, 120));
        }

        const found = foundCountRef.current;
        setLog(found === 0
            ? 'Nenhum sinal mestre encontrado.'
            : `${found} sinal${found > 1 ? 'is' : ''} mestre${found > 1 ? 's' : ''} encontrado${found > 1 ? 's' : ''}.`
        );
        isRunningRef.current = false;
        setIsRunning(false);
    }, []);

    const stop = useCallback(() => { isRunningRef.current = false; }, []);

    return { signals, isRunning, progress, log, run, stop };
};
