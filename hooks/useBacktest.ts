import { useState, useCallback, useRef } from 'react';
import { fetchHistoricalData } from '../services/binanceService';
import { runBacktest, BacktestSummary, runCombinationBacktest, CombinationBacktestSummary } from '../utils/signals';
import { STRATEGY_LIST, StrategyType, StrategyParams } from '../utils/strategies';
import { calculateRiskMetrics } from '../utils/riskEngine';

export interface BacktestResult {
    strategyId: StrategyType;
    strategyName: string;
    strategyDesc: string;
    timeframe: string;
    coverageDays: number;
    startDate: number;
    endDate: number;
    totalCandles: number;
    summary: BacktestSummary;
    score: number;
    reliability: 'HIGH' | 'MEDIUM' | 'LOW' | 'INSUFFICIENT';
    sharpeRatio: number;
    sortinoRatio: number;
    calmarRatio: number;
    // combo fields — presentes somente em resultados de confluência
    comboNames?: string[];           // nomes das estratégias combinadas
    confluenceCount?: number;        // quantas confluências foram detectadas (nem sempre = trades)
    lookback?: number;               // janela usada
}

export type SortKey = 'SCORE' | 'WR' | 'PF' | 'RETURN' | 'TRADES' | 'DD';

export interface BatchLeaderRow {
    symbol: string;
    bestScore: number;
    bestStrategyName: string;
    bestTF: string;
    winRate: number;
    profitFactor: number;
    totalReturn: number;
    reliability: BacktestResult['reliability'];
}

// minutos por timeframe
const TF_MINUTES: Record<string, number> = {
    '5m': 5, '15m': 15, '30m': 30, '1h': 60, '2h': 120, '4h': 240, '1d': 1440
};

export const coverageDaysFor = (tf: string, limit: number): number => {
    const min = TF_MINUTES[tf] ?? 60;
    return Math.round((min * limit) / (60 * 24));
};

const coverageLabel = (days: number): string => {
    if (days < 7) return `${days} dias`;
    if (days < 60) return `${Math.round(days / 7)} sem`;
    if (days < 365) return `${Math.round(days / 30)} meses`;
    return `${(days / 365).toFixed(1)} anos`;
};

const reliabilityFor = (trades: number, days: number): BacktestResult['reliability'] => {
    if (trades < 5 || days < 14) return 'INSUFFICIENT';
    if (trades < 20 || days < 30) return 'LOW';
    if (trades < 50 || days < 90) return 'MEDIUM';
    return 'HIGH';
};

const compositeScore = (s: BacktestSummary, reliability: BacktestResult['reliability'], sharpe: number): number => {
    if (reliability === 'INSUFFICIENT') return 0;
    const wrScore = Math.min(s.winRate, 80) / 80 * 25;             // 0-25
    const pfScore = Math.min(s.profitFactor, 4) / 4 * 35;          // 0-35
    const ddPenalty = Math.min(s.maxDrawdown, 50) / 50 * 20;        // 0-20
    const reliabilityBonus = { HIGH: 10, MEDIUM: 5, LOW: 2, INSUFFICIENT: 0 }[reliability];
    const sharpeBonus = Math.min(Math.max(sharpe, 0), 2) / 2 * 10; // 0-10 (Sharpe 0→2 maps to 0→10)
    return Math.round(wrScore + pfScore - ddPenalty + reliabilityBonus + sharpeBonus);
};

