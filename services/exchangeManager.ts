// Serviço unificado para gerenciar múltiplas corretoras
import { CandleData, VolumeData } from '../types';
import { ExchangeType, ExchangeTicker, MarketType, ScannerMarket } from './exchangeTypes';
import { fetchTopPairs as fetchBinancePairs, fetchHistoricalData as fetchBinanceHistory, connectMarketStream as connectBinanceStream } from './binanceService';
import { fetchBingXPairs, fetchBingXHistoricalData, connectBingXStream } from './bingxService';

export type { ExchangeType, ExchangeTicker, MarketType, ScannerMarket };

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

// Busca lista de perpétuos Binance (USDT)
let _perpCache: { ts: number; symbols: string[] } | null = null;
export async function fetchBinancePerpPairs(): Promise<string[]> {
    if (_perpCache && Date.now() - _perpCache.ts < 10 * 60 * 1000) return _perpCache.symbols;
    try {
        const res = await fetch('https://fapi.binance.com/fapi/v1/exchangeInfo');
        if (!res.ok) throw new Error('fapi exchangeInfo failed');
        const data = await res.json();
        const symbols: string[] = (data.symbols as any[])
            .filter(s => s.status === 'TRADING' && s.contractType === 'PERPETUAL' && s.quoteAsset === 'USDT')
            .map(s => s.symbol)
            .sort();
        _perpCache = { ts: Date.now(), symbols };
        return symbols;
    } catch (e) {
        console.error('fetchBinancePerpPairs:', e);
        return _perpCache?.symbols ?? [];
    }
}

// Retorna lista de símbolos para scan baseada em exchange + mercado
export async function fetchScannerSymbols(market: ScannerMarket): Promise<string[]> {
    if (market.exchange === 'BINGX') {
        const pairs = await fetchBingXPairs();
        return pairs.map(p => p.symbol);
    }
    if (market.marketType === 'PERP') {
        return fetchBinancePerpPairs();
    }
    // Binance Spot
    const pairs = await fetchPairsFromExchange('BINANCE');
    return pairs.map(p => p.symbol);
}

// Lista de exchanges disponíveis
export const AVAILABLE_EXCHANGES: { id: ExchangeType; name: string; icon: string }[] = [
    { id: 'BINANCE', name: 'Binance', icon: '🟡' },
    { id: 'BINGX', name: 'BingX', icon: '🔵' },
    { id: 'ALL', name: 'Todas', icon: '🌐' }
];
