import { CandleData } from '../types';
import { StrategyDef, StrategyParams, StrategyType } from './strategies';
import { 
    BollingerBandsData, DidiIndexData, ADXData, LineData,
    calculateDidiIndex, calculateADX, calculateBollingerBands, 
    calculateTRIX, calculateRSI, calculateStochasticRSI, calculateEMA
} from './indicators';

export interface Signal {
  id: string;
  indicator: string;
  type: 'BUY' | 'SELL' | 'NEUTRAL' | 'WARNING';
  message: string;
  timestamp: number;
  price: number;
  score?: number; // Confidence score 0-100
  validations?: string[]; // List of validations passed (e.g., "Vol", "ADX")
  label?: string;
}

export interface TradeResult {
    id: number;
    type: 'BUY' | 'SELL';
    entryTime: number;
    entryPrice: number;
    exitTime: number | null;
    exitPrice: number | null;
    profitPercent: number;
    status: 'OPEN' | 'CLOSED';
    reason: string;
    balanceAfter?: number; // Simulated balance after trade
}

export interface EquityPoint {
    time: number;
    value: number;
}

export interface BacktestSummary {
    totalTrades: number;
    winRate: number;
    totalReturn: number;
    bestTrade: number;
    worstTrade: number;
    maxDrawdown: number;
    profitFactor: number;
    payoff: number;
    totalFees: number;   // total de taxas pagas (0.2% × trades)
    equityCurve: EquityPoint[];
    trades: TradeResult[];
}

// Taxa realista: 0.1% entrada + 0.1% saída = 0.2% round-trip (Binance taker fee)
const FEE_RT = 0.2;

