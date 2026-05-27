import { useState, useCallback, useRef, useEffect } from 'react';
import { fetchMultipleOHLCV } from '../services/binanceOHLCV';
import {
    CI_DEFAULT_CONFIG, CI_LS_KEY, CI_INTERVAL_MINUTES,
    type CorrConfig, type PairIntelligence,
    type CIWorkerInMsg, type CIWorkerOutMsg, type CIWorkerAnalyzeMsg,
} from '../config/corrIntelligenceConfig';

function loadConfig(): CorrConfig {
    try {
        const raw = localStorage.getItem(CI_LS_KEY);
        if (!raw) return { ...CI_DEFAULT_CONFIG };
        return { ...CI_DEFAULT_CONFIG, ...JSON.parse(raw) };
    } catch { return { ...CI_DEFAULT_CONFIG }; }
}

function saveConfig(cfg: CorrConfig) {
    try { localStorage.setItem(CI_LS_KEY, JSON.stringify(cfg)); } catch { /* ok */ }
}

export type CIPhase = 'IDLE' | 'FETCHING' | 'ANALYZING' | 'DONE' | 'ERROR';

export function useCorrIntelligence() {
    const [config, setConfigState] = useState<CorrConfig>(loadConfig);
    const [pairs,  setPairs]  = useState<PairIntelligence[]>([]);
    const [phase,  setPhase]  = useState<CIPhase>('IDLE');
    const [progress, setProgress] = useState(0);
    const [progressLabel, setProgressLabel] = useState('');
    const [lastScan, setLastScan] = useState<Date | null>(null);
    const [error,  setError]  = useState<string | null>(null);
    const [selectedPair, setSelectedPair] = useState<PairIntelligence | null>(null);

    const abortRef  = useRef(false);
    const workerRef = useRef<Worker | null>(null);
    const autoRef   = useRef<ReturnType<typeof setInterval> | null>(null);
    const marketRef = useRef<'SPOT' | 'PERP'>('SPOT');

    // ── Config ────────────────────────────────────────────────────────────────
    const updateConfig = useCallback((partial: Partial<CorrConfig>) => {
        setConfigState(prev => {
            const next = { ...prev, ...partial };
            // normaliza pesos para somar 1.0 se algum mudou
            if (partial.weights) {
                const w = { ...next.weights, ...partial.weights };
                const sum = w.lag + w.macd + w.zspread + w.granger;
                if (sum > 0) {
                    next.weights = {
                        lag: w.lag / sum, macd: w.macd / sum,
                        zspread: w.zspread / sum, granger: w.granger / sum,
                    };
                }
            }
            saveConfig(next);
            return next;
        });
    }, []);

    const resetConfig = useCallback(() => {
        const d = { ...CI_DEFAULT_CONFIG };
        saveConfig(d);
        setConfigState(d);
    }, []);

    // ── Stop ──────────────────────────────────────────────────────────────────
    const stopScan = useCallback(() => {
        abortRef.current = true;
        workerRef.current?.terminate();
        workerRef.current = null;
        setPhase(p => p === 'IDLE' ? 'IDLE' : 'DONE');
    }, []);

    // ── Start scan ────────────────────────────────────────────────────────────
    const startScan = useCallback(async (market?: 'SPOT' | 'PERP') => {
        const mkt = market ?? marketRef.current;
        abortRef.current = false;
        setPairs([]);
        setError(null);
        setPhase('FETCHING');
        setProgress(0);
        setProgressLabel('Carregando candles...');

        const cfg = loadConfig();
        const intMin = CI_INTERVAL_MINUTES[cfg.interval] ?? 60;

        // monta lista: âncora + symbols sem duplicatas
        const symbols = [cfg.anchorAsset, ...cfg.symbols.filter(s => s !== cfg.anchorAsset)]
            .slice(0, cfg.maxPairs + 1);

        // ── Fase 1: OHLCV ─────────────────────────────────────────────────────
        let dataMap: Map<string, { closes: number[]; returns: number[] }>;
        try {
            const raw = await fetchMultipleOHLCV(symbols, cfg.interval, cfg.candleLimit, {
                useCache: true,
                market: mkt,
                onProgress: (done, total, sym) => {
                    if (abortRef.current) return;
                    setProgress(Math.round((done / total) * 40));
                    setProgressLabel(`Carregando ${sym}...`);
                },
            });
            dataMap = new Map();
            raw.forEach((pts, sym) => {
                dataMap.set(sym, {
                    closes:  pts.map(p => p.close),
                    returns: pts.map(p => p.returns),
                });
            });
        } catch (e: unknown) {
            setPhase('ERROR');
            setError(`Falha ao buscar candles: ${e instanceof Error ? e.message : String(e)}`);
            return;
        }

        if (abortRef.current) { setPhase('IDLE'); return; }

        const anchor = dataMap.get(cfg.anchorAsset);
        if (!anchor || anchor.returns.length < 20) {
            setPhase('ERROR');
            setError(`Sem dados para ${cfg.anchorAsset}`);
            return;
        }

        // ── Fase 2: análise por Worker ────────────────────────────────────────
        setPhase('ANALYZING');
        setProgressLabel('Calculando...');

        const targets = symbols.filter(s => s !== cfg.anchorAsset);
        const accum: PairIntelligence[] = [];

        await new Promise<void>((resolve) => {
            const worker = new Worker(
                new URL('../workers/correlationEngineWorker.ts', import.meta.url),
                { type: 'module' },
            );
            workerRef.current = worker;
            let processed = 0;

            const sendNext = (sym: string) => {
                const d = dataMap.get(sym);
                if (!d) { processed++; tryFinish(); return; }
                const msg: CIWorkerAnalyzeMsg = {
                    type: 'ANALYZE',
                    symbolA: cfg.anchorAsset, symbolB: sym,
                    closesA: anchor.closes,   closesB: d.closes,
                    returnsA: anchor.returns, returnsB: d.returns,
                    config: cfg, intervalMinutes: intMin,
                };
                worker.postMessage(msg);
            };

            const tryFinish = () => {
                if (processed >= targets.length || abortRef.current) {
                    worker.terminate();
                    workerRef.current = null;
                    resolve();
                }
            };

            worker.onmessage = (evt: MessageEvent<CIWorkerOutMsg>) => {
                const msg = evt.data;
                if (msg.type !== 'RESULT') return;
                const r = msg.result;
                r.interval = cfg.interval;

                if (r.compositeScore >= cfg.minCompositeScore && Math.abs(r.pearsonCorr) >= cfg.minPearsonCorr) {
                    if (cfg.actionSignalFilter.includes(r.actionSignal)) {
                        accum.push(r);
                        setPairs([...accum].sort((a, b) => b.compositeScore - a.compositeScore));
                    }
                }
                processed++;
                const pct = 40 + Math.round((processed / targets.length) * 60);
                setProgress(pct);
                setProgressLabel(`Analisado ${processed}/${targets.length}`);

                if (processed < targets.length && !abortRef.current) {
                    sendNext(targets[processed]);
                } else {
                    tryFinish();
                }
            };

            worker.onerror = () => { worker.terminate(); workerRef.current = null; resolve(); };

            if (targets.length === 0) { worker.terminate(); resolve(); }
            else sendNext(targets[0]);
        });

        if (!abortRef.current) {
            setProgress(100);
            setPhase('DONE');
            setLastScan(new Date());
            setProgressLabel('');
        } else {
            setPhase('IDLE');
        }
    }, []);

    // ── Auto-scan ─────────────────────────────────────────────────────────────
    useEffect(() => {
        if (autoRef.current) clearInterval(autoRef.current);
        if (config.autoScanInterval > 0) {
            autoRef.current = setInterval(() => {
                if (document.visibilityState === 'hidden') return;
                const ph = phase;
                if (ph !== 'FETCHING' && ph !== 'ANALYZING') startScan();
            }, config.autoScanInterval * 1000);
        }
        return () => { if (autoRef.current) clearInterval(autoRef.current); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [config.autoScanInterval]);

    // ── Pair selection ────────────────────────────────────────────────────────
    const selectPair  = useCallback((p: PairIntelligence) => setSelectedPair(p), []);
    const closePair   = useCallback(() => setSelectedPair(null), []);

    const pinPair     = useCallback((symbolB: string) => {
        setPairs(prev => prev.map(p => p.symbolB === symbolB ? { ...p, pinned: !p.pinned } : p));
    }, []);
    const dismissPair = useCallback((symbolB: string) => {
        setPairs(prev => prev.filter(p => p.symbolB !== symbolB));
    }, []);

    // ── Export ────────────────────────────────────────────────────────────────
    const exportCSV = useCallback(() => {
        const header = 'symbolA,symbolB,compositeScore,actionSignal,pearsonCorr,currentLag,lagHours,lagTrend,macdSignal,zSpread,meanRevProb,grangerScore,grangerDir,analyzedAt\n';
        const rows = pairs.map(p =>
            `${p.symbolA},${p.symbolB},${p.compositeScore.toFixed(1)},${p.actionSignal},${p.pearsonCorr.toFixed(4)},` +
            `${p.dynamicLag.currentLag},${p.dynamicLag.currentLagHours.toFixed(2)},${p.dynamicLag.lagTrend},` +
            `${p.corrMACD.currentSignal},${p.zSpread.currentSpread.toFixed(3)},${p.zSpread.meanReversionProb.toFixed(1)},` +
            `${p.granger.grangerScore.toFixed(1)},${p.granger.direction},${new Date(p.analyzedAt).toISOString()}`
        ).join('\n');
        const blob = new Blob([header + rows], { type: 'text/csv' });
        const url  = URL.createObjectURL(blob);
        const a    = document.createElement('a');
        a.href = url; a.download = `corr_intel_${new Date().toISOString().slice(0, 10)}.csv`;
        a.click(); URL.revokeObjectURL(url);
    }, [pairs]);

    const setMarket = useCallback((m: 'SPOT' | 'PERP') => { marketRef.current = m; }, []);

    return {
        config, updateConfig, resetConfig,
        pairs, phase, progress, progressLabel, lastScan, error,
        startScan, stopScan, setMarket,
        isScanning: phase === 'FETCHING' || phase === 'ANALYZING',
        selectedPair, selectPair, closePair,
        pinPair, dismissPair, exportCSV,
    };
}
