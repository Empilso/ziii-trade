import React from 'react';

interface AlertNotification {
    id: number;
    symbol: string;
    message: string;
    score: number;
    timeframe: string;
    type: 'BUY' | 'SELL';
    timestamp: number;
}

interface AlertToastProps {
    alert: AlertNotification;
    onClose: () => void;
    onOpen: () => void;
}

const AlertToast: React.FC<AlertToastProps> = ({ alert, onClose, onOpen }) => {
    return (
        <div
            className="absolute bottom-4 right-4 z-50 bg-bg-surface border border-l-4 border-[#C6FF00] rounded-lg shadow-2xl p-4 w-72 animate-fade-in flex flex-col gap-1 cursor-pointer hover:bg-bg-active"
            onClick={onOpen}
        >
            <div className="flex justify-between items-start">
                <div className="flex items-center gap-2">
                    <div className={`p-1.5 rounded-full ${alert.type === 'BUY' ? 'bg-[#C6FF0020] text-accent' : 'bg-[#9C27B020] text-purple'}`}>
                        {alert.type === 'BUY' ? (
                            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 7h8m0 0v8m0-8l-8 8-4-4-6 6" />
                            </svg>
                        ) : (
                            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 17h8m0 0V9m0 8l-8-8-4 4-6-6" />
                            </svg>
                        )}
                    </div>
                    <div>
                        <h4 className="font-black text-text-bright text-sm">{alert.symbol}</h4>
                        <span className="text-[12px] text-text-muted font-mono">{alert.timeframe} • SCORE: {alert.score}</span>
                    </div>
                </div>
                <button
                    onClick={(e) => { e.stopPropagation(); onClose(); }}
                    className="text-text-muted hover:text-text-bright"
                >
                    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                    </svg>
                </button>
            </div>
            <p className="text-xs text-text mt-1">{alert.message}</p>
        </div>
    );
};

export default AlertToast;
export type { AlertNotification };