export const runBacktest = (
    candles: CandleData[],
    volume: any[],
    strategy: StrategyDef,
    params?: Partial<StrategyParams>
): BacktestSummary => {
    const trades: TradeResult[] = [];
    let currentPosition: {
        type: 'BUY' | 'SELL',
        entryPrice: number,
        entryTime: number,
        sl: number,
        tp: number,
        id: number
    } | null = null;

    let tradeIdCounter = 1;
    let simulatedBalance = 100;
    let peakBalance = 100;
    let maxDrawdown = 0;
    let grossProfit = 0;
    let grossLoss = 0;
    let totalFees = 0;
    
    const equityCurve: EquityPoint[] = [{ time: candles[0]?.time || 0, value: 100 }];

    // 1. Pre-calculate indicators for the WHOLE dataset once
    const indicators = strategy.prepareIndicators(candles, volume, params);

    for (let i = 50; i < candles.length; i++) {
        const candle = candles[i];
        const time = candle.time;

        // Manage Open Position
        if (currentPosition) {
            let closeTrade = false;
            let exitPrice = 0;
            let profit = 0;

            // Check SL/TP Hits (Simplified High/Low check)
            if (currentPosition.type === 'BUY') {
                if (candle.low <= currentPosition.sl) {
                    closeTrade = true;
                    exitPrice = currentPosition.sl; // Slippage ignored for MVP
                } else if (candle.high >= currentPosition.tp) {
                    closeTrade = true;
                    exitPrice = currentPosition.tp;
                }
            } else { // SELL
                if (candle.high >= currentPosition.sl) {
                    closeTrade = true;
                    exitPrice = currentPosition.sl;
                } else if (candle.low <= currentPosition.tp) {
                    closeTrade = true;
                    exitPrice = currentPosition.tp;
                }
            }

            // Force close if opposite signal? (Optional, skipping for pure TP/SL test)
            // For this MVP, let's stick to TP/SL or End of Data

            if (closeTrade) {
                if (currentPosition.type === 'BUY') {
                    profit = ((exitPrice - currentPosition.entryPrice) / currentPosition.entryPrice) * 100;
                } else {
                    profit = ((currentPosition.entryPrice - exitPrice) / currentPosition.entryPrice) * 100;
                }

                // Desconta taxa de corretagem: 0.1% entrada + 0.1% saída
                profit -= FEE_RT;
                totalFees += FEE_RT;

                simulatedBalance *= (1 + profit / 100);
                if (simulatedBalance > peakBalance) peakBalance = simulatedBalance;
                const dd = (peakBalance - simulatedBalance) / peakBalance;
                if (dd > maxDrawdown) maxDrawdown = dd;

                if (profit > 0) grossProfit += profit; else grossLoss += Math.abs(profit);

                trades.push({
                    id: currentPosition.id,
                    type: currentPosition.type,
                    entryTime: currentPosition.entryTime,
                    entryPrice: currentPosition.entryPrice,
                    exitTime: time,
                    exitPrice: exitPrice,
                    profitPercent: profit,
                    status: 'CLOSED',
                    reason: profit > 0 ? 'Take Profit' : 'Stop Loss',
                    balanceAfter: simulatedBalance
                });
                equityCurve.push({ time, value: simulatedBalance });
                currentPosition = null;
            } else {
                // Update Equity Curve for open position (Mark to Market)
                // Simplified: just carry over last balance
                equityCurve.push({ time, value: simulatedBalance });
            }
        }

        // Look for New Entry if Flat
        if (!currentPosition) {
            const signal = strategy.checkSignal(i, candles, indicators);
            if (signal) {
                currentPosition = {
                    id: tradeIdCounter++,
                    type: signal.type,
                    entryPrice: signal.price,
                    entryTime: time,
                    sl: signal.stopLoss,
                    tp: signal.takeProfit
                };
            }
            // Still push equity point
            equityCurve.push({ time, value: simulatedBalance });
        }
    }

    const completedTrades = trades.filter(t => t.status === 'CLOSED');
    const winTrades = completedTrades.filter(t => t.profitPercent > 0);
    const lossTrades = completedTrades.filter(t => t.profitPercent <= 0);

    const winRate = completedTrades.length > 0 ? (winTrades.length / completedTrades.length) * 100 : 0;
    const totalReturn = simulatedBalance - 100;
    const bestTrade = Math.max(...completedTrades.map(t => t.profitPercent), 0);
    const worstTrade = Math.min(...completedTrades.map(t => t.profitPercent), 0);
    const profitFactor = grossLoss === 0 ? grossProfit : grossProfit / grossLoss;
    
    const avgWin = winTrades.length > 0 ? winTrades.reduce((a,b) => a + b.profitPercent, 0) / winTrades.length : 0;
    const avgLoss = lossTrades.length > 0 ? Math.abs(lossTrades.reduce((a,b) => a + b.profitPercent, 0)) / lossTrades.length : 0;
    const payoff = avgLoss === 0 ? avgWin : avgWin / avgLoss;

    return {
        totalTrades: completedTrades.length,
        winRate,
        totalReturn,
        bestTrade,
        worstTrade,
        maxDrawdown: maxDrawdown * 100,
        profitFactor,
        payoff,
        totalFees,
        equityCurve,
        trades
    };
};

// ─── BACKTEST POR CONFLUÊNCIA — N estratégias precisam concordar ─────────────

export interface CombinationBacktestSummary extends BacktestSummary {
    confluenceCount: number; // quantas entradas por confluência foram encontradas
}

