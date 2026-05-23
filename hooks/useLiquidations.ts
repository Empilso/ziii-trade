// Hook que conecta ao WebSocket de liquidações da Binance Futures
// e mantém um buffer dos últimos N eventos por símbolo.

import { useState, useEffect, useRef } from 'react';
import { connectLiquidationStream, LiquidationEvent } from '../services/futuresService';

const MAX_EVENTS = 50; // máximo de eventos mantidos em memória por símbolo

export const useLiquidations = (symbols: string[], enabled = true) => {
    const [events, setEvents] = useState<LiquidationEvent[]>([]);
    const cleanupRef = useRef<(() => void) | null>(null);

    useEffect(() => {
        if (!enabled || symbols.length === 0) return;

        cleanupRef.current?.();
        cleanupRef.current = connectLiquidationStream(symbols, (event) => {
            setEvents(prev => {
                const next = [event, ...prev];
                // Mantém apenas os últimos MAX_EVENTS
                return next.slice(0, MAX_EVENTS);
            });
        });

        return () => { cleanupRef.current?.(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [enabled, symbols.slice(0, 10).join(',')]);

    // Filtra eventos por símbolo para uso no gráfico
    const getEventsForSymbol = (symbol: string) =>
        events.filter(e => e.symbol === symbol);

    return { events, getEventsForSymbol };
};
