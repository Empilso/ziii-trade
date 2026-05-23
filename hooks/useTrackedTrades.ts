import { useState, useEffect, useRef, useCallback } from 'react';
import { fetchHistoricalData } from '../services/binanceService';
import {
    calculateRealATR, adaptiveSLTP, calculatePortfolioHeat,
    kellyFraction, PortfolioHeat, PositionRisk
} from '../utils/riskEngine';

export interface TrackedTrade {
    id: string;
    symbol: string;
    type: 'BUY' | 'SELL';
    entryPrice: number;
    sl: number;
    tp: number;
    leverage: number;
    capital: number;       // USDT alocado
    entryTime: number;
    timeframe: string;
    score: number;
    status: 'OPEN' | 'WIN' | 'LOSS' | 'MANUAL_CLOSE';
    currentPrice: number;
    pnlPercent: number;    // com alavancagem
    pnlUsdt: number;
    buyPressure: number;   // 0-100
    exitPrice?: number;
    exitTime?: number;
    atrUsed: number;       // ATR real usado para SL/TP
    riskPct: number;       // % do capital em risco neste trade
    kellyPct: number;      // sugestão de Kelly para próximos trades (baseado no histórico)
    signalDetails?: any;   // Informações adicionais do sinal (confluências, etc)
}

export interface TfStats {
    tf: string;
    total: number;
    wins: number;
    winRate: number;
    avgPnl: number;
}

const STORAGE_KEY = 'ziii_tracked_trades';

const load = (): TrackedTrade[] => {
    try {
        const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
        return raw.map((t: TrackedTrade) => ({
            atrUsed: 0, riskPct: 0, kellyPct: 1, buyPressure: 50,
            ...t
        }));
    } catch { return []; }
};
const save = (trades: TrackedTrade[]) => {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(trades)); } catch { }
};

const computeKelly = (closedTrades: TrackedTrade[]): number => {
    const resolved = closedTrades.filter(t => t.status === 'WIN' || t.status === 'LOSS');
    if (resolved.length < 5) return 1; // padrão: 1% de risco até ter histórico
    const wins = resolved.filter(t => t.status === 'WIN');
    const losses = resolved.filter(t => t.status === 'LOSS');
    const winRate = wins.length / resolved.length;
    const avgWin = wins.length > 0 ? wins.reduce((s, t) => s + Math.abs(t.pnlPercent), 0) / wins.length : 0;
    const avgLoss = losses.length > 0 ? losses.reduce((s, t) => s + Math.abs(t.pnlPercent), 0) / losses.length : 1;
    const frac = kellyFraction(winRate, avgWin, avgLoss); // 0-0.05
    return Math.max(frac * 100, 0.5); // converte para %, mínimo 0.5%
};

