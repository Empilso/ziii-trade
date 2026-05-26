import React, { useState } from 'react';
import { TrackedTrade, TfStats } from '../hooks/useTrackedTrades';
import { PortfolioHeat } from '../utils/riskEngine';
import { TFResult, TFIndicatorDetail } from '../hooks/useMasterScanner';
import type { IndicatorSnapshot } from '../utils/strategies';

interface Props {
    openTrades: TrackedTrade[];
    closedTrades: TrackedTrade[];
    tfStats: TfStats[];
    onClose: (id: string) => void;
    onClearHistory: () => void;
    defaultLeverage: number;
    defaultCapital: number;
    onLeverageChange: (v: number) => void;
    onCapitalChange: (v: number) => void;
    portfolioHeat: PortfolioHeat | null;
    onViewChart?: (trade: TrackedTrade) => void;
    className?: string;
}

const fmt = (n: unknown, d = 2): string => {
    const v = Number(n);
    if (!isFinite(v)) return '---';
    return v.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
};

const getVolumeRvolDot = (rvol: number) => {
    if (rvol > 2.5) return 'w-3 h-3 rounded-full bg-[#C6FF00] animate-pulse shadow-[0_0_6px_#C6FF00]';
    if (rvol > 1.5) return 'w-2.5 h-2.5 rounded-full bg-[#C6FF00] opacity-60';
    if (rvol > 0.7) return 'w-2 h-2 rounded-full bg-gray-500';
    return 'w-1.5 h-1.5 rounded-full bg-[#9C27B0] opacity-40';
};

const HEAT_COLOR: Record<string, string> = {
    SAFE:       'text-[#089981] border-[#089981]/40 bg-[#089981]/10',
    WARNING:    'text-[#FFD700] border-[#FFD700]/40 bg-[#FFD700]/10',
    DANGER:     'text-[#FF9800] border-[#FF9800]/40 bg-[#FF9800]/10',
    OVERLOADED: 'text-[#F23645] border-[#F23645]/40 bg-[#F23645]/10',
};
const HEAT_BAR_COLOR: Record<string, string> = {
    SAFE: 'bg-[#089981]', WARNING: 'bg-[#FFD700]', DANGER: 'bg-[#FF9800]', OVERLOADED: 'bg-[#F23645]',
};

const HeatBar = ({ heat }: { heat: PortfolioHeat }) => {
    const pct = Math.min(heat.totalHeatPct, 10);
    const colors = HEAT_COLOR[heat.status] ?? HEAT_COLOR.SAFE;
    const barColor = HEAT_BAR_COLOR[heat.status] ?? HEAT_BAR_COLOR.SAFE;
    return (
        <div className={`flex items-center gap-2 px-2 py-1 rounded border text-[10px] ${colors}`}>
            <span className="font-black whitespace-nowrap">HEAT {heat.totalHeatPct.toFixed(1)}%</span>
            <div className="flex-1 h-1.5 rounded-full bg-[#2a2e39] overflow-hidden min-w-[40px]">
                <div className={`h-full rounded-full transition-all ${barColor}`} style={{ width: `${(pct / 10) * 100}%` }} />
            </div>
            <span className="font-bold whitespace-nowrap">{heat.status}</span>
        </div>
    );
};

const PressureBar = ({ buy }: { buy: number | null | undefined }) => {
    const b = buy ?? 50;
    return (
        <div className="flex items-center gap-1 w-full">
            <span className="text-[9px] text-[#089981] w-6 text-right">{b.toFixed(0)}%</span>
            <div className="flex-1 h-1.5 rounded-full overflow-hidden bg-[#F23645]">
                <div className="h-full bg-[#089981] transition-all duration-500" style={{ width: `${b}%` }} />
            </div>
            <span className="text-[9px] text-[#F23645] w-6">{(100 - b).toFixed(0)}%</span>
        </div>
    );
};

// Compact indicator summary — always visible, shows which indicators fired at entry
const IndicatorSummaryStrip = ({ t }: { t: TrackedTrade }) => {
    if (!t.signalDetails) return null;

    if (Array.isArray(t.signalDetails)) {
        const results = t.signalDetails as TFResult[];
        return (
            <div className="flex flex-wrap gap-1 px-3 pb-2 pt-0">
                {results.map(r => {
                    const agreed = r.fired && r.direction === t.type;
                    const color = !r.fired ? '#3d4150' : agreed ? '#089981' : '#F23645';
                    return (
                        <span key={r.tf} className="text-[7px] font-black px-1.5 py-0.5 rounded border"
                            style={{ color, borderColor: `${color}40`, backgroundColor: `${color}15` }}>
                            {r.tf} {r.fired ? (agreed ? '✓' : '✗') : '·'}
                            {r.fired && r.kick ? ' ⚡' : ''}
                        </span>
                    );
                })}
                <span className="text-[7px] text-[#787b86] px-1 py-0.5 self-center">entrada</span>
            </div>
        );
    }

    const sd = t.signalDetails as any;
    const snap = sd.indicatorSnapshot as IndicatorSnapshot | undefined;
    if (!snap) return null;

    const isBuy = t.type === 'BUY';
    const chips: { label: string; ok: boolean; val: string }[] = [
        { label: 'ADX', ok: snap.adxTrend === 'rising', val: snap.adxNow.toFixed(0) },
        { label: 'PDI/NDI', ok: isBuy ? snap.pdiNow > snap.ndiNow : snap.ndiNow > snap.pdiNow, val: isBuy ? snap.pdiNow.toFixed(0) : snap.ndiNow.toFixed(0) },
        { label: 'DDI', ok: snap.didiAligned && snap.didiCrossedBarsAgo > 0, val: snap.didiCrossedBarsAgo > 0 ? `${snap.didiCrossedBarsAgo}c` : '–' },
        { label: 'BB', ok: snap.bbIsOpening, val: snap.bbWidthPct.toFixed(1) + '%' },
        { label: 'TRX', ok: isBuy ? snap.trixAboveSignal : !snap.trixAboveSignal, val: '' },
        { label: 'STK', ok: isBuy ? snap.stochK < 35 : snap.stochK > 65, val: snap.stochK.toFixed(0) },
        { label: 'RSI', ok: isBuy ? snap.rsiNow < 50 : snap.rsiNow > 50, val: snap.rsiNow.toFixed(0) },
        { label: 'VOL', ok: snap.rvolNow > 1.5, val: snap.rvolNow.toFixed(1) + 'x' },
    ];

    const fired = chips.filter(c => c.ok).length;
    return (
        <div className="flex flex-wrap gap-1 px-3 pb-2 pt-0">
            {chips.map(c => {
                const color = c.ok ? '#089981' : '#F23645';
                return (
                    <span key={c.label} className="text-[7px] font-black px-1.5 py-0.5 rounded border"
                        style={{ color, borderColor: `${color}40`, backgroundColor: `${color}15` }}>
                        {c.ok ? '✓' : '✗'} {c.label}{c.val ? ` ${c.val}` : ''}
                    </span>
                );
            })}
            <span className="text-[7px] font-black px-1 py-0.5 self-center"
                style={{ color: fired >= 5 ? '#C6FF00' : fired >= 3 ? '#FF9800' : '#F23645' }}>
                {fired}/{chips.length}
            </span>
        </div>
    );
};

