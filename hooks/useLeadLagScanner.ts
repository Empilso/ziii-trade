import { useState, useCallback, useRef, useMemo } from 'react';
import { fetchMultipleOHLCV } from '../services/binanceOHLCV';
import {
    DEFAULT_CONFIG, STABLECOINS, INTERVAL_MINUTES,
    type ScannerConfig, type PairAnalysis, type WorkerOutMsg, type WorkerAnalyzeMsg,
} from '../config/leadLagConfig';

const LS_KEY = 'ziii_leadlag_config';

function loadConfig(): ScannerConfig {
    try {
        const raw = localStorage.getItem(LS_KEY);
        if (!raw) return { ...DEFAULT_CONFIG };
        return { ...DEFAULT_CONFIG, ...JSON.parse(raw) };
    } catch { return { ...DEFAULT_CONFIG }; }
}

function saveConfig(cfg: ScannerConfig): void {
    try { localStorage.setItem(LS_KEY, JSON.stringify(cfg)); } catch { /* silencioso */ }
}

export type ScanPhase = 'IDLE' | 'FETCHING' | 'ANALYZING' | 'DONE' | 'ERROR';

export function useLeadLagScanner() {
    const [config, setConfigState] = useState<ScannerConfig>(loadConfig);
    const [pairs, setPairs] = useState<PairAnalysis[]>([]);
    const [phase, setPhase] = useState<ScanPhase>('IDLE');
    const [progress, setProgress] = useState(0);           // 0–100
    const [progressLabel, setProgressLabel] = useState('');
    const [lastScan, setLastScan] = useState<Date | null>(null);
    const [error, setError] = useState<string | null>(null);

    const workerRef = useRef<Worker | null>(null);
    const abortRef  = useRef(false);
    const marketRef = useRef<'SPOT' | 'PERP'>('SPOT');

    // ── Config helpers ────────────────────────────────────────────────────────
    const updateConfig = useCallback((partial: Partial<ScannerConfig>) => {
        setConfigState(prev => {
            const next = { ...prev, ...partial };
            saveConfig(next);
            return next;
        });
    }, []);

    const resetConfig = useCallback(() => {
        const d = { ...DEFAULT_CONFIG };
        saveConfig(d);
        setConfigState(d);
    }, []);

    // ── Stop scan ─────────────────────────────────────────────────────────────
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

        const cfg = loadConfig();  // lê config mais recente do localStorage

        // Lista de símbolos: âncora + universe (sem stablecoins se configurado)
        let symbols = [cfg.anchorAsset, ...cfg.universe.filter(s => s !== cfg.anchorAsset)];
        if (cfg.excludeStablecoins) {
            symbols = symbols.filter(s => {
                const base = s.replace('USDT', '').replace('BUSD', '');
                return !STABLECOINS.has(base);
            });
        }
        symbols = symbols.slice(0, cfg.maxPairsToAnalyze + 1); // +1 para incluir âncora

        // ── FASE 1: busca OHLCV ───────────────────────────────────────────────
        let ohlcvMap: Map<string, { returns: number[] }>;
        try {
            const raw = await fetchMultipleOHLCV(
                symbols,
                cfg.interval,
                cfg.candleLimit,
                {
                    useCache: cfg.useCache,
                    market: mkt,
                    onProgress: (done, total, sym) => {
                        if (abortRef.current) return;
                        setProgress(Math.round((done / total) * 45));
                        setProgressLabel(`Carregando ${sym}...`);
                    },
                },
            );

            ohlcvMap = new Map();
            raw.forEach((pts, sym) => {
                ohlcvMap.set(sym, { returns: pts.map(p => p.returns) });
            });
        } catch (e: any) {
            setPhase('ERROR');
            setError(`Falha ao buscar candles: ${e?.message ?? e}`);
            return;
        }

        if (abortRef.current) { setPhase('IDLE'); return; }

        const anchorReturns = ohlcvMap.get(cfg.anchorAsset)?.returns;
        if (!anchorReturns || anchorReturns.length < 20) {
            setPhase('ERROR');
            setError(`Sem dados para ${cfg.anchorAsset}`);
            return;
        }

        // ── FASE 2: envia pares para o Web Worker ─────────────────────────────
        setPhase('ANALYZING');
        setProgressLabel('Calculando correlações...');

        const targetSymbols = symbols.filter(s => s !== cfg.anchorAsset);
        const intervalMinutes = INTERVAL_MINUTES[cfg.interval] ?? 60;

        const accum: PairAnalysis[] = [];

        await new Promise<void>((resolve) => {
            const worker = new Worker(
                new URL('../workers/correlationWorker.ts', import.meta.url),
                { type: 'module' },
            );
            workerRef.current = worker;
            let processed = 0;

            worker.onmessage = (evt: MessageEvent<WorkerOutMsg>) => {
                const msg = evt.data;
                if (msg.type === 'RESULT') {
                    const r = msg.result;
                    // aplica filtros
                    if (Math.abs(r.peakCorrelation) >= cfg.minCorrelation) {
                        if (!cfg.onlyPositiveCorr || r.peakCorrelation >= 0) {
                            const confPriority = { HIGH: 2, MEDIUM: 1, LOW: 0 };
                            if (confPriority[r.confidence] >= confPriority[cfg.minConfidence]) {
                                accum.push(r);
                                // atualiza estado incrementalmente
                                setPairs([...accum].sort((a, b) => Math.abs(b.peakCorrelation) - Math.abs(a.peakCorrelation)));
                            }
                        }
                    }
                    processed++;
                    const pct = 45 + Math.round((processed / targetSymbols.length) * 55);
                    setProgress(pct);
                    setProgressLabel(`Analisado ${processed}/${targetSymbols.length}`);

                    // envia próximo par
                    const nextIdx = processed;
                    if (nextIdx < targetSymbols.length && !abortRef.current) {
                        sendPair(targetSymbols[nextIdx]);
                    } else if (processed >= targetSymbols.length || abortRef.current) {
                        worker.postMessage({ type: 'DONE' });
                        worker.terminate();
                        workerRef.current = null;
                        resolve();
                    }
                }
            };

            worker.onerror = (e) => {
                console.error('[correlationWorker] erro:', e);
                worker.terminate();
                workerRef.current = null;
                resolve();
            };

            const sendPair = (sym: string) => {
                const returnsB = ohlcvMap.get(sym)?.returns;
                if (!returnsB) {
                    processed++;
                    if (processed >= targetSymbols.length) {
                        worker.terminate();
                        workerRef.current = null;
                        resolve();
                    }
                    return;
                }
                const msg: WorkerAnalyzeMsg = {
                    type: 'ANALYZE',
                    symbolA: cfg.anchorAsset,
                    symbolB: sym,
                    returnsA: anchorReturns,
                    returnsB,
                    maxLag: cfg.maxLag,
                    rollingWindow: cfg.rollingWindow,
                    intervalMinutes,
                };
                worker.postMessage(msg);
            };

            if (targetSymbols.length === 0) {
                worker.terminate();
                workerRef.current = null;
                resolve();
            } else {
                // Inicia com o primeiro par; os demais são enviados sequencialmente no onmessage
                sendPair(targetSymbols[0]);
            }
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

    // ── Derived: líderes e seguidores ─────────────────────────────────────────
    const leaders = useMemo(
        () => pairs.filter(p => p.lagDirection === 'B_LEADS'),
        [pairs],
    );
    const followers = useMemo(
        () => pairs.filter(p => p.lagDirection === 'A_LEADS'),
        [pairs],
    );
    const simultaneous = useMemo(
        () => pairs.filter(p => p.lagDirection === 'SIMULTANEOUS'),
        [pairs],
    );

    // ── Insights automáticos ──────────────────────────────────────────────────
    const insights = useMemo(() => {
        if (pairs.length === 0) return [];
        const result: { type: 'pattern' | 'opportunity' | 'regime' | 'divergence'; title: string; body: string }[] = [];
        const top5 = pairs.slice(0, 5);
        const avgCorr = top5.reduce((s, p) => s + Math.abs(p.peakCorrelation), 0) / top5.length;

        if (leaders.length > 0) {
            const topLeaders = leaders.slice(0, 3).map(p => p.symbolB.replace('USDT', '')).join(', ');
            result.push({
                type: 'pattern',
                title: 'Padrão dominante',
                body: `${topLeaders} lideram o mercado. Correlação média dos top 5: ${(avgCorr * 100).toFixed(0)}%.`,
            });
        }

        const shortLag = leaders.filter(p => Math.abs(p.bestLagHours) <= 3 && p.peakCorrelation >= 0.80);
        if (shortLag.length > 0) {
            const sym = shortLag[0].symbolB.replace('USDT', '');
            result.push({
                type: 'opportunity',
                title: 'Oportunidade de curto prazo',
                body: `${sym} lidera ${config.anchorAsset.replace('USDT', '')} com defasagem de ${shortLag[0].bestLagHours.toFixed(1)}h (corr ${(shortLag[0].peakCorrelation * 100).toFixed(0)}%). Alta probabilidade de convergência.`,
            });
        }

        const trending = pairs.filter(p => p.regime === 'TRENDING').length;
        const diverging = pairs.filter(p => p.regime === 'DIVERGING').length;
        result.push({
            type: 'regime',
            title: 'Regime de mercado',
            body: `${trending} de ${pairs.length} pares em regime TRENDING. ${diverging > 0 ? `${diverging} pares divergindo.` : 'Sem divergências.'} Correlação média: ${(avgCorr * 100).toFixed(0)}%.`,
        });

        const divergencias = pairs.filter(p => {
            const last5 = p.rollingCorr.slice(-5);
            const last20 = p.rollingCorr.slice(-20, -5);
            if (last5.length < 3 || last20.length < 3) return false;
            const avgLast5  = last5.reduce((s, v) => s + v, 0) / last5.length;
            const avgLast20 = last20.reduce((s, v) => s + v, 0) / last20.length;
            return avgLast20 > 0.6 && avgLast5 < avgLast20 - 0.25;
        });
        divergencias.forEach(p => {
            result.push({
                type: 'divergence',
                title: 'Divergência detectada',
                body: `${p.symbolB.replace('USDT', '')} quebrou padrão histórico com ${p.symbolA.replace('USDT', '')} — correlação rolante caiu abaixo do histórico.`,
            });
        });

        return result;
    }, [pairs, config.anchorAsset, leaders]);

    // ── Export CSV ────────────────────────────────────────────────────────────
    const exportCSV = useCallback(() => {
        const header = 'symbolA,symbolB,bestLag,bestLagHours,peakCorrelation,beta,confidence,regime,lagDirection,timestamp\n';
        const rows = pairs.map(p =>
            `${p.symbolA},${p.symbolB},${p.bestLag},${p.bestLagHours.toFixed(2)},${p.peakCorrelation.toFixed(4)},${p.beta.toFixed(3)},${p.confidence},${p.regime},${p.lagDirection},${new Date(p.timestamp).toISOString()}`
        ).join('\n');
        const blob = new Blob([header + rows], { type: 'text/csv' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `leadlag_${new Date().toISOString().slice(0, 10)}.csv`;
        a.click();
        URL.revokeObjectURL(url);
    }, [pairs]);

    const setMarket = useCallback((m: 'SPOT' | 'PERP') => { marketRef.current = m; }, []);

    return {
        config, updateConfig, resetConfig,
        pairs, leaders, followers, simultaneous, insights,
        phase, progress, progressLabel, lastScan, error,
        startScan, stopScan, setMarket,
        isScanning: phase === 'FETCHING' || phase === 'ANALYZING',
        exportCSV,
    };
}