export const useBacktest = () => {
    const [results, setResults] = useState<BacktestResult[]>([]);
    const [isRunning, setIsRunning] = useState(false);
    const [progress, setProgress] = useState(0);
    const [log, setLog] = useState('');
    const [sortKey, setSortKey] = useState<SortKey>('SCORE');
    const [batchResults, setBatchResults] = useState<BatchLeaderRow[]>([]);
    const [isBatchRunning, setIsBatchRunning] = useState(false);
    const [batchProgress, setBatchProgress] = useState(0);
    const [batchLog, setBatchLog] = useState('');
    const batchStopRef = useRef(false);

    const sortResults = useCallback((arr: BacktestResult[], key: SortKey): BacktestResult[] => {
        return [...arr].sort((a, b) => {
            switch (key) {
                case 'SCORE':   return b.score - a.score;
                case 'WR':      return b.summary.winRate - a.summary.winRate;
                case 'PF':      return b.summary.profitFactor - a.summary.profitFactor;
                case 'RETURN':  return b.summary.totalReturn - a.summary.totalReturn;
                case 'TRADES':  return b.summary.totalTrades - a.summary.totalTrades;
                case 'DD':      return a.summary.maxDrawdown - b.summary.maxDrawdown; // menor drawdown primeiro
                default:        return 0;
            }
        });
    }, []);

    const runAll = useCallback(async (
        symbol: string,
        timeframes: string[],
        strategies: StrategyType[],
        candleLimit: number,
        strategyParams?: Partial<Record<StrategyType, Partial<StrategyParams>>>
    ) => {
        setIsRunning(true);
        setResults([]);
        setProgress(0);

        const allResults: BacktestResult[] = [];
        const total = timeframes.length * strategies.length;
        let done = 0;

        const strategyDefs = STRATEGY_LIST.filter(s => strategies.includes(s.id));

        for (const tf of timeframes) {
            setLog(`Buscando ${symbol} ${tf} (${coverageLabel(coverageDaysFor(tf, candleLimit))})...`);
            try {
                const { candles, volume } = await fetchHistoricalData(symbol, tf, candleLimit);
                const startDate = candles[0]?.time ? candles[0].time * 1000 : Date.now();
                const endDate = candles[candles.length - 1]?.time ? candles[candles.length - 1].time * 1000 : Date.now();
                const coverageDays = Math.round((endDate - startDate) / (1000 * 60 * 60 * 24));

                for (const strategy of strategyDefs) {
                    setLog(`${strategy.name} em ${tf}...`);
                    try {
                        const summary = runBacktest(candles, volume, strategy, strategyParams?.[strategy.id]);
                        const reliability = reliabilityFor(summary.totalTrades, coverageDays);
                        const riskMetrics = calculateRiskMetrics(summary.trades, summary.maxDrawdown);
                        const score = compositeScore(summary, reliability, riskMetrics.sharpe);
                        allResults.push({
                            strategyId: strategy.id,
                            strategyName: strategy.name,
                            strategyDesc: strategy.description,
                            timeframe: tf,
                            coverageDays,
                            startDate,
                            endDate,
                            totalCandles: candles.length,
                            summary,
                            score,
                            reliability,
                            sharpeRatio: riskMetrics.sharpe,
                            sortinoRatio: riskMetrics.sortinoRatio,
                            calmarRatio: riskMetrics.calmar,
                        });
                    } catch { /* estratégia sem dados */ }
                    done++;
                    setProgress(Math.round((done / total) * 100));
                }
            } catch (e) {
                console.warn(`Backtest fetch error ${symbol} ${tf}`, e);
                done += strategyDefs.length;
                setProgress(Math.round((done / total) * 100));
            }
        }

        const sorted = sortResults(allResults, sortKey);
        setResults(sorted);
        setLog(`${allResults.length} combinações testadas`);
        setIsRunning(false);
        setProgress(100);
    }, [sortKey, sortResults]);

    const runCombo = useCallback(async (
        symbol: string,
        timeframes: string[],
        strategies: StrategyType[],
        candleLimit: number,
        lookback: number,
        strategyParams?: Partial<Record<StrategyType, Partial<StrategyParams>>>
    ) => {
        if (strategies.length < 2) return;
        setIsRunning(true);
        setResults([]);
        setProgress(0);

        const strategyDefs = STRATEGY_LIST.filter(s => strategies.includes(s.id));
        const comboNames = strategyDefs.map(s => s.name);
        const allResults: BacktestResult[] = [];
        let done = 0;

        for (const tf of timeframes) {
            setLog(`Buscando ${symbol} ${tf} para confluência...`);
            try {
                const { candles, volume } = await fetchHistoricalData(symbol, tf, candleLimit);
                const startDate = candles[0]?.time ? candles[0].time * 1000 : Date.now();
                const endDate = candles[candles.length - 1]?.time ? candles[candles.length - 1].time * 1000 : Date.now();
                const coverageDays = Math.round((endDate - startDate) / (1000 * 60 * 60 * 24));

                setLog(`Confluência ${comboNames.join(' + ')} em ${tf}...`);
                try {
                    const summary: CombinationBacktestSummary = runCombinationBacktest(candles, volume, strategyDefs, lookback, strategyParams);
                    const reliability = reliabilityFor(summary.totalTrades, coverageDays);
                    const riskMetrics = calculateRiskMetrics(summary.trades, summary.maxDrawdown);
                    const score = compositeScore(summary, reliability, riskMetrics.sharpe);

                    allResults.push({
                        strategyId: strategies[0],       // primária como referência
                        strategyName: comboNames.join(' + '),
                        strategyDesc: `Confluência: entra somente quando ${comboNames.join(', ')} concordam na mesma direção dentro de ${lookback} candle${lookback > 1 ? 's' : ''}.`,
                        timeframe: tf,
                        coverageDays,
                        startDate,
                        endDate,
                        totalCandles: candles.length,
                        summary,
                        score,
                        reliability,
                        sharpeRatio: riskMetrics.sharpe,
                        sortinoRatio: riskMetrics.sortinoRatio,
                        calmarRatio: riskMetrics.calmar,
                        comboNames,
                        confluenceCount: summary.confluenceCount,
                        lookback,
                    });
                } catch { /* sem dados */ }
            } catch (e) {
                console.warn(`Combo fetch error ${symbol} ${tf}`, e);
            }
            done++;
            setProgress(Math.round((done / timeframes.length) * 100));
        }

        const sorted = sortResults(allResults, sortKey);
        setResults(sorted);
        setLog(`${allResults.length} TFs testados em modo confluência`);
        setIsRunning(false);
        setProgress(100);
    }, [sortKey, sortResults]);

    const applySort = useCallback((key: SortKey) => {
        setSortKey(key);
        setResults(prev => sortResults(prev, key));
    }, [sortResults]);

    const clear = useCallback(() => {
        setResults([]);
        setProgress(0);
        setLog('');
    }, []);

    const stopBatch = useCallback(() => { batchStopRef.current = true; }, []);

    const runBatch = useCallback(async (
        symbols: string[],
        timeframes: string[],
        strategies: StrategyType[],
        candleLimit: number,
        strategyParams?: Partial<Record<StrategyType, Partial<StrategyParams>>>
    ) => {
        batchStopRef.current = false;
        setIsBatchRunning(true);
        setBatchResults([]);
        setBatchProgress(0);
        setBatchLog('Iniciando varredura...');

        const strategyDefs = STRATEGY_LIST.filter(s => strategies.includes(s.id));

        for (let si = 0; si < symbols.length; si++) {
            if (batchStopRef.current) break;
            const sym = symbols[si];
            setBatchLog(`${sym} (${si + 1}/${symbols.length})`);

            const symbolResults: BacktestResult[] = [];

            for (const tf of timeframes) {
                if (batchStopRef.current) break;
                try {
                    const { candles, volume } = await fetchHistoricalData(sym, tf, candleLimit);
                    const startDate = candles[0]?.time ? candles[0].time * 1000 : Date.now();
                    const endDate = candles[candles.length - 1]?.time ? candles[candles.length - 1].time * 1000 : Date.now();
                    const coverageDays = Math.round((endDate - startDate) / (1000 * 60 * 60 * 24));

                    for (const strategy of strategyDefs) {
                        try {
                            const summary = runBacktest(candles, volume, strategy, strategyParams?.[strategy.id]);
                            const reliability = reliabilityFor(summary.totalTrades, coverageDays);
                            const riskMetrics = calculateRiskMetrics(summary.trades, summary.maxDrawdown);
                            const score = compositeScore(summary, reliability, riskMetrics.sharpe);
                            symbolResults.push({
                                strategyId: strategy.id, strategyName: strategy.name,
                                strategyDesc: strategy.description, timeframe: tf,
                                coverageDays, startDate, endDate, totalCandles: candles.length,
                                summary, score, reliability,
                                sharpeRatio: riskMetrics.sharpe,
                                sortinoRatio: riskMetrics.sortinoRatio,
                                calmarRatio: riskMetrics.calmar,
                            });
                        } catch { /* estratégia sem dados */ }
                    }
                } catch { /* fetch error */ }
            }

            if (symbolResults.length > 0) {
                const best = symbolResults.sort((a, b) => b.score - a.score)[0];
                if (best.score > 0 && best.reliability !== 'INSUFFICIENT') {
                    setBatchResults(prev => [...prev, {
                        symbol: sym,
                        bestScore: best.score,
                        bestStrategyName: best.strategyName,
                        bestTF: best.timeframe,
                        winRate: best.summary.winRate,
                        profitFactor: best.summary.profitFactor,
                        totalReturn: best.summary.totalReturn,
                        reliability: best.reliability,
                    }].sort((a, b) => b.bestScore - a.bestScore));
                }
            }

            setBatchProgress(Math.round(((si + 1) / symbols.length) * 100));
        }

        setBatchLog(batchStopRef.current ? 'Parado.' : 'Varredura concluída!');
        setIsBatchRunning(false);
    }, []);

    return { results, isRunning, progress, log, sortKey, runAll, runCombo, applySort, clear, coverageDaysFor, coverageLabel, batchResults, isBatchRunning, batchProgress, batchLog, runBatch, stopBatch };
};