export const useTrackedTrades = (
    onClose?: (trade: TrackedTrade) => void
) => {
    const [trades, setTrades] = useState<TrackedTrade[]>(load);
    const wsRef = useRef<WebSocket | null>(null);
    const tradesRef = useRef<TrackedTrade[]>(trades);
    tradesRef.current = trades;

    useEffect(() => { save(trades); }, [trades]);

    // WebSocket combinado Binance
    useEffect(() => {
        const openTrades = trades.filter(t => t.status === 'OPEN');
        
        const closeWs = (socket: WebSocket | null) => {
            if (!socket) return;
            if (socket.readyState === WebSocket.OPEN) {
                socket.close();
            } else if (socket.readyState === WebSocket.CONNECTING) {
                socket.onopen = () => socket.close();
            }
        };

        if (openTrades.length === 0) {
            closeWs(wsRef.current);
            wsRef.current = null;
            return;
        }

        const streams = [...new Set(openTrades.map(t => `${t.symbol.toLowerCase()}@miniTicker`))].join('/');
        const url = `wss://stream.binance.com:9443/stream?streams=${streams}`;

        closeWs(wsRef.current);
        let closed = false;
        let retryDelay = 1000;

        const connect = () => {
            if (closed) return;
            const ws = new WebSocket(url);
            wsRef.current = ws;

            ws.onmessage = (e) => {
                retryDelay = 1000;
                try {
                    const msg = JSON.parse(e.data);
                    const d = msg.data;
                    if (!d || !d.s) return;

                    const symbol = d.s as string;
                    const price = parseFloat(d.c);
                    const buyVol = parseFloat(d.Q);
                    const totalVol = parseFloat(d.q);
                    const buyPressure = totalVol > 0 ? (buyVol / totalVol) * 100 : 50;

                    const closedTrades: TrackedTrade[] = [];
                    setTrades(prev => {
                        const next = prev.map(t => {
                            if (t.symbol !== symbol || t.status !== 'OPEN') return t;

                            const priceDiff = t.type === 'BUY'
                                ? (price - t.entryPrice) / t.entryPrice
                                : (t.entryPrice - price) / t.entryPrice;
                            const pnlPercent = priceDiff * 100 * t.leverage;
                            const pnlUsdt = t.capital * (pnlPercent / 100);

                            let status: TrackedTrade['status'] = 'OPEN';
                            let exitPrice: number | undefined;
                            if (t.type === 'BUY') {
                                if (price <= t.sl) { status = 'LOSS'; exitPrice = t.sl; }
                                else if (price >= t.tp) { status = 'WIN'; exitPrice = t.tp; }
                            } else {
                                if (price >= t.sl) { status = 'LOSS'; exitPrice = t.sl; }
                                else if (price <= t.tp) { status = 'WIN'; exitPrice = t.tp; }
                            }

                            const updated: TrackedTrade = {
                                ...t, currentPrice: price, pnlPercent, pnlUsdt, buyPressure,
                                ...(status !== 'OPEN' ? { status, exitPrice, exitTime: Date.now() } : {})
                            };
                            if (status !== 'OPEN') closedTrades.push(updated);
                            return updated;
                        });
                        return next;
                    });
                    // Dispara callbacks fora do setState para evitar side-effects dentro do reducer
                    closedTrades.forEach(t => onClose?.(t));
                } catch { }
            };

            ws.onclose = () => {
                if (!closed) setTimeout(() => {
                    retryDelay = Math.min(retryDelay * 2, 30000);
                    connect();
                }, retryDelay);
            };
            ws.onerror = () => ws.close();
        };

        connect();
        return () => { closed = true; closeWs(wsRef.current); };
    }, [trades.filter(t => t.status === 'OPEN').map(t => t.symbol).sort().join(',')]);

    const addTrade = useCallback(async (
        symbol: string,
        type: 'BUY' | 'SELL',
        price: number,
        timeframe: string,
        score: number,
        _atrHint: number,   // mantém assinatura compatível; substituído por ATR real
        leverage = 10,
        capital = 100,
        signalDetails?: any
    ) => {
        // Evita duplicata antes do fetch async
        if (tradesRef.current.some(t => t.symbol === symbol && t.type === type && t.status === 'OPEN')) return;

        // Fetch real candles para ATR real
        let atrValue = _atrHint;
        let volTier: ReturnType<typeof calculateRealATR>['volTier'] = 'MEDIUM';

        try {
            const { candles } = await fetchHistoricalData(symbol, timeframe, 50);
            const atrResult = calculateRealATR(candles);
            if (atrResult.current > 0) {
                atrValue = atrResult.current;
                volTier = atrResult.volTier;
            }
        } catch {
            // fallback para estimativa passada pelo caller
        }

        const { sl, tp } = adaptiveSLTP(type, price, atrValue, volTier);
        const stopDistPct = Math.abs(price - sl) / price;
        const riskPct = stopDistPct * 100; // % do capital alocado em risco (sem alavancagem no cálculo de risco)

        // Kelly baseado no histórico fechado
        const closedTrades = tradesRef.current.filter(t => t.status === 'WIN' || t.status === 'LOSS');
        const kellyPct = computeKelly(closedTrades);

        const trade: TrackedTrade = {
            id: `${symbol}-${Date.now()}`,
            symbol, type, entryPrice: price, sl, tp, leverage, capital,
            entryTime: Date.now(), timeframe, score,
            status: 'OPEN', currentPrice: price,
            pnlPercent: 0, pnlUsdt: 0, buyPressure: 50,
            atrUsed: atrValue,
            riskPct,
            kellyPct,
            signalDetails
        };

        setTrades(prev => {
            if (prev.some(t => t.symbol === symbol && t.type === type && t.status === 'OPEN')) return prev;
            return [trade, ...prev];
        });
    }, []);

    const closeTrade = useCallback((id: string) => {
        setTrades(prev => prev.map(t =>
            t.id === id && t.status === 'OPEN'
                ? { ...t, status: 'MANUAL_CLOSE', exitPrice: t.currentPrice, exitTime: Date.now() }
                : t
        ));
    }, []);

    const clearHistory = useCallback(() => {
        setTrades(prev => prev.filter(t => t.status === 'OPEN'));
    }, []);

    // Stats por timeframe
    const tfStats: TfStats[] = (() => {
        const closed = trades.filter(t => t.status === 'WIN' || t.status === 'LOSS');
        const map: Record<string, { wins: number; total: number; pnl: number }> = {};
        closed.forEach(t => {
            if (!map[t.timeframe]) map[t.timeframe] = { wins: 0, total: 0, pnl: 0 };
            map[t.timeframe].total++;
            map[t.timeframe].pnl += t.pnlPercent;
            if (t.status === 'WIN') map[t.timeframe].wins++;
        });
        return Object.entries(map).map(([tf, s]) => ({
            tf, total: s.total, wins: s.wins,
            winRate: (s.wins / s.total) * 100,
            avgPnl: s.pnl / s.total
        })).sort((a, b) => b.winRate - a.winRate);
    })();

    // Portfolio Heat
    const openTrades = trades.filter(t => t.status === 'OPEN');
    const closedTrades = trades.filter(t => t.status !== 'OPEN');

    const portfolioHeat: PortfolioHeat | null = (() => {
        if (openTrades.length === 0) return null;
        const totalBalance = openTrades.reduce((s, t) => s + t.capital, 0) || 1;
        const positions: PositionRisk[] = openTrades.map(t => ({
            id: t.id,
            symbol: t.symbol,
            entryPrice: t.entryPrice,
            currentPrice: t.currentPrice,
            stopLoss: t.sl,
            size: t.capital,
            direction: t.type,
        }));
        return calculatePortfolioHeat(positions, totalBalance);
    })();

    const updateSLTP = useCallback((id: string, field: 'sl' | 'tp', newPrice: number) => {
        setTrades(prev => prev.map(t =>
            t.id === id ? { ...t, [field]: Math.max(0, newPrice) } : t
        ));
    }, []);

    return { trades, openTrades, closedTrades, tfStats, addTrade, closeTrade, clearHistory, portfolioHeat, updateSLTP };
};