const SignalStrip = ({ t }: { t: TrackedTrade }) => {
    if (!t.signalDetails) {
        return (
            <div className="flex items-center gap-2 px-3 py-2 bg-[#0d0f16] border-t border-[#2a2e39]">
                <span className="text-[9px] text-[#787b86] font-bold uppercase tracking-wide">Scanner Auto</span>
                <span className="ml-auto text-[9px] text-[#C6FF00] font-black border border-[#C6FF00]/30 px-1.5 py-0.5 rounded">
                    {t.score}
                </span>
            </div>
        );
    }

    if (Array.isArray(t.signalDetails)) {
        // Sinal Mestre — TFResult[]
        const results = t.signalDetails as TFResult[];
        const agreed = results.filter(r => r.fired && r.direction === t.type);
        const total = results.length;
        const lvl = agreed.length >= 4 ? 'GRAND MASTER' : agreed.length >= 2 ? 'MASTER' : 'SETUP';
        const lvlColor = agreed.length >= 4 ? '#C6FF00' : agreed.length >= 2 ? '#E040FB' : '#00E5FF';
        const bestRegime = agreed.find(r => r.regime === 'TREND')?.regime ?? agreed[0]?.regime ?? 'UNKNOWN';
        return (
            <div className="flex flex-wrap items-center gap-2 px-3 py-2 bg-[#0d0f16] border-t border-[#2a2e39]">
                <span
                    className="text-[9px] font-black px-2 py-0.5 rounded-full border"
                    style={{ color: lvlColor, borderColor: `${lvlColor}40`, backgroundColor: `${lvlColor}12` }}
                >
                    ⚡ {lvl}
                </span>
                <span className="text-[9px] text-[#787b86]">
                    <span style={{ color: lvlColor }} className="font-black">{agreed.length}</span>/{total} TF
                </span>
                {bestRegime && (
                    <span className={`text-[9px] font-bold ${bestRegime === 'TREND' ? 'text-[#089981]' : 'text-[#FFD700]'}`}>
                        {bestRegime === 'TREND' ? '↑ TREND' : '↔ RANGING'}
                    </span>
                )}
                <span className="ml-auto text-[9px] text-[#C6FF00] font-black border border-[#C6FF00]/30 px-1.5 py-0.5 rounded">
                    {t.score}
                </span>
            </div>
        );
    }

    // Scanner com signalDetails object
    const sd = t.signalDetails as any;
    const indicator = sd.indicator ?? 'Scanner';
    const confLen = Array.isArray(sd.confluence) ? sd.confluence.length : 0;
    const regime: string = sd.regime ?? '';
    const regimePct: number = sd.regimeConfidence ? Math.round(sd.regimeConfidence * 100) : 0;
    const isTrend = regime === 'TREND' || regime === 'STRONG_TREND';
    return (
        <div className="flex flex-wrap items-center gap-2 px-3 py-2 bg-[#0d0f16] border-t border-[#2a2e39]">
            <span className="text-[9px] font-black text-[#C6FF00] bg-[#C6FF00]/10 border border-[#C6FF00]/30 px-2 py-0.5 rounded truncate max-w-[120px]">
                {indicator}
            </span>
            {confLen > 0 && (
                <span className="text-[9px] text-[#787b86]">
                    <span className="text-[#089981] font-black">✓{confLen}</span> conf
                </span>
            )}
            {regime && (
                <span className={`text-[9px] font-bold ${isTrend ? 'text-[#089981]' : 'text-[#FFD700]'}`}>
                    {isTrend ? '↑' : '↔'} {regime.replace('_', ' ')}{regimePct ? ` ${regimePct}%` : ''}
                </span>
            )}
            <span className="ml-auto text-[9px] text-[#C6FF00] font-black border border-[#C6FF00]/30 px-1.5 py-0.5 rounded">
                {sd.score ?? t.score}
            </span>
        </div>
    );
};

