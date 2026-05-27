import React, { useState, useEffect } from 'react';

interface CandleTimerProps {
    interval: string;
}

// Converte intervalo para milissegundos
const intervalToMs = (interval: string): number => {
    const map: Record<string, number> = {
        '1m': 60 * 1000,
        '3m': 3 * 60 * 1000,
        '5m': 5 * 60 * 1000,
        '15m': 15 * 60 * 1000,
        '30m': 30 * 60 * 1000,
        '1h': 60 * 60 * 1000,
        '2h': 2 * 60 * 60 * 1000,
        '4h': 4 * 60 * 60 * 1000,
        '6h': 6 * 60 * 60 * 1000,
        '12h': 12 * 60 * 60 * 1000,
        '1d': 24 * 60 * 60 * 1000,
        '1w': 7 * 24 * 60 * 60 * 1000
    };
    return map[interval] || 60 * 60 * 1000;
};

// Formata tempo restante para MM:SS ou HH:MM:SS
const formatTimeRemaining = (ms: number): string => {
    if (ms <= 0) return '00:00';

    const totalSeconds = Math.floor(ms / 1000);
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;

    const pad = (n: number) => n.toString().padStart(2, '0');

    if (hours > 0) {
        return `${pad(hours)}:${pad(minutes)}:${pad(seconds)}`;
    }
    return `${pad(minutes)}:${pad(seconds)}`;
};

// Formata hora atual
const formatCurrentTime = (date: Date): string => {
    return date.toLocaleTimeString('pt-BR', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit'
    });
};

const CandleTimer: React.FC<CandleTimerProps> = ({ interval }) => {
    const [currentTime, setCurrentTime] = useState(new Date());
    const [timeRemaining, setTimeRemaining] = useState(0);

    useEffect(() => {
        const calculateTimeRemaining = () => {
            const now = Date.now();
            const intervalMs = intervalToMs(interval);

            // Calcula o início do candle atual (arredondado para o intervalo)
            const candleStart = Math.floor(now / intervalMs) * intervalMs;
            const candleEnd = candleStart + intervalMs;

            return candleEnd - now;
        };

        const updateTimer = () => {
            setCurrentTime(new Date());
            setTimeRemaining(calculateTimeRemaining());
        };

        // Atualiza imediatamente
        updateTimer();

        // Atualiza a cada segundo
        const timer = setInterval(updateTimer, 1000);

        return () => clearInterval(timer);
    }, [interval]);

    // Calcula a porcentagem do progresso do candle
    const intervalMs = intervalToMs(interval);
    const progress = ((intervalMs - timeRemaining) / intervalMs) * 100;

    // Cor baseada no tempo restante (verde -> amarelo -> vermelho)
    const getProgressColor = () => {
        if (timeRemaining < 10000) return '#F23645'; // Menos de 10s - vermelho
        if (timeRemaining < 30000) return '#FF9800'; // Menos de 30s - laranja
        if (progress > 80) return '#FFEB3B'; // Mais de 80% - amarelo
        return '#C6FF00'; // Normal - verde
    };

    return (
        <div className="flex items-center gap-3">
            {/* Relógio Atual */}
            <div className="flex items-center gap-1.5 bg-bg-surface px-2 py-1 rounded border border-border">
                <svg className="w-3 h-3 text-text-muted" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
                </svg>
                <span className="text-[11px] font-mono text-text-bright tabular-nums">
                    {formatCurrentTime(currentTime)}
                </span>
            </div>

            {/* Timer de Candle */}
            <div className="flex items-center gap-1.5 bg-bg-surface px-2 py-1 rounded border border-border relative overflow-hidden">
                {/* Barra de progresso de fundo */}
                <div
                    className="absolute left-0 top-0 bottom-0 opacity-20 transition-all duration-1000"
                    style={{
                        width: `${progress}%`,
                        backgroundColor: getProgressColor()
                    }}
                />

                {/* Conteúdo */}
                <div className="relative flex items-center gap-1.5">
                    <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke={getProgressColor()}>
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 10V3L4 14h7v7l9-11h-7z" />
                    </svg>
                    <span className="text-[12px] text-text-muted font-bold uppercase">{interval}</span>
                    <span
                        className="text-[11px] font-mono font-bold tabular-nums"
                        style={{ color: getProgressColor() }}
                    >
                        {formatTimeRemaining(timeRemaining)}
                    </span>
                </div>
            </div>
        </div>
    );
};

export default CandleTimer;
