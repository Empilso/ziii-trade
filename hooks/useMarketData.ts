import { useState, useEffect, useCallback } from 'react';
import {
    fetchHistoricalData, fetchMultiFrameData,
    fetchGlobalFearGreed, FearGreedData, OrderBookPressure
} from '../services/binanceService';
import {
    calculateDidiIndex, calculateBollingerBands, calculateTRIX,
    calculateRVOL, calculateVolumeSMA
} from '../utils/indicators';
import { checkAgulhadaSignal, calculateIndicatorStates, IndicatorStatus } from '../utils/signals';

interface MatrixResult {
    symbol: string;
    price: number;
    score: number;
    timeframes: {
        '15m': string;
        '1h': string;
        '4h': string;
        '1d': string;
    };
    loading?: boolean;
}

interface VolumeAnalysisResult {
    symbol: string;
    rvol: number;
    currentVol: number;
    avgVol: number;
    quoteVolume: number;
    price: number;
    change: number;
    status: 'EXPLOSION' | 'HIGH' | 'NORMAL' | 'LOW';
    loading?: boolean;
    interval?: string;
}

export const useMarketData = () => {
    const [globalSentiment, setGlobalSentiment] = useState<FearGreedData | null>(null);
    const [coinSentiment, setCoinSentiment] = useState<OrderBookPressure | null>(null);
    const [indicatorStates, setIndicatorStates] = useState<Record<string, IndicatorStatus>>({});
    const [headerMatrix, setHeaderMatrix] = useState<MatrixResult | null>(null);
    const [activeSymbolVol, setActiveSymbolVol] = useState<VolumeAnalysisResult | null>(null);

    // Carregar Fear & Greed global
    useEffect(() => {
        const initGlobalData = async () => {
            const fg = await fetchGlobalFearGreed();
            setGlobalSentiment(fg);
        };
        initGlobalData();
        const interval = setInterval(initGlobalData, 300000); // 5 minutos
        return () => clearInterval(interval);
    }, []);

    const analyzeActiveSymbol = useCallback(async (symbol: string, interval: string) => {
        if (!symbol) return;

        // Reset estados ao trocar símbolo
        setHeaderMatrix({ symbol, price: 0, score: 0, timeframes: {} as any, loading: true });
        setActiveSymbolVol({
            symbol, rvol: 0, currentVol: 0, avgVol: 0, quoteVolume: 0,
            price: 0, change: 0, status: 'NORMAL', loading: true
        });
        setCoinSentiment(null);

        try {
            // Matrix Multi-Timeframe
            const multiData = await fetchMultiFrameData(symbol, ['15m', '1h', '4h', '1d']);
            const matrixRes: any = { symbol, price: 0, timeframes: {}, loading: false };
            let totalScore = 0;

            for (const tf of ['15m', '1h', '4h', '1d']) {
                const candles = multiData[tf];
                if (!candles || candles.length < 50) {
                    matrixRes.timeframes[tf] = 'NEUTRAL';
                    continue;
                }

                const idx = candles.length - 1;
                const close = candles[idx].close;
                let cellStatus = 'NEUTRAL';
                let cellScore = 0;

                const didi = calculateDidiIndex(candles);
                const bb = calculateBollingerBands(candles, 20, 2);
                const trix = calculateTRIX(candles, 9, 4);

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

                if (trix) {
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

                matrixRes.timeframes[tf] = cellStatus;
                totalScore += cellScore;
            }
            matrixRes.score = totalScore;
            setHeaderMatrix(matrixRes);

            // Volume e Indicadores do Header
            const { candles, volume } = await fetchHistoricalData(symbol, interval, 80);

            if (volume.length > 20) {
                const rvolData = calculateRVOL(volume, 20);
                const volSMA = calculateVolumeSMA(volume, 20);
                const idx = volume.length - 1;
                const currentRvol = rvolData[idx] || 0;
                const currentVol = volume[idx].value;
                const avgVol = volSMA[idx];
                const quoteVolume = currentVol * candles[idx].close;

                let status: VolumeAnalysisResult['status'] = 'NORMAL';
                if (currentRvol > 2.5) status = 'EXPLOSION';
                else if (currentRvol > 1.3) status = 'HIGH';
                else if (currentRvol < 0.5) status = 'LOW';

                setActiveSymbolVol({
                    symbol, rvol: currentRvol, currentVol, avgVol, quoteVolume,
                    price: candles[idx].close, change: 0, status, loading: false
                });

                // Estados dos indicadores do header
                const states = calculateIndicatorStates(candles);
                setIndicatorStates(states);

                // Cálculo de pressão de compra/venda
                let totalV = 0;
                let buyV = 0;
                const pressureCandles = candles.slice(-50);
                pressureCandles.forEach(c => {
                    if (c.volume && !isNaN(c.volume)) {
                        totalV += c.volume;
                        if (c.buyVolume !== undefined && !isNaN(c.buyVolume)) {
                            buyV += c.buyVolume;
                        } else {
                            if (c.close > c.open) buyV += c.volume * 0.7;
                            else buyV += c.volume * 0.3;
                        }
                    }
                });

                if (totalV > 0) {
                    const buyPct = (buyV / totalV) * 100;
                    setCoinSentiment({
                        symbol,
                        bidVolume: buyV,
                        askVolume: totalV - buyV,
                        buyPercentage: buyPct,
                        ratio: buyV / (totalV - buyV),
                        timeframe: interval
                    });
                }
            }
        } catch (e) {
            console.error("Erro na análise", e);
            setHeaderMatrix(null);
            setActiveSymbolVol(null);
        }
    }, []);

    return {
        globalSentiment,
        coinSentiment,
        indicatorStates,
        headerMatrix,
        activeSymbolVol,
        analyzeActiveSymbol
    };
};

export default useMarketData;
export type { MatrixResult, VolumeAnalysisResult };
