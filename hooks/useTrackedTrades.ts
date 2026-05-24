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

const safeNum = (v: unknown, fallback = 0): number => {
    const n = Number(v);
    return isFinite(n) ? n : fallback;
};

const load = (): TrackedTrade[] => {
    try {
        const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
        return raw.map((t: any) => ({
            atrUsed: 0, riskPct: 0, kellyPct: 1,
            ...t,
            // garante que campos numéricos críticos nunca são NaN/null/undefined
            entryPrice:   safeNum(t.entryPrice),
            currentPrice: safeNum(t.currentPrice, safeNum(t.entryPrice)),
            sl:           safeNum(t.sl),
            tp:           safeNum(t.tp),
            pnlPercent:   safeNum(t.pnlPercent),
            pnlUsdt:      safeNum(t.pnlUsdt),
            leverage:     safeNum(t.leverage, 10),
            capital:      safeNum(t.capital, 100),
            buyPressure:  safeNum(t.buyPressure, 50),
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

    // Debounce localStorage: salva no máximo 1x a cada 2 segundos
    const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    useEffect(() => {
        if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
        saveTimerRef.current = setTimeout(() => { save(trades); }, 2000);
    }, [trades]);

    // Acumula preços chegando via WS; aplica em lote a cada 500ms
    type PriceUpdate = { price: number; buyPressure: number };
    const pendingPricesRef = useRef<Map<string, PriceUpdate>>(new Map());
    const tickTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    // WebSocket combinado Binance
    useEffect(() => {
        const openTrades = tradesRef.current.filter(t => t.status === 'OPEN');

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

        const flushPending = () => {
            if (pendingPricesRef.current.size === 0) return;
            const updates = new Map<string, PriceUpdate>(pendingPricesRef.current);
            pendingPricesRef.current.clear();

            const closedTrades: TrackedTrade[] = [];
            setTrades(prev => {
                const next = prev.map(t => {
                    if (t.status !== 'OPEN') return t;
                    const upd = updates.get(t.symbol);
                    if (!upd) return t;

                    const { price, buyPressure } = upd;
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
            closedTrades.forEach(t => onClose?.(t));
        };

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

                    const price = parseFloat(d.c);
                    // miniTicker não tem Q (taker buy vol) — usa apenas q (total quote vol)
                    // buyPressure estimado pela relação high-close/range do candle atual
                    const high = parseFloat(d.h);
                    const low = parseFloat(d.l);
                    const range = high - low;
                    const buyPressure = range > 0 ? ((price - low) / range) * 100 : 50;

                    // Acumula — apenas o último preço por símbolo importa
                    pendingPricesRef.current.set(d.s as string, { price, buyPressure });

                    // Agenda flush em lote; cancela timer anterior se ainda pendente
                    if (!tickTimerRef.current) {
                        tickTimerRef.current = setTimeout(() => {
                            tickTimerRef.current = null;
                            flushPending();
                        }, 500);
                    }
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
        return () => {
            closed = true;
            closeWs(wsRef.current);
            if (tickTimerRef.current) { clearTimeout(tickTimerRef.current); tickTimerRef.current = null; }
        };
    }, [trades.filter(t => t.status === 'OPEN').map(t => t.symbol).sort().join(',')]);

    // REST polling fallback — garante PnL atualizado mesmo se WS falhar
    const openTradesKey = trades.filter(t => t.status === 'OPEN').map(t => t.symbol).sort().join(',');
    useEffect(() => {
        if (!openTradesKey) return;
        const symbols = openTradesKey.split(',');

        const applyPriceUpdate = (priceMap: Map<string, number>) => {
            const closedNow: TrackedTrade[] = [];
            setTrades(prev => {
                const next = prev.map(t => {
                    if (t.status !== 'OPEN') return t;
                    const price = priceMap.get(t.symbol);
                    if (!price) return t;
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
                    const updated = {
                        ...t, currentPrice: price, pnlPercent, pnlUsdt,
                        ...(status !== 'OPEN' ? { status, exitPrice, exitTime: Date.now() } : {})
                    };
                    if (status !== 'OPEN') closedNow.push(updated);
                    return updated;
                });
                const changed = next.some((t, i) => t !== prev[i]);
                return changed ? next : prev;
            });
            closedNow.forEach(t => onClose?.(t));
        };

        const poll = async () => {
            try {
                const url = `https://api.binance.com/api/v3/ticker/price?symbols=${encodeURIComponent(JSON.stringify(symbols))}`;
                const res = await fetch(url);
                if (!res.ok) return;
                const data = await res.json() as { symbol: string; price: string }[];
                const priceMap = new Map<string, number>(data.map(p => [p.symbol, parseFloat(p.price)]));
                applyPriceUpdate(priceMap);
            } catch { }
        };

        poll(); // imediato na montagem
        const id = setInterval(poll, 5000);
        return () => clearInterval(id);
    }, [openTradesKey]);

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

        // Fetch real candles para ATR real + preço atual real do símbolo
        let atrValue = _atrHint;
        let volTier: ReturnType<typeof calculateRealATR>['volTier'] = 'MEDIUM';
        let actualPrice = price; // será sobrescrito pelo preço real da Binance

        try {
            const [candleRes, priceRes] = await Promise.all([
                fetchHistoricalData(symbol, timeframe, 50),
                fetch(`https://api.binance.com/api/v3/ticker/price?symbol=${symbol}`)
            ]);
            const atrResult = calculateRealATR(candleRes.candles);
            if (atrResult.current > 0) {
                atrValue = atrResult.current;
                volTier = atrResult.volTier;
            }
            if (priceRes.ok) {
                const { price: realPrice } = await priceRes.json();
                const parsed = parseFloat(realPrice);
                if (isFinite(parsed) && parsed > 0) actualPrice = parsed;
            }
        } catch {
            // fallback: usa price passado pelo caller
        }

        const { sl, tp } = adaptiveSLTP(type, actualPrice, atrValue, volTier);
        const stopDistPct = Math.abs(actualPrice - sl) / actualPrice;
        const riskPct = stopDistPct * 100; // % do capital alocado em risco (sem alavancagem no cálculo de risco)

        // Kelly baseado no histórico fechado
        const closedTrades = tradesRef.current.filter(t => t.status === 'WIN' || t.status === 'LOSS');
        const kellyPct = computeKelly(closedTrades);

        const trade: TrackedTrade = {
            id: `${symbol}-${Date.now()}`,
            symbol, type, entryPrice: actualPrice, sl, tp, leverage, capital,
            entryTime: Date.now(), timeframe, score,
            status: 'OPEN', currentPrice: actualPrice,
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
