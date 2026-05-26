// masterScanCore — standalone async version of the KIM_MASTER multi-TF scan
// Extracted from useMasterScanner so bots can call it without React hooks.

import { fetchHistoricalData } from '../services/binanceService';
import { STRATEGIES } from './strategies';
import { calculateRealATR, adaptiveSLTP } from './riskEngine';
import { calculateRVOL } from './indicators';
import type { MasterSignal, TFResult, TFIndicatorDetail } from '../hooks/useMasterScanner';

export type { MasterSignal, TFResult, TFIndicatorDetail };

// ─── helpers (identical to useMasterScanner) ──────────────────────────────────

const TFS: string[] = ['15m', '1h', '4h', '1d'];

export const extractDetail = (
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

export const detectRegimeAndKick = (adx: any, i: number): { regime: 'TREND' | 'LATERAL'; kick: boolean } => {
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

export const emptyDetail: TFIndicatorDetail = {
    adxNow: 0, adxTrend: 'flat', pdiNow: 0, ndiNow: 0,
    didiCrossedBarsAgo: 0, didiAligned: false,
    bbIsOpening: false, bbWidthPct: 0,
    trixLine: 0, trixSignalLine: 0, trixAboveSignal: false,
    stochK: 50, stochD: 50, rsiNow: 50, rvolNow: 1,
    volCurrentUSDT: 0, volSMA20USDT: 0,
    bandTouched: false,
};

// ─── compact log message builder ──────────────────────────────────────────────

function buildTFLog(
    symbol: string,
    tf: string,
    regime: 'TREND' | 'LATERAL',
    kick: boolean,
    fired: boolean,
    direction: 'BUY' | 'SELL' | null,
    detail: TFIndicatorDetail,
): string {
    const sym   = symbol.replace('USDT', '');
    const regLabel = regime === 'TREND' ? 'TRD' : 'LAT';
    const adxStr   = `ADX${Math.round(detail.adxNow)}`;

    if (kick) {
        return `${sym} ${tf} ${regLabel} ${adxStr} → KICK bloq`;
    }

    if (fired && direction) {
        const arrow = direction === 'BUY' ? '→ BUY ⚡' : '→ SELL ⚡';
        if (regime === 'TREND') {
            const didiStr = detail.didiCrossedBarsAgo > 0 ? `Didi✓(${detail.didiCrossedBarsAgo})` : 'Didi✓';
            const bbStr   = detail.bbIsOpening ? 'BB✓' : 'BB~';
            const trixStr = detail.trixAboveSignal ? 'TRIX✓' : 'TRIX~';
            return `${sym} ${tf} ${regLabel} ${adxStr} ${didiStr} ${bbStr} ${trixStr} ${arrow}`;
        } else {
            const stochStr = `Stoch${Math.round(detail.stochK)}`;
            return `${sym} ${tf} ${regLabel} ${adxStr} ${stochStr} ${arrow}`;
        }
    }

    // Not fired — explain why
    if (regime === 'TREND') {
        const inferredDir = detail.pdiNow > detail.ndiNow ? 'BUY' : 'SELL';
        if (detail.didiCrossedBarsAgo === 0) {
            return `${sym} ${tf} ${regLabel} ${adxStr} Didi✗ → skip`;
        }
        if (!detail.didiAligned) {
            return `${sym} ${tf} ${regLabel} ${adxStr} Didi aln✗ → skip`;
        }
        if (!detail.bbIsOpening) {
            return `${sym} ${tf} ${regLabel} ${adxStr} BB✗ → skip`;
        }
        const trixCheck = inferredDir === 'BUY' ? detail.trixAboveSignal : !detail.trixAboveSignal;
        if (!trixCheck) {
            return `${sym} ${tf} ${regLabel} ${adxStr} TRIX✗ → skip`;
        }
        return `${sym} ${tf} ${regLabel} ${adxStr} DI/RSI✗ → skip`;
    } else {
        const k = detail.stochK;
        if (k >= 85 || k <= 15) {
            return `${sym} ${tf} ${regLabel} ${adxStr} Stoch ext✗ → skip`;
        }
        if (k >= 25 && k <= 75) {
            return `${sym} ${tf} ${regLabel} ${adxStr} Stoch zona✗ → skip`;
        }
        return `${sym} ${tf} ${regLabel} ${adxStr} TRIX✗ → skip`;
    }
}

// ─── main exported function ───────────────────────────────────────────────────

export async function runMasterScan(
    watchlist: { symbol: string }[],
    capital: number,
    options: {
        minConvergence?: 2 | 3 | 4;
        includeVolumeSignals?: boolean;
        pullbackBand?: boolean;
    },
    callbacks: {
        onProgress?: (pct: number, logMsg: string) => void;
        onTFLog?: (msg: string) => void;
        onSignalFound?: (signal: MasterSignal) => void;
        shouldStop?: () => boolean;
    } = {}
): Promise<MasterSignal[]> {
    const {
        minConvergence = 2,
        includeVolumeSignals = false,
        pullbackBand = false,
    } = options;

    const {
        onProgress,
        onTFLog,
        onSignalFound,
        shouldStop = () => false,
    } = callbacks;

    const strategy = STRATEGIES.KIM_MASTER;
    const BATCH = 2;
    const results: MasterSignal[] = [];

    for (let i = 0; i < watchlist.length; i += BATCH) {
        if (shouldStop()) break;
        const batch = watchlist.slice(i, i + BATCH);

        const batchNames = batch.map(b => b.symbol.replace('USDT', '')).join(' · ');
        onProgress?.(
            Math.round((i / watchlist.length) * 100),
            `${batchNames} (${i + 1}/${watchlist.length})`
        );

        await Promise.all(batch.map(async ({ symbol }) => {
            if (shouldStop()) return;
            try {
                const fetches = await Promise.all(
                    TFS.map(tf => fetchHistoricalData(symbol, tf, 100).catch(() => null))
                );

                const tfResults: TFResult[] = [];
                let refCandles: any[] | null = null;

                for (let ti = 0; ti < TFS.length; ti++) {
                    if (shouldStop()) break;
                    const tf = TFS[ti];
                    const data = fetches[ti];
                    if (!data || data.candles.length < 40) {
                        tfResults.push({ tf, fired: false, direction: null, regime: 'LATERAL', kick: false, detail: emptyDetail });
                        onTFLog?.(`${symbol.replace('USDT', '')} ${tf} — sem dados`);
                        continue;
                    }

                    const { candles, volume } = data;
                    const indicators = strategy.prepareIndicators(candles, []);
                    const idx = candles.length - 1;
                    const signal = strategy.checkSignal(idx, candles, indicators);

                    const { regime, kick } = detectRegimeAndKick(indicators.adx, idx);
                    const closePrice = candles[idx]?.close ?? 0;
                    const detail = extractDetail(indicators, volume, idx, signal?.type ?? null, closePrice, candles);

                    tfResults.push({ tf, fired: !!signal, direction: signal?.type ?? null, regime, kick, detail });

                    if (tf === '1h' && (signal || !refCandles)) refCandles = candles;

                    // emit TF log
                    onTFLog?.(buildTFLog(symbol, tf, regime, kick, !!signal, signal?.type ?? null, detail));
                }

                if (shouldStop()) return;

                const firedBuy  = tfResults.filter(r => r.fired && r.direction === 'BUY').length;
                const firedSell = tfResults.filter(r => r.fired && r.direction === 'SELL').length;
                const best = firedBuy >= firedSell
                    ? { dir: 'BUY' as const, count: firedBuy }
                    : { dir: 'SELL' as const, count: firedSell };

                const maxRvol = Math.max(0, ...tfResults.map(r => r.detail.rvolNow));

                const hasConvergence = best.count >= minConvergence;
                const hasExplosiveVolume = includeVolumeSignals && maxRvol >= 2.5;

                if (!hasConvergence && !hasExplosiveVolume) return;

                if (pullbackBand) {
                    const hasBandTouch = tfResults.some(
                        r => r.fired && r.direction === best.dir && r.detail.bandTouched
                    );
                    if (!hasBandTouch) return;
                }

                const badge =
                    best.count >= 4 ? 'GRAND_MASTER' as const :
                    best.count >= 3 ? 'MASTER' as const : 'SETUP' as const;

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

                const newSignal: MasterSignal = {
                    symbol, badge, direction: best.dir, price: signalPrice,
                    tfResults, convergenceCount: best.count,
                    maxRvol, slPct, tpPct, atrPct: atrResult.currentPct,
                    kellySuggestion, foundAt: Date.now(),
                };

                results.push(newSignal);
                onSignalFound?.(newSignal);

            } catch { /* symbol without data — ignore */ }
        }));

        onProgress?.(
            Math.round(((i + batch.length) / watchlist.length) * 100),
            `${batchNames} (${i + batch.length}/${watchlist.length})`
        );
        await new Promise(r => setTimeout(r, 120));
    }

    // sort by convergence desc, then rvol desc
    results.sort((a, b) => {
        if (b.convergenceCount !== a.convergenceCount) return b.convergenceCount - a.convergenceCount;
        return b.maxRvol - a.maxRvol;
    });

    return results;
}
