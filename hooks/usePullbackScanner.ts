// usePullbackScanner — Agulhada BB Pullback com filtro HTF (4h EMA20)
// Lógica isolada: não usa o worker pool do scanner principal.
// Para cada símbolo: busca TF selecionado + 4h, roda AGULHADA_BB_PULLBACK,
// aplica filtro de tendência macro e emite sinais prontos para entrada.

import { useState, useCallback, useRef } from 'react';
import { fetchHistoricalData } from '../services/binanceService';
import { STRATEGIES } from '../utils/strategies';
import { calculateRealATR, adaptiveSLTP } from '../utils/riskEngine';
import { calculateEMA } from '../utils/indicators';

export interface PullbackSignal {
    symbol: string;
    direction: 'BUY' | 'SELL';
    price: number;
    lowerBB: number;
    upperBB: number;
    timeframe: string;
    htfTrend: 'UP' | 'DOWN';
    htfEma20: number;
    agulhadaBarsAgo: number;   // frescor do setup
    slPct: number;
    tpPct: number;
    atrPct: number;
    kellySuggestion?: number;
    foundAt: number;           // timestamp para ordenação
}

export const usePullbackScanner = () => {
    const [signals, setSignals] = useState<PullbackSignal[]>([]);
    const [isRunning, setIsRunning] = useState(false);
    const [progress, setProgress] = useState(0);
    const [log, setLog] = useState('');
    const isRunningRef = useRef(false);
    const foundCountRef = useRef(0);

    const run = useCallback(async (
        watchlist: { symbol: string }[],
        timeframe: string,
        capital: number
    ) => {
        // Toggle: clique enquanto roda → para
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
        setLog('Iniciando varredura...');

        const BATCH = 3;
        const strategy = STRATEGIES.AGULHADA_BB_PULLBACK;

        for (let i = 0; i < watchlist.length; i += BATCH) {
            if (!isRunningRef.current) break;

            const batch = watchlist.slice(i, i + BATCH);
            setLog(`${batch.map(b => b.symbol.replace('USDT', '')).join(' · ')} (${i + 1}/${watchlist.length})`);

            await Promise.all(batch.map(async ({ symbol }) => {
                try {
                    // Busca paralela: TF do sinal + 4h para tendência macro
                    const [{ candles, volume }, { candles: htfCandles }] = await Promise.all([
                        fetchHistoricalData(symbol, timeframe, 100),
                        fetchHistoricalData(symbol, '4h', 50),
                    ]);

                    if (candles.length < 35 || htfCandles.length < 21) return;

                    const idx = candles.length - 1;
                    const indicators = strategy.prepareIndicators(candles, volume);
                    const signal = strategy.checkSignal(idx, candles, indicators);
                    if (!signal) return;

                    // ── Tendência HTF (4h): preço vs EMA20 ──────────────────
                    const htfCloses = htfCandles.map((c: { close: number }) => c.close);
                    const ema20arr  = calculateEMA(htfCloses, 20);
                    const lastEma20 = ema20arr[ema20arr.length - 1] ?? 0;
                    const htfClose  = htfCandles[htfCandles.length - 1]?.close ?? 0;
                    const htfTrend: 'UP' | 'DOWN' = htfClose >= lastEma20 ? 'UP' : 'DOWN';

                    // ── Filtro HTF: direção deve concordar com tendência macro ─
                    if (signal.type === 'BUY'  && htfTrend !== 'UP')   return;
                    if (signal.type === 'SELL' && htfTrend !== 'DOWN')  return;

                    // ── Frescor do setup: quantas barras desde a Agulhada ────
                    let agulhadaBarsAgo = 0;
                    const { didi } = indicators as any;
                    for (let k = 1; k <= 8 && k <= idx; k++) {
                        const ki  = idx - k, ki1 = idx - k - 1;
                        if (ki1 < 0) break;
                        const mc  = didi.rawShort[ki],  ml  = didi.rawLong[ki];
                        const mc1 = didi.rawShort[ki1], ml1 = didi.rawLong[ki1];
                        if (isNaN(mc) || isNaN(ml) || isNaN(mc1) || isNaN(ml1)) continue;
                        if (signal.type === 'BUY'  && mc1 <= ml1 && mc > ml)  { agulhadaBarsAgo = k; break; }
                        if (signal.type === 'SELL' && mc1 >= ml1 && mc < ml)  { agulhadaBarsAgo = k; break; }
                    }

                    // ── SL/TP adaptativo + Kelly ─────────────────────────────
                    const atrResult = calculateRealATR(candles);
                    const { sl, tp } = adaptiveSLTP(signal.type, signal.price, atrResult.current, atrResult.volTier);
                    const slPct = Math.abs(sl - signal.price) / signal.price * 100;
                    const tpPct = Math.abs(tp - signal.price) / signal.price * 100;
                    const kellySuggestion = slPct > 0
                        ? Math.round((capital * 0.01) / (slPct / 100))
                        : undefined;

                    foundCountRef.current++;
                    setSignals(prev => [...prev, {
                        symbol,
                        direction: signal.type,
                        price: signal.price,
                        lowerBB: (indicators as any).bb.rawLower[idx] ?? 0,
                        upperBB: (indicators as any).bb.rawUpper[idx] ?? 0,
                        timeframe,
                        htfTrend,
                        htfEma20: lastEma20,
                        agulhadaBarsAgo,
                        slPct,
                        tpPct,
                        atrPct: atrResult.currentPct,
                        kellySuggestion,
                        foundAt: Date.now(),
                    }].sort((a, b) => a.agulhadaBarsAgo - b.agulhadaBarsAgo)); // mais fresco primeiro

                } catch { /* símbolo sem dados — ignora */ }
            }));

            setProgress(Math.round(((i + batch.length) / watchlist.length) * 100));
            await new Promise(r => setTimeout(r, 100));
        }

        const found = foundCountRef.current;
        setLog(found === 0 ? 'Nenhum setup encontrado.' : `${found} setup${found > 1 ? 's' : ''} encontrado${found > 1 ? 's' : ''}.`);
        isRunningRef.current = false;
        setIsRunning(false);
    }, []);

    const stop = useCallback(() => {
        isRunningRef.current = false;
    }, []);

    return { signals, isRunning, progress, log, run, stop };
};
