import React, { useRef, useEffect } from 'react';
import { Ticker24h } from '../services/binanceService';

interface QuickSearchModalProps {
    visible: boolean;
    searchTerm: string;
    onSearchTermChange: (term: string) => void;
    onClose: () => void;
    watchlist: Ticker24h[];
    onSelectSymbol: (symbol: string) => void;
}

const QuickSearchModal: React.FC<QuickSearchModalProps> = ({
    visible,
    searchTerm,
    onSearchTermChange,
    onClose,
    watchlist,
    onSelectSymbol
}) => {
    const inputRef = useRef<HTMLInputElement>(null);

    useEffect(() => {
        if (visible && inputRef.current) {
            inputRef.current.focus();
        }
    }, [visible]);

    const getResults = () => {
        if (!searchTerm) return [];
        return watchlist
            .filter(item => item.symbol.toLowerCase().includes(searchTerm.toLowerCase()))
            .slice(0, 10);
    };

    const results = getResults();

    const handleKeyDown = (e: React.KeyboardEvent) => {
        if (e.key === 'Escape') {
            onClose();
        } else if (e.key === 'Enter' && results.length > 0) {
            onSelectSymbol(results[0].symbol);
        }
    };

    if (!visible) return null;

    return (
        <div
            className="fixed inset-0 bg-black/60 z-50 flex items-start justify-center pt-20"
            onClick={onClose}
        >
            <div
                className="bg-[#1e222d] border border-tvBorder rounded-xl w-full max-w-lg shadow-2xl overflow-hidden animate-fade-in"
                onClick={(e) => e.stopPropagation()}
            >
                <div className="flex items-center border-b border-tvBorder px-4 py-3 gap-2">
                    <svg className="w-5 h-5 text-tvTextMuted" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
                    </svg>
                    <input
                        ref={inputRef}
                        type="text"
                        value={searchTerm}
                        onChange={(e) => onSearchTermChange(e.target.value)}
                        onKeyDown={handleKeyDown}
                        placeholder="Buscar símbolo..."
                        className="flex-1 bg-transparent text-white text-sm outline-none font-mono"
                    />
                    <span className="text-[10px] text-tvTextMuted bg-[#131722] px-1.5 py-0.5 rounded">ESC</span>
                </div>
                <div className="max-h-72 overflow-y-auto">
                    {results.length > 0 ? (
                        results.map((item, idx) => (
                            <div
                                key={item.symbol}
                                onClick={() => onSelectSymbol(item.symbol)}
                                className={`flex items-center justify-between px-4 py-2.5 cursor-pointer hover:bg-[#2a2e39] ${idx === 0 ? 'bg-[#2a2e39]' : ''}`}
                            >
                                <div className="flex items-center gap-2">
                                    <span className="font-bold text-sm text-white font-mono">{item.symbol.replace('USDT', '')}</span>
                                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-[#131722] text-tvTextMuted">{item.type}</span>
                                </div>
                                <div className="flex items-center gap-3">
                                    <span className="text-xs font-mono text-white">${parseFloat(item.lastPrice).toFixed(2)}</span>
                                    <span className={`text-xs font-mono ${parseFloat(item.priceChangePercent) >= 0 ? 'text-tvGreen' : 'text-tvRed'}`}>
                                        {parseFloat(item.priceChangePercent) >= 0 ? '+' : ''}{parseFloat(item.priceChangePercent).toFixed(2)}%
                                    </span>
                                </div>
                            </div>
                        ))
                    ) : (
                        <div className="text-center py-8 text-tvTextMuted text-sm">
                            {searchTerm ? 'Nenhum resultado encontrado' : 'Digite para buscar...'}
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
};

export default QuickSearchModal;
