import React, { useState, useMemo } from 'react';

interface MarketItem {
    symbol: string;
    lastPrice: string;
    priceChangePercent: string;
    quoteVolume: string; // Para ordenar por volume se necessário
}

interface MobileMarketListProps {
    markets: MarketItem[];
    onSelect: (symbol: string) => void;
    activeSymbol: string;
    openTradeSymbols?: string[];
}

const MobileMarketList: React.FC<MobileMarketListProps> = ({
    markets,
    onSelect,
    activeSymbol,
    openTradeSymbols = []
}) => {
    const [search, setSearch] = useState('');
    const [sortBy, setSortBy] = useState<'symbol' | 'price' | 'change' | 'volume'>('volume');
    const [sortDesc, setSortDesc] = useState(true);

    const filteredAndSorted = useMemo(() => {
        let items = markets.filter(m =>
            m.symbol.toLowerCase().includes(search.toLowerCase())
        );

        return items.sort((a, b) => {
            let valA: any, valB: any;

            switch (sortBy) {
                case 'symbol':
                    valA = a.symbol;
                    valB = b.symbol;
                    break;
                case 'price':
                    valA = parseFloat(a.lastPrice);
                    valB = parseFloat(b.lastPrice);
                    break;
                case 'change':
                    valA = parseFloat(a.priceChangePercent);
                    valB = parseFloat(b.priceChangePercent);
                    break;
                case 'volume':
                    valA = parseFloat(a.quoteVolume);
                    valB = parseFloat(b.quoteVolume);
                    break;
            }

            if (valA < valB) return sortDesc ? 1 : -1;
            if (valA > valB) return sortDesc ? -1 : 1;
            return 0;
        });
    }, [markets, search, sortBy, sortDesc]);

    const handleSort = (field: 'symbol' | 'price' | 'change' | 'volume') => {
        if (sortBy === field) {
            setSortDesc(!sortDesc);
        } else {
            setSortBy(field);
            setSortDesc(true); // Default desc for new sort
        }
    };

    return (
        <div className="flex flex-col h-full bg-bg-panel">
            {/* Search & Filter Header */}
            <div className="p-3 border-b border-border sticky top-0 bg-bg-panel z-10">
                <input
                    type="text"
                    placeholder="Buscar Moeda"
                    value={search}
                    onChange={e => setSearch(e.target.value)}
                    className="w-full bg-bg-active text-text px-4 py-2 rounded-lg text-sm focus:outline-none focus:ring-1 focus:ring-[#F0B90B] placeholder-gray-500"
                />

                {/* Sort Chips */}
                <div className="flex gap-2 mt-3 overflow-x-auto no-scrollbar pb-1">
                    {[
                        { id: 'volume', label: 'Vol' },
                        { id: 'change', label: 'Var%' },
                        { id: 'price', label: 'Preço' },
                        { id: 'symbol', label: 'Nome' },
                    ].map((opt) => (
                        <button
                            key={opt.id}
                            onClick={() => handleSort(opt.id as any)}
                            className={`px-3 py-1 rounded text-xs font-medium whitespace-nowrap transition-colors ${sortBy === opt.id
                                    ? 'bg-bg-active text-[#EAECEF]'
                                    : 'text-[#848E9C] hover:text-[#EAECEF]'
                                }`}
                        >
                            {opt.label} {sortBy === opt.id && (sortDesc ? '↓' : '↑')}
                        </button>
                    ))}
                </div>
            </div>

            {/* List */}
            <div className="flex-1 overflow-y-auto">
                {filteredAndSorted.map(item => {
                    const price = parseFloat(item.lastPrice);
                    const change = parseFloat(item.priceChangePercent);
                    const isPositive = change >= 0;
                    const isOpenTrade = openTradeSymbols.includes(item.symbol);

                    return (
                        <div
                            key={item.symbol}
                            onClick={() => onSelect(item.symbol)}
                            className={`flex items-center justify-between p-3 border-b border-border active:bg-bg-active transition-colors ${activeSymbol === item.symbol ? 'bg-bg-active' : ''
                                } ${isOpenTrade ? 'bg-[#C6FF00]/10 border-l-2 border-l-[#C6FF00]' : ''}`}
                        >
                            <div className="flex flex-col">
                                <span className="text-sm font-bold text-[#EAECEF]">
                                    {item.symbol.replace('USDT', '')}
                                    <span className="text-xs text-[#848E9C] font-normal ml-1">/USDT</span>
                                </span>
                                <span className="text-xs text-[#848E9C]">Vol: {(parseFloat(item.quoteVolume) / 1000000).toFixed(1)}M</span>
                            </div>

                            <div className="flex flex-col items-end">
                                <span className="text-sm font-medium text-[#EAECEF]">{price.toFixed(price < 1 ? 5 : 2)}</span>
                                <span
                                    className={`text-xs px-2 py-0.5 rounded flex items-center justify-center min-w-[60px] ${isPositive
                                            ? 'bg-[#0ECB81] text-text-bright'
                                            : 'bg-[#F6465D] text-text-bright'
                                        }`}
                                >
                                    {isPositive ? '+' : ''}{change.toFixed(2)}%
                                </span>
                            </div>
                        </div>
                    );
                })}

                {filteredAndSorted.length === 0 && (
                    <div className="p-8 text-center text-[#848E9C] text-sm">
                        Nenhum mercado encontrado.
                    </div>
                )}
            </div>
        </div>
    );
};

export default MobileMarketList;
