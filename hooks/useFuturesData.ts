// Hook reativo: polling de funding/OI para múltiplos símbolos da watchlist
// Atualiza a cada 5 minutos. Usa idbCache (TTL 10min) para evitar refetch desnecessário.

import { useState, useEffect, useRef, useCallback } from 'react';
import { fetchFundingRate, fetchOpenInterest, FundingRate, OpenInterest } from '../services/futuresService';
import { idb } from '../services/idbCache';

export interface FuturesSummary {
    symbol: string;
    fundingRate: number;
    fundingSignal: FundingRate['signal'];
    oiUSD: number;
    oiChange24h: number;
    oiSignal: OpenInterest['signal'];
    lastUpdated: number;
}

const POLL_INTERVAL = 5 * 60 * 1000; // 5 minutos
const BATCH_SIZE = 3;
const BATCH_DELAY = 500; // ms entre batches — respeita rate limit

export const useFuturesData = (symbols: string[]) => {
    const [data, setData] = useState<Record<string, FuturesSummary>>({});
    const [loading, setLoading] = useState(false);
    const abortRef = useRef(false);

    const fetchBatch = useCallback(async (syms: string[]) => {
        abortRef.current = false;
        setLoading(true);

        for (let i = 0; i < syms.length; i += BATCH_SIZE) {
            if (abortRef.current) break;
            const batch = syms.slice(i, i + BATCH_SIZE);

            await Promise.allSettled(batch.map(async (symbol) => {
                const cacheKey = `futures_${symbol}`;
                const cached = await idb.macro.get<FuturesSummary>(cacheKey);
                // idb.macro já aplica TTL de 10min internamente — se retornou, está válido
                if (cached) {
                    setData(prev => ({ ...prev, [symbol]: cached }));
                    return;
                }

                try {
                    const [fr, oi] = await Promise.allSettled([
                        fetchFundingRate(symbol),
                        fetchOpenInterest(symbol),
                    ]);

                    const summary: FuturesSummary = {
                        symbol,
                        fundingRate: fr.status === 'fulfilled' ? fr.value.fundingRate : 0,
                        fundingSignal: fr.status === 'fulfilled' ? fr.value.signal : 'NEUTRAL',
                        oiUSD: oi.status === 'fulfilled' ? oi.value.oiUSD : 0,
                        oiChange24h: oi.status === 'fulfilled' ? oi.value.oiChange24h : 0,
                        oiSignal: oi.status === 'fulfilled' ? oi.value.signal : 'NEUTRAL',
                        lastUpdated: Date.now(),
                    };

                    await idb.macro.set(cacheKey, summary);
                    setData(prev => ({ ...prev, [symbol]: summary }));
                } catch { /* símbolo sem futuros — ignora */ }
            }));

            if (i + BATCH_SIZE < syms.length) {
                await new Promise(r => setTimeout(r, BATCH_DELAY));
            }
        }

        setLoading(false);
    }, []);

    useEffect(() => {
        if (symbols.length === 0) return;
        fetchBatch(symbols);
        const timer = setInterval(() => fetchBatch(symbols), POLL_INTERVAL);
        return () => {
            abortRef.current = true;
            clearInterval(timer);
        };
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [symbols.slice(0, 20).join(',')]); // dep estável — só reage se os primeiros 20 mudarem

    return { data, loading, refresh: () => fetchBatch(symbols) };
};
