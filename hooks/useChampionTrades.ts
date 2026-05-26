import { useState, useCallback } from 'react';
import {
    calculateDidiIndex, calculateBollingerBands, calculateTRIX,
    calculateADX, calculateRVOL, calculateRSI
} from '../utils/indicators';
import { CandleData, VolumeData } from '../types';

// ─── INTERFACES ──────────────────────────────────────────────────────────────

export interface ChampionIndicatorSnapshot {
    adx: number;
    adxTrend: 'rising' | 'falling' | 'flat';
    pdi: number;
    ndi: number;
    didiAligned: boolean;
    didiCrossedBarsAgo: number;
    bbIsOpening: boolean;
    bbWidthPct: number;
    trixAboveSignal: boolean;
    rsiAtEntry: number;
    rvolAtEntry: number;
    regime: 'TREND' | 'LATERAL';
    dominantPattern: string;
}

export interface ChampionTrade {
    id: string;
    traderName: string;
    traderColor: string;
    symbol: string;
    type: 'LONG' | 'SHORT';
    leverage: number;
    entryPrice: number;
    exitPrice: number;
    entryTime: string;
    exitTime: string;
    pnlPercent: number;
    pnlUsdt: number;
    filledQty: number;
    indicators?: ChampionIndicatorSnapshot;
}

export interface TraderStats {
    totalTrades: number;
    wins: number;
    losses: number;
    winRate: number;
    avgPnl: number;
    bestTrade: ChampionTrade | null;
    worstTrade: ChampionTrade | null;
    totalPnl: number;
    avgLeverage: number;
    favoriteSymbols: string[];
    dominantPattern: string;
    avgHoldTimeMin: number;
}

export interface TraderProfile {
    name: string;
    color: string;
    trades: ChampionTrade[];
    stats: TraderStats;
}

// ─── CONSTANTS ───────────────────────────────────────────────────────────────

const STORAGE_KEY = 'ziii_champion_traders';

const PALETTE = [
    '#C6FF00', '#00E5FF', '#E040FB', '#FF9800', '#FF4081',
    '#69F0AE', '#40C4FF', '#FFFF00', '#FF6E40', '#CE93D8',
];

// ─── HELPERS ─────────────────────────────────────────────────────────────────

const safeN = (v: unknown, fallback = 0): number => {
    const n = Number(v);
    return isFinite(n) ? n : fallback;
};

const computeStats = (trades: ChampionTrade[]): TraderStats => {
    if (trades.length === 0) {
        return {
            totalTrades: 0, wins: 0, losses: 0, winRate: 0, avgPnl: 0,
            bestTrade: null, worstTrade: null, totalPnl: 0, avgLeverage: 0,
            favoriteSymbols: [], dominantPattern: '—', avgHoldTimeMin: 0,
        };
    }
    const wins = trades.filter(t => t.pnlPercent > 0).length;
    const losses = trades.filter(t => t.pnlPercent <= 0).length;
    const totalPnl = trades.reduce((s, t) => s + t.pnlUsdt, 0);
    const avgPnl = trades.reduce((s, t) => s + t.pnlPercent, 0) / trades.length;
    const avgLeverage = trades.reduce((s, t) => s + t.leverage, 0) / trades.length;
    const bestTrade = trades.reduce((b, t) => (!b || t.pnlPercent > b.pnlPercent ? t : b), null as ChampionTrade | null);
    const worstTrade = trades.reduce((w, t) => (!w || t.pnlPercent < w.pnlPercent ? t : w), null as ChampionTrade | null);

    // Favorite symbols (top 3 by frequency)
    const symCount: Record<string, number> = {};
    trades.forEach(t => { symCount[t.symbol] = (symCount[t.symbol] ?? 0) + 1; });
    const favoriteSymbols = Object.entries(symCount)
        .sort((a, b) => b[1] - a[1]).slice(0, 3).map(([s]) => s.replace('USDT', ''));

    // Avg hold time
    const avgHoldTimeMin = trades.reduce((s, t) => {
        const entry = new Date(t.entryTime).getTime();
        const exit = new Date(t.exitTime).getTime();
        const diffMin = isNaN(entry) || isNaN(exit) ? 0 : (exit - entry) / 60000;
        return s + Math.abs(diffMin);
    }, 0) / trades.length;

    // Dominant pattern from indicators
    const patternCount: Record<string, number> = {};
    trades.forEach(t => {
        if (t.indicators?.dominantPattern) {
            const p = t.indicators.dominantPattern;
            patternCount[p] = (patternCount[p] ?? 0) + 1;
        }
    });
    const dominantPattern = Object.entries(patternCount).sort((a, b) => b[1] - a[1])[0]?.[0] ?? '—';

    return {
        totalTrades: trades.length, wins, losses,
        winRate: (wins / trades.length) * 100,
        avgPnl, bestTrade, worstTrade, totalPnl, avgLeverage,
        favoriteSymbols, dominantPattern, avgHoldTimeMin,
    };
};

