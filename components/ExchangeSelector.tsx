import React from 'react';
import { ExchangeType, AVAILABLE_EXCHANGES } from '../services/exchangeManager';

interface ExchangeSelectorProps {
    selectedExchange: ExchangeType;
    onExchangeChange: (exchange: ExchangeType) => void;
    isLoading?: boolean;
}

const ExchangeSelector: React.FC<ExchangeSelectorProps> = ({
    selectedExchange,
    onExchangeChange,
    isLoading = false
}) => {
    return (
        <div className="flex items-center gap-1 bg-bg-panel rounded-lg p-1 border border-border">
            {AVAILABLE_EXCHANGES.map(exchange => (
                <button
                    key={exchange.id}
                    onClick={() => onExchangeChange(exchange.id)}
                    disabled={isLoading}
                    className={`
                        flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium
                        transition-all duration-200 ease-out
                        ${selectedExchange === exchange.id
                            ? 'bg-[#C6FF00] text-black shadow-lg shadow-[#C6FF00]/20'
                            : 'text-text-muted hover:text-text-bright hover:bg-bg-active'
                        }
                        ${isLoading ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'}
                    `}
                    title={`Buscar de ${exchange.name}`}
                >
                    <span>{exchange.icon}</span>
                    <span className="hidden md:inline">{exchange.name}</span>
                </button>
            ))}
        </div>
    );
};

// Versão compacta para uso no header
export const ExchangeBadge: React.FC<{ exchange: ExchangeType }> = ({ exchange }) => {
    const info = AVAILABLE_EXCHANGES.find(e => e.id === exchange);
    if (!info) return null;

    return (
        <span
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[12px] font-mono bg-bg-active text-text-muted"
            title={info.name}
        >
            {info.icon} {info.id}
        </span>
    );
};

export default ExchangeSelector;