const TradeCard = ({ t, onClose, onViewChart }: { t: TrackedTrade; onClose: () => void; onViewChart?: () => void }) => {
    const isOpen = t.status === 'OPEN';
    const pnlColor = t.pnlPercent >= 0 ? 'text-[#089981]' : 'text-[#F23645]';
    const elapsed = Math.floor((Date.now() - t.entryTime) / 60000);
    const [isExpanded, setIsExpanded] = useState(false);

    const realPnl = t.pnlPercent / t.leverage;

    return (
        <div
            className={`rounded-xl border text-[10px] font-mono transition-all duration-300 select-none ${isOpen ? 'border-[#2a2e39] bg-[#1e222d]' : 'border-[#2a2e39] bg-[#191e2a] opacity-90'} ${isExpanded && isOpen ? 'border-[#C6FF00]/30 shadow-[0_0_12px_rgba(198,255,0,0.06)]' : ''}`}
        >

            {/* ── COMPACT HEADER (always visible, click to toggle) ── */}
            <div className="px-3 py-2 cursor-pointer hover:bg-[#2a2e39]/40 transition-colors" onClick={() => setIsExpanded(!isExpanded)}>
                <div className="flex justify-between items-center">
                    <div className="flex items-center gap-2">
                        <span className={`px-1.5 py-0.5 rounded text-[8px] font-black tracking-tighter ${t.type === 'BUY' ? 'bg-[#089981]/20 text-[#089981] border border-[#089981]/30' : 'bg-[#F23645]/20 text-[#F23645] border border-[#F23645]/30'}`}>
                            {t.type === 'BUY' ? 'LONG' : 'SHORT'}
                        </span>
                        <span className="text-white font-black text-[12px] tracking-tight leading-none">{t.symbol.replace('USDT', '')}</span>
                        <span className="text-tvTextMuted text-[7px] bg-[#2a2e39] px-1 py-0.5 rounded">{t.timeframe}</span>
                        <span className="text-[#C6FF00] font-bold text-[8px] border border-[#C6FF00]/30 px-1 py-0.5 rounded">{t.leverage}x</span>
                        {isOpen && <span className="text-[#00E5FF] text-[7px] font-black animate-pulse">● LIVE</span>}
                        {!isOpen && <span className={`text-[7px] uppercase font-black ${t.status === 'WIN' ? 'text-[#089981]' : 'text-[#F23645]'}`}>{t.status}</span>}
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                        <span className={`font-black text-[13px] leading-none ${pnlColor}`}>
                            {t.pnlPercent >= 0 ? '+' : ''}{fmt(t.pnlPercent)}%
                        </span>
                        <span
                            className={`text-[9px] transition-transform duration-300 ${isExpanded ? 'text-[#C6FF00]' : 'text-[#787b86]'}`}
                            style={{ display: 'inline-block', transform: isExpanded ? 'rotate(180deg)' : 'rotate(0deg)' }}
                        >▼</span>
                        {isOpen && (
                            <button
                                onClick={e => { e.stopPropagation(); onClose(); }}
                                className="p-1 hover:bg-[#F23645]/20 rounded text-[#787b86] hover:text-[#F23645] transition-colors"
                            >
                                <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path d="M6 18L18 6M6 6l12 12" strokeWidth={3} strokeLinecap="round" /></svg>
                            </button>
                        )}
                    </div>
                </div>
            </div>

            {/* ── INDICATOR SUMMARY: always visible, compact ── */}
            <IndicatorSummaryStrip t={t} />

            {/* ── EXPANDED: all detail rows + signal info (scrollable) ── */}
            {isExpanded && (
                <div className="border-t border-[#2a2e39] overflow-y-auto" style={{ maxHeight: '55vh', scrollbarWidth: 'thin', scrollbarColor: '#2a2e39 transparent' }}>
                    {/* Trade Details */}
                    <div className="px-3 pt-2 pb-2">
                        {/* Entry / SL / TP */}
                        <div className="grid grid-cols-3 gap-1.5 mb-1.5">
                            <div className="bg-[#131722] rounded-lg p-2 flex flex-col gap-1">
                                <span className="text-[8px] text-[#787b86] uppercase font-black leading-none tracking-wider">Entrada</span>
                                <span className="text-[11px] text-white font-bold leading-none">${fmt(t.entryPrice, 3)}</span>
                                <span className="text-[7px] text-[#C6FF00]/60 font-bold leading-none">R:{fmt(100/t.leverage, 0)}%</span>
                            </div>
                            <div className="bg-[#131722] rounded-lg p-2 flex flex-col gap-1">
                                <span className="text-[8px] text-[#787b86] uppercase font-black leading-none tracking-wider">Stop</span>
                                <span className="text-[11px] text-[#F23645] font-bold leading-none">${fmt(t.sl, 3)}</span>
                            </div>
                            <div className="bg-[#131722] rounded-lg p-2 flex flex-col gap-1">
                                <span className="text-[8px] text-[#787b86] uppercase font-black leading-none tracking-wider">Target</span>
                                <span className="text-[11px] text-[#089981] font-bold leading-none">${fmt(t.tp, 3)}</span>
                            </div>
                        </div>

                        {/* Atual / PnL $ / Pressão */}
                        <div className="grid grid-cols-3 gap-1.5 mb-2">
                            <div className="bg-[#131722] rounded-lg p-2 flex flex-col gap-1">
                                <span className="text-[8px] text-[#787b86] uppercase font-black leading-none tracking-wider">Atual</span>
                                <span className={`text-[11px] font-black leading-none ${pnlColor}`}>${fmt(t.currentPrice, 3)}</span>
                            </div>
                            <div className="bg-[#131722] rounded-lg p-2 flex flex-col gap-1">
                                <span className="text-[8px] text-[#787b86] uppercase font-black leading-none tracking-wider">PnL $</span>
                                <span className={`text-[11px] font-black leading-none ${pnlColor}`}>{t.pnlUsdt >= 0 ? '+' : ''}${fmt(t.pnlUsdt)}</span>
                            </div>
                            <div className="bg-[#131722] rounded-lg p-2 flex flex-col gap-1">
                                <span className="text-[8px] text-[#787b86] uppercase font-black leading-none tracking-wider">Pressão</span>
                                <PressureBar buy={t.buyPressure} />
                            </div>
                        </div>

                        {/* Footer info */}
                        <div className="flex justify-between items-center text-[8px] text-tvTextMuted mb-2">
                            <div className="flex items-center gap-2">
                                <span>⏱ {elapsed}min</span>
                                <span className="opacity-50">·</span>
                                <span>Cap ${t.capital}</span>
                                <span className={`text-[8px] opacity-60 font-bold ${pnlColor}`}>R: {realPnl >= 0 ? '+' : ''}{fmt(realPnl)}%</span>
                                {onViewChart && (
                                    <button
                                        onClick={e => { e.stopPropagation(); onViewChart(); }}
                                        className="p-1 bg-[#2a2e39] hover:bg-tvBlue/20 text-[#787b86] hover:text-tvBlue rounded transition-all border border-transparent hover:border-tvBlue/30"
                                        title="Focar Gráfico"
                                    >
                                        <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M7 12l3-3 3 3 4-4M8 21l4-4 4 4M3 4h18M4 4h16v12a1 1 0 01-1 1H5a1 1 0 01-1-1V4z" />
                                        </svg>
                                    </button>
                                )}
                            </div>
                        </div>
                    </div>

                    {/* Signal Strip */}
                    <SignalStrip t={t} />

                    {/* Signal Details */}
                    <div className="bg-[#0d0f16] border-t border-[#2a2e39] p-3">
                    {!t.signalDetails ? (
                        /* ── Sem detalhes: mostra resumo básico ── */
                        <div className="flex flex-col gap-1.5">
                            <div className="text-[8px] font-black text-[#787b86] uppercase tracking-widest mb-1 flex items-center gap-1.5">
                                <span className="w-1 h-2.5 bg-[#787b86] rounded-full"></span>
                                Resumo da Entrada
                            </div>
                            <div className="grid grid-cols-2 gap-1.5">
                                <div className="px-2 py-1.5 rounded bg-[#1e222d] border border-[#2a2e39]">
                                    <div className="text-[7px] text-tvTextMuted uppercase font-black mb-0.5">Direção</div>
                                    <div className={`text-[9px] font-black ${t.type === 'BUY' ? 'text-[#089981]' : 'text-[#F23645]'}`}>{t.type === 'BUY' ? '▲ LONG' : '▼ SHORT'}</div>
                                </div>
                                <div className="px-2 py-1.5 rounded bg-[#1e222d] border border-[#2a2e39]">
                                    <div className="text-[7px] text-tvTextMuted uppercase font-black mb-0.5">Score</div>
                                    <div className="text-[9px] font-black text-[#C6FF00]">{t.score}</div>
                                </div>
                                <div className="px-2 py-1.5 rounded bg-[#1e222d] border border-[#2a2e39]">
                                    <div className="text-[7px] text-tvTextMuted uppercase font-black mb-0.5">SL</div>
                                    <div className="text-[9px] font-black text-[#F23645]">${fmt(t.sl, 3)}</div>
                                </div>
                                <div className="px-2 py-1.5 rounded bg-[#1e222d] border border-[#2a2e39]">
                                    <div className="text-[7px] text-tvTextMuted uppercase font-black mb-0.5">TP</div>
                                    <div className="text-[9px] font-black text-[#089981]">${fmt(t.tp, 3)}</div>
                                </div>
                            </div>
                            <div className="px-2 py-1 rounded bg-[#1e222d] border border-[#2a2e39] text-[8px] text-tvTextMuted">
                                Sinal automático por score ≥ 80 no scanner
                            </div>
                        </div>
                    ) : Array.isArray(t.signalDetails) ? (
                        /* ── Mestre: TFResult[] ── */
                        <>
                            <div className="text-[8px] font-black text-[#E040FB] uppercase tracking-widest mb-2 flex items-center gap-1.5">
                                <span className="w-1 h-2.5 bg-[#E040FB] rounded-full"></span>
                                Confluências do Mestre
                            </div>
                            <div className="flex flex-col gap-1.5">
                                {(t.signalDetails as TFResult[]).map((tf: TFResult) => {
                                    const agreed = tf.fired && tf.direction === t.type;
                                    const dotColor = !tf.fired ? '#3d4150' : agreed ? (t.type === 'BUY' ? '#089981' : '#F23645') : '#4a4a4a';
                                    const d: TFIndicatorDetail = tf.detail;
                                    const adxArrow = d.adxTrend === 'rising' ? '↑' : d.adxTrend === 'falling' ? '↓' : '→';
                                    return (
                                        <div key={tf.tf} className="rounded px-2 py-1.5 border" style={{ borderColor: `${dotColor}33`, backgroundColor: `${dotColor}08` }}>
                                            <div className="flex items-center gap-1.5 mb-1">
                                                <span className="text-[8px] font-black" style={{ color: dotColor }}>{tf.tf}</span>
                                                <span className="text-[7px] px-1 rounded font-bold" style={{ color: dotColor, backgroundColor: `${dotColor}20` }}>
                                                    {tf.kick ? '⚡ KICK' : tf.regime === 'TREND' ? 'TENDÊNCIA' : 'LATERAL'}
                                                </span>
                                                {!tf.fired && <span className="text-[7px] text-[#3d4150] ml-auto">não disparou</span>}
                                                {tf.fired && !agreed && <span className="text-[7px] text-[#666] ml-auto">direção oposta</span>}
                                            </div>
                                            {(tf.fired || d.adxNow > 0) && (
                                                <div className="flex flex-wrap gap-1">
                                                    <span className="text-[7px] px-1 py-0.5 rounded bg-[#1e222d] border border-[#2a2e39]"><span className="text-tvTextMuted">ADX </span><span className={d.adxTrend === 'rising' ? 'text-[#C6FF00]' : 'text-[#F23645]'}>{d.adxNow.toFixed(0)}{adxArrow}</span></span>
                                                    <span className="text-[7px] px-1 py-0.5 rounded bg-[#1e222d] border border-[#2a2e39]"><span className="text-[#089981]">+{d.pdiNow.toFixed(0)}</span><span className="text-tvTextMuted"> / </span><span className="text-[#F23645]">-{d.ndiNow.toFixed(0)}</span></span>
                                                    {tf.regime === 'TREND' && (
                                                        <span className="text-[7px] px-1 py-0.5 rounded bg-[#1e222d] border border-[#2a2e39]"><span className="text-tvTextMuted">Didi </span>{d.didiCrossedBarsAgo > 0 ? <span className="text-[#FF9800]">cruzou {d.didiCrossedBarsAgo}c · {d.didiAligned ? 'alinhado' : 'fraco'}</span> : <span className="text-[#3d4150]">sem cruz</span>}</span>
                                                    )}
                                                    {tf.regime === 'TREND' && (
                                                        <span className="text-[7px] px-1 py-0.5 rounded bg-[#1e222d] border border-[#2a2e39]"><span className="text-tvTextMuted">BB </span><span className={d.bbIsOpening ? 'text-[#C6FF00]' : 'text-[#3d4150]'}>{d.bbIsOpening ? `abrindo ${d.bbWidthPct.toFixed(1)}%` : `fechando ${d.bbWidthPct.toFixed(1)}%`}</span></span>
                                                    )}
                                                    <span className="text-[7px] px-1 py-0.5 rounded bg-[#1e222d] border border-[#2a2e39]"><span className="text-tvTextMuted">TRIX </span><span className={d.trixAboveSignal ? 'text-[#089981]' : 'text-[#F23645]'}>{d.trixAboveSignal ? '↑ acima sig' : '↓ abaixo sig'}</span></span>
                                                    <span className="text-[7px] px-1 py-0.5 rounded bg-[#1e222d] border border-[#2a2e39]"><span className="text-tvTextMuted">Stoch </span><span className={d.stochK <= 20 ? 'text-[#089981]' : d.stochK >= 80 ? 'text-[#F23645]' : 'text-tvText'}>{d.stochK.toFixed(0)}</span><span className="text-tvTextMuted"> / {d.stochD.toFixed(0)}</span></span>
                                                    <span className="text-[7px] px-1 py-0.5 rounded bg-[#1e222d] border border-[#2a2e39]"><span className="text-tvTextMuted">RSI </span><span className={d.rsiNow < 30 ? 'text-[#089981]' : d.rsiNow > 70 ? 'text-[#F23645]' : 'text-tvText'}>{d.rsiNow.toFixed(0)}</span></span>
                                                    <span className="text-[7px] px-1 py-0.5 rounded bg-[#1e222d] border border-[#2a2e39] flex items-center gap-1"><span className={getVolumeRvolDot(d.rvolNow ?? 1)} /><span className="text-tvTextMuted">RVOL </span><span style={{ color: (d.rvolNow ?? 1) > 2.5 ? '#C6FF00' : (d.rvolNow ?? 1) > 1.5 ? '#00E5FF' : '#787b86' }}>{(d.rvolNow ?? 1).toFixed(1)}x</span></span>
                                                </div>
                                            )}
                                        </div>
                                    );
                                })}
                            </div>
                        </>
                    ) : (
                        /* ── Scanner: objeto com indicator + confluence ── */
                        <>
                            <div className="flex items-center gap-2 mb-3">
                                <span className="w-1.5 h-5 bg-[#C6FF00] rounded-full shrink-0"></span>
                                <span className="text-[14px] font-black text-[#C6FF00] uppercase tracking-wide leading-none">Por que virou sinal</span>
                            </div>
                            <div className="flex flex-col gap-2.5">
                                {/* estratégia */}
                                <div className="px-3 py-2.5 rounded-lg bg-[#1e222d] border border-[#2a2e39]">
                                    <div className="text-[10px] text-[#787b86] uppercase font-black mb-1 tracking-widest">Estratégia</div>
                                    <div className="text-[13px] font-bold text-white">{t.signalDetails.indicator ?? 'Scanner'}</div>
                                </div>
                                {/* score + regime */}
                                <div className="grid grid-cols-2 gap-2">
                                    <div className="px-3 py-2.5 rounded-lg bg-[#1e222d] border border-[#2a2e39]">
                                        <div className="text-[10px] text-[#787b86] uppercase font-black mb-1 tracking-widest">Score</div>
                                        <div className="text-[16px] font-black text-[#C6FF00]">{t.signalDetails.score ?? t.score}</div>
                                    </div>
                                    {t.signalDetails.regime && (
                                        <div className="px-3 py-2.5 rounded-lg bg-[#1e222d] border border-[#2a2e39]">
                                            <div className="text-[10px] text-[#787b86] uppercase font-black mb-1 tracking-widest">Regime</div>
                                            <div className={`text-[12px] font-black ${(t.signalDetails.regime === 'TREND' || t.signalDetails.regime === 'STRONG_TREND') ? 'text-[#089981]' : 'text-[#FFD700]'}`}>
                                                {String(t.signalDetails.regime)}
                                                {t.signalDetails.regimeConfidence ? (
                                                    <span className="text-[10px] ml-1 opacity-70">{(t.signalDetails.regimeConfidence * 100).toFixed(0)}%</span>
                                                ) : null}
                                            </div>
                                        </div>
                                    )}
                                </div>
                                {/* confluências */}
                                {Array.isArray(t.signalDetails.confluence) && t.signalDetails.confluence.length > 0 && (
                                    <div className="flex flex-col gap-1.5">
                                        <div className="text-[10px] text-[#787b86] uppercase font-black tracking-widest">Confluências confirmadas</div>
                                        {(t.signalDetails.confluence as string[]).map((c: string, i: number) => (
                                            <div key={i} className="px-3 py-2 rounded-lg bg-[#1e222d] border border-[#C6FF00]/30 text-[11px] text-[#C6FF00] flex items-start gap-2">
                                                <span className="shrink-0 text-[#C6FF00] font-black">✓</span>
                                                <span className="font-semibold leading-snug">{c}</span>
                                            </div>
                                        ))}
                                    </div>
                                )}
                                {/* SL / TP / ATR */}
                                {(t.signalDetails.slPct || t.signalDetails.tpPct) && (
                                    <div className="grid grid-cols-3 gap-2">
                                        {t.signalDetails.slPct && (
                                            <div className="px-3 py-2.5 rounded-lg bg-[#1e222d] border border-[#F23645]/20">
                                                <div className="text-[10px] text-[#787b86] uppercase font-black mb-1">SL</div>
                                                <div className="text-[13px] font-black text-[#F23645]">{(t.signalDetails.slPct as number).toFixed(2)}%</div>
                                            </div>
                                        )}
                                        {t.signalDetails.tpPct && (
                                            <div className="px-3 py-2.5 rounded-lg bg-[#1e222d] border border-[#089981]/20">
                                                <div className="text-[10px] text-[#787b86] uppercase font-black mb-1">TP</div>
                                                <div className="text-[13px] font-black text-[#089981]">{(t.signalDetails.tpPct as number).toFixed(2)}%</div>
                                            </div>
                                        )}
                                        {t.signalDetails.atrPct && (
                                            <div className="px-3 py-2.5 rounded-lg bg-[#1e222d] border border-[#C6FF00]/20">
                                                <div className="text-[10px] text-[#787b86] uppercase font-black mb-1">ATR</div>
                                                <div className="text-[13px] font-black text-[#C6FF00]">{(t.signalDetails.atrPct as number).toFixed(2)}%</div>
                                            </div>
                                        )}
                                    </div>
                                )}
                                {/* Kelly */}
                                {t.signalDetails.kellySuggestionUSDT && (
                                    <div className="px-3 py-2.5 rounded-lg bg-[#1e222d] border border-[#C6FF00]/25">
                                        <div className="text-[10px] text-[#787b86] uppercase font-black mb-1 tracking-widest">Kelly Sugerido</div>
                                        <div className="text-[15px] font-black text-[#C6FF00]">${t.signalDetails.kellySuggestionUSDT}</div>
                                    </div>
                                )}
                                {/* Snapshot de indicadores no momento do sinal */}
                                {t.signalDetails.indicatorSnapshot && (() => {
                                    const d = t.signalDetails.indicatorSnapshot as IndicatorSnapshot;
                                    const adxArrow = d.adxTrend === 'rising' ? '↑' : d.adxTrend === 'falling' ? '↓' : '→';
                                    const adxStatus = d.adxTrend === 'rising' ? 'SUBINDO' : d.adxTrend === 'falling' ? 'CAINDO' : 'ESTÁVEL';
                                    const rsiStatus = d.rsiNow < 30 ? 'SOBREVENDIDO' : d.rsiNow > 70 ? 'SOBRECOMPRADO' : 'NEUTRO';
                                    const stochStatus = d.stochK <= 20 ? 'SOBREVENDIDO' : d.stochK >= 80 ? 'SOBRECOMPRADO' : 'NEUTRO';
                                    const rvolStatus = d.rvolNow > 2.5 ? 'ELEVADO' : d.rvolNow > 1.5 ? 'ACIMA DA MÉDIA' : d.rvolNow > 0.7 ? 'NORMAL' : 'BAIXO';
                                    const rvolColor = d.rvolNow > 2.5 ? '#C6FF00' : d.rvolNow > 1.5 ? '#00E5FF' : '#787b86';
                                    return (
                                        <div className="flex flex-col gap-2">
                                            <div className="text-[10px] text-[#787b86] uppercase font-black tracking-widest">Estado dos indicadores na entrada</div>
                                            <div className="grid grid-cols-3 gap-2">
                                                {/* ADX */}
                                                <div className="px-3 py-2.5 rounded-lg bg-[#1e222d] border border-[#2a2e39] flex flex-col gap-1">
                                                    <div className="text-[10px] text-[#787b86] font-black leading-none">ADX (Tendência)</div>
                                                    <div className={`text-[12px] font-black leading-none ${d.adxTrend === 'rising' ? 'text-[#C6FF00]' : d.adxTrend === 'falling' ? 'text-[#F23645]' : 'text-[#787b86]'}`}>
                                                        {d.adxNow.toFixed(0)}{adxArrow}
                                                    </div>
                                                    <div className={`text-[9px] font-bold leading-none ${d.adxTrend === 'rising' ? 'text-[#C6FF00]/70' : d.adxTrend === 'falling' ? 'text-[#F23645]/70' : 'text-[#787b86]/70'}`}>{adxStatus}</div>
                                                </div>
                                                {/* Didi */}
                                                <div className="px-3 py-2.5 rounded-lg bg-[#1e222d] border border-[#2a2e39] flex flex-col gap-1">
                                                    <div className="text-[10px] text-[#787b86] font-black leading-none">Didi (Cruzamento)</div>
                                                    {d.didiCrossedBarsAgo > 0 ? (
                                                        <>
                                                            <div className="text-[12px] font-black text-[#FF9800] leading-none">{d.didiCrossedBarsAgo}c atrás</div>
                                                            <div className="text-[9px] font-bold text-[#FF9800]/70 leading-none">{d.didiAligned ? 'alinhado' : 'fraco'}</div>
                                                        </>
                                                    ) : (
                                                        <>
                                                            <div className={`text-[12px] font-black leading-none ${d.didiAligned ? 'text-[#089981]' : 'text-[#787b86]'}`}>—</div>
                                                            <div className={`text-[9px] font-bold leading-none ${d.didiAligned ? 'text-[#089981]/70' : 'text-[#787b86]/70'}`}>{d.didiAligned ? 'alinhado' : 'sem cruzamento'}</div>
                                                        </>
                                                    )}
                                                </div>
                                                {/* Bollinger Bands */}
                                                <div className="px-3 py-2.5 rounded-lg bg-[#1e222d] border border-[#2a2e39] flex flex-col gap-1">
                                                    <div className="text-[10px] text-[#787b86] font-black leading-none">Bollinger Bands</div>
                                                    <div className={`text-[12px] font-black leading-none ${d.bbIsOpening ? 'text-[#C6FF00]' : 'text-[#787b86]'}`}>
                                                        {d.bbWidthPct.toFixed(1)}%
                                                    </div>
                                                    <div className={`text-[9px] font-bold leading-none ${d.bbIsOpening ? 'text-[#C6FF00]/70' : 'text-[#787b86]/70'}`}>{d.bbIsOpening ? 'abrindo' : 'fechando'}</div>
                                                </div>
                                                {/* TRIX */}
                                                <div className="px-3 py-2.5 rounded-lg bg-[#1e222d] border border-[#2a2e39] flex flex-col gap-1">
                                                    <div className="text-[10px] text-[#787b86] font-black leading-none">TRIX (Momentum)</div>
                                                    <div className={`text-[12px] font-black leading-none ${d.trixAboveSignal ? 'text-[#089981]' : 'text-[#F23645]'}`}>
                                                        {d.trixAboveSignal ? '↑' : '↓'}
                                                    </div>
                                                    <div className={`text-[9px] font-bold leading-none ${d.trixAboveSignal ? 'text-[#089981]/70' : 'text-[#F23645]/70'}`}>{d.trixAboveSignal ? 'acima signal' : 'abaixo signal'}</div>
                                                </div>
                                                {/* Estocástico */}
                                                <div className="px-3 py-2.5 rounded-lg bg-[#1e222d] border border-[#2a2e39] flex flex-col gap-1">
                                                    <div className="text-[10px] text-[#787b86] font-black leading-none">Estocástico K/D</div>
                                                    <div className={`text-[12px] font-black leading-none ${d.stochK <= 20 ? 'text-[#089981]' : d.stochK >= 80 ? 'text-[#F23645]' : 'text-white'}`}>
                                                        K:{d.stochK.toFixed(0)} / D:{d.stochD.toFixed(0)}
                                                    </div>
                                                    <div className={`text-[9px] font-bold leading-none ${d.stochK <= 20 ? 'text-[#089981]/70' : d.stochK >= 80 ? 'text-[#F23645]/70' : 'text-[#787b86]/70'}`}>{stochStatus}</div>
                                                </div>
                                                {/* RSI */}
                                                <div className="px-3 py-2.5 rounded-lg bg-[#1e222d] border border-[#2a2e39] flex flex-col gap-1">
                                                    <div className="text-[10px] text-[#787b86] font-black leading-none">RSI (Força)</div>
                                                    <div className={`text-[12px] font-black leading-none ${d.rsiNow < 30 ? 'text-[#089981]' : d.rsiNow > 70 ? 'text-[#F23645]' : 'text-white'}`}>
                                                        {d.rsiNow.toFixed(0)}
                                                    </div>
                                                    <div className={`text-[9px] font-bold leading-none ${d.rsiNow < 30 ? 'text-[#089981]/70' : d.rsiNow > 70 ? 'text-[#F23645]/70' : 'text-[#787b86]/70'}`}>{rsiStatus}</div>
                                                </div>
                                                {/* Volume Relativo */}
                                                <div className="px-3 py-2.5 rounded-lg bg-[#1e222d] border border-[#2a2e39] flex flex-col gap-1 col-span-3">
                                                    <div className="text-[10px] text-[#787b86] font-black leading-none">Volume Relativo</div>
                                                    <div className="flex items-center gap-2">
                                                        <span className={getVolumeRvolDot(d.rvolNow)} />
                                                        <span className="text-[12px] font-black leading-none" style={{ color: rvolColor }}>{d.rvolNow.toFixed(2)}x</span>
                                                        <span className="text-[9px] font-bold leading-none" style={{ color: `${rvolColor}99` }}>{rvolStatus}</span>
                                                    </div>
                                                </div>
                                            </div>
                                        </div>
                                    );
                                })()}
                            </div>
                        </>
                    )}
                    </div>
                </div>
            )}
        </div>
    );
};

