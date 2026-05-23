import { CandleData, VolumeData } from '../types';
import { ExchangeTicker, ExchangeService } from './exchangeTypes';

// Usar proxy local para evitar CORS (configurado no vite.config.ts)
const BINGX_BASE_URL = '/api/bingx';

// Cache em memória
const MEMORY_CACHE = new Map<string, { timestamp: number, data: { candles: CandleData[], volume: VolumeData[] } }>();
const CACHE_DURATION_MS = 60 * 1000; // 1 minuto

// Mapeamento de setores
const SECTOR_MAP: Record<string, ExchangeTicker['sector']> = {
    'FET': 'AI', 'AGIX': 'AI', 'NEAR': 'AI', 'RNDR': 'AI', 'OCEAN': 'AI', 'WLD': 'AI',
    'UNI': 'DEFI', 'AAVE': 'DEFI', 'MKR': 'DEFI', 'CRV': 'DEFI', 'COMP': 'DEFI', 'JUP': 'DEFI',
    'BTC': 'L1', 'ETH': 'L1', 'SOL': 'L1', 'ADA': 'L1', 'AVAX': 'L1', 'DOT': 'L1', 'SUI': 'L1', 'SEI': 'L1',
    'GALA': 'GAMING', 'SAND': 'GAMING', 'MANA': 'GAMING', 'AXS': 'GAMING', 'IMX': 'GAMING', 'PIXEL': 'GAMING',
    'DOGE': 'MEME', 'SHIB': 'MEME', 'PEPE': 'MEME', 'WIF': 'MEME', 'FLOKI': 'MEME', 'BONK': 'MEME'
};

const getSector = (symbol: string): ExchangeTicker['sector'] => {
    const clean = symbol.replace('-USDT', '').replace('USDT', '');
    return SECTOR_MAP[clean] || 'OTHER';
};

// Converter intervalo para formato BingX
const convertInterval = (interval: string): string => {
    const map: Record<string, string> = {
        '1m': '1m', '3m': '3m', '5m': '5m', '15m': '15m', '30m': '30m',
        '1h': '1h', '2h': '2h', '4h': '4h', '6h': '6h', '12h': '12h',
        '1d': '1d', '1w': '1w', '1M': '1M'
    };
    return map[interval] || '1h';
};

// Buscar top pares da BingX
export const fetchBingXPairs = async (): Promise<ExchangeTicker[]> => {
    try {
        // BingX API para contratos perpétuos
        const response = await fetch(`${BINGX_BASE_URL}/openApi/swap/v2/quote/ticker`);
        if (!response.ok) throw new Error('Falha ao buscar tickers BingX');

        const data = await response.json();

        if (data.code !== 0 || !data.data) {
            console.warn('BingX API retornou erro:', data);
            return [];
        }

        // Filtrar pares USDT e ordenar por volume
        const usdtPairs = data.data
            .filter((d: any) => d.symbol.endsWith('-USDT'))
            .sort((a: any, b: any) => parseFloat(b.quoteVolume) - parseFloat(a.quoteVolume))
            .slice(0, 100); // Top 100

        return usdtPairs.map((d: any) => ({
            symbol: d.symbol.replace('-', ''), // BTC-USDT -> BTCUSDT para compatibilidade
            lastPrice: d.lastPrice || '0',
            priceChangePercent: d.priceChangePercent || '0', // API já retorna o percentual direto
            quoteVolume: d.quoteVolume || '0',
            type: 'CRYPTO' as const,
            sector: getSector(d.symbol),
            exchange: 'BINGX' as const
        }));

    } catch (error) {
        console.error("Erro ao buscar pares BingX:", error);
        return [];
    }
};

