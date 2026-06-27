import { CandleData, VolumeData, BinanceWssMessage } from '../types';
import { idbGet, idbSet } from './idbCache';

const BINANCE_BASE_URL = 'https://api.binance.com/api/v3';
const BINANCE_WS_URL = 'wss://stream.binance.com:9443/ws';

// Cache em memória (L1) — acesso instantâneo para dados já buscados na sessão
const MEMORY_CACHE = new Map<string, { timestamp: number, data: { candles: CandleData[], volume: VolumeData[] } }>();
const CACHE_DURATION_MS = 60 * 1000; // 1 minuto

export interface Ticker24h {
    symbol: string;
    lastPrice: string;
    priceChangePercent: string;
    quoteVolume: string; // Used for sorting or display
    type: 'CRYPTO' | 'STOCK'; 
    sector?: 'AI' | 'DEFI' | 'L1' | 'GAMING' | 'MEME' | 'OTHER'; // New Sector Field
}

// Interface for Fear and Greed
export interface FearGreedHistoryItem {
    value: string;
    value_classification: string;
    timestamp: string;
}

export interface FearGreedData {
    value: string;
    value_classification: string;
    timestamp: string;
    time_until_update: string;
    history: FearGreedHistoryItem[];
}

// Interface for Order Book Pressure (Now Timeframe Pressure)
export interface OrderBookPressure {
    symbol: string;
    bidVolume: number;
    askVolume: number;
    ratio: number; // > 0.5 means Bullish
    buyPercentage: number;
    timeframe?: string;
}

