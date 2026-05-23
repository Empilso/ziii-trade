import { useState, useRef, useCallback } from 'react';
import { Ticker24h, fetchHistoricalData, fetchMultiFrameData } from '../services/binanceService';
import { calculateDidiIndex, calculateBollingerBands, calculateTRIX, calculateVolumeSMA } from '../utils/indicators';
import { STRATEGIES, STRATEGY_LIST, StrategyType } from '../utils/strategies';
import type { IndicatorSnapshot } from '../utils/strategies';
import { checkAgulhadaSignal } from '../utils/signals';
import { analyzePatterns } from '../utils/patternAnalysis';
import type { WorkerScanInput, WorkerScanOutput } from '../workers/scannerWorker';
import type { MarketRegime, ATRResult } from '../utils/riskEngine';
import { useLocalStorage } from './useLocalStorage';

// Pool de workers reutilizáveis (evita criar/destruir a cada scan)
const WORKER_POOL_SIZE = 4;
const workerPool: Worker[] = [];
let workerIndex = 0;

const getWorker = (): Worker => {
    if (workerPool.length < WORKER_POOL_SIZE) {
        const w = new Worker(new URL('../workers/scannerWorker.ts', import.meta.url), { type: 'module' });
        workerPool.push(w);
        return w;
    }
    const w = workerPool[workerIndex % WORKER_POOL_SIZE];
    workerIndex++;
    return w;
};

const runInWorker = (input: WorkerScanInput): Promise<WorkerScanOutput> => {
    return new Promise((resolve, reject) => {
        const worker = getWorker();
        const handler = (e: MessageEvent<WorkerScanOutput>) => {
            if (e.data.symbol === input.symbol) {
                worker.removeEventListener('message', handler);
                resolve(e.data);
            }
        };
        worker.addEventListener('message', handler);
        worker.onerror = (err) => { worker.removeEventListener('message', handler); reject(err); };
        worker.postMessage(input);
    });
};

// Rate limiter: máx 10 requests/segundo (600/min) — seguro abaixo do limite de 1200/min da Binance
const createRateLimiter = (maxPerSecond: number) => {
    let tokens = maxPerSecond;
    let lastRefill = Date.now();

    return async () => {
        const now = Date.now();
        const elapsed = (now - lastRefill) / 1000;
        tokens = Math.min(maxPerSecond, tokens + elapsed * maxPerSecond);
        lastRefill = now;

        if (tokens < 1) {
            const waitMs = ((1 - tokens) / maxPerSecond) * 1000;
            await new Promise(r => setTimeout(r, waitMs));
            tokens = 0;
        } else {
            tokens -= 1;
        }
    };
};

const binanceRateLimit = createRateLimiter(10);

type ScannerMode = 'SINGLE' | 'MATRIX' | 'PATTERNS';

interface ScannerConfig {
    didi: boolean;
    trix: boolean;
    rsi: boolean;
    adx: boolean;
    bb: boolean;
    vol: boolean;
    hammer?: boolean;
    engulf?: boolean;
    fibo?: boolean;
    vol3x?: boolean;
    trendUp?: boolean;
    trendDown?: boolean;
    volAboveAvg?: boolean;
    setup?: boolean;
}

interface ScanResult {
    symbol: string;
    type: 'BUY' | 'SELL';
    strength: 'STRONG' | 'MEDIUM' | 'WEAK';
    indicator: string;
    price: number;
    time: number;
    interval: string;
    confluence: string[];
    score: number;
    regime?: MarketRegime;
    regimeConfidence?: number;
    slPct?: number;
    tpPct?: number;
    atrPct?: number;
    volTier?: ATRResult['volTier'];
    kellySuggestionUSDT?: number;
    indicatorSnapshot?: IndicatorSnapshot;
}

interface MatrixResult {
    symbol: string;
    price: number;
    score: number;
    timeframes: {
        '15m': 'BUY' | 'SELL' | 'NEUTRAL' | 'AGULHADA_BUY' | 'AGULHADA_SELL';
        '1h': 'BUY' | 'SELL' | 'NEUTRAL' | 'AGULHADA_BUY' | 'AGULHADA_SELL';
        '4h': 'BUY' | 'SELL' | 'NEUTRAL' | 'AGULHADA_BUY' | 'AGULHADA_SELL';
        '1d': 'BUY' | 'SELL' | 'NEUTRAL' | 'AGULHADA_BUY' | 'AGULHADA_SELL';
    };
    loading?: boolean;
}

