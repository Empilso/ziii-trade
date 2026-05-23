// Loop de Lapidação — registra sinais em tempo real e rastreia outcomes
// Cada sinal que dispara é logado. Após N candles, verificamos se SL/TP bateram.
// Resultado acumula numa performance database por (símbolo × TF × estratégia).

import { useState, useEffect, useCallback, useRef } from 'react';
import { idb } from '../services/idbCache';

// ─── TIPOS ────────────────────────────────────────────────────────────────────

export type SignalOutcome = 'WIN' | 'LOSS' | 'TIMEOUT' | 'PENDING';

export interface SignalLog {
    id: string;
    symbol: string;
    timeframe: string;
    strategy: string;         // 'MOMENTUM' | 'PULLBACK' | etc.
    direction: 'BUY' | 'SELL';
    entryPrice: number;
    sl: number;
    tp: number;
    score: number;
    loggedAt: number;         // timestamp ms
    candleTime: number;       // timestamp do candle que gerou o sinal
    outcome: SignalOutcome;
    exitPrice?: number;
    exitTime?: number;
    pnlPct?: number;
    regime?: string;          // regime de mercado quando o sinal foi logado (QI220)
    // Contexto de mercado no momento do sinal
    context: {
        fundingSignal?: string;
        oiSignal?: string;
        regime?: string;
        btcTrend?: 'UP' | 'DOWN' | 'SIDEWAYS';
        fearGreed?: number;
    };
}

export interface RegimeOutcome {
    wins: number;
    losses: number;
    resolved: number;
    wr: number;
}

export interface StrategyPerformance {
    key: string;              // ex: "SOLUSDT_1h_MOMENTUM"
    symbol: string;
    timeframe: string;
    strategy: string;
    totalSignals: number;
    resolved: number;
    wins: number;
    losses: number;
    timeouts: number;
    winRate: number;
    avgGainPct: number;
    avgLossPct: number;
    profitFactor: number;
    expectancy: number;
    lastUpdated: number;
    recentWinRate: number;    // últimos 10 sinais (mais relevante)
    outcomesPorRegime?: Record<string, RegimeOutcome>;  // WR segmentado por regime (QI220)
}

// ─── CONSTANTES ───────────────────────────────────────────────────────────────

const MAX_LOGS = 2000;
const TIMEOUT_CANDLES = 20; // after how many candles without SL/TP we timeout

// ─── HOOK ─────────────────────────────────────────────────────────────────────