export const runCombinationBacktest = (
    candles: CandleData[],
    volume: any[],
    strategies: StrategyDef[],
    lookback = 3,
    strategyParams?: Partial<Record<StrategyType, Partial<StrategyParams>>>
): CombinationBacktestSummary => {
    type RawSig = { candle: number; type: 'BUY' | 'SELL'; price: number; sl: number; tp: number };

    // 1. Pré-calcula todos os sinais de cada estratégia uma única vez
    const allSignals: RawSig[][] = strategies.map(strategy => {
        const indicators = strategy.prepareIndicators(candles, volume, strategyParams?.[strategy.id]);
        const sigs: RawSig[] = [];
        for (let i = 50; i < candles.length; i++) {
            const sig = strategy.checkSignal(i, candles, indicators);
            if (sig) sigs.push({ candle: i, type: sig.type, price: sig.price, sl: sig.stopLoss, tp: sig.takeProfit });
        }
        return sigs;
    });

    // 2. Simula trades — só entra quando TODAS as estratégias concordam na janela
    const trades: TradeResult[] = [];
    let currentPosition: { type: 'BUY'|'SELL'; entryPrice: number; entryTime: number; sl: number; tp: number; id: number } | null = null;
    let tradeIdCounter = 1;
    let simulatedBalance = 100;
    let peakBalance = 100;
    let maxDrawdown = 0;
    let grossProfit = 0;
    let grossLoss = 0;
    let totalFees = 0;
    let confluenceCount = 0;

    const equityCurve: EquityPoint[] = [{ time: candles[0]?.time || 0, value: 100 }];

    for (let i = 50; i < candles.length; i++) {
        const candle = candles[i];
        const time = candle.time;

        // Gerencia posição aberta
        if (currentPosition) {
            let closeTrade = false;
            let exitPrice = 0;
            let profit = 0;

            if (currentPosition.type === 'BUY') {
                if (candle.low <= currentPosition.sl)  { closeTrade = true; exitPrice = currentPosition.sl; }
                else if (candle.high >= currentPosition.tp) { closeTrade = true; exitPrice = currentPosition.tp; }
            } else {
                if (candle.high >= currentPosition.sl) { closeTrade = true; exitPrice = currentPosition.sl; }
                else if (candle.low <= currentPosition.tp)  { closeTrade = true; exitPrice = currentPosition.tp; }
            }

            if (closeTrade) {
                profit = currentPosition.type === 'BUY'
                    ? ((exitPrice - currentPosition.entryPrice) / currentPosition.entryPrice) * 100
                    : ((currentPosition.entryPrice - exitPrice) / currentPosition.entryPrice) * 100;

                profit -= FEE_RT;
                totalFees += FEE_RT;
                simulatedBalance *= (1 + profit / 100);
                if (simulatedBalance > peakBalance) peakBalance = simulatedBalance;
                const dd = (peakBalance - simulatedBalance) / peakBalance;
                if (dd > maxDrawdown) maxDrawdown = dd;
                if (profit > 0) grossProfit += profit; else grossLoss += Math.abs(profit);

                trades.push({
                    id: currentPosition.id,
                    type: currentPosition.type,
                    entryTime: currentPosition.entryTime,
                    entryPrice: currentPosition.entryPrice,
                    exitTime: time,
                    exitPrice,
                    profitPercent: profit,
                    status: 'CLOSED',
                    reason: profit > 0 ? 'Take Profit' : 'Stop Loss',
                    balanceAfter: simulatedBalance,
                });
                equityCurve.push({ time, value: simulatedBalance });
                currentPosition = null;
            } else {
                equityCurve.push({ time, value: simulatedBalance });
            }
        }

        // Busca confluência — todas as estratégias precisam ter disparado na janela [i-lookback, i]
        if (!currentPosition) {
            const recent = strategies.map((_, sIdx) =>
                allSignals[sIdx].find(s => s.candle <= i && s.candle >= i - lookback)
            );

            // Todas as estratégias dispararam?
            const allFired = recent.every(s => s != null);
            if (allFired) {
                // Todas na mesma direção?
                const directions = new Set(recent.map(s => s!.type));
                if (directions.size === 1) {
                    confluenceCount++;
                    const primary = recent[0]!; // estratégia primária define SL/TP
                    currentPosition = {
                        id: tradeIdCounter++,
                        type: primary.type,
                        entryPrice: candle.close,
                        entryTime: time,
                        sl: primary.sl,
                        tp: primary.tp,
                    };
                }
            }
            equityCurve.push({ time, value: simulatedBalance });
        }
    }

    const completedTrades = trades.filter(t => t.status === 'CLOSED');
    const winTrades = completedTrades.filter(t => t.profitPercent > 0);
    const lossTrades = completedTrades.filter(t => t.profitPercent <= 0);
    const winRate = completedTrades.length > 0 ? (winTrades.length / completedTrades.length) * 100 : 0;
    const totalReturn = simulatedBalance - 100;
    const bestTrade = Math.max(...completedTrades.map(t => t.profitPercent), 0);
    const worstTrade = Math.min(...completedTrades.map(t => t.profitPercent), 0);
    const profitFactor = grossLoss === 0 ? grossProfit : grossProfit / grossLoss;
    const avgWin = winTrades.length > 0 ? winTrades.reduce((a, b) => a + b.profitPercent, 0) / winTrades.length : 0;
    const avgLoss = lossTrades.length > 0 ? Math.abs(lossTrades.reduce((a, b) => a + b.profitPercent, 0)) / lossTrades.length : 0;
    const payoff = avgLoss === 0 ? avgWin : avgWin / avgLoss;

    return {
        totalTrades: completedTrades.length,
        winRate,
        totalReturn,
        bestTrade,
        worstTrade,
        maxDrawdown: maxDrawdown * 100,
        profitFactor,
        payoff,
        totalFees,
        equityCurve,
        trades,
        confluenceCount,
    };
};

