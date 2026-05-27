import React from 'react';

interface TradePanelProps {
    symbol: string;
    currentPrice: number | null;
    leverage: number;
    onLeverageChange: (value: number) => void;
}

const TradePanel: React.FC<TradePanelProps> = ({
    symbol,
    currentPrice,
    leverage,
    onLeverageChange
}) => {
    return (
        <div className="absolute top-14 left-4 z-40 w-64 bg-glass border border-border rounded-lg backdrop-blur-md shadow-2xl p-3 animate-fade-in flex flex-col gap-3">
            <div className="flex justify-between items-center text-[12px] text-text-muted font-bold uppercase">
                <span>Quick Trade</span>
                <span>{symbol}</span>
            </div>

            {/* Price Simulation */}
            <div className="flex justify-between gap-2">
                <div className="flex-1 bg-bg-panel rounded p-2 flex flex-col items-center border border-transparent hover:border-[#F23645] transition-colors cursor-pointer group">
                    <span className="text-[11px] text-red uppercase font-bold">Sell</span>
                    <span className="text-sm font-mono font-bold text-text-bright group-hover:text-red">
                        {currentPrice ? currentPrice.toFixed(2) : '---'}
                    </span>
                </div>
                <div className="flex-1 bg-bg-panel rounded p-2 flex flex-col items-center border border-transparent hover:border-[#089981] transition-colors cursor-pointer group">
                    <span className="text-[11px] text-green uppercase font-bold">Buy</span>
                    <span className="text-sm font-mono font-bold text-text-bright group-hover:text-green">
                        {currentPrice ? (currentPrice * 1.0002).toFixed(2) : '---'}
                    </span>
                </div>
            </div>

            {/* Leverage Slider */}
            <div className="flex flex-col gap-1">
                <div className="flex justify-between text-[11px] text-text-muted">
                    <span>Leverage</span>
                    <span className="text-accent">{leverage}x</span>
                </div>
                <input
                    type="range"
                    min="1"
                    max="125"
                    value={leverage}
                    onChange={(e) => onLeverageChange(Number(e.target.value))}
                    className="w-full h-1 bg-bg-active rounded-lg appearance-none cursor-pointer accent-[#C6FF00]"
                />
            </div>

            {/* Amount Input */}
            <div className="flex items-center bg-bg-panel rounded border border-border px-2 py-1">
                <span className="text-[12px] text-text-muted mr-2">Qty</span>
                <input
                    type="text"
                    defaultValue="0.1"
                    className="bg-transparent border-none outline-none text-xs text-text-bright w-full font-mono text-right"
                />
                <span className="text-[11px] text-text-muted ml-1">BTC</span>
            </div>

            {/* Big Buttons */}
            <div className="flex gap-2 mt-1">
                <button className="flex-1 bg-[#F23645] hover:bg-red-600 text-text-bright py-2 rounded text-xs font-bold transition-transform active:scale-95 shadow-lg shadow-red-900/20">
                    SELL / SHORT
                </button>
                <button className="flex-1 bg-[#089981] hover:bg-green-600 text-text-bright py-2 rounded text-xs font-bold transition-transform active:scale-95 shadow-lg shadow-green-900/20">
                    BUY / LONG
                </button>
            </div>
        </div>
    );
};

export default TradePanel;
