// Serviço leve para buscar OHLCV da Binance com cache IDB (TTL 15min)
// Rate-limited: delay de 200ms entre requests em série

import { idb } from './idbCache';
import type { OHLCVPoint } from '../config/leadLagConfig';

const BASE_SPOT = 'https://api.binance.com/api/v3';
const BASE_PERP = 'https://fapi.binance.com/fapi/v1';
const BASE = BASE_SPOT; // compatibilidade retroativa

function parseKlines(raw: number[][]): OHLCVPoint[] {
    return raw.map((k, i) => {
        const close = parseFloat(k[4] as unknown as string);
        const prevClose = i > 0 ? parseFloat(raw[i - 1][4] as unknown as string) : close;
        return {
            time: Math.floor((k[0] as number) / 1000),
            open:   parseFloat(k[1] as unknown as string),
            high:   parseFloat(k[2] as unknown as string),
            low:    parseFloat(k[3] as unknown as string),
            close,
            volume: parseFloat(k[5] as unknown as string),
            returns: i === 0 ? 0 : close / prevClose - 1,
        };
    });
}

export async function fetchOHLCV(
    symbol: string,
    interval: string,
    limit: number,
    useCache = true,
    market: 'SPOT' | 'PERP' = 'SPOT',
): Promise<OHLCVPoint[]> {
    const base = market === 'PERP' ? BASE_PERP : BASE_SPOT;
    const cacheKey = `ohlcv_${market}_${symbol}_${interval}_${limit}`;

    if (useCache) {
        const cached = await idb.leadlag.get<OHLCVPoint[]>(cacheKey);
        if (cached && cached.length > 0) return cached;
    }

    const resp = await fetch(
        `${base}/klines?symbol=${encodeURIComponent(symbol)}&interval=${interval}&limit=${limit}`,
    );
    if (!resp.ok) throw new Error(`OHLCV ${symbol}: HTTP ${resp.status}`);

    const raw: number[][] = await resp.json();
    const points = parseKlines(raw);
    await idb.leadlag.set(cacheKey, points);
    return points;
}

export async function fetchMultipleOHLCV(
    symbols: string[],
    interval: string,
    limit: number,
    opts: { useCache?: boolean; onProgress?: (done: number, total: number, current: string) => void; market?: 'SPOT' | 'PERP' } = {},
): Promise<Map<string, OHLCVPoint[]>> {
    const { useCache = true, onProgress, market = 'SPOT' } = opts;
    const result = new Map<string, OHLCVPoint[]>();

    for (let i = 0; i < symbols.length; i++) {
        const sym = symbols[i];
        try {
            const data = await fetchOHLCV(sym, interval, limit, useCache, market);
            result.set(sym, data);
        } catch (err) {
            console.warn(`[binanceOHLCV] Falha em ${sym}:`, err);
        }
        onProgress?.(i + 1, symbols.length, sym);
        // respeita rate-limit da Binance (1200 req/min = ~50ms mínimo, usamos 200ms)
        if (i < symbols.length - 1) await new Promise(r => setTimeout(r, 200));
    }
    return result;
}
