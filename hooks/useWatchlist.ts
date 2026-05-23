import { useState, useCallback, useMemo } from 'react';
import { fetchTopPairs, Ticker24h } from '../services/binanceService';

type WatchlistFilter = 'ALL' | 'GAINERS' | 'LOSERS' | 'VOL' | 'AI' | 'DEFI' | 'L1' | 'GAMING' | 'MEME';
type MarketType = 'CRYPTO' | 'B3';

interface TrendInfo {
    hotSector: string;
    hotSectorChange: number;
}

export const useWatchlist = () => {
    const [watchlist, setWatchlist] = useState<Ticker24h[]>([]);
    const [watchlistFilter, setWatchlistFilter] = useState<WatchlistFilter>('ALL');
    const [marketType, setMarketType] = useState<MarketType>('CRYPTO');
    const [trendInfo, setTrendInfo] = useState<TrendInfo | null>(null);
    const [searchTerm, setSearchTerm] = useState('');
    const [isLoading, setIsLoading] = useState(false);

    const loadWatchlist = useCallback(async (type: MarketType = marketType) => {
        setIsLoading(true);
        try {
            const pairs = await fetchTopPairs(type);
            setWatchlist(pairs);

            // Cálculo de tendência de setor
            if (type === 'CRYPTO') {
                const sectors: Record<string, number[]> = {
                    'AI': [], 'DEFI': [], 'L1': [], 'GAMING': [], 'MEME': []
                };

                pairs.forEach(p => {
                    if (p.sector && sectors[p.sector]) {
                        sectors[p.sector].push(parseFloat(p.priceChangePercent));
                    }
                });

                let bestSector = '';
                let bestChange = -999;

                Object.keys(sectors).forEach(sec => {
                    const vals = sectors[sec];
                    if (vals.length > 0) {
                        const avg = vals.reduce((a, b) => a + b, 0) / vals.length;
                        if (avg > bestChange) {
                            bestChange = avg;
                            bestSector = sec;
                        }
                    }
                });

                if (bestSector) {
                    setTrendInfo({ hotSector: bestSector, hotSectorChange: bestChange });
                }
            }
        } catch (error) {
            console.error('Erro ao carregar watchlist:', error);
        } finally {
            setIsLoading(false);
        }
    }, [marketType]);

    const filteredWatchlist = useMemo(() => {
        let list = watchlist;

        // Filtro de busca
        if (searchTerm) {
            list = list.filter(item =>
                item.symbol.toLowerCase().includes(searchTerm.toLowerCase())
            );
        }

        // Filtro por setor
        if (!['ALL', 'GAINERS', 'LOSERS', 'VOL'].includes(watchlistFilter)) {
            list = list.filter(item => item.sector === watchlistFilter);
        }

        // Ordenação
        if (watchlistFilter === 'GAINERS') {
            return [...list].sort((a, b) =>
                parseFloat(b.priceChangePercent) - parseFloat(a.priceChangePercent)
            );
        }
        if (watchlistFilter === 'LOSERS') {
            return [...list].sort((a, b) =>
                parseFloat(a.priceChangePercent) - parseFloat(b.priceChangePercent)
            );
        }

        return list;
    }, [watchlist, searchTerm, watchlistFilter]);

    return {
        watchlist,
        filteredWatchlist,
        watchlistFilter,
        setWatchlistFilter,
        marketType,
        setMarketType,
        trendInfo,
        searchTerm,
        setSearchTerm,
        isLoading,
        loadWatchlist
    };
};

export default useWatchlist;
export type { WatchlistFilter, MarketType, TrendInfo };
