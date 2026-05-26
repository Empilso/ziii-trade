// useBotManager — manages 3 auto-running master-scan bots with timers and live logs
import { useState, useRef, useEffect, useCallback } from 'react';
import { runMasterScan } from '../utils/masterScanCore';
import type { MasterSignal } from './useMasterScanner';

export type { MasterSignal };

export interface BotConfig {
    id: string;
    name: string;
    emoji: string;
    color: string;
    minConvergence: 2 | 3 | 4;
    intervalMinutes: number;
    includeVolumeSignals: boolean;
    pullbackBand: boolean;
}

export interface BotState {
    status: 'idle' | 'scanning' | 'done';
    progress: number;
    logs: string[];          // last 40 lines, newest at top
    signals: MasterSignal[];
    lastRunAt: number | null;
    nextRunAt: number | null;
    totalSignalsFound: number;
    currentScanLog: string;  // current symbol being scanned
}

export const BOT_CONFIGS: BotConfig[] = [
    {
        id: 'grand',
        name: 'GRAND MESTRE',
        emoji: '🔴',
        color: '#E040FB',
        minConvergence: 3,
        intervalMinutes: 30,
        includeVolumeSignals: false,
        pullbackBand: false,
    },
    {
        id: 'setup',
        name: 'SETUP',
        emoji: '🟡',
        color: '#FFD700',
        minConvergence: 2,
        intervalMinutes: 15,
        includeVolumeSignals: false,
        pullbackBand: false,
    },
    {
        id: 'volume',
        name: 'VOLUME',
        emoji: '🟢',
        color: '#00E5FF',
        minConvergence: 2,
        intervalMinutes: 10,
        includeVolumeSignals: true,
        pullbackBand: false,
    },
];

const MAX_LOGS = 40;
const STAGGER_MS = [30_000, 90_000, 150_000]; // staggered first-run delays

function makeInitialState(staggerMs: number): BotState {
    return {
        status: 'idle',
        progress: 0,
        logs: [],
        signals: [],
        lastRunAt: null,
        nextRunAt: Date.now() + staggerMs,
        totalSignalsFound: 0,
        currentScanLog: '',
    };
}

export interface BotManagerHook {
    botStates: Record<string, BotState>;
    startBot: (id: string) => void;
    stopBot: (id: string) => void;
    setWatchlist: (wl: { symbol: string }[]) => void;
    setCapital: (cap: number) => void;
}

export function useBotManager(
    initialWatchlist: { symbol: string }[] = [],
    initialCapital = 100
): BotManagerHook {
    const [botStates, setBotStates] = useState<Record<string, BotState>>(() => {
        const rec: Record<string, BotState> = {};
        BOT_CONFIGS.forEach((cfg, idx) => {
            rec[cfg.id] = makeInitialState(STAGGER_MS[idx]);
        });
        return rec;
    });

    const watchlistRef = useRef<{ symbol: string }[]>(initialWatchlist);
    const capitalRef   = useRef<number>(initialCapital);
    // track which bots are actively scanning (by id)
    const scanningRef  = useRef<Set<string>>(new Set());
    // stop flags per bot
    const stopFlagsRef = useRef<Record<string, boolean>>({});

    const setWatchlist = useCallback((wl: { symbol: string }[]) => {
        watchlistRef.current = wl;
    }, []);

    const setCapital = useCallback((cap: number) => {
        capitalRef.current = cap;
    }, []);

    // helpers to mutate a single bot's state
    const patchBot = useCallback((id: string, patch: Partial<BotState>) => {
        setBotStates(prev => ({
            ...prev,
            [id]: { ...prev[id], ...patch },
        }));
    }, []);

    const prependLog = useCallback((id: string, msg: string) => {
        setBotStates(prev => {
            const old = prev[id];
            const logs = [msg, ...old.logs].slice(0, MAX_LOGS);
            return { ...prev, [id]: { ...old, logs } };
        });
    }, []);

    const triggerScan = useCallback(async (id: string) => {
        if (scanningRef.current.has(id)) return; // already running
        const cfg = BOT_CONFIGS.find(c => c.id === id);
        if (!cfg) return;

        scanningRef.current.add(id);
        stopFlagsRef.current[id] = false;

        patchBot(id, {
            status: 'scanning',
            progress: 0,
            currentScanLog: 'Iniciando...',
        });

        try {
            const signals = await runMasterScan(
                watchlistRef.current,
                capitalRef.current,
                {
                    minConvergence: cfg.minConvergence,
                    includeVolumeSignals: cfg.includeVolumeSignals,
                    pullbackBand: cfg.pullbackBand,
                },
                {
                    onProgress: (pct, logMsg) => {
                        setBotStates(prev => ({
                            ...prev,
                            [id]: { ...prev[id], progress: pct, currentScanLog: logMsg },
                        }));
                    },
                    onTFLog: (msg) => {
                        prependLog(id, msg);
                    },
                    onSignalFound: (signal) => {
                        prependLog(id, `⚡ SINAL: ${signal.symbol} ${signal.direction} ${signal.badge}`);
                    },
                    shouldStop: () => stopFlagsRef.current[id] === true,
                }
            );

            const now = Date.now();
            setBotStates(prev => {
                const old = prev[id];
                return {
                    ...prev,
                    [id]: {
                        ...old,
                        status: 'done',
                        progress: 100,
                        signals,
                        totalSignalsFound: old.totalSignalsFound + signals.length,
                        lastRunAt: now,
                        nextRunAt: now + cfg.intervalMinutes * 60_000,
                        currentScanLog: signals.length > 0
                            ? `${signals.length} sinal${signals.length > 1 ? 'is' : ''} encontrado${signals.length > 1 ? 's' : ''}.`
                            : 'Nenhum sinal encontrado.',
                    },
                };
            });

        } catch (err) {
            const now = Date.now();
            patchBot(id, {
                status: 'done',
                currentScanLog: 'Erro na varredura.',
                lastRunAt: now,
                nextRunAt: now + cfg.intervalMinutes * 60_000,
            });
        } finally {
            scanningRef.current.delete(id);
        }
    }, [patchBot, prependLog]);

    const startBot = useCallback((id: string) => {
        stopFlagsRef.current[id] = false;
        triggerScan(id);
    }, [triggerScan]);

    const stopBot = useCallback((id: string) => {
        stopFlagsRef.current[id] = true;
        patchBot(id, { status: 'idle', currentScanLog: 'Parado manualmente.' });
    }, [patchBot]);

    // poll every 5s to check if any bot's nextRunAt has passed
    useEffect(() => {
        const interval = setInterval(() => {
            const now = Date.now();
            setBotStates(prev => {
                // detect which bots should fire — but don't mutate here, just trigger side effects
                BOT_CONFIGS.forEach(cfg => {
                    const state = prev[cfg.id];
                    if (
                        state.status !== 'scanning' &&
                        state.nextRunAt !== null &&
                        now >= state.nextRunAt &&
                        !scanningRef.current.has(cfg.id)
                    ) {
                        // fire async — don't await
                        triggerScan(cfg.id);
                    }
                });
                return prev; // no state change here — triggerScan does it
            });
        }, 5_000);

        return () => clearInterval(interval);
    }, [triggerScan]);

    // sync watchlist and capital when props change
    useEffect(() => {
        watchlistRef.current = initialWatchlist;
    }, [initialWatchlist]);

    useEffect(() => {
        capitalRef.current = initialCapital;
    }, [initialCapital]);

    return { botStates, startBot, stopBot, setWatchlist, setCapital };
}