// --- SECTOR MAPPING (Enterprise Data) ---
const SECTOR_MAP: Record<string, Ticker24h['sector']> = {
    // AI
    'FET': 'AI', 'AGIX': 'AI', 'NEAR': 'AI', 'RNDR': 'AI', 'OCEAN': 'AI', 'WLD': 'AI',
    'TAO': 'AI', 'ARKM': 'AI', 'GRT': 'AI', 'NMR': 'AI', 'AIOZ': 'AI', 'IO': 'AI',
    'ATH': 'AI', 'COOKIE': 'AI', 'KAS': 'AI', 'CTXC': 'AI', 'ORAI': 'AI', 'ALT': 'AI',
    'TURBO': 'AI', 'VIRTUAL': 'AI', 'GRASS': 'AI', 'OLAS': 'AI', 'PROMPT': 'AI',
    // DEFI
    'UNI': 'DEFI', 'AAVE': 'DEFI', 'MKR': 'DEFI', 'CRV': 'DEFI', 'COMP': 'DEFI', 'JUP': 'DEFI',
    'SUSHI': 'DEFI', '1INCH': 'DEFI', 'DYDX': 'DEFI', 'GMX': 'DEFI', 'SNX': 'DEFI', 'YFI': 'DEFI',
    'BAL': 'DEFI', 'PENDLE': 'DEFI', 'CAKE': 'DEFI', 'RDNT': 'DEFI', 'RUNE': 'DEFI', 'OSMO': 'DEFI',
    'INJ': 'DEFI', 'PYTH': 'DEFI', 'JTO': 'DEFI', 'RAY': 'DEFI', 'DRIFT': 'DEFI', 'ONDO': 'DEFI',
    'ENA': 'DEFI', 'ETHFI': 'DEFI', 'EIGEN': 'DEFI', 'PAXG': 'DEFI', 'LIDO': 'DEFI',
    'LDO': 'DEFI', 'RPL': 'DEFI', 'ANKR': 'DEFI', 'SSV': 'DEFI', 'CVX': 'DEFI',
    // L1
    'BTC': 'L1', 'ETH': 'L1', 'SOL': 'L1', 'ADA': 'L1', 'AVAX': 'L1', 'DOT': 'L1',
    'SUI': 'L1', 'SEI': 'L1', 'APT': 'L1', 'ALGO': 'L1', 'ATOM': 'L1', 'FTM': 'L1',
    'MATIC': 'L1', 'XRP': 'L1', 'BNB': 'L1', 'HBAR': 'L1', 'TRX': 'L1', 'XLM': 'L1',
    'EGLD': 'L1', 'LUNA': 'L1', 'LUNC': 'L1', 'KAVA': 'L1', 'ONE': 'L1', 'CELO': 'L1',
    'ARB': 'L1', 'OP': 'L1', 'STRK': 'L1', 'ZK': 'L1', 'MANTA': 'L1', 'BLAST': 'L1',
    'METIS': 'L1', 'BOBA': 'L1', 'SCROLL': 'L1', 'LINEA': 'L1', 'BASE': 'L1',
    'TON': 'L1', 'IOTA': 'L1', 'CORE': 'L1', 'FIL': 'L1', 'ICP': 'L1', 'FLOW': 'L1',
    // GAMING
    'GALA': 'GAMING', 'SAND': 'GAMING', 'MANA': 'GAMING', 'AXS': 'GAMING', 'IMX': 'GAMING', 'PIXEL': 'GAMING',
    'BEAM': 'GAMING', 'ILV': 'GAMING', 'MAGIC': 'GAMING', 'YGG': 'GAMING', 'PYR': 'GAMING', 'PRIME': 'GAMING',
    'RON': 'GAMING', 'SLP': 'GAMING', 'GMT': 'GAMING', 'GST': 'GAMING', 'ATLAS': 'GAMING', 'POLIS': 'GAMING',
    'WILDER': 'GAMING', 'UFO': 'GAMING', 'NAKA': 'GAMING', 'GHST': 'GAMING', 'ENJ': 'GAMING',
    // MEME
    'DOGE': 'MEME', 'SHIB': 'MEME', 'PEPE': 'MEME', 'WIF': 'MEME', 'FLOKI': 'MEME', 'BONK': 'MEME',
    'BOME': 'MEME', 'MEW': 'MEME', 'POPCAT': 'MEME', 'NEIRO': 'MEME', 'DOGS': 'MEME', 'HMSTR': 'MEME',
    'BRETT': 'MEME', 'MOG': 'MEME', 'BABYDOGE': 'MEME', 'SAMO': 'MEME', 'MYRO': 'MEME', 'BODEN': 'MEME',
    'COQ': 'MEME', 'AIDOGE': 'MEME', 'WOJAK': 'MEME', 'LADYS': 'MEME', 'TOSHI': 'MEME', 'FRIEND': 'MEME',
};

const getSector = (symbol: string): Ticker24h['sector'] => {
    // Remove USDT to check map
    const clean = symbol.replace('USDT', '');
    return SECTOR_MAP[clean] || 'OTHER';
};

// B3 Simulation Configuration
const B3_TICKERS = [
    { s: 'PETR4', p: 38.50, v: 50000000 }, { s: 'VALE3', p: 68.20, v: 45000000 },
    { s: 'ITUB4', p: 32.10, v: 30000000 }, { s: 'BBAS3', p: 56.40, v: 25000000 },
    { s: 'BBDC4', p: 14.80, v: 28000000 }, { s: 'WEGE3', p: 36.90, v: 15000000 },
    { s: 'PRIO3', p: 45.20, v: 12000000 }, { s: 'ELET3', p: 40.10, v: 8000000 },
    { s: 'RENT3', p: 52.30, v: 9000000 },  { s: 'JBSS3', p: 22.50, v: 10000000 },
    { s: 'MGLU3', p: 2.15, v: 15000000 },  { s: 'HAPV3', p: 3.80, v: 18000000 }
];

