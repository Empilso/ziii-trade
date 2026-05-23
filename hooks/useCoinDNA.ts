// Gerencia perfis de DNA para cada moeda
// Calcula, persiste em IndexedDB e fornece via React

import { useState, useEffect, useCallback, useRef } from 'react';
import { CoinDNA, calculateCoinDNA, SignalPerformanceEntry } from '../utils/coinDna';
import { fetchDNAData } from './useLongHistory';
import { idb } from '../services/idbCache';

const DNA_REBUILD_INTERVAL_MS = 24 * 60 * 60 * 1000; // recalcula a cada 24h

// BTC candles em 1d para calcular beta — carregados uma vez globalmente
let btcCandlesCache: any[] = [];

const loadBTCCandles = async () => {
    if (btcCandlesCache.length > 0) return btcCandlesCache;
    const resp = await fetch(
        'https://api.binance.com/api/v3/klines?symbol=BTCUSDT&interval=1d&limit=90'
    );
    if (!resp.ok) return [];
    const raw = await resp.json() as any[][];
    btcCandlesCache = raw.map(k => ({
        time: Math.floor(parseInt(k[0]) / 1000),
        open: parseFloat(k[1]), high: parseFloat(k[2]),
        low: parseFloat(k[3]),  close: parseFloat(k[4]),
    }));
    return btcCandlesCache;
};

// Busca market cap da CoinGecko (gratuito, sem key)
const fetchMarketData = async (symbol: string): Promise<{ marketCapUSD: number; volume24hUSD: number; listingDate?: number }> => {
    try {
        const coin = symbol.replace('USDT', '').toLowerCase();
        const resp = await fetch(
            `https://api.coingecko.com/api/v3/coins/${coin}?localization=false&tickers=false&community_data=false&developer_data=false`,
            { headers: { Accept: 'application/json' } }
        );
        if (!resp.ok) return { marketCapUSD: 0, volume24hUSD: 0 };
        const data = await resp.json();
        return {
            marketCapUSD: data.market_data?.market_cap?.usd ?? 0,
            volume24hUSD: data.market_data?.total_volume?.usd ?? 0,
            listingDate: data.genesis_date ? new Date(data.genesis_date).getTime() : undefined,
        };
    } catch {
        return { marketCapUSD: 0, volume24hUSD: 0 };
    }
};

// ─── HOOK ─────────────────────────────────────────────────────────────────────

export const useCoinDNA = () => {
    const [profiles, setProfiles] = useState<Record<string, CoinDNA>>({});
    const [loading, setLoading] = useState<Record<string, boolean>>({});
    const [progress, setProgress] = useState<Record<string, { pct: number; msg: string }>>({});
    const calculatingRef = useRef<Set<string>>(new Set());

    // Carrega todos os perfis salvos ao iniciar
    useEffect(() => {
        idb.dna.getAll<CoinDNA>().then(all => {
            const map: Record<string, CoinDNA> = {};
            for (const dna of all) map[dna.symbol] = dna;
            setProfiles(map);
        });
    }, []);

    const buildDNA = useCallback(async (symbol: string): Promise<CoinDNA | null> => {
        if (calculatingRef.current.has(symbol)) return null;
        calculatingRef.current.add(symbol);
        setLoading(p => ({ ...p, [symbol]: true }));

        try {
            const setProgress_ = (pct: number, msg: string) =>
                setProgress(p => ({ ...p, [symbol]: { pct, msg } }));

            setProgress_(0, 'Buscando dados históricos...');
            const [candles, btcCandles, mktData] = await Promise.all([
                fetchDNAData(symbol, setProgress_),
                loadBTCCandles(),
                fetchMarketData(symbol),
            ]);

            setProgress_(95, 'Calculando DNA...');
            const dna = calculateCoinDNA(
                symbol, candles, btcCandles,
                mktData.marketCapUSD, mktData.volume24hUSD, mktData.listingDate
            );

            // Preserva a performance histórica de sinais se já existia
            const existing = profiles[symbol];
            if (existing?.signalPerformance) {
                dna.signalPerformance = existing.signalPerformance;
            }

            await idb.dna.set(`dna_${symbol}`, dna);
            setProfiles(p => ({ ...p, [symbol]: dna }));
            setProgress_(100, 'DNA calculado');
            return dna;
        } catch (e) {
            console.warn(`DNA build error for ${symbol}`, e);
            return null;
        } finally {
            calculatingRef.current.delete(symbol);
            setLoading(p => { const n = { ...p }; delete n[symbol]; return n; });
        }
    }, [profiles]);

    const getDNA = useCallback(async (symbol: string): Promise<CoinDNA | null> => {
        // 1. Verifica memória
        const existing = profiles[symbol];
        if (existing && Date.now() - existing.lastCalculated < DNA_REBUILD_INTERVAL_MS) return existing;

        // 2. Verifica IndexedDB
        const cached = await idb.dna.get<CoinDNA>(`dna_${symbol}`);
        if (cached && Date.now() - cached.lastCalculated < DNA_REBUILD_INTERVAL_MS) {
            setProfiles(p => ({ ...p, [symbol]: cached }));
            return cached;
        }

        // 3. Recalcula
        return buildDNA(symbol);
    }, [profiles, buildDNA]);

    // Atualiza performance de sinais a partir do Signal Database
    const updateSignalPerformance = useCallback(async (symbol: string, entry: SignalPerformanceEntry) => {
        const dna = profiles[symbol];
        if (!dna) return;
        const updated: CoinDNA = {
            ...dna,
            signalPerformance: { ...dna.signalPerformance, [entry.key]: entry },
        };
        setProfiles(p => ({ ...p, [symbol]: updated }));
        await idb.dna.set(`dna_${symbol}`, updated);
    }, [profiles]);

    return { profiles, loading, progress, getDNA, buildDNA, updateSignalPerformance };
};
