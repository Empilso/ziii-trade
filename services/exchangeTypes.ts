// Interface unificada para todas as corretoras
import { CandleData, VolumeData } from '../types';

export type ExchangeType = 'BINANCE' | 'BINGX' | 'ALL';
export type MarketType = 'SPOT' | 'PERP';

export interface ScannerMarket {
    exchange: Exclude<ExchangeType, 'ALL'>;
    marketType: MarketType;
}

export interface ExchangeTicker {
    symbol: string;
    lastPrice: string;
    priceChangePercent: string;
    quoteVolume: string;
    type: 'CRYPTO' | 'STOCK';
    sector?: 'AI' | 'DEFI' | 'L1' | 'GAMING' | 'MEME' | 'OTHER';
    exchange: ExchangeType;
}

export interface ExchangeService {
    name: ExchangeType;
    fetchTopPairs: () => Promise<ExchangeTicker[]>;
    fetchHistoricalData: (symbol: string, interval: string, limit?: number) => Promise<{ candles: CandleData[], volume: VolumeData[] }>;
    connectMarketStream: (symbol: string, interval: string, onMessage: (candle: CandleData, volume: VolumeData) => void) => { close: () => void };
}

// Re-exportar tipos
export type { CandleData, VolumeData };