// Helper to generate simulated candles for B3
const generateMockCandles = (basePrice: number, limit: number, intervalMinutes: number): { candles: CandleData[], volume: VolumeData[] } => {
    const candles: CandleData[] = [];
    const volume: VolumeData[] = [];
    let currentPrice = basePrice;
    let now = Math.floor(Date.now() / 1000);
    const intervalSeconds = intervalMinutes * 60;

    // Generate backwards
    for (let i = 0; i < limit; i++) {
        const time = now - (i * intervalSeconds);
        const volatility = currentPrice * 0.005; // 0.5% volatility per candle
        const change = (Math.random() - 0.5) * volatility * 2;
        
        const close = currentPrice;
        const open = currentPrice - change;
        const high = Math.max(open, close) + Math.random() * volatility;
        const low = Math.min(open, close) - Math.random() * volatility;
        
        // Unshift to put oldest first
        const volValue = Math.floor(Math.random() * 1000000) + 500000;
        const buyVol = volValue * (0.4 + Math.random() * 0.2); // Mock buy vol

        candles.unshift({ time, open, high, low, close, volume: volValue, buyVolume: buyVol });
        
        volume.unshift({
            time,
            value: volValue,
            color: close >= open ? '#26a69a' : '#ef5350'
        });

        currentPrice = open; // Simulating backwards
    }
    return { candles, volume };
};

// --- REAL-TIME SENTIMENT SERVICES ---

// 1. Global Market Sentiment (Fear & Greed Index)
export const fetchGlobalFearGreed = async (): Promise<FearGreedData | null> => {
    try {
        const response = await fetch('https://api.alternative.me/fng/?limit=30');
        if (!response.ok) throw new Error('Failed to fetch F&G');
        const data = await response.json();
        if (!data.data || data.data.length === 0) return null;
        return {
            ...data.data[0],
            history: data.data as FearGreedHistoryItem[],
        };
    } catch (e) {
        console.error("Fear & Greed Error", e);
        return null;
    }
};

// DEPRECATED: fetchOrderBookPressure
// Use calculatePressureFromCandles in logic instead

export const fetchTopPairs = async (type: 'CRYPTO' | 'B3' = 'CRYPTO'): Promise<Ticker24h[]> => {
    if (type === 'B3') {
        // Return simulated B3 Data
        return B3_TICKERS.map(t => ({
            symbol: t.s,
            lastPrice: t.p.toFixed(2),
            priceChangePercent: ((Math.random() * 4) - 2).toFixed(2), // Random daily change
            quoteVolume: t.v.toString(),
            type: 'STOCK',
            sector: 'OTHER'
        }));
    }

    // Fetch Binance Data
    try {
        const response = await fetch(`${BINANCE_BASE_URL}/ticker/24hr`);
        if (!response.ok) throw new Error('Failed to fetch tickers');
        
        const data: any[] = await response.json();
        
        const usdtPairs = data.filter((d: any) => 
            d.symbol.endsWith('USDT') && 
            !d.symbol.includes('UPUSDT') && !d.symbol.includes('DOWNUSDT')
        );

        // Map and inject Sector Data
        return usdtPairs
            .sort((a: any, b: any) => parseFloat(b.quoteVolume) - parseFloat(a.quoteVolume))
            .map((d: any) => ({
                symbol: d.symbol,
                lastPrice: d.lastPrice,
                priceChangePercent: d.priceChangePercent,
                quoteVolume: d.quoteVolume,
                type: 'CRYPTO',
                sector: getSector(d.symbol)
            }));

    } catch (error) {
        console.error("Error fetching crypto pairs:", error);
        return [];
    }
}