export const useScanner = (
    onAlert?: (symbol: string, message: string, score: number, timeframe: string, type: 'BUY' | 'SELL') => void
) => {
    const [capital] = useLocalStorage<number>('ziii_capital', 100);

    const [isScanning, setIsScanning] = useState(false);
    const [scanProgress, setScanProgress] = useState(0);
    const [scanLog, setScanLog] = useState('Sensores prontos.');
    const [scannerResults, setScannerResults] = useState<ScanResult[]>([]);
    const [matrixResults, setMatrixResults] = useState<MatrixResult[]>([]);
    const [scannerMode, setScannerMode] = useState<ScannerMode>('SINGLE');
    const [scanInterval, setScanInterval] = useState('1h');

    // ── Estratégias unificadas (mesmas do Lab) ────────────────────────────────
    const [scanStrategies, setScanStrategies] = useState<StrategyType[]>(['AGULHADA_FULL', 'MOMENTUM']);
    const [scanComboMode, setScanComboMode] = useState<boolean>(false); // false = qualquer uma dispara

    // ── Config de padrões técnicos (usado apenas no modo PATTERNS) ────────────
    const [scanConfig, setScanConfig] = useState<ScannerConfig>({
        didi: true,
        trix: false,
        rsi: false,
        adx: true,
        bb: true,
        vol: true
    });

    const shouldStopScan = useRef(false);

    const stopScan = useCallback(() => {
        shouldStopScan.current = true;
    }, []);

    const runSingleScanner = useCallback(async (watchlist: Ticker24h[]) => {
        if (isScanning) { stopScan(); return; }
        shouldStopScan.current = false;
        setIsScanning(true);
        setScannerResults([]);
        setScanProgress(0);
        const modeLabel = scanComboMode ? 'confluência' : 'individual';
        setScanLog(`Inicializando scanner (${modeLabel}, ${scanStrategies.length} estratégia${scanStrategies.length > 1 ? 's' : ''})...`);

        const BATCH_SIZE = 5;
        let processed = 0;
        let foundCount = 0;

        for (let i = 0; i < watchlist.length; i += BATCH_SIZE) {
            if (shouldStopScan.current) break;
            const batch = watchlist.slice(i, i + BATCH_SIZE);
            const batchResults: ScanResult[] = [];

            await Promise.all(batch.map(async (t) => {
                try {
                    await binanceRateLimit();
                    // Precisamos de candles suficientes para AGULHADA_FULL (min ~35) + margem
                    const { candles, volume } = await fetchHistoricalData(t.symbol, scanInterval, 100);
                    if (candles.length < 50) return;

                    // Worker usa as mesmas estratégias do Lab — arquitetura unificada
                    const result = await runInWorker({
                        symbol: t.symbol,
                        candles,
                        volume,
                        strategies: scanStrategies,
                        comboMode: scanComboMode,
                    } as WorkerScanInput);
                    if (!result.primaryType) return;

                    const score = Math.min(result.score, 100);
                    const strength = score >= 80 ? 'STRONG' : score >= 50 ? 'MEDIUM' : 'WEAK';

                    if (score >= 80 && onAlert) {
                        onAlert(t.symbol, `${result.signalName} (Score: ${score})`, score, scanInterval, result.primaryType);
                    }

                    // Kelly suggestion: 1% de risco / slPct% → posição sugerida em USDT
                    const kellySuggestionUSDT = result.slPct > 0
                        ? Math.round((capital * 0.01) / (result.slPct / 100))
                        : undefined;

                    batchResults.push({
                        symbol: t.symbol,
                        type: result.primaryType,
                        strength,
                        indicator: result.signalName,
                        price: result.price,
                        time: Date.now(),
                        interval: scanInterval,
                        confluence: result.confluence,
                        score,
                        regime: result.regime,
                        regimeConfidence: result.regimeConfidence,
                        slPct: result.slPct > 0 ? result.slPct : undefined,
                        tpPct: result.tpPct > 0 ? result.tpPct : undefined,
                        atrPct: result.atrPct > 0 ? result.atrPct : undefined,
                        volTier: result.volTier,
                        kellySuggestionUSDT,
                        indicatorSnapshot: result.indicatorSnapshot,
                    });
                } catch (e) {
                    console.warn(`Erro escaneando ${t.symbol}`, e);
                }
            }));

            if (batchResults.length > 0) {
                foundCount += batchResults.length;
                setScannerResults(prev => {
                    const newItems = batchResults.filter(
                        newItem => !prev.some(p => p.symbol === newItem.symbol)
                    );
                    return [...prev, ...newItems].sort((a, b) => b.score - a.score);
                });
            }

            processed += batch.length;
            setScanProgress(Math.floor((processed / watchlist.length) * 100));
            setScanLog(`Escaneando ${processed}/${watchlist.length}... (${foundCount} encontrados)`);
            await new Promise(r => setTimeout(r, 50));
        }

        setIsScanning(false);
        setScanLog(shouldStopScan.current ? 'Parado.' : `Varredura completa. ${foundCount} sinais encontrados.`);
        shouldStopScan.current = false;
    }, [isScanning, scanStrategies, scanComboMode, scanInterval, capital, onAlert, stopScan]);

    const runMatrixScanner = useCallback(async (watchlist: Ticker24h[]) => {
        if (isScanning) { stopScan(); return; }
        shouldStopScan.current = false;
        setIsScanning(true);
        setMatrixResults([]);
        setScanProgress(0);
        setScanLog('Iniciando análise fractal completa...');

        const BATCH_SIZE = 2;
        let processed = 0;

        for (let i = 0; i < watchlist.length; i += BATCH_SIZE) {
            if (shouldStopScan.current) break;
            const batch = watchlist.slice(i, i + BATCH_SIZE);
            const batchResults: MatrixResult[] = [];

            await Promise.all(batch.map(async (t) => {
                try {
                    await binanceRateLimit();
                    const multiData = await fetchMultiFrameData(t.symbol, ['15m', '1h', '4h', '1d']);
                    const result: any = { symbol: t.symbol, price: parseFloat(t.lastPrice), timeframes: {} };
                    let totalScore = 0;

                    for (const tf of ['15m', '1h', '4h', '1d']) {
                        const candles = multiData[tf];
                        if (!candles || candles.length < 50) {
                            result.timeframes[tf] = 'NEUTRAL';
                            continue;
                        }

                        const idx = candles.length - 1;
                        const close = candles[idx].close;
                        let cellStatus = 'NEUTRAL';
                        let cellScore = 0;

                        const didi = calculateDidiIndex(candles);
                        const bb = scanConfig.bb ? calculateBollingerBands(candles, 8, 2) : { rawUpper: [], rawLower: [] };
                        const trix = scanConfig.trix ? calculateTRIX(candles, 9, 4) : null;

                        if (scanConfig.didi) {
                            const agulhada = checkAgulhadaSignal(idx, didi, null, [], [], close, bb as any);
                            if (agulhada) {
                                cellStatus = agulhada.type === 'BUY' ? 'AGULHADA_BUY' : 'AGULHADA_SELL';
                                cellScore += 40;
                            } else {
                                const mc = didi.rawShort[idx];
                                const ml = didi.rawLong[idx];
                                if (mc > ml && mc > 0) { cellStatus = 'BUY'; cellScore += 5; }
                                else if (mc < ml && mc < 0) { cellStatus = 'SELL'; cellScore += 5; }
                            }
                        }

                        if (scanConfig.trix && trix) {
                            const currTrix = trix.trix[idx]?.value;
                            const currSig = trix.signal[idx]?.value;
                            const prevTrix = trix.trix[idx - 1]?.value;
                            const prevSig = trix.signal[idx - 1]?.value;

                            if (prevTrix <= prevSig && currTrix > currSig) {
                                if (cellStatus !== 'AGULHADA_BUY') cellStatus = 'BUY';
                                cellScore += 15;
                            } else if (prevTrix >= prevSig && currTrix < currSig) {
                                if (cellStatus !== 'AGULHADA_SELL') cellStatus = 'SELL';
                                cellScore += 15;
                            }
                        }

                        result.timeframes[tf] = cellStatus;
                        totalScore += cellScore;
                    }

                    result.score = totalScore;
                    if (result.score >= 80 && onAlert) {
                        onAlert(t.symbol, `Matrix Strong Signal (Score: ${result.score})`, result.score, 'MULTI', 'BUY');
                    }
                    batchResults.push(result as MatrixResult);
                } catch (e) {
                    console.warn(`Erro matrix ${t.symbol}`, e);
                }
            }));

            if (batchResults.length > 0) {
                setMatrixResults(prev => [...prev, ...batchResults].sort((a, b) => b.score - a.score));
            }

            processed += batch.length;
            setScanProgress(Math.floor((processed / watchlist.length) * 100));
            setScanLog(`Matrix: ${processed}/${watchlist.length} ativos...`);
            await new Promise(r => setTimeout(r, 200));
        }

        setIsScanning(false);
        setScanLog('Matrix Fractal Completa.');
        shouldStopScan.current = false;
    }, [isScanning, scanConfig, onAlert, stopScan]);

    const runPatternScanner = useCallback(async (watchlist: Ticker24h[]) => {
        if (isScanning) { stopScan(); return; }
        shouldStopScan.current = false;
        setIsScanning(true);
        setScannerResults([]);
        setScanProgress(0);
        setScanLog('Buscando Padrões Técnicos...');

        const BATCH_SIZE = 5;
        let processed = 0;

        for (let i = 0; i < watchlist.length; i += BATCH_SIZE) {
            if (shouldStopScan.current) break;
            const batch = watchlist.slice(i, i + BATCH_SIZE);
            const batchResults: ScanResult[] = [];

            await Promise.all(batch.map(async (t) => {
                try {
                    await binanceRateLimit();
                    const { candles, volume } = await fetchHistoricalData(t.symbol, scanInterval, 60);
                    const revCandles = [...candles].reverse();
                    const revVolume = [...volume].reverse();

                    const p = analyzePatterns(revCandles, revVolume);

                    const confluence: string[] = [];
                    let score = 0;
                    let valid = true;

                    // Lógica de filtro (AND)
                    if (scanConfig.hammer && !p.isHammer) valid = false;
                    if (scanConfig.engulf && !p.isBearishEngulfing) valid = false;
                    if (scanConfig.fibo && !p.inFiboZone) valid = false;
                    if (scanConfig.vol3x && p.consecutiveVol < 3) valid = false;
                    if (scanConfig.trendUp && p.trend !== 'UP') valid = false;
                    if (scanConfig.trendDown && p.trend !== 'DOWN') valid = false;
                    if (scanConfig.volAboveAvg && !p.volAboveAvg) valid = false;
                    if (scanConfig.setup && !p.setupValid) valid = false;

                    // Pontuação e Confluência
                    if (p.isHammer) { confluence.push('Martelo'); score += 30; }
                    if (p.isBearishEngulfing) { confluence.push('Engolfo'); score += 30; }
                    if (p.inFiboZone) { confluence.push(`Fibo ${(p.retracement! * 100).toFixed(0)}%`); score += 20; }
                    if (p.volAboveAvg) { if (scanConfig.volAboveAvg) confluence.push('Vol > Média'); score += 10; }
                    if (p.consecutiveVol >= 3) { confluence.push(`Vol 🚀 ${p.consecutiveVol}D`); score += 20 + (p.consecutiveVol * 5); }
                    if (p.trend !== 'NEUTRAL') { confluence.push(`TEND: ${p.trend === 'UP' ? '🔼' : '🔽'}`); score += 5; }
                    if (p.setupValid) { confluence.push('SETUP INSTITUCIONAL'); score += 50; }

                    const isAnyFilterActive = scanConfig.hammer || scanConfig.engulf || scanConfig.fibo || scanConfig.vol3x ||
                        scanConfig.trendUp || scanConfig.trendDown || scanConfig.volAboveAvg || scanConfig.setup;

                    if (!isAnyFilterActive) {
                        if (score < 5) valid = false;
                    }

                    if (valid && score > 0) {
                        const type = p.setupValid ? 'BUY' : p.isBearishEngulfing ? 'SELL' : p.trend === 'DOWN' ? 'SELL' : 'BUY';
                        batchResults.push({
                            symbol: t.symbol,
                            type,
                            strength: score > 50 ? 'STRONG' : score > 20 ? 'MEDIUM' : 'WEAK',
                            indicator: confluence[0] || 'Pattern',
                            price: parseFloat(t.lastPrice),
                            time: Date.now(),
                            interval: scanInterval,
                            confluence,
                            score
                        });
                    }
                } catch (e) {
                    console.error("Erro no scanner", e);
                }
            }));

            if (batchResults.length > 0) {
                setScannerResults(prev => [...prev, ...batchResults]);
            }

            processed += batch.length;
            setScanProgress(Math.floor((processed / watchlist.length) * 100));
            setScanLog(`Analisando: ${processed}/${watchlist.length}...`);
            await new Promise(r => setTimeout(r, 100));
        }

        setIsScanning(false);
        setScanLog('Busca de Padrões Concluída.');
        shouldStopScan.current = false;
    }, [isScanning, scanConfig, scanInterval, stopScan]);

    const startScan = useCallback(async (watchlist: Ticker24h[]) => {
        if (scannerMode === 'SINGLE') {
            await runSingleScanner(watchlist);
        } else if (scannerMode === 'MATRIX') {
            await runMatrixScanner(watchlist);
        } else {
            await runPatternScanner(watchlist);
        }
    }, [scannerMode, runSingleScanner, runMatrixScanner, runPatternScanner]);

    return {
        isScanning,
        scanProgress,
        scanLog,
        scannerResults,
        matrixResults,
        scannerMode,
        setScannerMode,
        scanInterval,
        setScanInterval,
        // Estratégias unificadas (modo SINGLE)
        scanStrategies,
        setScanStrategies,
        scanComboMode,
        setScanComboMode,
        // Config de padrões (modo PATTERNS)
        scanConfig,
        setScanConfig,
        startScan,
        stopScan
    };
};

export default useScanner;
export type { ScannerConfig, ScanResult, MatrixResult, ScannerMode };
