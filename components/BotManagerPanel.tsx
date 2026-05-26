// BotManagerPanel — compact panel showing 3 auto-running master-scan bots
import React, { useEffect, useRef, useState } from 'react';
import { useBotManager, BOT_CONFIGS } from '../hooks/useBotManager';
import type { BotState } from '../hooks/useBotManager';

interface Props {
    watchlist: { symbol: string }[];
    capital: number;
}

// ─── countdown helpers ────────────────────────────────────────────────────────

function formatCountdown(ms: number): string {
    if (ms <= 0) return '—';
    const totalSec = Math.ceil(ms / 1000);
    const m = Math.floor(totalSec / 60);
    const s = totalSec % 60;
    return m > 0 ? `${m}m ${s}s` : `${s}s`;
}

function formatAgo(ts: number | null): string {
    if (ts === null) return '—';
    const diffMs = Date.now() - ts;
    const diffMin = Math.floor(diffMs / 60_000);
    if (diffMin < 1) return 'agora';
    return `há ${diffMin}min`;
}

// ─── BotCard ──────────────────────────────────────────────────────────────────

interface BotCardProps {
    id: string;
    name: string;
    emoji: string;
    color: string;
    state: BotState;
    onStart: () => void;
    onStop: () => void;
}

const BotCard: React.FC<BotCardProps> = ({ id, name, emoji, color, state, onStart, onStop }) => {
    const logRef = useRef<HTMLDivElement>(null);
    const [now, setNow] = useState(Date.now());

    // tick every second for countdown
    useEffect(() => {
        const t = setInterval(() => setNow(Date.now()), 1000);
        return () => clearInterval(t);
    }, []);

    const isScanning = state.status === 'scanning';

    const statusLabel =
        isScanning ? 'VARRENDO' :
        state.status === 'done' ? 'PRONTO' :
        'AGUARDANDO';

    const statusColor =
        isScanning ? color :
        state.status === 'done' ? '#26a69a' :
        '#555e6e';

    const nextMs = state.nextRunAt !== null ? state.nextRunAt - now : null;
    const countdown = nextMs !== null && nextMs > 0 ? formatCountdown(nextMs) : isScanning ? 'varrendo...' : '—';

    return (
        <div
            className="rounded border bg-[#0d1117] overflow-hidden"
            style={{ borderColor: `${color}30` }}
        >
            {/* ── header ── */}
            <div
                className="flex items-center justify-between px-2 py-1.5 cursor-pointer hover:bg-white/5 transition-colors"
                style={{ borderBottom: `1px solid ${color}20` }}
                onClick={isScanning ? onStop : onStart}
            >
                <div className="flex items-center gap-1.5 min-w-0">
                    <span className="text-[10px]">{emoji}</span>
                    <span className="text-[8px] font-black uppercase truncate" style={{ color }}>
                        {name}
                    </span>
                    {state.totalSignalsFound > 0 && (
                        <span className="text-[7px] font-bold" style={{ color }}>
                            ⚡{state.totalSignalsFound}
                        </span>
                    )}
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                    <span
                        className={`text-[7px] font-black uppercase px-1.5 py-0.5 rounded ${isScanning ? 'animate-pulse' : ''}`}
                        style={{
                            color: statusColor,
                            backgroundColor: `${statusColor}18`,
                            border: `1px solid ${statusColor}40`,
                        }}
                    >
                        {statusLabel}
                    </span>
                    <button
                        className="text-[8px] px-1.5 py-0.5 rounded font-black transition-colors"
                        style={{
                            color: isScanning ? '#F23645' : color,
                            backgroundColor: isScanning ? '#F2364520' : `${color}18`,
                            border: `1px solid ${isScanning ? '#F2364540' : `${color}40`}`,
                        }}
                        onClick={e => { e.stopPropagation(); isScanning ? onStop() : onStart(); }}
                    >
                        {isScanning ? '■' : '▶'}
                    </button>
                </div>
            </div>

            {/* ── progress bar ── */}
            {isScanning && (
                <div className="h-0.5 w-full bg-[#131722]">
                    <div
                        className="h-full transition-all duration-500"
                        style={{
                            width: `${state.progress}%`,
                            backgroundColor: color,
                            boxShadow: `0 0 8px ${color}`,
                        }}
                    />
                </div>
            )}

            {/* ── log window ── */}
            <div
                ref={logRef}
                className="h-[88px] overflow-y-auto font-mono text-[7.5px] leading-[1.35] px-1.5 py-1 bg-[#0a0d12]"
                style={{ scrollbarWidth: 'thin', scrollbarColor: `${color}30 transparent` }}
            >
                {/* current scan line at top when scanning */}
                {isScanning && state.currentScanLog && (
                    <div className="text-[#aab0bb] mb-0.5">
                        {`> ${state.currentScanLog}`}
                    </div>
                )}
                {state.logs.length === 0 && !isScanning ? (
                    <div className="text-[#3a3f4a] italic">aguardando primeira varredura...</div>
                ) : (
                    state.logs.map((line, idx) => {
                        const isSignal = line.includes('⚡');
                        const isSkip   = line.includes('→ skip') || line.includes('bloq');
                        return (
                            <div
                                key={idx}
                                className="truncate"
                                style={{
                                    color: isSignal ? color :
                                           isSkip   ? '#3d4250' :
                                           '#6b7280',
                                    fontWeight: isSignal ? 700 : 400,
                                }}
                            >
                                {`> ${line}`}
                            </div>
                        );
                    })
                )}
            </div>

            {/* ── footer ── */}
            <div
                className="flex items-center justify-between px-2 py-1 text-[7px] text-[#555e6e]"
                style={{ borderTop: `1px solid ${color}15` }}
            >
                <span>
                    próxima:{' '}
                    <span className={isScanning ? 'text-[#555e6e]' : 'text-[#8a9ab0]'}>
                        {countdown}
                    </span>
                </span>
                <span>
                    última:{' '}
                    <span className="text-[#8a9ab0]">{formatAgo(state.lastRunAt)}</span>
                </span>
            </div>
        </div>
    );
};