// Optimized Fetch Historical Data
// Default limit reduced to 1500 for instant load (enough for indicators like EMA200 + stabilization)
export const fetchHistoricalData = async (symbol: string, interval: string = '1h', totalLimit: number = 1500): Promise<{ candles: CandleData[], volume: VolumeData[] }> => {
  const cacheKey = `${symbol}-${interval}-${totalLimit}`;
  const now = Date.now();

  // L1: memória
  if (MEMORY_CACHE.has(cacheKey)) {
      const cached = MEMORY_CACHE.get(cacheKey)!;
      if (now - cached.timestamp < CACHE_DURATION_MS) {
          return cached.data;
      }
  }

  // L2: IndexedDB (persiste entre recarregamentos)
  const idbCached = await idbGet<{ candles: CandleData[], volume: VolumeData[] }>(cacheKey);
  if (idbCached) {
      MEMORY_CACHE.set(cacheKey, { timestamp: now, data: idbCached });
      return idbCached;
  }

  // Check if it's a B3 Asset (Length < 6 usually or in our list)
  const isB3 = B3_TICKERS.find(t => t.s === symbol);
  
  if (isB3) {
      // Simulate B3 History
      const intervalMap: Record<string, number> = { 
          '1m': 1, '5m': 5, '15m': 15, '1h': 60, '4h': 240, '1d': 1440,
          '1w': 10080, '1M': 43200 
      };
      const data = generateMockCandles(isB3.p, totalLimit, intervalMap[interval] || 60);
      MEMORY_CACHE.set(cacheKey, { timestamp: now, data });
      return data;
  }

  // Binance Logic with Pagination
  let allCandles: CandleData[] = [];
  let allVolume: VolumeData[] = [];
  let currentEndTime: number | null = null;
  let fetchedCount = 0;

  // Optimized loop: 1500 limit usually takes just 2 requests (1000 + 500)
  while (fetchedCount < totalLimit) {
      const limitPerCall = 1000;
      let query = `${BINANCE_BASE_URL}/klines?symbol=${symbol.toUpperCase()}&interval=${interval}&limit=${limitPerCall}`;
      if (currentEndTime) {
          query += `&endTime=${currentEndTime}`;
      }

      try {
          const response = await fetch(query);
          if (!response.ok) break;
          const data = await response.json();
          
          if (!Array.isArray(data) || data.length === 0) break;

          const candles: CandleData[] = [];
          const volume: VolumeData[] = [];

          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          data.forEach((d: any) => {
              const time = d[0] / 1000;
              const open = parseFloat(d[1]);
              const close = parseFloat(d[4]);
              const vol = parseFloat(d[5]);
              const buyVol = parseFloat(d[9]); // Taker buy base asset volume

              candles.push({ 
                  time, open, high: parseFloat(d[2]), low: parseFloat(d[3]), close,
                  volume: vol,
                  buyVolume: buyVol 
              });
              volume.push({ time, value: vol, color: close >= open ? '#26a69a' : '#ef5350' });
          });

          // Prepend new batch (fetching backwards)
          allCandles = [...candles, ...allCandles];
          allVolume = [...volume, ...allVolume];
          
          fetchedCount += candles.length;
          currentEndTime = data[0][0] - 1;

          if (data.length < limitPerCall) break; // End of history reached

      } catch (error) {
          console.error("Error fetching history chunk:", error);
          break;
      }
  }

  const result = { candles: allCandles, volume: allVolume };
  // L1: memória
  MEMORY_CACHE.set(cacheKey, { timestamp: now, data: result });
  // L2: IndexedDB (async, não bloqueia o retorno)
  idbSet(cacheKey, result);

  return result;
};

// New Function for Matrix Scanner (Lightweight fetch for multiple TFs)
// INCREASED LIMIT TO 88 to allow TRIX and EMA50 to stabilize correctly
export const fetchMultiFrameData = async (symbol: string, intervals: string[]): Promise<Record<string, CandleData[]>> => {
    const results: Record<string, CandleData[]> = {};
    
    await Promise.all(intervals.map(async (interval) => {
        // We need enough candles for TRIX (EMA of EMA of EMA) to settle. 88 is safer than 50.
        const { candles } = await fetchHistoricalData(symbol, interval, 88);
        results[interval] = candles;
    }));

    return results;
};


