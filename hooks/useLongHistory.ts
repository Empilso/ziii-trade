// Fetch paginado de dados históricos longos da Binance
// Supera o limite de 1500 candles fazendo múltiplas chamadas com startTime/endTime

import { CandleData, VolumeData } from '../types';
import { idb } from '../services/idbCache';

const BINANCE_BASE = 'https://api.binance.com/api/v3';
const BATCH_SIZE = 1000; // candles por chamada API

// minutos por intervalo
const TF_MINUTES: Record<string, number> = {
    '1m': 1, '3m': 3, '5m': 5, '15m': 15, '30m': 30,
    '1h': 60, '2h': 120, '4h': 240, '6h': 360, '12h': 720, '1d': 1440,
};

interface LongHistoryResult {
    candles: CandleData[];
    volume: VolumeData[];
    fromDate: Date;
    toDate: Date;
    totalCandles: number;
}

const parseKlines = (raw: any[][]): { candles: CandleData[]; volume: VolumeData[] } => {
    const candles: CandleData[] = [];
    const volume: VolumeData[] = [];
    for (const k of raw) {
        const open = parseFloat(k[1]);
        const high = parseFloat(k[2]);
        const low = parseFloat(k[3]);
        const close = parseFloat(k[4]);
        const vol = parseFloat(k[5]);
        const buyVol = parseFloat(k[9]);
        const time = Math.floor(parseInt(k[0]) / 1000);
        candles.push({ time, open, high, low, close, volume: vol, buyVolume: buyVol });
        volume.push({ time, value: vol, color: close >= open ? '#089981' : '#F23645' });
    }
    return { candles, volume };
};

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

/**
 * Busca N dias de dados históricos para um símbolo/timeframe.
 * Faz quantas chamadas de API forem necessárias com rate limiting gentil.
 * Cache em IndexedDB com TTL de 24h.
 */
export const fetchLongHistory = async (
    symbol: string,
    interval: string,
    targetDays: number,
    onProgress?: (pct: number, msg: string) => void
): Promise<LongHistoryResult> => {
    const cacheKey = `long_${symbol}_${interval}_${targetDays}d`;
    const cached = await idb.dna.get<LongHistoryResult>(cacheKey);
    if (cached) {
        onProgress?.(100, 'Carregado do cache');
        return cached;
    }

    const tfMinutes = TF_MINUTES[interval] ?? 60;
    const totalMinutes = targetDays * 24 * 60;
    const totalCandlesNeeded = Math.ceil(totalMinutes / tfMinutes);
    const batchCount = Math.ceil(totalCandlesNeeded / BATCH_SIZE);

    const endTime = Date.now();
    const startTime = endTime - targetDays * 24 * 60 * 60 * 1000;

    const allCandles: CandleData[] = [];
    const allVolume: VolumeData[] = [];

    let currentStart = startTime;

    for (let batch = 0; batch < batchCount; batch++) {
        try {
            onProgress?.(
                Math.round((batch / batchCount) * 90),
                `Buscando ${symbol} ${interval} — lote ${batch + 1}/${batchCount}...`
            );

            const url = `${BINANCE_BASE}/klines?symbol=${symbol}&interval=${interval}&startTime=${currentStart}&limit=${BATCH_SIZE}`;
            const resp = await fetch(url);
            if (!resp.ok) break;
            const raw = await resp.json() as any[][];
            if (!raw.length) break;

            const { candles, volume } = parseKlines(raw);
            allCandles.push(...candles);
            allVolume.push(...volume);

            // Próximo batch começa após o último timestamp
            const lastKlineTime = parseInt(raw[raw.length - 1][0]);
            currentStart = lastKlineTime + tfMinutes * 60 * 1000;

            if (raw.length < BATCH_SIZE) break; // Chegou ao fim dos dados disponíveis

            // Rate limiting gentil: 300ms entre chamadas (100 req/min)
            await sleep(300);
        } catch (e) {
            console.warn(`Long history fetch error ${symbol} ${interval} batch ${batch}`, e);
            break;
        }
    }

    // Deduplica por timestamp (pode haver sobreposição entre batches)
    const seen = new Set<number>();
    const uniqueCandles = allCandles.filter(c => { if (seen.has(c.time)) return false; seen.add(c.time); return true; });
    uniqueCandles.sort((a, b) => a.time - b.time);

    const uniqueVolume = allVolume.filter((_, i) => !seen.has(allVolume[i].time) ? false : true);

    const result: LongHistoryResult = {
        candles: uniqueCandles,
        volume: uniqueCandles.map(c => ({
            time: c.time,
            value: c.volume ?? 0,
            color: c.close >= c.open ? '#089981' : '#F23645',
        })),
        fromDate: new Date(uniqueCandles[0]?.time ? uniqueCandles[0].time * 1000 : startTime),
        toDate: new Date(uniqueCandles[uniqueCandles.length - 1]?.time
            ? uniqueCandles[uniqueCandles.length - 1].time * 1000 : endTime),
        totalCandles: uniqueCandles.length,
    };

    onProgress?.(100, `${uniqueCandles.length} candles carregados`);

    // Salva em IndexedDB (TTL 24h definido no idbCache)
    await idb.dna.set(cacheKey, result);

    return result;
};

/**
 * Busca dados multi-TF para calcular o DNA da moeda.
 * Estratégia de cobertura por TF:
 * - 1d: 2 anos (mercado tem memória longa em 1d)
 * - 4h: 6 meses
 * - 1h: 90 dias
 */
export const fetchDNAData = async (
    symbol: string,
    onProgress?: (pct: number, msg: string) => void
): Promise<{ '1h': CandleData[]; '4h': CandleData[]; '1d': CandleData[] }> => {
    onProgress?.(0, `Iniciando DNA de ${symbol}...`);

    const [daily, h4, h1] = await Promise.all([
        fetchLongHistory(symbol, '1d', 730, (p, m) => onProgress?.(p * 0.4, m)),
        fetchLongHistory(symbol, '4h', 180, (p, m) => onProgress?.(40 + p * 0.3, m)),
        fetchLongHistory(symbol, '1h', 90,  (p, m) => onProgress?.(70 + p * 0.3, m)),
    ]);

    return {
        '1d': daily.candles,
        '4h': h4.candles,
        '1h': h1.candles,
    };
};