// ─── BotManagerPanel ──────────────────────────────────────────────────────────

const BotManagerPanel: React.FC<Props> = ({ watchlist, capital }) => {
    const { botStates, startBot, stopBot, setWatchlist, setCapital } = useBotManager(watchlist, capital);

    // sync props into hook refs
    useEffect(() => { setWatchlist(watchlist); }, [watchlist, setWatchlist]);
    useEffect(() => { setCapital(capital); }, [capital, setCapital]);

    const anyScanning = BOT_CONFIGS.some(cfg => botStates[cfg.id]?.status === 'scanning');

    return (
        <div className="flex flex-col gap-2 p-2 bg-[#0d1117] border-b border-[#1e222d]">
            {/* ── title bar ── */}
            <div className="flex items-center gap-1.5 px-0.5">
                <span className="text-[9px] font-black text-[#aab0bb] uppercase tracking-widest">
                    🤖 BOTS ATIVOS
                </span>
                {anyScanning && (
                    <span className="w-1.5 h-1.5 rounded-full bg-[#E040FB] animate-pulse" />
                )}
            </div>

            {/* ── bot cards ── */}
            {BOT_CONFIGS.map(cfg => (
                <BotCard
                    key={cfg.id}
                    id={cfg.id}
                    name={cfg.name}
                    emoji={cfg.emoji}
                    color={cfg.color}
                    state={botStates[cfg.id] ?? {
                        status: 'idle',
                        progress: 0,
                        logs: [],
                        signals: [],
                        lastRunAt: null,
                        nextRunAt: null,
                        totalSignalsFound: 0,
                        currentScanLog: '',
                    }}
                    onStart={() => startBot(cfg.id)}
                    onStop={() => stopBot(cfg.id)}
                />
            ))}
        </div>
    );
};

export default BotManagerPanel;