// WebSocket or Mock Socket
export const connectMarketStream = (symbol: string, interval: string, onMessage: (candle: CandleData, volume: VolumeData) => void): { close: () => void } => {
  const isB3 = B3_TICKERS.find(t => t.s === symbol);

  if (isB3) {
      // MOCK WEBSOCKET FOR B3
      let currentPrice = isB3.p;
      const intervalId = setInterval(() => {
          // Brownian motion simulation
          const volatility = currentPrice * 0.0005; 
          const change = (Math.random() - 0.5) * volatility;
          currentPrice += change;
          
          const now = Math.floor(Date.now() / 1000);
          const tickCandle: CandleData = {
              time: now, 
              open: currentPrice - (Math.random() * 0.05),
              high: currentPrice + (Math.random() * 0.05),
              low: currentPrice - (Math.random() * 0.05),
              close: currentPrice
          };
          const tickVol: VolumeData = {
              time: now,
              value: Math.random() * 1000,
              color: change > 0 ? '#26a69a' : '#ef5350'
          };
          onMessage(tickCandle, tickVol);
      }, 2000); 

      return { close: () => clearInterval(intervalId) };
  }

  // REAL BINANCE WEBSOCKET com reconnect automático
  let ws: WebSocket;
  let closed = false;
  let retryDelay = 1000;

  const connect = () => {
      if (closed) return;
      ws = new WebSocket(`${BINANCE_WS_URL}/${symbol.toLowerCase()}@kline_${interval}`);

      ws.onmessage = (event) => {
          retryDelay = 1000; // reset delay on successful message
          const message: BinanceWssMessage = JSON.parse(event.data);
          const k = message.k;
          const open = parseFloat(k.o);
          const close = parseFloat(k.c);
          const vol = parseFloat(k.v);
          const buyVol = parseFloat(k.V);
          onMessage(
              { time: k.t / 1000, open, high: parseFloat(k.h), low: parseFloat(k.l), close, volume: vol, buyVolume: buyVol },
              { time: k.t / 1000, value: vol, color: close >= open ? '#26a69a' : '#ef5350' }
          );
      };

      ws.onclose = () => {
          if (closed) return;
          // Exponential backoff: 1s, 2s, 4s, 8s, max 30s
          setTimeout(() => { retryDelay = Math.min(retryDelay * 2, 30000); connect(); }, retryDelay);
      };

      ws.onerror = () => ws.close(); // dispara onclose que faz o reconnect
  };

  connect();

  return { close: () => {
      closed = true;
      if (ws) {
          // Remove handlers before closing to prevent "Ping received after close" and spurious reconnects
          ws.onclose = null;
          ws.onerror = null;
          ws.onmessage = null;
          if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
              ws.close();
          }
      }
  } };
};

// ─── MARKET DATA — substitui CoinGecko ───────────────────────────────────────

let _marketDataCache: { data: Record<string, { volume24h: number; priceChangePct: number; marketCapProxy: number }>; ts: number } | null = null;
const MARKET_DATA_TTL = 60_000;

export async function fetchBinanceMarketData(
    symbols: string[]
): Promise<Record<string, { volume24h: number; priceChangePct: number; marketCapProxy: number }>> {
    const now = Date.now();
    if (_marketDataCache && now - _marketDataCache.ts < MARKET_DATA_TTL) {
        const cached = _marketDataCache.data;
        return Object.fromEntries(symbols.filter(s => s in cached).map(s => [s, cached[s]]));
    }
    try {
        const res = await fetch('https://fapi.binance.com/fapi/v1/ticker/24hr');
        if (!res.ok) return {};
        const list = await res.json() as Array<{ symbol: string; quoteVolume: string; priceChangePercent: string }>;
        const full: Record<string, { volume24h: number; priceChangePct: number; marketCapProxy: number }> = {};
        for (const item of list) {
            full[item.symbol] = {
                volume24h: parseFloat(item.quoteVolume),
                priceChangePct: parseFloat(item.priceChangePercent),
                marketCapProxy: parseFloat(item.quoteVolume),
            };
        }
        _marketDataCache = { data: full, ts: now };
        return Object.fromEntries(symbols.filter(s => s in full).map(s => [s, full[s]]));
    } catch { return {}; }
};