// ─── BINANCE WEB UI PARSER (one field per line, ~17 lines per order) ─────────

// Detects "date on one line, time on next line" pattern — used by Binance web copy-paste
const isBinanceWebUIFormat = (lines: string[]): boolean => {
    const dateRe = /^\d{4}-\d{2}-\d{2}$/;
    const timeRe = /^\d{2}:\d{2}:\d{2}$/;
    for (let i = 0; i < lines.length - 1; i++) {
        if (dateRe.test(lines[i]) && timeRe.test(lines[i + 1])) return true;
    }
    return false;
};

interface WebUIOrder {
    time: string;
    symbol: string;
    type: 'LONG' | 'SHORT';
    isClose: boolean;
    leverage: number;
    qty: number;
    avgPrice: number;
    pnlUsdt: number;
    pnlPercent: number;
    fee: number;
}

const parseBinanceWebUI = (
    traderName: string,
    traderColor: string,
    lines: string[],
    defaultLeverage: number
): ChampionTrade[] => {
    // Skip any header lines ("Time", "Futures", "Type", etc.)
    const headerWords = new Set(['time', 'futures', 'type', 'filled', 'avg. price', 'realized pnl', 'trigger price', 'fee', 'order no.', 'status', 'order no']);
    let startIdx = 0;
    while (startIdx < lines.length && headerWords.has(lines[startIdx].toLowerCase())) {
        startIdx++;
    }

    // Group into records — each starts with a date YYYY-MM-DD
    const dateRe = /^\d{4}-\d{2}-\d{2}$/;
    const records: string[][] = [];
    let cur: string[] = [];
    for (let i = startIdx; i < lines.length; i++) {
        const l = lines[i];
        if (dateRe.test(l) && cur.length > 0) { records.push(cur); cur = []; }
        cur.push(l);
    }
    if (cur.length > 0) records.push(cur);

    const orders: WebUIOrder[] = [];

    records.forEach(rec => {
        // Fixed structure (after blank-line filtering):
        // [0] YYYY-MM-DD  [1] HH:MM:SS  [2] SYMBOL  [3] "Open/Close Long/Short"
        // [4] margin-mode [5] leverage("20X") [6] order-type("Market")
        // [7] qty ("1.47  ETH")  [8] avg-price ("2,129.37")
        // If Close: [9] pnl_value [10] "USDT" [11] pnl_pct [12] trigger [13] fee_value [14] "USDT"
        // If Open:  [9] "--" (no pnl) [10] "--" (trigger) [11] fee_value [12] "USDT"
        if (rec.length < 12) return;

        const dateStr = rec[0];
        const timeStr = rec[1];
        const symbol = rec[2]?.toUpperCase().replace(/[\s/-]/g, '');
        const dirRaw = rec[3]?.toLowerCase() ?? '';

        if (!symbol || !dateStr || !timeStr) return;
        if (!dirRaw.includes('short') && !dirRaw.includes('long')) return;

        const type: 'LONG' | 'SHORT' = dirRaw.includes('short') ? 'SHORT' : 'LONG';
        const isClose = dirRaw.startsWith('close');

        // Leverage at index 5 ("20X")
        const levMatch = rec[5]?.match(/^(\d+)[Xx]$/);
        const leverage = levMatch ? parseInt(levMatch[1]) : defaultLeverage;

        // Qty at index 7: "0.64  ETH" or "1.47  BTC"
        const qtyMatch = rec[7]?.match(/^([\d,]+\.?\d*)\s+[A-Z]{2,6}$/);
        if (!qtyMatch) return;
        const qty = safeN(qtyMatch[1].replace(/,/g, ''));

        // Avg price at index 8: "2,142.26"
        const avgPrice = safeN(rec[8]?.replace(/,/g, ''));
        if (!avgPrice) return;

        let pnlUsdt = 0;
        let pnlPercent = 0;
        let feeValue = 0;

        if (isClose) {
            // [9]=pnl_value, [10]="USDT", [11]=pnl_pct, [12]=trigger, [13]=fee_value
            pnlUsdt = safeN(rec[9]?.replace(/,/g, ''));
            const pctRaw = rec[11]?.replace('%', '').replace(/,/g, '');
            pnlPercent = safeN(pctRaw);
            feeValue = safeN(rec[13]?.replace(/,/g, ''));
        } else {
            // [9]="--" (no pnl), [10]="--" (trigger), [11]=fee_value
            feeValue = safeN(rec[11]?.replace(/,/g, ''));
        }

        orders.push({
            time: parseDateTime(`${dateStr}T${timeStr}`),
            symbol, type, isClose, leverage, qty, avgPrice,
            pnlUsdt: pnlUsdt + feeValue, // net fees
            pnlPercent, fee: feeValue,
        });
    });

    // Pair opens → closes (FIFO by symbol::type)
    orders.sort((a, b) => new Date(a.time).getTime() - new Date(b.time).getTime());

    const openPool: Map<string, WebUIOrder[]> = new Map();
    const trades: ChampionTrade[] = [];

    orders.forEach((order, idx) => {
        const key = `${order.symbol}::${order.type}`;
        if (!order.isClose) {
            if (!openPool.has(key)) openPool.set(key, []);
            openPool.get(key)!.push(order);
            return;
        }
        // Close order — match with open (FIFO)
        const opens = openPool.get(key) ?? [];
        const open = opens.shift();
        const entryPrice = open?.avgPrice ?? order.avgPrice;
        const entryTime  = open?.time     ?? order.time;
        const leverage   = open?.leverage ?? order.leverage;
        const pnlUsdt    = order.pnlUsdt;
        const pnlPercent = order.pnlPercent || parsePnlPercent(pnlUsdt, entryPrice, order.qty, leverage);

        trades.push({
            id: `${traderName}-${order.symbol}-${idx}-${Date.now()}`,
            traderName, traderColor,
            symbol: order.symbol, type: order.type, leverage,
            entryPrice, exitPrice: order.avgPrice,
            entryTime, exitTime: order.time,
            pnlPercent, pnlUsdt,
            filledQty: order.qty,
        });
    });

    return trades;
};