const TradeMonitor: React.FC<Props> = ({
    openTrades, closedTrades, tfStats, onClose, onClearHistory,
    defaultLeverage, defaultCapital, onLeverageChange, onCapitalChange, portfolioHeat, onViewChart,
    className = '',
}) => {
    const [tab, setTab] = useState<'OPEN' | 'HISTORY' | 'STATS' | 'ANÁLISE'>('OPEN');

    const totalPnl = openTrades.reduce((s, t) => s + t.pnlUsdt, 0);
    const wins = closedTrades.filter(t => t.status === 'WIN').length;
    const losses = closedTrades.filter(t => t.status === 'LOSS').length;

    return (
        <div className={`flex flex-col flex-1 min-h-0 text-[#d1d4dc] ${className}`}>
            {/* Header */}
            <div className="shrink-0 p-2 border-b border-[#2a2e39] bg-[#1e222d]">
                <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-black text-white">TRADE MONITOR</span>
                    <div className="flex items-center gap-3 text-[10px]">
                        <span className="text-[#787b86]">{openTrades.length} abertos</span>
                        <span className={totalPnl >= 0 ? 'text-[#089981] font-bold' : 'text-[#F23645] font-bold'}>
                            {totalPnl >= 0 ? '+' : ''}${fmt(totalPnl)} PnL
                        </span>
                    </div>
                </div>

                {/* Portfolio Heat */}
                {portfolioHeat && (
                    <div className="mb-2">
                        <HeatBar heat={portfolioHeat} />
                    </div>
                )}

                {/* Config leverage/capital */}
                <div className="flex items-center gap-3 text-[10px]">
                    <div className="flex items-center gap-1">
                        <span className="text-[#787b86]">Lev:</span>
                        <select
                            value={defaultLeverage}
                            onChange={e => onLeverageChange(Number(e.target.value))}
                            className="bg-[#131722] border border-[#2a2e39] rounded px-1 text-[#C6FF00] font-bold outline-none"
                        >
                            {[1, 2, 3, 5, 10, 20, 25, 50, 75, 100, 125].map(v => (
                                <option key={v} value={v}>{v}x</option>
                            ))}
                        </select>
                    </div>
                    <div className="flex items-center gap-1">
                        <span className="text-[#787b86]">Capital $:</span>
                        <input
                            type="number"
                            value={defaultCapital}
                            onChange={e => onCapitalChange(Number(e.target.value))}
                            className="bg-[#131722] border border-[#2a2e39] rounded px-1 w-16 text-white outline-none"
                            min={1}
                        />
                    </div>
                    <div className="flex items-center gap-1 text-[9px] text-[#787b86]">
                        W:<span className="text-[#089981]">{wins}</span> L:<span className="text-[#F23645]">{losses}</span>
                    </div>
                </div>
            </div>

            {/* Tabs */}
            <div className="shrink-0 flex border-b border-[#2a2e39]">
                {(['OPEN', 'HISTORY', 'STATS', 'ANÁLISE'] as const).map(t => (
                    <button key={t} onClick={() => setTab(t)}
                        className={`flex-1 py-1.5 text-[9px] font-bold transition-colors ${tab === t ? 'text-[#C6FF00] border-b-2 border-[#C6FF00]' : 'text-[#787b86] hover:text-white'}`}>
                        {t === 'OPEN' ? `ABERTOS (${openTrades.length})` : t === 'HISTORY' ? `HIST (${closedTrades.length})` : t === 'STATS' ? 'STATS TF' : '🔍 ANÁLISE'}
                    </button>
                ))}
            </div>

            {/* Content */}
            <div className="flex-1 min-h-0 relative">
            <div className="absolute inset-0 overflow-y-auto custom-scrollbar p-2 flex flex-col gap-2" style={{ scrollbarWidth: 'thin', scrollbarColor: '#2a2e39 transparent' }}>
                {tab === 'OPEN' && (
                    openTrades.length === 0
                        ? <div className="text-center text-[#787b86] text-xs mt-8">Nenhum trade monitorado.<br />Sinais com score ≥ 80 são adicionados automaticamente.</div>
                        : openTrades.map(t => (
                            <React.Fragment key={t.id}>
                                <TradeCard
                                    t={t}
                                    onClose={() => onClose(t.id)}
                                    onViewChart={onViewChart ? () => onViewChart(t) : undefined}
                                />
                            </React.Fragment>
                        ))
                )}

                {tab === 'HISTORY' && (
                    <>
                        {closedTrades.length > 0 && (
                            <button onClick={onClearHistory} className="text-[9px] text-[#787b86] hover:text-[#F23645] self-end">
                                Limpar histórico
                            </button>
                        )}
                        {closedTrades.length === 0
                            ? <div className="text-center text-[#787b86] text-xs mt-8">Nenhum trade fechado ainda.</div>
                            : closedTrades.map(t => (
                                <React.Fragment key={t.id}>
                                    <TradeCard
                                        t={t}
                                        onClose={() => { }}
                                        onViewChart={onViewChart ? () => onViewChart(t) : undefined}
                                    />
                                </React.Fragment>
                            ))
                        }
                    </>
                )}

                {tab === 'STATS' && (
                    <div className="flex flex-col gap-2">
                        <div className="text-[10px] text-[#787b86] font-bold uppercase tracking-widest">Win Rate por Timeframe</div>
                        {tfStats.length === 0
                            ? <div className="text-center text-[#787b86] text-xs mt-4">Sem dados suficientes ainda.</div>
                            : tfStats.map(s => (
                                <div key={s.tf} className="p-2 rounded bg-[#1e222d] border border-[#2a2e39]">
                                    <div className="flex justify-between items-center mb-1">
                                        <span className="text-white font-bold text-xs">{s.tf}</span>
                                        <span className={`font-black text-xs ${s.winRate >= 50 ? 'text-[#089981]' : 'text-[#F23645]'}`}>
                                            {fmt(s.winRate, 0)}% WR
                                        </span>
                                    </div>
                                    <div className="w-full h-1.5 rounded-full bg-[#F23645]/30 overflow-hidden">
                                        <div className="h-full bg-[#089981] transition-all" style={{ width: `${s.winRate}%` }} />
                                    </div>
                                    <div className="flex justify-between text-[9px] text-[#787b86] mt-1">
                                        <span>{s.total} trades ({s.wins}W/{s.total - s.wins}L)</span>
                                        <span className={s.avgPnl >= 0 ? 'text-[#089981]' : 'text-[#F23645]'}>
                                            Avg {s.avgPnl >= 0 ? '+' : ''}{fmt(s.avgPnl)}%
                                        </span>
                                    </div>
                                </div>
                            ))
                        }
                    </div>
                )}

                {tab === 'ANÁLISE' && (() => {
                    const resolved = closedTrades.filter(t => t.status === 'WIN' || t.status === 'LOSS');
                    if (resolved.length < 3) return (
                        <div className="flex flex-col items-center justify-center h-full gap-3 text-center opacity-40">
                            <div className="text-2xl">🔍</div>
                            <div>
                                <p className="text-[10px] font-bold text-white uppercase">Dados insuficientes</p>
                                <p className="text-[9px] mt-1">Complete pelo menos 3 trades<br/>para gerar análise de padrões.</p>
                            </div>
                        </div>
                    );

                    const totalWins = resolved.filter(t => t.status === 'WIN').length;
                    const overallWR = (totalWins / resolved.length) * 100;
                    const totalPnlClosed = resolved.reduce((s, t) => s + t.pnlUsdt, 0);
                    const avgPnl = resolved.reduce((s, t) => s + t.pnlPercent, 0) / resolved.length;

                    // BUY vs SELL
                    const buyTrades = resolved.filter(t => t.type === 'BUY');
                    const sellTrades = resolved.filter(t => t.type === 'SELL');
                    const buyWR = buyTrades.length ? (buyTrades.filter(t => t.status === 'WIN').length / buyTrades.length) * 100 : 0;
                    const sellWR = sellTrades.length ? (sellTrades.filter(t => t.status === 'WIN').length / sellTrades.length) * 100 : 0;

                    // By symbol
                    const symbolMap: Record<string, { wins: number; total: number; pnl: number }> = {};
                    resolved.forEach(t => {
                        const s = t.symbol.replace('USDT', '');
                        if (!symbolMap[s]) symbolMap[s] = { wins: 0, total: 0, pnl: 0 };
                        symbolMap[s].total++;
                        symbolMap[s].pnl += t.pnlUsdt;
                        if (t.status === 'WIN') symbolMap[s].wins++;
                    });
                    const symbolArr = Object.entries(symbolMap)
                        .filter(([, v]) => v.total >= 2)
                        .map(([sym, v]) => ({ sym, wr: (v.wins / v.total) * 100, total: v.total, pnl: v.pnl }))
                        .sort((a, b) => b.wr - a.wr);
                    const topSymbols = symbolArr.slice(0, 3);
                    const worstSymbols = [...symbolArr].reverse().slice(0, 3).filter(s => s.wr < 50);

                    // Streak
                    let curStreak = 0; let streakType: 'WIN' | 'LOSS' | null = null;
                    for (let i = resolved.length - 1; i >= 0; i--) {
                        if (!streakType) { streakType = resolved[i].status as 'WIN' | 'LOSS'; curStreak = 1; }
                        else if (resolved[i].status === streakType) curStreak++;
                        else break;
                    }

                    // Insights
                    const insights: { icon: string; text: string; color: string }[] = [];
                    if (overallWR >= 55) insights.push({ icon: '🏆', text: `Win rate geral de ${overallWR.toFixed(0)}% — bom desempenho!`, color: '#089981' });
                    else if (overallWR < 40) insights.push({ icon: '⚠️', text: `Win rate de ${overallWR.toFixed(0)}% — revise entradas`, color: '#F23645' });

                    if (buyWR > sellWR + 15 && buyTrades.length >= 2) insights.push({ icon: '▲', text: `BUYs ganham ${buyWR.toFixed(0)}% vs SELL ${sellWR.toFixed(0)}% — prefira long`, color: '#089981' });
                    else if (sellWR > buyWR + 15 && sellTrades.length >= 2) insights.push({ icon: '▼', text: `SELLs ganham ${sellWR.toFixed(0)}% vs BUY ${buyWR.toFixed(0)}% — prefira short`, color: '#F23645' });

                    if (curStreak >= 3 && streakType === 'LOSS') insights.push({ icon: '🔴', text: `${curStreak} perdas seguidas — pause e revise`, color: '#F23645' });
                    if (curStreak >= 3 && streakType === 'WIN') insights.push({ icon: '🔥', text: `${curStreak} ganhos em sequência — estratégia funcionando!`, color: '#C6FF00' });

                    if (topSymbols.length > 0) insights.push({ icon: '⭐', text: `Melhor símbolo: ${topSymbols[0].sym} (${topSymbols[0].wr.toFixed(0)}% WR em ${topSymbols[0].total} trades)`, color: '#FFD700' });
                    if (worstSymbols.length > 0) insights.push({ icon: '🚫', text: `Evite ${worstSymbols[0].sym} agora (${worstSymbols[0].wr.toFixed(0)}% WR)`, color: '#FF9800' });

                    // Indicator performance analysis
                    type IndPerf = { wins: number; total: number };
                    const indAligned: Record<string, IndPerf> = {};
                    const indTotal: Record<string, IndPerf> = {};
                    const IND_NAMES = ['ADX', 'PDI/NDI', 'Didi', 'BB', 'TRIX', 'Stoch', 'RSI', 'RVOL'];

                    resolved.forEach(tr => {
                        if (!tr.signalDetails || Array.isArray(tr.signalDetails)) return;
                        const snap = (tr.signalDetails as any).indicatorSnapshot as IndicatorSnapshot | undefined;
                        if (!snap) return;
                        const buy = tr.type === 'BUY';
                        const win = tr.status === 'WIN';
                        const alignments: Record<string, boolean> = {
                            'ADX':     snap.adxTrend === 'rising',
                            'PDI/NDI': buy ? snap.pdiNow > snap.ndiNow : snap.ndiNow > snap.pdiNow,
                            'Didi':    snap.didiAligned && snap.didiCrossedBarsAgo > 0,
                            'BB':      snap.bbIsOpening,
                            'TRIX':    buy ? snap.trixAboveSignal : !snap.trixAboveSignal,
                            'Stoch':   buy ? snap.stochK < 35 : snap.stochK > 65,
                            'RSI':     buy ? snap.rsiNow < 50 : snap.rsiNow > 50,
                            'RVOL':    snap.rvolNow > 1.5,
                        };
                        IND_NAMES.forEach(name => {
                            if (!indAligned[name]) { indAligned[name] = { wins: 0, total: 0 }; indTotal[name] = { wins: 0, total: 0 }; }
                            indTotal[name].total++;
                            if (win) indTotal[name].wins++;
                            if (alignments[name]) {
                                indAligned[name].total++;
                                if (win) indAligned[name].wins++;
                            }
                        });
                    });
                    const indRows = IND_NAMES
                        .filter(n => indAligned[n]?.total >= 2)
                        .map(n => ({
                            name: n,
                            wr: (indAligned[n].wins / indAligned[n].total) * 100,
                            count: indAligned[n].total,
                            totalWr: indTotal[n].total ? (indTotal[n].wins / indTotal[n].total) * 100 : 0,
                        }))
                        .sort((a, b) => b.wr - a.wr);

                    return (
                        <div className="flex flex-col gap-3">
                            {/* Overall */}
                            <div className="p-2 rounded bg-[#1e222d] border border-[#2a2e39]">
                                <div className="text-[9px] text-tvTextMuted font-bold uppercase mb-2">Visão Geral</div>
                                <div className="grid grid-cols-2 gap-1.5">
                                    <div className="text-center p-1.5 rounded bg-[#131722]">
                                        <div className={`text-base font-black ${overallWR >= 50 ? 'text-[#089981]' : 'text-[#F23645]'}`}>{overallWR.toFixed(0)}%</div>
                                        <div className="text-[8px] text-tvTextMuted">Win Rate</div>
                                    </div>
                                    <div className="text-center p-1.5 rounded bg-[#131722]">
                                        <div className={`text-base font-black ${totalPnlClosed >= 0 ? 'text-[#089981]' : 'text-[#F23645]'}`}>{totalPnlClosed >= 0 ? '+' : ''}${fmt(totalPnlClosed)}</div>
                                        <div className="text-[8px] text-tvTextMuted">P&L Total</div>
                                    </div>
                                    <div className="text-center p-1.5 rounded bg-[#131722]">
                                        <div className={`text-sm font-black ${avgPnl >= 0 ? 'text-[#089981]' : 'text-[#F23645]'}`}>{avgPnl >= 0 ? '+' : ''}{avgPnl.toFixed(1)}%</div>
                                        <div className="text-[8px] text-tvTextMuted">Avg P&L</div>
                                    </div>
                                    <div className="text-center p-1.5 rounded bg-[#131722]">
                                        <div className={`text-sm font-black ${streakType === 'WIN' ? 'text-[#089981]' : 'text-[#F23645]'}`}>{curStreak}{streakType === 'WIN' ? '🔥' : '❌'}</div>
                                        <div className="text-[8px] text-tvTextMuted">Sequência atual</div>
                                    </div>
                                </div>
                            </div>

                            {/* BUY vs SELL */}
                            <div className="p-2 rounded bg-[#1e222d] border border-[#2a2e39]">
                                <div className="text-[9px] text-tvTextMuted font-bold uppercase mb-1.5">BUY vs SELL</div>
                                {buyTrades.length > 0 && (
                                    <div className="flex items-center gap-2 mb-1">
                                        <span className="text-[9px] text-[#089981] w-10">▲ BUY</span>
                                        <div className="flex-1 h-2 rounded-full bg-[#2a2e39] overflow-hidden">
                                            <div className="h-full bg-[#089981]" style={{ width: `${buyWR}%` }} />
                                        </div>
                                        <span className="text-[9px] text-[#089981] font-bold w-12 text-right">{buyWR.toFixed(0)}% ({buyTrades.length})</span>
                                    </div>
                                )}
                                {sellTrades.length > 0 && (
                                    <div className="flex items-center gap-2">
                                        <span className="text-[9px] text-[#F23645] w-10">▼ SELL</span>
                                        <div className="flex-1 h-2 rounded-full bg-[#2a2e39] overflow-hidden">
                                            <div className="h-full bg-[#F23645]" style={{ width: `${sellWR}%` }} />
                                        </div>
                                        <span className="text-[9px] text-[#F23645] font-bold w-12 text-right">{sellWR.toFixed(0)}% ({sellTrades.length})</span>
                                    </div>
                                )}
                            </div>

                            {/* Top Symbols */}
                            {symbolArr.length > 0 && (
                                <div className="p-2 rounded bg-[#1e222d] border border-[#2a2e39]">
                                    <div className="text-[9px] text-tvTextMuted font-bold uppercase mb-1.5">Por Símbolo (≥2 trades)</div>
                                    {symbolArr.map(s => (
                                        <div key={s.sym} className="flex items-center gap-2 mb-1 last:mb-0">
                                            <span className="text-[9px] text-white font-bold w-12 shrink-0">{s.sym}</span>
                                            <div className="flex-1 h-1.5 rounded-full bg-[#2a2e39] overflow-hidden">
                                                <div className={`h-full ${s.wr >= 50 ? 'bg-[#089981]' : 'bg-[#F23645]'}`} style={{ width: `${s.wr}%` }} />
                                            </div>
                                            <span className={`text-[9px] font-bold w-12 text-right ${s.wr >= 50 ? 'text-[#089981]' : 'text-[#F23645]'}`}>{s.wr.toFixed(0)}% ({s.total})</span>
                                        </div>
                                    ))}
                                </div>
                            )}

                            {/* Insights */}
                            {insights.length > 0 && (
                                <div className="p-2 rounded bg-[#1e222d] border border-[#2a2e39]">
                                    <div className="text-[9px] text-tvTextMuted font-bold uppercase mb-1.5">Insights do Agente</div>
                                    <div className="flex flex-col gap-1.5">
                                        {insights.map((ins, i) => (
                                            <div key={i} className="flex items-start gap-2 text-[9px] rounded px-2 py-1.5" style={{ backgroundColor: `${ins.color}10`, border: `1px solid ${ins.color}30` }}>
                                                <span className="shrink-0">{ins.icon}</span>
                                                <span style={{ color: ins.color }}>{ins.text}</span>
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            )}

                            {/* Indicator performance ranking */}
                            {indRows.length > 0 && (
                                <div className="p-2 rounded bg-[#1e222d] border border-[#2a2e39]">
                                    <div className="text-[9px] text-tvTextMuted font-bold uppercase mb-1.5 flex items-center gap-1.5">
                                        <span className="w-1 h-2.5 bg-[#C6FF00] rounded-full"></span>
                                        Indicadores — Win Rate quando alinhado
                                    </div>
                                    <div className="flex flex-col gap-1.5">
                                        {indRows.map((row, i) => (
                                            <div key={row.name}>
                                                <div className="flex items-center justify-between mb-0.5">
                                                    <div className="flex items-center gap-1.5">
                                                        <span className="text-[8px] font-black"
                                                            style={{ color: i === 0 ? '#C6FF00' : i === 1 ? '#00E5FF' : '#787b86' }}>
                                                            #{i + 1}
                                                        </span>
                                                        <span className="text-[9px] text-white font-bold">{row.name}</span>
                                                        <span className="text-[7px] text-[#787b86]">({row.count} trades alinhados)</span>
                                                    </div>
                                                    <div className="flex items-center gap-2">
                                                        <span className="text-[8px] text-[#787b86]">geral {row.totalWr.toFixed(0)}%</span>
                                                        <span className="text-[9px] font-black"
                                                            style={{ color: row.wr >= 55 ? '#089981' : row.wr >= 45 ? '#FFD700' : '#F23645' }}>
                                                            {row.wr.toFixed(0)}%
                                                        </span>
                                                    </div>
                                                </div>
                                                <div className="w-full h-1.5 rounded-full bg-[#131722] overflow-hidden">
                                                    <div className="h-full rounded-full transition-all"
                                                        style={{
                                                            width: `${row.wr}%`,
                                                            backgroundColor: row.wr >= 55 ? '#089981' : row.wr >= 45 ? '#FFD700' : '#F23645'
                                                        }} />
                                                </div>
                                            </div>
                                        ))}
                                        {indRows.length === 0 && (
                                            <div className="text-[9px] text-[#787b86] text-center py-2">
                                                Insuficiente — precisa de trades com snapshot de indicadores
                                            </div>
                                        )}
                                    </div>
                                </div>
                            )}
                        </div>
                    );
                })()}
            </div>
            </div>
        </div>
    );
};

export default TradeMonitor;