export const useSignalDatabase = () => {
    const [logs, setLogs] = useState<SignalLog[]>([]);
    const [performance, setPerformance] = useState<Record<string, StrategyPerformance>>({});
    const priceMapRef = useRef<Record<string, number>>({}); // preço atual por símbolo

    // Carrega logs salvos ao iniciar
    useEffect(() => {
        idb.signals.getAll<SignalLog>().then(all => {
            const sorted = all.sort((a, b) => b.loggedAt - a.loggedAt).slice(0, MAX_LOGS);
            setLogs(sorted);
            rebuildPerformance(sorted);
        });
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const rebuildPerformance = useCallback((allLogs: SignalLog[]) => {
        const perf: Record<string, StrategyPerformance> = {};
        const resolved = allLogs.filter(l => l.outcome !== 'PENDING' && l.outcome !== 'TIMEOUT');

        for (const log of resolved) {
            const key = `${log.symbol}_${log.timeframe}_${log.strategy}`;
            if (!perf[key]) {
                perf[key] = {
                    key, symbol: log.symbol, timeframe: log.timeframe, strategy: log.strategy,
                    totalSignals: 0, resolved: 0, wins: 0, losses: 0, timeouts: 0,
                    winRate: 0, avgGainPct: 0, avgLossPct: 0, profitFactor: 0, expectancy: 0,
                    lastUpdated: 0, recentWinRate: 0,
                };
            }
            perf[key].totalSignals++;
            if (log.outcome === 'WIN') { perf[key].wins++; perf[key].resolved++; }
            else if (log.outcome === 'LOSS') { perf[key].losses++; perf[key].resolved++; }
            else if (log.outcome === 'TIMEOUT') perf[key].timeouts++;
        }

        // Calcula métricas
        for (const key of Object.keys(perf)) {
            const p = perf[key];
            const keyLogs = resolved.filter(l => `${l.symbol}_${l.timeframe}_${l.strategy}` === key);
            const winLogs = keyLogs.filter(l => l.outcome === 'WIN');
            const lossLogs = keyLogs.filter(l => l.outcome === 'LOSS');

            p.winRate = p.resolved > 0 ? (p.wins / p.resolved) * 100 : 0;
            p.avgGainPct = winLogs.length > 0 ? winLogs.reduce((s, l) => s + (l.pnlPct ?? 0), 0) / winLogs.length : 0;
            p.avgLossPct = lossLogs.length > 0 ? Math.abs(lossLogs.reduce((s, l) => s + (l.pnlPct ?? 0), 0) / lossLogs.length) : 0;
            const grossProfit = winLogs.reduce((s, l) => s + (l.pnlPct ?? 0), 0);
            const grossLoss = Math.abs(lossLogs.reduce((s, l) => s + (l.pnlPct ?? 0), 0));
            p.profitFactor = grossLoss > 0 ? grossProfit / grossLoss : grossProfit > 0 ? 99 : 0;
            p.expectancy = (p.winRate / 100) * p.avgGainPct - ((1 - p.winRate / 100) * p.avgLossPct);
            p.lastUpdated = Date.now();

            // Win rate recente (últimos 10)
            const recent = keyLogs.slice(-10);
            const recentWins = recent.filter(l => l.outcome === 'WIN').length;
            p.recentWinRate = recent.length > 0 ? (recentWins / recent.length) * 100 : p.winRate;

            // Outcomes segmentados por regime (QI220) — só WIN/LOSS (sem TIMEOUT)
            const outcomesPorRegime: Record<string, RegimeOutcome> = {};
            for (const log of keyLogs) {
                if (!log.regime || (log.outcome !== 'WIN' && log.outcome !== 'LOSS')) continue;
                const r = outcomesPorRegime[log.regime] ?? { wins: 0, losses: 0, resolved: 0, wr: 0 };
                if (log.outcome === 'WIN') r.wins++;
                else r.losses++;
                r.resolved++;
                r.wr = (r.wins / r.resolved) * 100;
                outcomesPorRegime[log.regime] = r;
            }
            p.outcomesPorRegime = outcomesPorRegime;
        }

        setPerformance(perf);
    }, []);

    // Registra um novo sinal do scanner
    const logSignal = useCallback(async (
        symbol: string,
        timeframe: string,
        strategy: string,
        direction: 'BUY' | 'SELL',
        entryPrice: number,
        sl: number,
        tp: number,
        score: number,
        context: SignalLog['context'] = {},
        regime?: string
    ): Promise<string> => {
        const id = `${symbol}_${timeframe}_${strategy}_${Date.now()}`;
        const log: SignalLog = {
            id, symbol, timeframe, strategy, direction,
            entryPrice, sl, tp, score,
            loggedAt: Date.now(),
            candleTime: Math.floor(Date.now() / 1000),
            outcome: 'PENDING',
            context,
            regime,
        };

        await idb.signals.set(id, log);
        setLogs(prev => [log, ...prev].slice(0, MAX_LOGS));
        return id;
    }, []);

    // Atualiza preço atual (chamado pelo WebSocket ou polling)
    const updatePrice = useCallback((symbol: string, price: number) => {
        priceMapRef.current[symbol] = price;
        checkPendingOutcomes(symbol, price);
    }, []); // eslint-disable-line

    const checkPendingOutcomes = useCallback(async (symbol: string, currentPrice: number) => {
        setLogs(prev => {
            let changed = false;
            const updated = prev.map(log => {
                if (log.symbol !== symbol || log.outcome !== 'PENDING') return log;

                const elapsedMs = Date.now() - log.loggedAt;
                const tfMinutes: Record<string, number> = { '5m': 5, '15m': 15, '1h': 60, '4h': 240, '1d': 1440 };
                const candleDurationMs = (tfMinutes[log.timeframe] ?? 60) * 60 * 1000;
                const candlesElapsed = elapsedMs / candleDurationMs;

                let outcome: SignalOutcome = 'PENDING';
                let exitPrice: number | undefined;
                let pnlPct: number | undefined;

                if (log.direction === 'BUY') {
                    if (currentPrice <= log.sl) {
                        outcome = 'LOSS';
                        exitPrice = log.sl;
                        pnlPct = ((log.sl - log.entryPrice) / log.entryPrice) * 100;
                    } else if (currentPrice >= log.tp) {
                        outcome = 'WIN';
                        exitPrice = log.tp;
                        pnlPct = ((log.tp - log.entryPrice) / log.entryPrice) * 100;
                    }
                } else {
                    if (currentPrice >= log.sl) {
                        outcome = 'LOSS';
                        exitPrice = log.sl;
                        pnlPct = ((log.entryPrice - log.sl) / log.entryPrice) * 100;
                    } else if (currentPrice <= log.tp) {
                        outcome = 'WIN';
                        exitPrice = log.tp;
                        pnlPct = ((log.entryPrice - log.tp) / log.entryPrice) * 100;
                    }
                }

                if (outcome === 'PENDING' && candlesElapsed >= TIMEOUT_CANDLES) {
                    outcome = 'TIMEOUT';
                    exitPrice = currentPrice;
                    pnlPct = log.direction === 'BUY'
                        ? ((currentPrice - log.entryPrice) / log.entryPrice) * 100
                        : ((log.entryPrice - currentPrice) / log.entryPrice) * 100;
                }

                if (outcome !== 'PENDING') {
                    changed = true;
                    const resolved: SignalLog = {
                        ...log, outcome, exitPrice, pnlPct, exitTime: Date.now()
                    };
                    idb.signals.set(log.id, resolved);
                    return resolved;
                }
                return log;
            });

            if (changed) {
                rebuildPerformance(updated);
                return updated;
            }
            return prev;
        });
    }, [rebuildPerformance]);

    // Retorna qualidade do sinal. Se regimeAtual for fornecido, usa WR específico do regime (QI220).
    const getSignalQuality = useCallback((
        symbol: string,
        timeframe: string,
        strategy: string,
        regimeAtual?: string
    ): {
        winRate: number | null;
        qualityBadge: 'PROVEN' | 'LEARNING' | 'WEAK' | 'UNTESTED';
        totalSignals: number;
        recentWinRate: number | null;
        regimeSpecific: boolean;
    } => {
        const key = `${symbol}_${timeframe}_${strategy}`;
        const perf = performance[key];
        if (!perf || perf.resolved < 5) {
            return { winRate: null, qualityBadge: 'UNTESTED', totalSignals: perf?.totalSignals ?? 0, recentWinRate: null, regimeSpecific: false };
        }

        // Tenta usar WR específico do regime atual (mínimo 5 sinais nesse regime)
        if (regimeAtual && perf.outcomesPorRegime?.[regimeAtual]) {
            const rp = perf.outcomesPorRegime[regimeAtual];
            if (rp.resolved >= 5) {
                const badge: 'PROVEN' | 'LEARNING' | 'WEAK' = rp.resolved < 20 ? 'LEARNING' : rp.wr >= 55 ? 'PROVEN' : 'WEAK';
                return { winRate: rp.wr, qualityBadge: badge, totalSignals: perf.totalSignals, recentWinRate: perf.recentWinRate, regimeSpecific: true };
            }
        }

        if (perf.resolved < 20) {
            return { winRate: perf.winRate, qualityBadge: 'LEARNING', totalSignals: perf.totalSignals, recentWinRate: perf.recentWinRate, regimeSpecific: false };
        }
        const badge: 'PROVEN' | 'LEARNING' | 'WEAK' = perf.winRate >= 55 ? 'PROVEN' : 'WEAK';
        return { winRate: perf.winRate, qualityBadge: badge, totalSignals: perf.totalSignals, recentWinRate: perf.recentWinRate, regimeSpecific: false };
    }, [performance]);

    const stats = {
        totalLogged: logs.length,
        pending: logs.filter(l => l.outcome === 'PENDING').length,
        resolved: logs.filter(l => l.outcome !== 'PENDING').length,
        wins: logs.filter(l => l.outcome === 'WIN').length,
        losses: logs.filter(l => l.outcome === 'LOSS').length,
        topPerformers: (Object.values(performance) as StrategyPerformance[])
            .filter(p => p.resolved >= 10)
            .sort((a, b) => b.winRate - a.winRate)
            .slice(0, 5),
    };

    return { logs, performance, stats, logSignal, updatePrice, getSignalQuality };
};