// Buscar dados históricos da BingX
export const fetchBingXHistoricalData = async (
    symbol: string,
    interval: string = '1h',
    limit: number = 500
): Promise<{ candles: CandleData[], volume: VolumeData[] }> => {
    // Converter símbolo para formato BingX (BTCUSDT -> BTC-USDT)
    const bingxSymbol = symbol.includes('-') ? symbol :
        symbol.replace('USDT', '-USDT');

    const cacheKey = `BINGX-${bingxSymbol}-${interval}-${limit}`;
    const now = Date.now();

    // Verificar cache
    if (MEMORY_CACHE.has(cacheKey)) {
        const cached = MEMORY_CACHE.get(cacheKey)!;
        if (now - cached.timestamp < CACHE_DURATION_MS) {
            return cached.data;
        }
    }

    try {
        const bingxInterval = convertInterval(interval);
        const url = `${BINGX_BASE_URL}/openApi/swap/v3/quote/klines?symbol=${bingxSymbol}&interval=${bingxInterval}&limit=${limit}`;

        const response = await fetch(url);
        if (!response.ok) throw new Error('Falha ao buscar klines BingX');

        const data = await response.json();

        if (data.code !== 0 || !data.data) {
            throw new Error(`BingX API erro: ${data.msg}`);
        }

        const candles: CandleData[] = [];
        const volume: VolumeData[] = [];

        // BingX retorna: [time, open, high, low, close, volume, closeTime, quoteVolume]
        data.data.forEach((d: any) => {
            const time = Math.floor(d.time / 1000);
            const open = parseFloat(d.open);
            const close = parseFloat(d.close);
            const vol = parseFloat(d.volume);

            candles.push({
                time,
                open,
                high: parseFloat(d.high),
                low: parseFloat(d.low),
                close,
                volume: vol
            });

            volume.push({
                time,
                value: vol,
                color: close >= open ? '#26a69a' : '#ef5350'
            });
        });

        const result = { candles, volume };
        MEMORY_CACHE.set(cacheKey, { timestamp: now, data: result });

        return result;

    } catch (error) {
        console.error("Erro ao buscar histórico BingX:", error);
        return { candles: [], volume: [] };
    }
};

// WebSocket BingX para dados em tempo real
export const connectBingXStream = (
    symbol: string,
    interval: string,
    onMessage: (candle: CandleData, volume: VolumeData) => void
): { close: () => void } => {
    const bingxSymbol = symbol.includes('-') ? symbol : symbol.replace('USDT', '-USDT');
    const bingxInterval = convertInterval(interval);
    const wsUrl = `wss://open-api-swap.bingx.com/swap-market`;

    const decompress = async (blob: Blob): Promise<string> => {
        const ds = new DecompressionStream('gzip');
        const decompressed = blob.stream().pipeThrough(ds);
        const reader = decompressed.getReader();
        const chunks: Uint8Array[] = [];
        while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            chunks.push(value);
        }
        return new TextDecoder().decode(
            chunks.reduce((acc, chunk) => {
                const merged = new Uint8Array(acc.length + chunk.length);
                merged.set(acc); merged.set(chunk, acc.length);
                return merged;
            }, new Uint8Array(0))
        );
    };

    let ws: WebSocket;
    let closed = false;
    let retryDelay = 1000;

    const connect = () => {
        if (closed) return;
        ws = new WebSocket(wsUrl);
        ws.binaryType = 'blob';

        ws.onopen = () => {
            retryDelay = 1000;
            ws.send(JSON.stringify({
                id: Date.now().toString(),
                reqType: 'sub',
                dataType: `${bingxSymbol}@kline_${bingxInterval}`
            }));
        };

        ws.onmessage = async (event) => {
            try {
                const raw = event.data instanceof Blob ? await decompress(event.data) : event.data as string;
                if (raw === 'Ping') { ws.send('Pong'); return; }
                const message = JSON.parse(raw);
                if (message.data && message.dataType?.includes('@kline')) {
                    const k = message.data;
                    const open = parseFloat(k.o);
                    const close = parseFloat(k.c);
                    const vol = parseFloat(k.v);
                    onMessage(
                        { time: k.t / 1000, open, high: parseFloat(k.h), low: parseFloat(k.l), close, volume: vol },
                        { time: k.t / 1000, value: vol, color: close >= open ? '#26a69a' : '#ef5350' }
                    );
                }
            } catch { /* ignorar erros de parsing */ }
        };

        ws.onclose = () => {
            if (closed) return;
            setTimeout(() => { retryDelay = Math.min(retryDelay * 2, 30000); connect(); }, retryDelay);
        };

        ws.onerror = () => ws.close();
    };

    connect();

    return { close: () => { closed = true; ws?.close(); } };
};

// Serviço completo BingX
export const BingXService: ExchangeService = {
    name: 'BINGX',
    fetchTopPairs: fetchBingXPairs,
    fetchHistoricalData: fetchBingXHistoricalData,
    connectMarketStream: connectBingXStream
};

export default BingXService;
