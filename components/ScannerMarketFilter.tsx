import React from 'react';
import type { ScannerMarket } from '../services/exchangeTypes';

interface Props {
    value: ScannerMarket;
    onChange: (v: ScannerMarket) => void;
    disabled?: boolean;
    className?: string;
}

const OPTIONS: { exchange: ScannerMarket['exchange']; marketType: ScannerMarket['marketType']; label: string; icon: string; color: string }[] = [
    { exchange: 'BINANCE', marketType: 'SPOT',  label: 'Binance Spot',  icon: '🟡', color: '#F0B90B' },
    { exchange: 'BINANCE', marketType: 'PERP',  label: 'Binance Perp',  icon: '🟡', color: '#F0B90B' },
    { exchange: 'BINGX',   marketType: 'PERP',  label: 'BingX Perp',    icon: '🔵', color: '#1890FF' },
];

export function scannerMarketLabel(m: ScannerMarket): string {
    const opt = OPTIONS.find(o => o.exchange === m.exchange && o.marketType === m.marketType);
    return opt?.label ?? `${m.exchange} ${m.marketType}`;
}

export function scannerMarketColor(m: ScannerMarket): string {
    const opt = OPTIONS.find(o => o.exchange === m.exchange && o.marketType === m.marketType);
    return opt?.color ?? 'var(--text-muted)';
}

export const DEFAULT_SCANNER_MARKET: ScannerMarket = { exchange: 'BINANCE', marketType: 'SPOT' };

export default function ScannerMarketFilter({ value, onChange, disabled, className = '' }: Props) {
    return (
        <div className={`flex items-center gap-1 ${className}`}>
            {OPTIONS.map(opt => {
                const active = value.exchange === opt.exchange && value.marketType === opt.marketType;
                return (
                    <button
                        key={`${opt.exchange}-${opt.marketType}`}
                        disabled={disabled}
                        onClick={() => onChange({ exchange: opt.exchange, marketType: opt.marketType })}
                        className="flex items-center gap-1 px-2 py-0.5 rounded border transition-all disabled:opacity-40"
                        style={{
                            fontSize: 'var(--t-cap)',
                            fontWeight: 700,
                            background: active ? `${opt.color}20` : 'transparent',
                            borderColor: active ? `${opt.color}60` : 'var(--border)',
                            color: active ? opt.color : 'var(--text-dim)',
                        }}
                        title={opt.label}
                    >
                        <span>{opt.icon}</span>
                        <span className="uppercase">{opt.marketType}</span>
                    </button>
                );
            })}
        </div>
    );
}