export const checkAgulhadaSignal = (
    i: number,
    didi: DidiIndexData,
    adx: ADXData | null, // ADX can be null if not required
    rawVolume: number[],
    volSMA: number[],
    close: number,
    bb: BollingerBandsData
): { type: 'BUY' | 'SELL', label: string } | null => {
    if (i < 20) return null;

    const mc = didi.rawShort[i];
    const ml = didi.rawLong[i];
    const prevMc = didi.rawShort[i-1];
    const prevMl = didi.rawLong[i-1];
    
    if (isNaN(mc) || isNaN(ml)) return null;

    // 1. Crossover Logic (Standard)
    const isBuyCross = prevMc <= prevMl && mc > ml;
    const isSellCross = prevMc >= prevMl && mc < ml;

    // 2. Converging Logic (Enterprise - "Kissing")
    // Detect if lines are extremely close to each other for 2+ candles before separating
    const dist = Math.abs(mc - ml);
    const prevDist = Math.abs(prevMc - prevMl);
    const isSeparating = dist > prevDist; // Lines are moving apart (Explosion)
    const isTight = Math.abs(mc) < (close * 0.003); // Very close to 0 reference

    if (!isBuyCross && !isSellCross) {
        // Only consider if not crossing but expanding from a tight squeeze
        if (isSeparating && isTight && Math.abs(mc) > Math.abs(prevMc)) {
             // Continuation Agulhada logic could go here
        }
        return null;
    }

    // Zero Line Proximity (Dynamic Threshold based on volatility/price)
    const threshold = close * 0.005; 
    const isIdeallyPlaced = Math.abs(mc) < threshold;

    if (!isIdeallyPlaced) return null;

    return {
        type: isBuyCross ? 'BUY' : 'SELL',
        label: isBuyCross ? 'AGULHADA COMPRA' : 'AGULHADA VENDA'
    };
};

// --- REAL-TIME HEADER INDICATOR STATES ---
export type IndicatorStatus = 'BUY' | 'SELL' | 'NEUTRAL';

