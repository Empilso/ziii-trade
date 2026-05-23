// Serviço unificado para gerenciar múltiplas corretoras
import { CandleData, VolumeData } from '../types';
import { ExchangeType, ExchangeTicker } from './exchangeTypes';
import { fetchTopPairs as fetchBinancePairs, fetchHistoricalData as fetchBinanceHistory, connectMarketStream as connectBinanceStream } from './binanceService';
import { fetchBingXPairs, fetchBingXHistoricalData, connectBingXStream } from './bingxService';

export type { ExchangeType, ExchangeTicker };

// Estado atual da exchange selecionada
let currentExchange: ExchangeType = 'BINANCE';

export const setCurrentExchange = (exchange: ExchangeType) => {
    currentExchange = exchange;
};

export const getCurrentExchange = (): ExchangeType => currentExchange;

// Buscar pares - suporta "ALL" para buscar de todas
export const fetchPairsFromExchange = async (
    exchange: ExchangeType = currentExchange
): Promise<ExchangeTicker[]> => {
    try {
        if (exchange === 'ALL') {
            // Buscar de todas as exchanges em paralelo
            const [binancePairs, bingxPairs] = await Promise.all([
                fetchBinancePairs('CRYPTO'),
                fetchBingXPairs()
            ]);

            // Converter Binance para formato unificado
            const binanceUnified: ExchangeTicker[] = binancePairs.map(p => ({
                ...p,
                exchange: 'BINANCE' as ExchangeType
            }));

            // Combinar e remover duplicatas (manter o de maior volume)
            const allPairs = [...binanceUnified, ...bingxPairs];
            const uniqueMap = new Map<string, ExchangeTicker>();

            allPairs.forEach(p => {
                const existing = uniqueMap.get(p.symbol);
                if (!existing || parseFloat(p.quoteVolume) > parseFloat(existing.quoteVolume)) {
                    uniqueMap.set(p.symbol, p);
                }
            });

            return Array.from(uniqueMap.values())
                .sort((a, b) => parseFloat(b.quoteVolume) - parseFloat(a.quoteVolume));
        }

        if (exchange === 'BINGX') {
            return await fetchBingXPairs();
        }

        // Default: Binance
        const pairs = await fetchBinancePairs('CRYPTO');
        return pairs.map(p => ({
            ...p,
            exchange: 'BINANCE' as ExchangeType
        }));

    } catch (error) {
        console.error(`Erro ao buscar pares de ${exchange}:`, error);
        return [];
    }
};

// Buscar dados históricos
export const fetchHistoryFromExchange = async (
    symbol: string,
    interval: string,
    limit: number = 500,
    exchange: ExchangeType = currentExchange
): Promise<{ candles: CandleData[], volume: VolumeData[] }> => {
    try {
        if (exchange === 'BINGX') {
            return await fetchBingXHistoricalData(symbol, interval, limit);
        }

        // Default: Binance
        return await fetchBinanceHistory(symbol, interval, limit);

    } catch (error) {
        console.error(`Erro ao buscar histórico de ${exchange}:`, error);
        return { candles: [], volume: [] };
    }
};

// Conectar WebSocket
export const connectStream = (
    symbol: string,
    interval: string,
    onMessage: (candle: CandleData, volume: VolumeData) => void,
    exchange: ExchangeType = currentExchange
): { close: () => void } => {
    if (exchange === 'BINGX') {
        return connectBingXStream(symbol, interval, onMessage);
    }

    // Default: Binance
    return connectBinanceStream(symbol, interval, onMessage);
};

// Lista de exchanges disponíveis
export const AVAILABLE_EXCHANGES: { id: ExchangeType; name: string; icon: string }[] = [
    { id: 'BINANCE', name: 'Binance', icon: '🟡' },
    { id: 'BINGX', name: 'BingX', icon: '🔵' },
    { id: 'ALL', name: 'Todas', icon: '🌐' }
];