// ─── BINANCE EXPORT PARSER ───────────────────────────────────────────────────

const parseDateTime = (raw: string): string => {
    if (!raw) return new Date().toISOString();
    // Handles: "2024-01-15 10:30:00", "2024-01-15T10:30:00", timestamps, etc.
    const cleaned = raw.trim().replace(/^["']|["']$/g, '');
    const parsed = new Date(cleaned.replace(' ', 'T'));
    return isNaN(parsed.getTime()) ? new Date().toISOString() : parsed.toISOString();
};

const parsePnlPercent = (pnlUsdt: number, entryPrice: number, qty: number, leverage: number): number => {
    if (!entryPrice || !qty) return 0;
    const notional = entryPrice * qty;
    if (!notional) return 0;
    return (pnlUsdt / notional) * leverage * 100;
};

interface Fill {
    time: string;
    symbol: string;
    side: 'BUY' | 'SELL';
    positionSide: 'LONG' | 'SHORT' | 'BOTH';
    price: number;
    qty: number;
    realizedPnl: number;
    commission: number;
}

export const parseBinanceTrades = (
    traderName: string,
    traderColor: string,
    rawText: string,
    defaultLeverage = 10
): ChampionTrade[] => {
    const lines = rawText.trim().split('\n').filter(l => l.trim());
    if (lines.length < 2) return [];

    // Detect Binance Web UI copy-paste format (one field per line, date + time on separate lines)
    if (isBinanceWebUIFormat(lines)) {
        return parseBinanceWebUI(traderName, traderColor, lines, defaultLeverage);
    }

    // Detect delimiter: tab > comma > semicolon
    const sample = lines[0];
    const delimiter = sample.includes('\t') ? '\t' : sample.includes(';') ? ';' : ',';

    const clean = (s: string) => s.trim().replace(/^["']|["']$/g, '');
    const headers = lines[0].split(delimiter).map(h => clean(h).toLowerCase());
    const rows = lines.slice(1).map(l => l.split(delimiter).map(clean));

    // Column index detection (flexible)
    const col = (variants: string[]) => {
        for (const v of variants) {
            const i = headers.findIndex(h => h.includes(v));
            if (i >= 0) return i;
        }
        return -1;
    };

    const iTime        = col(['time', 'date']);
    const iSymbol      = col(['symbol', 'pair', 'contract']);
    const iSide        = col(['side']);
    const iPosSide     = col(['position side', 'positionside']);
    const iPrice       = col(['avg price', 'avgtrading price', 'price']);
    const iQty         = col(['filled qty', 'filled', 'qty', 'quantity', 'amount']);
    const iRealizedPnl = col(['realized profit', 'realized pnl', 'pnl', 'profit']);
    const iCommission  = col(['commission', 'fee']);
    const iLeverage    = col(['leverage']);
    const iEntryPrice  = col(['entry price']);
    const iExitPrice   = col(['exit price', 'close price']);
    const iPnlPct      = col(['pnl%', 'pnl %', 'return%', 'profit%']);
    const iEntryTime   = col(['entry time', 'open time']);
    const iExitTime    = col(['exit time', 'close time']);

    // Detect format type
    const isClosedPositionFormat = iEntryPrice >= 0 && iExitPrice >= 0;
    const isFillFormat = iRealizedPnl >= 0 && iSide >= 0;

    const trades: ChampionTrade[] = [];

    if (isClosedPositionFormat) {
        // Format: Closed Positions history (each row = 1 completed trade)
        rows.forEach((row, ri) => {
            if (!row[iSymbol]) return;
            const symbol = row[iSymbol].toUpperCase().replace(/[\s/-]/g, '');
            const side = (iPosSide >= 0 ? row[iPosSide] : row[iSide] ?? 'LONG').toUpperCase();
            const type: 'LONG' | 'SHORT' = side.includes('SHORT') ? 'SHORT' : 'LONG';
            const entryPrice = safeN(iEntryPrice >= 0 ? row[iEntryPrice] : 0);
            const exitPrice = safeN(iExitPrice >= 0 ? row[iExitPrice] : 0);
            const qty = safeN(iQty >= 0 ? row[iQty] : 0);
            const leverage = safeN(iLeverage >= 0 ? row[iLeverage]?.replace('x', '') : defaultLeverage, defaultLeverage);
            let pnlUsdt = safeN(iRealizedPnl >= 0 ? row[iRealizedPnl] : 0);
            const commission = safeN(iCommission >= 0 ? row[iCommission] : 0);
            pnlUsdt -= commission;
            let pnlPercent = safeN(iPnlPct >= 0 ? row[iPnlPct]?.replace('%', '') : 0);
            if (!pnlPercent && entryPrice && qty && leverage) {
                pnlPercent = parsePnlPercent(pnlUsdt, entryPrice, qty, leverage);
            }
            const entryTime = parseDateTime(iEntryTime >= 0 ? row[iEntryTime] : (iTime >= 0 ? row[iTime] : ''));
            const exitTime = parseDateTime(iExitTime >= 0 ? row[iExitTime] : entryTime);

            if (!symbol || (!entryPrice && !exitPrice)) return;
            trades.push({
                id: `${traderName}-${symbol}-${ri}-${Date.now()}`,
                traderName, traderColor, symbol, type, leverage,
                entryPrice, exitPrice, entryTime, exitTime,
                pnlPercent, pnlUsdt, filledQty: qty,
            });
        });
    } else if (isFillFormat) {
        // Format: Binance Trade History fills — pair open + close fills
        const fills: Fill[] = rows.flatMap(row => {
            if (!row[iSymbol]) return [];
            const symbol = row[iSymbol].toUpperCase().replace(/[\s/-]/g, '');
            const side = (row[iSide] ?? '').toUpperCase() as 'BUY' | 'SELL';
            const rawPosSide = (iPosSide >= 0 ? row[iPosSide] : '').toUpperCase();
            const positionSide: Fill['positionSide'] =
                rawPosSide === 'SHORT' ? 'SHORT' : rawPosSide === 'LONG' ? 'LONG' : 'BOTH';
            const price = safeN(row[iPrice]);
            const qty = safeN(row[iQty]);
            const realizedPnl = safeN(iRealizedPnl >= 0 ? row[iRealizedPnl] : 0);
            const commission = safeN(iCommission >= 0 ? row[iCommission] : 0);
            const time = parseDateTime(iTime >= 0 ? row[iTime] : '');
            if (!symbol || !price || !qty) return [];
            return [{ time, symbol, side, positionSide, price, qty, realizedPnl: realizedPnl - commission, commission }];
        });

        // Group fills by symbol + effectiveDirection
        // LONG opened by BUY, closed by SELL
        // SHORT opened by SELL, closed by BUY
        const openFills: Map<string, Fill[]> = new Map();
        const getKey = (f: Fill) => {
            const dir = f.positionSide === 'BOTH'
                ? (f.side === 'BUY' ? 'LONG' : 'SHORT')
                : f.positionSide;
            return `${f.symbol}::${dir}`;
        };

        fills.sort((a, b) => new Date(a.time).getTime() - new Date(b.time).getTime());

        fills.forEach(fill => {
            const key = getKey(fill);
            const posSide: 'LONG' | 'SHORT' = key.endsWith('SHORT') ? 'SHORT' : 'LONG';

            const isOpening =
                (posSide === 'LONG' && fill.side === 'BUY') ||
                (posSide === 'SHORT' && fill.side === 'SELL');

            if (isOpening) {
                if (!openFills.has(key)) openFills.set(key, []);
                openFills.get(key)!.push(fill);
            } else {
                // Closing fill — match with opens (FIFO)
                const opens = openFills.get(key) ?? [];
                if (opens.length === 0 && fill.realizedPnl !== 0) {
                    // No open fill found but we have PnL → treat as standalone
                    const lev = safeN(iLeverage >= 0 ? defaultLeverage : defaultLeverage, defaultLeverage);
                    const pnlPercent = parsePnlPercent(fill.realizedPnl, fill.price, fill.qty, lev);
                    trades.push({
                        id: `${traderName}-${fill.symbol}-${trades.length}-${Date.now()}`,
                        traderName, traderColor, symbol: fill.symbol,
                        type: posSide, leverage: lev,
                        entryPrice: fill.price, exitPrice: fill.price,
                        entryTime: fill.time, exitTime: fill.time,
                        pnlPercent, pnlUsdt: fill.realizedPnl, filledQty: fill.qty,
                    });
                    return;
                }
                const openFill = opens.shift();
                if (!openFill) return;
                const leverage = safeN(defaultLeverage, defaultLeverage);
                const pnlUsdt = fill.realizedPnl;
                const pnlPercent = parsePnlPercent(pnlUsdt, openFill.price, fill.qty, leverage);
                trades.push({
                    id: `${traderName}-${fill.symbol}-${trades.length}-${Date.now()}`,
                    traderName, traderColor, symbol: fill.symbol,
                    type: posSide, leverage,
                    entryPrice: openFill.price, exitPrice: fill.price,
                    entryTime: openFill.time, exitTime: fill.time,
                    pnlPercent, pnlUsdt, filledQty: fill.qty,
                });
            }
        });
    }

    // Fallback: if still no trades, try generic positional parsing
    if (trades.length === 0 && rows.length > 0) {
        rows.forEach((row, ri) => {
            // Try to interpret positionally: sym, side, lev, entry, exit, pnl%, pnlUsdt, qty, entryTime, exitTime
            if (row.length < 3) return;
            const sym = (row[0] ?? '').toUpperCase().replace(/[\s/-]/g, '');
            if (!sym) return;
            const side = (row[1] ?? '').toUpperCase();
            const type: 'LONG' | 'SHORT' = side.includes('SHORT') ? 'SHORT' : 'LONG';
            const leverage = safeN((row[2] ?? '').replace('x', ''), defaultLeverage);
            const entryPrice = safeN(row[3]);
            const exitPrice = safeN(row[4]);
            const pnlPercent = safeN((row[5] ?? '').replace('%', ''));
            const pnlUsdt = safeN(row[6]);
            const qty = safeN(row[7]);
            const entryTime = parseDateTime(row[8] ?? '');
            const exitTime = parseDateTime(row[9] ?? entryTime);
            if (!entryPrice || !exitPrice) return;
            trades.push({
                id: `${traderName}-${sym}-${ri}-${Date.now()}`,
                traderName, traderColor, symbol: sym, type, leverage,
                entryPrice, exitPrice, entryTime, exitTime,
                pnlPercent, pnlUsdt, filledQty: qty,
            });
        });
    }

    return trades;
};

// ─── INDICATOR ANALYSIS ───────────────────────────────────────────────────────

const detectInterval = (holdTimeMs: number): string => {
    if (holdTimeMs < 5 * 60 * 1000)   return '1m';
    if (holdTimeMs < 30 * 60 * 1000)  return '5m';
    if (holdTimeMs < 2 * 3600 * 1000) return '15m';
    if (holdTimeMs < 12 * 3600 * 1000) return '1h';
    return '4h';
};

const fetchCandlesAt = async (symbol: string, interval: string, endTimeMs: number, limit = 200): Promise<{ candles: CandleData[]; volume: VolumeData[] }> => {
    const url = `https://api.binance.com/api/v3/klines?symbol=${symbol}&interval=${interval}&endTime=${endTimeMs}&limit=${limit}`;
    const res = await fetch(url);
    if (!res.ok) throw new Error(`klines ${res.status}`);
    const raw = await res.json() as any[][];
    const candles: CandleData[] = raw.map(k => ({
        time: Math.floor(k[0] / 1000),
        open: parseFloat(k[1]),
        high: parseFloat(k[2]),
        low: parseFloat(k[3]),
        close: parseFloat(k[4]),
        volume: parseFloat(k[5]),
    }));
    const volume: VolumeData[] = raw.map(k => ({
        time: Math.floor(k[0] / 1000),
        value: parseFloat(k[5]),
        color: parseFloat(k[4]) >= parseFloat(k[1]) ? '#089981' : '#F23645',
    }));
    return { candles, volume };
};

export const analyzeIndicators = async (trade: ChampionTrade): Promise<ChampionIndicatorSnapshot> => {
    const entryMs = new Date(trade.entryTime).getTime();
    const exitMs = new Date(trade.exitTime).getTime();
    const holdMs = Math.abs(exitMs - entryMs);
    const interval = detectInterval(holdMs || 3600000);

    const { candles, volume } = await fetchCandlesAt(trade.symbol, interval, entryMs + 60000, 200);
    if (candles.length < 30) throw new Error('insufficient candles');

    // ADX
    const adxData = calculateADX(candles, 14);
    const lastAdx = adxData.rawAdx.filter(v => !isNaN(v)).slice(-1)[0] ?? 0;
    const prevAdx = adxData.rawAdx.filter(v => !isNaN(v)).slice(-2)[0] ?? lastAdx;
    const adxTrend: 'rising' | 'falling' | 'flat' =
        lastAdx > prevAdx + 0.5 ? 'rising' : lastAdx < prevAdx - 0.5 ? 'falling' : 'flat';
    const lastPdi = adxData.rawPdi.filter(v => !isNaN(v)).slice(-1)[0] ?? 0;
    const lastNdi = adxData.rawNdi.filter(v => !isNaN(v)).slice(-1)[0] ?? 0;

    // Didi Index
    const didi = calculateDidiIndex(candles);
    const didiShort = didi.rawShort.filter(v => !isNaN(v));
    const didiLong  = didi.rawLong.filter(v => !isNaN(v));
    const didiAligned = didiShort.length > 0 && didiLong.length > 0 &&
        Math.sign(didiShort.slice(-1)[0]) === Math.sign(didiLong.slice(-1)[0]);
    // Count bars since last cross
    let didiCrossedBarsAgo = 0;
    for (let i = didiShort.length - 1; i > 0; i--) {
        if (Math.sign(didiShort[i]) !== Math.sign(didiShort[i - 1])) { didiCrossedBarsAgo = didiShort.length - 1 - i; break; }
    }

    // Bollinger Bands
    const bb = calculateBollingerBands(candles, 20, 2);
    const bbUpper = bb.upper.filter(v => !isNaN(v.value));
    const bbLower = bb.lower.filter(v => !isNaN(v.value));
    const bbMid = bb.middle.filter(v => !isNaN(v.value));
    let bbWidthPct = 0;
    let bbIsOpening = false;
    if (bbUpper.length >= 2 && bbLower.length >= 2 && bbMid.length >= 2) {
        const wCur = bbUpper.slice(-1)[0].value - bbLower.slice(-1)[0].value;
        const wPrev = bbUpper.slice(-2)[0].value - bbLower.slice(-2)[0].value;
        const mid = bbMid.slice(-1)[0].value;
        bbWidthPct = mid > 0 ? (wCur / mid) * 100 : 0;
        bbIsOpening = wCur > wPrev;
    }

    // TRIX
    const trix = calculateTRIX(candles, 9, 4);
    const trixV = trix.trix.filter(v => !isNaN(v.value));
    const trixS = trix.signal.filter(v => !isNaN(v.value));
    const trixAboveSignal = trixV.length > 0 && trixS.length > 0 &&
        trixV.slice(-1)[0].value > trixS.slice(-1)[0].value;

    // RSI
    const rsiData = calculateRSI(candles, 14);
    const rsiAtEntry = rsiData.filter(v => !isNaN(v.value)).slice(-1)[0]?.value ?? 50;

    // RVOL
    const rvolArr = calculateRVOL(volume, 20);
    const rvolAtEntry = rvolArr.filter(v => !isNaN(v)).slice(-1)[0] ?? 1;

    // Regime
    const regime: 'TREND' | 'LATERAL' = lastAdx > 25 && adxTrend !== 'falling' ? 'TREND' : 'LATERAL';

    // Dominant pattern
    const patterns: string[] = [];
    if (lastAdx > 25 && adxTrend === 'rising') patterns.push('ADX↑');
    if (bbIsOpening) patterns.push('BB_OPEN');
    if (didiAligned && didiCrossedBarsAgo <= 3) patterns.push('DIDI✓');
    if (trixAboveSignal) patterns.push('TRIX↑');
    if (rvolAtEntry > 1.5) patterns.push(`RVOL${rvolAtEntry.toFixed(1)}x`);
    const dominantPattern = patterns.join(' + ') || '—';

    return {
        adx: lastAdx, adxTrend, pdi: lastPdi, ndi: lastNdi,
        didiAligned, didiCrossedBarsAgo,
        bbIsOpening, bbWidthPct,
        trixAboveSignal, rsiAtEntry, rvolAtEntry,
        regime, dominantPattern,
    };
};

// ─── PERSISTENCE ─────────────────────────────────────────────────────────────

interface StoredData {
    traders: Array<{ name: string; color: string; trades: ChampionTrade[] }>;
}

const loadStored = (): StoredData => {
    try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (!raw) return { traders: [] };
        return JSON.parse(raw) as StoredData;
    } catch { return { traders: [] }; }
};

const saveStored = (data: StoredData) => {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(data)); } catch { }
};

const buildProfiles = (raw: StoredData['traders']): TraderProfile[] =>
    raw.map(t => ({ name: t.name, color: t.color, trades: t.trades, stats: computeStats(t.trades) }));

// ─── HOOK ─────────────────────────────────────────────────────────────────────

export const useChampionTrades = () => {
    const [rawTraders, setRawTraders] = useState<StoredData['traders']>(() => loadStored().traders);
    const [analyzing, setAnalyzing] = useState(false);
    const [analyzeProgress, setAnalyzeProgress] = useState<{ done: number; total: number } | null>(null);

    const persist = useCallback((next: StoredData['traders']) => {
        setRawTraders(next);
        saveStored({ traders: next });
    }, []);

    const nextColor = useCallback((existing: string[]) => {
        return PALETTE.find(c => !existing.includes(c)) ?? PALETTE[existing.length % PALETTE.length];
    }, []);

    const addTrader = useCallback((name: string) => {
        setRawTraders(prev => {
            if (prev.some(t => t.name === name)) return prev;
            const color = nextColor(prev.map(t => t.color));
            const next = [...prev, { name, color, trades: [] }];
            saveStored({ traders: next });
            return next;
        });
    }, [nextColor]);

    const removeTrader = useCallback((name: string) => {
        setRawTraders(prev => {
            const next = prev.filter(t => t.name !== name);
            saveStored({ traders: next });
            return next;
        });
    }, []);

    const importTrades = useCallback((traderName: string, rawText: string, defaultLeverage = 10) => {
        setRawTraders(prev => {
            const trader = prev.find(t => t.name === traderName);
            if (!trader) return prev;
            const newTrades = parseBinanceTrades(traderName, trader.color, rawText, defaultLeverage);
            const merged = [...trader.trades, ...newTrades];
            const next = prev.map(t => t.name === traderName ? { ...t, trades: merged } : t);
            saveStored({ traders: next });
            return next;
        });
    }, []);

    const analyzeAll = useCallback(async () => {
        setAnalyzing(true);
        try {
            const current = loadStored().traders;
            const unanalyzed: Array<{ ti: number; tri: number }> = [];
            current.forEach((trader, ti) => {
                trader.trades.forEach((trade, tri) => {
                    if (!trade.indicators) unanalyzed.push({ ti, tri });
                });
            });
            setAnalyzeProgress({ done: 0, total: unanalyzed.length });

            const updated = current.map(t => ({ ...t, trades: [...t.trades] }));
            for (let i = 0; i < unanalyzed.length; i++) {
                const { ti, tri } = unanalyzed[i];
                try {
                    const snap = await analyzeIndicators(updated[ti].trades[tri]);
                    updated[ti].trades[tri] = { ...updated[ti].trades[tri], indicators: snap };
                } catch {
                    // skip on error
                }
                setAnalyzeProgress({ done: i + 1, total: unanalyzed.length });
                // Small delay to avoid rate limiting
                await new Promise(r => setTimeout(r, 300));
            }
            saveStored({ traders: updated });
            setRawTraders(updated);
        } finally {
            setAnalyzing(false);
            setAnalyzeProgress(null);
        }
    }, []);

    const clearAll = useCallback(() => {
        saveStored({ traders: [] });
        setRawTraders([]);
    }, []);

    const clearTraderTrades = useCallback((name: string) => {
        setRawTraders(prev => {
            const next = prev.map(t => t.name === name ? { ...t, trades: [] } : t);
            saveStored({ traders: next });
            return next;
        });
    }, []);

    const traders: TraderProfile[] = buildProfiles(rawTraders);

    return {
        traders,
        analyzing,
        analyzeProgress,
        addTrader,
        removeTrader,
        importTrades,
        analyzeAll,
        clearAll,
        clearTraderTrades,
    };
};