export const calculateIndicatorStates = (candles: CandleData[]): Record<string, IndicatorStatus> => {
    const states: Record<string, IndicatorStatus> = {
        Didi: 'NEUTRAL',
        ADX: 'NEUTRAL',
        TRIX: 'NEUTRAL',
        STOCH: 'NEUTRAL',
        RSI: 'NEUTRAL',
        BB: 'NEUTRAL',
        EMA20: 'NEUTRAL'
    };

    if (candles.length < 50) return states;
    const i = candles.length - 1;
    const close = candles[i].close;

    // 1. DIDI
    const didi = calculateDidiIndex(candles);
    const bb = calculateBollingerBands(candles, 8, 2);
    // Passing empty volume/adx just to check the crossing logic
    const agulhada = checkAgulhadaSignal(i, didi, null, [], [], close, bb);
    if (agulhada) {
        states.Didi = agulhada.type;
    } else {
        // Trend check if no signal
        if (didi.rawShort[i] > didi.rawLong[i] && didi.rawShort[i] > 0) states.Didi = 'BUY';
        else if (didi.rawShort[i] < didi.rawLong[i] && didi.rawShort[i] < 0) states.Didi = 'SELL';
    }

    // 2. ADX
    const adx = calculateADX(candles, 8);
    if (adx.rawAdx[i] > 25) {
        if (adx.rawPdi[i] > adx.rawNdi[i]) states.ADX = 'BUY';
        else states.ADX = 'SELL';
    }

    // 3. TRIX
    const trix = calculateTRIX(candles, 9, 4);
    // Fix: Access the last available element of TRIX array, as it filters NaNs and is shorter than candles
    const lastTrix = trix.trix.length > 0 ? trix.trix[trix.trix.length - 1] : null;
    const lastSignal = trix.signal.length > 0 ? trix.signal[trix.signal.length - 1] : null;

    if (lastTrix && lastSignal) {
        if (lastTrix.value > lastSignal.value) states.TRIX = 'BUY';
        else if (lastTrix.value < lastSignal.value) states.TRIX = 'SELL';
    }

    // 4. RSI
    const rsi = calculateRSI(candles, 14);
    const rsiVal = rsi[rsi.length - 1]?.value || 50;
    if (rsiVal < 30) states.RSI = 'BUY'; // Oversold -> Buy opportunity? Or strong sell trend? Context matters. Let's assume Mean Reversion for "Status".
    else if (rsiVal > 70) states.RSI = 'SELL';

    // 5. STOCH RSI
    const stoch = calculateStochasticRSI(candles);
    const k = stoch.k[stoch.k.length-1]?.value || 50;
    const d = stoch.d[stoch.d.length-1]?.value || 50;
    if (k < 20 && k > d) states.STOCH = 'BUY'; // Turning up from oversold
    else if (k > 80 && k < d) states.STOCH = 'SELL'; // Turning down from overbought

    // 6. Bollinger Bands
    const bbVal = bb.rawUpper[i]; // already calc above
    if (close > bb.rawUpper[i]) states.BB = 'SELL'; // Touching upper
    else if (close < bb.rawLower[i]) states.BB = 'BUY'; // Touching lower

    // 7. EMA Trend
    const ema20 = calculateEMA(candles.map(c => c.close), 20);
    if (close > ema20[i]) states.EMA20 = 'BUY';
    else states.EMA20 = 'SELL';

    return states;
};

export const analyzeSignals = (
    data: (CandleData & { volume: number })[],
    rsi: LineData[],
    bb: BollingerBandsData,
    didi: DidiIndexData,
    adx: ADXData,
    volSMA: number[]
): Signal[] => {
    const signals: Signal[] = [];
    const latestIdx = data.length - 1;
    
    if (latestIdx < 20) return signals;

    // Check Agulhada on latest candle
    const agulhada = checkAgulhadaSignal(
        latestIdx, 
        didi, 
        adx, 
        data.map(d => d.volume), 
        volSMA, 
        data[latestIdx].close, 
        bb
    );

    if (agulhada) {
        signals.push({
            id: `agulhada-${data[latestIdx].time}`,
            indicator: 'Didi',
            type: agulhada.type,
            message: `Agulhada do Didi detectada (${agulhada.type})`,
            timestamp: data[latestIdx].time,
            price: data[latestIdx].close,
            score: 90,
            label: agulhada.label
        });
    }

    // Check RSI extremes
    const rsiVal = rsi.find(r => r.time === data[latestIdx].time)?.value;
    if (rsiVal) {
        if (rsiVal > 70) {
            signals.push({
                id: `rsi-high-${data[latestIdx].time}`,
                indicator: 'RSI',
                type: 'SELL',
                message: `RSI em Sobrecompra (${rsiVal.toFixed(1)})`,
                timestamp: data[latestIdx].time,
                price: data[latestIdx].close,
                score: 60
            });
        } else if (rsiVal < 30) {
            signals.push({
                id: `rsi-low-${data[latestIdx].time}`,
                indicator: 'RSI',
                type: 'BUY',
                message: `RSI em Sobrevenda (${rsiVal.toFixed(1)})`,
                timestamp: data[latestIdx].time,
                price: data[latestIdx].close,
                score: 60
            });
        }
    }

    return signals;
};