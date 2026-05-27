import React, { useState, useMemo } from 'react';
import { useBacktest, BacktestResult, BatchLeaderRow, SortKey, coverageDaysFor } from '../hooks/useBacktest';
import { STRATEGY_LIST, StrategyType, StrategyParams, KIM_DEFAULTS } from '../utils/strategies';
import { runMonteCarlo, MonteCarloResult, runBootstrapPValue, BootstrapResult } from '../utils/riskEngine';

interface Props {
    symbol: string;
    watchlist?: { symbol: string }[];
    onOpenSymbol?: (symbol: string, interval: string) => void;
    onAddTrade?: (symbol: string, type: 'BUY' | 'SELL', interval: string, score: number) => void;
}

const fmt = (n: number, d = 1) => n.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
const fmtDate = (ts: number) => new Date(ts).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short', year: '2-digit' });

// ─── Tooltip para leigos ─────────────────────────────────────────────────────
const InfoTip = ({ text }: { text: string }) => (
    <span className="group relative inline-flex items-center cursor-help">
        <svg className="w-2.5 h-2.5 text-text-muted group-hover:text-accent transition-colors shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
        </svg>
        <span className="pointer-events-none absolute bottom-full left-1/2 -translate-x-1/2 mb-1.5 hidden group-hover:block z-50 w-60 bg-bg-panel border border-[#C6FF00]/30 text-text text-[12px] leading-relaxed rounded-lg p-2.5 shadow-2xl whitespace-pre-line">
            {text}
        </span>
    </span>
);

// ─── Reliability config ──────────────────────────────────────────────────────
const RELIABILITY_CONFIG = {
    HIGH:         { label: 'Confiável',    color: 'text-green', bg: 'bg-[#089981]/10 border-[#089981]/40' },
    MEDIUM:       { label: 'Aceitável',    color: 'text-amber', bg: 'bg-[#FFD700]/10 border-[#FFD700]/40' },
    LOW:          { label: 'Poucos dados', color: 'text-amber', bg: 'bg-[#FF9800]/10 border-[#FF9800]/40' },
    INSUFFICIENT: { label: 'Inválido',     color: 'text-red', bg: 'bg-[#F23645]/10 border-[#F23645]/40' },
};

// ─── Coverage table ──────────────────────────────────────────────────────────
const CoverageTable = ({ timeframes, limit }: { timeframes: string[]; limit: number }) => {
    const ALL_TF = ['5m', '15m', '30m', '1h', '2h', '4h', '1d'];
    return (
        <div className="p-3 bg-bg rounded-lg border border-border-strong">
            <div className="text-[12px] text-text-muted uppercase tracking-wide mb-2 font-bold">
                Cobertura com {limit} candles
            </div>
            <div className="grid grid-cols-4 gap-1.5">
                {ALL_TF.filter(tf => timeframes.includes(tf)).map(tf => {
                    const days = coverageDaysFor(tf, limit);
                    const ok = days >= 90;
                    const warn = days >= 30 && days < 90;
                    return (
                        <div key={tf} className={`rounded-lg px-2 py-1.5 border text-center ${ok ? 'border-[#089981]/40 bg-[#089981]/10' : warn ? 'border-[#FFD700]/40 bg-[#FFD700]/10' : 'border-[#F23645]/40 bg-[#F23645]/10'}`}>
                            <div className="text-[11px] font-black text-text-bright">{tf}</div>
                            <div className={`text-[11px] font-bold mt-0.5 ${ok ? 'text-green' : warn ? 'text-amber' : 'text-red'}`}>
                                {days < 7 ? `${days}d` : days < 60 ? `${Math.round(days / 7)}sem` : days < 365 ? `${Math.round(days / 30)}m` : `${(days / 365).toFixed(1)}a`}
                            </div>
                        </div>
                    );
                })}
            </div>
            <div className="flex gap-4 mt-2 text-[11px] text-text-muted">
                <span><span className="text-green">■</span> ≥90d confiável</span>
                <span><span className="text-amber">■</span> 30-90d aceitável</span>
                <span><span className="text-red">■</span> &lt;30d insuficiente</span>
            </div>
        </div>
    );
};

// ─── Equity Curve SVG ────────────────────────────────────────────────────────
const EquityCurve = ({ curve, height = 60 }: { curve: { time: number; value: number }[]; height?: number }) => {
    if (curve.length < 3) return (
        <div className="h-16 flex items-center justify-center text-[12px] text-text-muted">Sem dados de equity</div>
    );
    const values = curve.map(p => p.value);
    const min = Math.min(...values);
    const max = Math.max(...values);
    const range = max - min || 1;
    const w = 300; const h = height;
    const pts = curve.map((p, i) => `${(i / (curve.length - 1)) * w},${h - ((p.value - min) / range) * (h - 4) - 2}`).join(' ');
    const finalVal = values[values.length - 1];
    const color = finalVal >= 100 ? '#089981' : '#F23645';
    const midY = h - ((100 - min) / range) * (h - 4) - 2;
    return (
        <svg width="100%" height={h} viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" className="overflow-visible">
            <line x1="0" y1={midY} x2={w} y2={midY} stroke="#2a2e39" strokeWidth="0.8" strokeDasharray="3 3" />
            <defs>
                <linearGradient id={`eq-${color.slice(1)}`} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor={color} stopOpacity="0.25" />
                    <stop offset="100%" stopColor={color} stopOpacity="0.02" />
                </linearGradient>
                <clipPath id="eq-clip"><rect x="0" y="0" width={w} height={h} /></clipPath>
            </defs>
            <polygon points={`0,${h} ${pts} ${w},${h}`} fill={`url(#eq-${color.slice(1)})`} clipPath="url(#eq-clip)" />
            <polyline points={pts} fill="none" stroke={color} strokeWidth="1.5" strokeLinejoin="round" />
            <text x="2" y="10" fontSize="8" fill="#787b86">100</text>
            <text x="2" y={h - 2} fontSize="8" fill="#787b86">{fmt(min, 0)}</text>
            <text x={w - 2} y="10" fontSize="8" fill={color} textAnchor="end">{fmt(finalVal, 1)}</text>
        </svg>
    );
};

// ─── Monte Carlo Fan SVG ──────────────────────────────────────────────────────
const MonteCarloFan = ({
    curve,
    mc,
    height = 72,
}: {
    curve: { time: number; value: number }[];
    mc: MonteCarloResult;
    height?: number;
}) => {
    const w = 300;
    const h = height;
    const CURVE_RATIO = 0.62; // 62% para a curva real, 38% para o leque MC
    const curveW = w * CURVE_RATIO;
    const fanEndX = w;

    const curveVals = curve.map(p => p.value);
    const allVals = [...curveVals, mc.p5, mc.p50, mc.p95, 100];
    const min = Math.min(...allVals) * 0.98;
    const max = Math.max(...allVals) * 1.02;
    const range = max - min || 1;
    const toY = (v: number) => h - ((v - min) / range) * (h - 6) - 3;

    const curvePts = curve
        .map((p, i) => `${(i / (curve.length - 1)) * curveW},${toY(p.value)}`)
        .join(' ');

    const lastVal = curveVals[curveVals.length - 1];
    const lastY = toY(lastVal);
    const p5Y  = toY(mc.p5);
    const p50Y = toY(mc.p50);
    const p95Y = toY(mc.p95);
    const curveColor = lastVal >= 100 ? '#089981' : '#F23645';

    return (
        <svg width="100%" height={h} viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" className="overflow-visible">
            <defs>
                <clipPath id="mc-clip"><rect x="0" y="0" width={w} height={h} /></clipPath>
            </defs>

            {/* Linha de referência 100 */}
            <line x1="0" y1={toY(100)} x2={w} y2={toY(100)} stroke="#2a2e39" strokeWidth="0.8" strokeDasharray="3 3" />

            {/* Fan: região sombreada p5→p95 */}
            <polygon
                points={`${curveW},${lastY} ${fanEndX},${p95Y} ${fanEndX},${p5Y}`}
                fill="#787b86"
                opacity="0.1"
                clipPath="url(#mc-clip)"
            />

            {/* Curva real de equity */}
            <polyline points={curvePts} fill="none" stroke={curveColor} strokeWidth="1.5" strokeLinejoin="round" />

            {/* Separador curva → fan */}
            <line x1={curveW} y1="0" x2={curveW} y2={h} stroke="#2a2e39" strokeWidth="0.6" strokeDasharray="2 2" />

            {/* Linhas do fan */}
            <line x1={curveW} y1={lastY} x2={fanEndX} y2={p95Y} stroke="#089981" strokeWidth="1.2" strokeDasharray="4 2" opacity="0.85" />
            <line x1={curveW} y1={lastY} x2={fanEndX} y2={p50Y} stroke="#d1d4dc" strokeWidth="1.4" strokeDasharray="5 2" opacity="0.9" />
            <line x1={curveW} y1={lastY} x2={fanEndX} y2={p5Y}  stroke="#F23645" strokeWidth="1.2" strokeDasharray="4 2" opacity="0.85" />

            {/* Labels dos percentis */}
            <text x={fanEndX - 2} y={Math.max(p95Y - 2, 9)} fontSize="7" fill="#089981" textAnchor="end">{fmt(mc.p95, 0)}</text>
            <text x={fanEndX - 2} y={p50Y - 2} fontSize="7" fill="#d1d4dc" textAnchor="end">{fmt(mc.p50, 0)}</text>
            <text x={fanEndX - 2} y={Math.min(p5Y + 8, h - 1)} fontSize="7" fill="#F23645" textAnchor="end">{fmt(mc.p5, 0)}</text>

            {/* Label "histórico" e "MC" */}
            <text x="2" y="9" fontSize="6.5" fill="#787b86">real</text>
            <text x={curveW + 3} y="9" fontSize="6.5" fill="#787b86">MC →</text>
        </svg>
    );
};

// ─── Stars rating ─────────────────────────────────────────────────────────────
const Stars = ({ score }: { score: number }) => {
    const stars = score >= 65 ? 3 : score >= 40 ? 2 : score >= 20 ? 1 : 0;
    return (
        <div className="flex gap-0.5">
            {[1, 2, 3].map(i => (
                <svg key={i} className={`w-3 h-3 ${i <= stars ? 'text-amber' : 'text-[#2a2e39]'}`} fill="currentColor" viewBox="0 0 20 20">
                    <path d="M9.049 2.927c.3-.921 1.603-.921 1.902 0l1.07 3.292a1 1 0 00.95.69h3.462c.969 0 1.371 1.24.588 1.81l-2.8 2.034a1 1 0 00-.364 1.118l1.07 3.292c.3.921-.755 1.688-1.54 1.118l-2.8-2.034a1 1 0 00-1.175 0l-2.8 2.034c-.784.57-1.838-.197-1.539-1.118l1.07-3.292a1 1 0 00-.364-1.118L2.98 8.72c-.783-.57-.38-1.81.588-1.81h3.461a1 1 0 00.951-.69l1.07-3.292z" />
                </svg>
            ))}
        </div>
    );
};

// ─── Trade row ────────────────────────────────────────────────────────────────
const TradeRow = ({ t, i }: { t: any; i: number }) => (
    <div className={`grid grid-cols-5 text-[12px] py-1 px-2 ${i % 2 === 0 ? 'bg-bg-panel' : 'bg-[#1a1e2a]'} rounded`}>
        <span className={t.type === 'BUY' ? 'text-green font-bold' : 'text-red font-bold'}>{t.type}</span>
        <span className="text-text-muted">{fmtDate(t.entryTime * 1000)}</span>
        <span className={t.profitPercent >= 0 ? 'text-green font-bold' : 'text-red font-bold'}>
            {t.profitPercent >= 0 ? '+' : ''}{fmt(t.profitPercent)}%
        </span>
        <span className="text-text-muted">{t.reason === 'Take Profit' ? 'TP ✓' : 'SL ✗'}</span>
        <span className="text-text-muted text-right">{t.balanceAfter ? fmt(t.balanceAfter, 1) : '-'}</span>
    </div>
);

// ─── Main result card ─────────────────────────────────────────────────────────
const ResultCard = ({ r, rank, expanded, onToggle, onOpen, onTrack }: {
    r: BacktestResult; rank: number; expanded: boolean; onToggle: () => void;
    onOpen?: () => void;
    onTrack?: (type: 'BUY' | 'SELL') => void;
}) => {
    const s = r.summary;
    const rel = RELIABILITY_CONFIG[r.reliability];

    const { mc, bootstrap } = useMemo((): { mc: MonteCarloResult | null; bootstrap: BootstrapResult | null } => {
        if (!expanded || s.trades.length < 5) return { mc: null, bootstrap: null };
        return { mc: runMonteCarlo(s.trades), bootstrap: runBootstrapPValue(s.trades, 500) };
    }, [expanded, s.trades]);
    const pnlColor = s.totalReturn >= 0 ? 'text-green' : 'text-red';
    const wrColor = s.winRate >= 55 ? 'text-green' : s.winRate >= 45 ? 'text-amber' : 'text-red';
    const isGood = r.score >= 40 && r.reliability !== 'INSUFFICIENT';
    const wins = s.trades.filter(t => t.profitPercent > 0).length;
    const losses = s.trades.filter(t => t.profitPercent <= 0).length;

    return (
        <div className={`rounded-lg border overflow-hidden transition-all ${isGood ? 'border-[#089981]/30' : 'border-border-strong'} ${r.reliability === 'INSUFFICIENT' ? 'opacity-50' : ''}`}>
            {/* Card header */}
            <button onClick={onToggle} className="w-full bg-bg-surface hover:bg-[#252a38] transition-colors text-left">
                <div className="flex items-start gap-3 p-3">
                    {/* Rank + score */}
                    <div className="flex flex-col items-center min-w-[32px] pt-0.5">
                        <span className="text-[12px] text-text-muted font-mono">#{rank}</span>
                        <Stars score={r.score} />
                        <span className="text-[11px] text-accent font-black mt-1">{r.score}</span>
                    </div>

                    {/* Main info */}
                    <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-[11px] font-black text-text-bright leading-tight">{r.strategyName}</span>
                            <span className="text-[12px] bg-bg-panel border border-border-strong px-1.5 py-0.5 rounded font-mono text-text-muted">{r.timeframe}</span>
                            {r.comboNames && (
                                <span className="text-[11px] px-1.5 py-0.5 rounded border font-bold bg-[#C6FF00]/10 border-[#C6FF00]/40 text-accent">
                                    🔗 {r.comboNames.length} estratégias
                                </span>
                            )}
                            <span className={`text-[11px] px-2 py-0.5 rounded-full border font-bold flex items-center gap-1 ${rel.bg} ${rel.color}`}>
                                {rel.label}
                                <InfoTip text={'Confiabilidade dos Dados\n\n✅ Confiável = 80+ trades e 90+ dias testados\n🟡 Aceitável = 40+ trades ou 60+ dias\n🟠 Poucos dados = 20+ trades ou 30+ dias\n❌ Inválido = menos de 20 trades ou 30 dias\n\nResultados com poucos dados podem ser coincidência. Só confie em estratégias CONFIÁVEL ou ACEITÁVEL.'} />
                            </span>
                        </div>
                        <div className="text-[11px] text-text-muted mt-1">
                            {fmtDate(r.startDate)} → {fmtDate(r.endDate)} &nbsp;·&nbsp; {r.coverageDays}d &nbsp;·&nbsp; {r.totalCandles} candles
                            {r.confluenceCount != null && (
                                <span className="ml-2 text-accent/70">· {r.confluenceCount} confluências detectadas</span>
                            )}
                        </div>
                        <div className="flex gap-4 mt-1.5 flex-wrap">
                            <span className={`text-[11px] font-black ${wrColor}`} title="Taxa de Acerto — % de trades lucrativos">{fmt(s.winRate, 0)}% WR</span>
                            <span className={`text-[11px] font-bold ${pnlColor}`} title="Retorno Total no período simulado (com taxas de 0.2% incluídas)">{s.totalReturn >= 0 ? '+' : ''}{fmt(s.totalReturn)}%</span>
                            <span className="text-[12px] text-text-muted" title="Profit Factor — total ganho ÷ total perdido. Acima de 1.5 é sólido">PF {fmt(s.profitFactor)}</span>
                            <span className="text-[12px] text-text-muted" title="Número de operações simuladas — mais trades = resultado mais confiável">{s.totalTrades} trades</span>
                        </div>
                    </div>

                    {/* Chevron */}
                    <svg className={`w-4 h-4 text-text-muted mt-1 transition-transform shrink-0 ${expanded ? 'rotate-180' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                    </svg>
                </div>

                {/* Win rate bar */}
                <div className="flex h-1.5 mx-3 mb-3 rounded-full overflow-hidden">
                    <div className="bg-[#089981] h-full transition-all" style={{ width: `${s.winRate}%` }} />
                    <div className="bg-[#F23645] h-full flex-1" />
                </div>
            </button>

            {/* Action buttons */}
            {(onOpen || onTrack) && (
                <div className="flex gap-1.5 px-3 pb-2.5 bg-bg-surface">
                    {onOpen && (
                        <button
                            onClick={onOpen}
                            className="flex-1 py-1.5 rounded-lg bg-bg-panel border border-border-strong text-[11px] font-bold text-text-muted hover:text-text-bright hover:border-border-focus transition-colors flex items-center justify-center gap-1"
                        >
                            <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" /></svg>
                            Ver Gráfico
                        </button>
                    )}
                    {onTrack && (
                        <>
                            <button
                                onClick={() => onTrack('BUY')}
                                className="flex-1 py-1.5 rounded-lg bg-[#089981]/15 border border-[#089981]/40 text-[11px] font-bold text-green hover:bg-[#089981]/25 transition-colors flex items-center justify-center gap-1"
                            >
                                ▲ Acompanhar Long
                            </button>
                            <button
                                onClick={() => onTrack('SELL')}
                                className="flex-1 py-1.5 rounded-lg bg-[#F23645]/15 border border-[#F23645]/40 text-[11px] font-bold text-red hover:bg-[#F23645]/25 transition-colors flex items-center justify-center gap-1"
                            >
                                ▼ Short
                            </button>
                        </>
                    )}
                </div>
            )}

            {/* Expanded detail */}
            {expanded && (
                <div className="bg-bg-panel border-t border-border-strong p-3 flex flex-col gap-3">
                    {/* Strategy description */}
                    <div className="flex items-start gap-2 bg-bg-surface rounded-lg p-2.5 border border-border-strong">
                        <svg className="w-4 h-4 text-accent shrink-0 mt-0.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                        </svg>
                        <p className="text-[12px] text-text leading-relaxed">{r.strategyDesc}</p>
                    </div>

                    {/* Equity curve */}
                    <div className="bg-bg rounded-lg p-3 border border-border-strong">
                        <div className="text-[11px] text-text-muted uppercase tracking-wide mb-2 font-bold">Curva de Capital (base 100)</div>
                        <EquityCurve curve={s.equityCurve} height={64} />
                    </div>

                    {/* Monte Carlo */}
                    {mc ? (
                        <div className="bg-bg rounded-lg p-3 border border-border-strong">
                            <div className="flex items-center justify-between mb-2">
                                <div className="text-[11px] text-text-muted uppercase tracking-wide font-bold flex items-center gap-1">
                                    Monte Carlo — 5 000 simulações
                                    <InfoTip text={'Simulação de Cenários Futuros\n\nEmbaralha a ordem dos trades 5.000 vezes para simular diferentes futuros possíveis.\n\n📈 p95 (verde) = cenário otimista — os 5% melhores futuros\n— p50 (branco) = cenário mais provável — mediana\n📉 p5 (vermelho) = cenário pessimista — os 5% piores futuros\n\nO "cone" mostra a incerteza: quanto mais largo, menos previsível a estratégia.'} />
                                </div>
                                <div className="flex gap-1 text-[11px]">
                                    <span className="text-red">── p5</span>
                                    <span className="text-text mx-0.5">── p50</span>
                                    <span className="text-green">── p95</span>
                                </div>
                            </div>
                            <MonteCarloFan curve={s.equityCurve} mc={mc} height={72} />
                            <div className="flex flex-wrap gap-2 mt-3">
                                <span className={`text-[11px] px-2.5 py-1 rounded-full border font-bold flex items-center gap-1 ${mc.ruinProbability > 10 ? 'bg-[#F23645]/10 border-[#F23645]/40 text-red' : mc.ruinProbability > 3 ? 'bg-[#FF9800]/10 border-[#FF9800]/40 text-amber' : 'bg-[#089981]/10 border-[#089981]/40 text-green'}`}>
                                    Ruína &lt;-50%: {fmt(mc.ruinProbability, 1)}%
                                    <InfoTip text={'Risco de Ruína\n\nEm quantas das 5.000 simulações a estratégia perdeu mais de 50% do capital.\n\n✅ Abaixo de 3% = seguro\n⚠ 3–10% = atenção\n❌ Acima de 10% = alto risco de perda severa\n\nEx: 2% = em 100 futuros simulados, 2 terminaram em ruína.'} />
                                </span>
                                <span className={`text-[11px] px-2.5 py-1 rounded-full border font-bold flex items-center gap-1 ${mc.positiveProb >= 60 ? 'bg-[#089981]/10 border-[#089981]/40 text-green' : 'bg-[#FF9800]/10 border-[#FF9800]/40 text-amber'}`}>
                                    Lucrativo: {fmt(mc.positiveProb, 0)}%
                                    <InfoTip text={'Probabilidade de Lucro\n\nEm quantas das 5.000 simulações a estratégia terminou no positivo.\n\n✅ Acima de 60% = a estratégia tende a lucrar\n⚠ Abaixo de 50% = em mais da metade dos cenários, perde dinheiro'} />
                                </span>
                                <span className={`text-[11px] px-2.5 py-1 rounded-full border font-bold flex items-center gap-1 ${mc.maxDD_p50 > 25 ? 'bg-[#F23645]/10 border-[#F23645]/40 text-red' : mc.maxDD_p50 > 15 ? 'bg-[#FF9800]/10 border-[#FF9800]/40 text-amber' : 'bg-bg-active border-border-focus text-text-muted'}`}>
                                    DD mediano: -{fmt(mc.maxDD_p50, 0)}%
                                    <InfoTip text={'Queda Máxima Esperada (Cenário Médio)\n\nNo cenário mais provável (p50), qual seria o maior baque consecutivo.\n\n✅ Abaixo de 15% = tolerável\n⚠ 15–25% = exige preparo psicológico\n❌ Acima de 25% = difícil de aguentar sem abandonar a estratégia'} />
                                </span>
                                <span className={`text-[11px] px-2.5 py-1 rounded-full border font-bold flex items-center gap-1 ${mc.maxDD_p95 > 40 ? 'bg-[#F23645]/10 border-[#F23645]/40 text-red' : 'bg-bg-active border-border-focus text-text-muted'}`}>
                                    DD pessimista: -{fmt(mc.maxDD_p95, 0)}%
                                    <InfoTip text={'Queda Máxima no Pior Cenário (p5)\n\nNos 5% piores futuros simulados, qual seria o baque máximo. Serve como "stress test" — o quanto você pode perder se tudo correr mal.\n\nDimensione sua posição para sobreviver a este número.'} />
                                </span>
                                {bootstrap && (() => {
                                    const bsCfg = {
                                        SIGNIFICANT:  { cls: 'bg-[#089981]/10 border-[#089981]/40 text-green', icon: '✓', label: 'Significativo' },
                                        MARGINAL:     { cls: 'bg-[#FFD700]/10 border-[#FFD700]/40 text-amber', icon: '~', label: 'Marginal' },
                                        INCONCLUSIVE: { cls: 'bg-[#F23645]/10 border-[#F23645]/40 text-red', icon: '✗', label: 'Inconclusivo' },
                                    }[bootstrap.label];
                                    return (
                                        <span className={`text-[11px] px-2.5 py-1 rounded-full border font-bold flex items-center gap-1 ${bsCfg.cls}`}>
                                            {bsCfg.icon} {bsCfg.label} p={fmt(bootstrap.pValue, 2)}
                                            <InfoTip text={'Teste de Significância (Bootstrap p-value)\n\nVerifica se o lucro é real ou fruto de sorte pura.\n\n✅ p < 0.05 (verde) = apenas 5% de chance de ser sorte → edge estatisticamente real\n⚠ p = 0.05–0.15 (amarelo) = marginal, use com cautela\n❌ p > 0.15 (vermelho) = pode ser coincidência, não confie no resultado\n\nEx: p=0.03 = em 500 simulações aleatórias, somente 3% bateu o retorno real.'} />
                                        </span>
                                    );
                                })()}
                            </div>
                        </div>
                    ) : s.trades.length < 5 ? (
                        <div className="bg-bg rounded-lg p-3 border border-border-strong flex items-center gap-2">
                            <span className="text-text-muted text-sm">⚗</span>
                            <p className="text-[11px] text-text-muted">Monte Carlo requer mínimo 5 trades — apenas {s.trades.length} disponíveis.</p>
                        </div>
                    ) : null}

                    {/* Metrics grid */}
                    <div className="grid grid-cols-3 gap-2">
                        {([
                            {
                                label: 'Win Rate', value: `${fmt(s.winRate, 0)}%`, good: s.winRate >= 55, bad: s.winRate < 40,
                                tip: 'Taxa de Acerto\n\nDe cada 100 sinais, quantos fecharam no lucro.\n\nEx: 60% = 60 trades lucrativos em 100.\n\n✅ Acima de 55% = sólido\n⚠ Abaixo de 40% = fraco\n\nAtenção: um WR de 45% com payoff alto (2:1) ainda lucra.',
                            },
                            {
                                label: 'Profit Factor', value: fmt(s.profitFactor), good: s.profitFactor >= 2, bad: s.profitFactor < 1,
                                tip: 'Fator de Lucro\n\nTotal ganho ÷ Total perdido.\n\nEx: PF=2.0 → para cada R$1 perdido, ganhou R$2.\n\n✅ Acima de 1.5 = estratégia sólida\n❌ Abaixo de 1.0 = está perdendo dinheiro no total',
                            },
                            {
                                label: 'Retorno Total', value: `${s.totalReturn >= 0 ? '+' : ''}${fmt(s.totalReturn)}%`, good: s.totalReturn > 0, bad: s.totalReturn < 0,
                                tip: 'Retorno Total no Período\n\nQuanto a estratégia teria rendido se você seguisse todos os sinais, incluindo as taxas de 0.2%.\n\nEx: +45% = capital inicial multiplicado em 45% no período testado.',
                            },
                            {
                                label: 'Max Drawdown', value: `-${fmt(s.maxDrawdown, 0)}%`, good: s.maxDrawdown < 10, bad: s.maxDrawdown > 25,
                                tip: 'Queda Máxima Consecutiva\n\nO maior baque que a estratégia sofreu antes de se recuperar.\n\nEx: -20% = em algum momento o capital caiu 20% do pico.\n\n✅ Abaixo de 15% = controlado\n❌ Acima de 25% = alto risco psicológico e financeiro',
                            },
                            {
                                label: 'Payoff (G/P)', value: `${fmt(s.payoff)}:1`, good: s.payoff >= 1.5, bad: s.payoff < 1,
                                tip: 'Proporção Ganho/Perda\n\nGanho médio por trade ÷ Perda média por trade.\n\nEx: 2.0:1 = quando ganha, ganha o dobro do que perde.\n\n✅ Acima de 1.5 = favorável\n❌ Abaixo de 1.0 = perde mais do que ganha em cada trade',
                            },
                            {
                                label: 'Total Trades', value: String(s.totalTrades), good: s.totalTrades >= 50, bad: s.totalTrades < 10,
                                tip: 'Quantidade de Trades\n\nNúmero de operações simuladas no período. Quanto mais, mais confiável o resultado.\n\n✅ Acima de 50 = resultado estatisticamente relevante\n⚠ Abaixo de 20 = pode ser coincidência',
                            },
                            {
                                label: 'Sharpe Ratio', value: fmt(r.sharpeRatio), good: r.sharpeRatio >= 1, bad: r.sharpeRatio < 0,
                                tip: 'Índice Sharpe\n\nMede retorno vs risco total. Sharpe = retorno extra ÷ volatilidade.\n\nEx: Sharpe=1.5 → a estratégia rendeu 1.5× mais do que o risco que assumiu.\n\n✅ Acima de 1.0 = excelente em crypto\n❌ Abaixo de 0 = não compensa o risco',
                            },
                            {
                                label: 'Sortino', value: fmt(r.sortinoRatio), good: r.sortinoRatio >= 1.5, bad: r.sortinoRatio < 0,
                                tip: 'Índice Sortino\n\nIgual ao Sharpe, mas penaliza APENAS as quedas (volatilidade negativa). Ignora os picos para cima.\n\nEx: Sortino=2.0 → as perdas são baixas em relação ao retorno.\n\n✅ Acima de 1.5 = as quedas são controladas',
                            },
                            {
                                label: 'Calmar', value: fmt(r.calmarRatio), good: r.calmarRatio >= 1, bad: r.calmarRatio < 0,
                                tip: 'Índice Calmar\n\nRetorno anualizado ÷ Drawdown máximo.\n\nEx: Calmar=2.0 → a estratégia rendeu o dobro do seu pior baque. Mede se o risco sofrido "valeu a pena".\n\n✅ Acima de 1.0 = o retorno justifica o drawdown',
                            },
                            {
                                label: 'Melhor Trade', value: `+${fmt(s.bestTrade)}%`, good: true, bad: false,
                                tip: 'Maior Ganho em Um Trade\n\nO trade mais lucrativo no período simulado.\n\nÚtil para identificar se o retorno depende de poucos trades excepcionais (risco de overfitting).',
                            },
                            {
                                label: 'Pior Trade', value: `${fmt(s.worstTrade)}%`, good: false, bad: true,
                                tip: 'Maior Perda em Um Trade\n\nO trade mais prejudicial no período simulado.\n\nCaso o SL/TP adaptativo esteja funcionando, esta perda deve ser controlada (geralmente < 5% do capital).',
                            },
                            {
                                label: 'Taxas Pagas', value: `-${fmt(s.totalFees, 1)}%`, good: false, bad: s.totalFees > 5,
                                tip: 'Custo Total de Taxas\n\nSoma das taxas de entrada e saída (0.1% cada = 0.2% por trade) sobre todos os trades simulados.\n\nEx: -3% = as taxas consumiram 3% do capital. Estratégias com muitos trades curtos acumulam custo alto.',
                            },
                        ] as { label: string; value: string; good: boolean; bad: boolean; tip: string }[]).map(m => (
                            <div key={m.label} className="bg-bg-surface rounded-lg p-2.5 border border-border-strong">
                                <div className="text-[11px] text-text-muted uppercase leading-tight flex items-center gap-1">
                                    {m.label} <InfoTip text={m.tip} />
                                </div>
                                <div className={`text-[13px] font-black mt-1 ${m.good ? 'text-green' : m.bad ? 'text-red' : 'text-text-bright'}`}>{m.value}</div>
                            </div>
                        ))}
                    </div>

                    {/* Reliability warning */}
                    {(r.reliability === 'LOW' || r.reliability === 'INSUFFICIENT') && (
                        <div className="flex items-start gap-2 bg-[#FF9800]/10 border border-[#FF9800]/30 rounded-lg p-2.5">
                            <span className="text-amber text-sm shrink-0">⚠</span>
                            <p className="text-[12px] text-amber leading-relaxed">
                                {r.reliability === 'INSUFFICIENT'
                                    ? `Apenas ${s.totalTrades} trades em ${r.coverageDays} dias — resultado estatisticamente inválido. Use timeframes maiores ou mais candles.`
                                    : `${s.totalTrades} trades em ${r.coverageDays} dias — dado limitado. Resultado pode ser coincidência. Prefira HIGH para confiar.`
                                }
                            </p>
                        </div>
                    )}

                    {/* Trade history */}
                    {s.trades.length > 0 && (
                        <div>
                            <div className="flex items-center justify-between mb-2">
                                <span className="text-[12px] text-text-muted uppercase tracking-wide font-bold">Histórico de Trades</span>
                                <span className="text-[11px] text-text-muted">{Math.min(s.trades.length, 15)} de {s.trades.length}</span>
                            </div>
                            <div className="grid grid-cols-5 text-[11px] text-text-muted uppercase px-2 mb-1 font-bold">
                                <span>Dir</span><span>Entrada</span><span>P&L</span><span>Saída</span><span className="text-right">Saldo</span>
                            </div>
                            <div className="flex flex-col gap-0.5 max-h-48 overflow-y-auto custom-scrollbar">
                                {s.trades.slice(-15).reverse().map((t, i) => (
                                    <React.Fragment key={i}><TradeRow t={t} i={i} /></React.Fragment>
                                ))}
                            </div>
                        </div>
                    )}

                    {/* Score explanation */}
                    <div className="flex flex-wrap items-center gap-1.5 bg-bg rounded-lg p-2.5 border border-border-strong">
                        <span className="text-[11px] text-text-muted flex items-center gap-1">
                            Score {r.score}/100
                            <InfoTip text={'Nota Final da Estratégia (0–100)\n\nCalculada com 4 critérios:\n\n• Win Rate: até 30pts (80%+ WR = máximo)\n• Profit Factor: até 40pts (PF 4.0+ = máximo)\n• Max Drawdown: penaliza até 20pts (DD 50% = -20)\n• Confiabilidade: bônus de dados (HIGH = +10)\n\n✅ Acima de 60 = promissor para tracking\n⚠ Abaixo de 40 = não é auto-adicionado ao monitor'} />
                            =
                        </span>
                        <span className="text-[11px] text-green font-bold">WR ({fmt(Math.min(s.winRate, 80) / 80 * 30, 0)})</span>
                        <span className="text-[11px] text-text-muted">+</span>
                        <span className="text-[11px] text-green font-bold">PF ({fmt(Math.min(s.profitFactor, 4) / 4 * 40, 0)})</span>
                        <span className="text-[11px] text-text-muted">-</span>
                        <span className="text-[11px] text-red font-bold">DD ({fmt(Math.min(s.maxDrawdown, 50) / 50 * 20, 0)})</span>
                        <span className="text-[11px] text-text-muted">+</span>
                        <span className="text-[11px] text-accent font-bold">fiabilidade</span>
                    </div>
                </div>
            )}
        </div>
    );
};

// ─── MAIN COMPONENT ───────────────────────────────────────────────────────────
const ALL_TIMEFRAMES = ['5m', '15m', '30m', '1h', '2h', '4h', '1d'];
const CANDLE_OPTIONS = [
    { label: '500 rápido', value: 500 },
    { label: '1 000',      value: 1000 },
    { label: '1 500 max',  value: 1500 },
];

const SORT_OPTIONS: { key: SortKey; label: string }[] = [
    { key: 'SCORE',  label: 'Score' },
    { key: 'WR',     label: 'Win%' },
    { key: 'PF',     label: 'PF' },
    { key: 'RETURN', label: 'Retorno' },
    { key: 'TRADES', label: 'Trades' },
    { key: 'DD',     label: 'Drawdown' },
];

const RELIABILITY_BADGE: Record<BatchLeaderRow['reliability'], { label: string; color: string }> = {
    HIGH:         { label: 'Conf', color: 'text-green' },
    MEDIUM:       { label: 'Aceit', color: 'text-amber' },
    LOW:          { label: 'Baixo', color: 'text-amber' },
    INSUFFICIENT: { label: 'Inv', color: 'text-red' },
};

type IndicatorTab = 'ALL' | '1' | '2' | '3+';

const BacktestPanel: React.FC<Props> = ({ symbol: defaultSymbol, watchlist = [], onOpenSymbol, onAddTrade }) => {
    const { results, isRunning, progress, log, sortKey, runAll, runCombo, applySort, batchResults, isBatchRunning, batchProgress, batchLog, runBatch, stopBatch } = useBacktest();
    const [customSymbol, setCustomSymbol] = useState('');
    const [candleLimit, setCandleLimit] = useState(1000);
    const [selectedTFs, setSelectedTFs] = useState<string[]>(['15m', '1h', '4h', '1d']);
    const [selectedStrategies, setSelectedStrategies] = useState<StrategyType[]>(
        ['KIM_MASTER', 'BREAKOUT', 'SQUEEZE']
    );
    const [expandedIdx, setExpandedIdx] = useState<number | null>(null);
    const [showConfig, setShowConfig] = useState(true);
    const [labMode, setLabMode] = useState<'INDIVIDUAL' | 'CONFLUENCE' | 'BATCH'>('CONFLUENCE');
    const [lookback, setLookback] = useState(3);
    const [strategyParams, setStrategyParams] = useState<Partial<Record<StrategyType, Partial<StrategyParams>>>>({});
    const [expandedParamsId, setExpandedParamsId] = useState<StrategyType | null>(null);
    const [indicatorTab, setIndicatorTab] = useState<IndicatorTab>('ALL');

    const strategyIndicatorCount = useMemo(() => {
        const map = new Map<string, number>();
        for (const s of STRATEGY_LIST) map.set(s.id, s.indicators.length);
        return map;
    }, []);

    const updateParam = (id: StrategyType, key: keyof StrategyParams, val: number) =>
        setStrategyParams(prev => ({ ...prev, [id]: { ...prev[id], [key]: val } }));

    const activeSymbol = customSymbol.trim().toUpperCase() || defaultSymbol;

    const toggleTF = (tf: string) => setSelectedTFs(prev =>
        prev.includes(tf) ? prev.filter(t => t !== tf) : [...prev, tf]
    );
    const toggleStrategy = (id: StrategyType) => setSelectedStrategies(prev =>
        prev.includes(id) ? prev.filter(s => s !== id) : [...prev, id]
    );

    const handleRun = () => {
        if (!selectedTFs.length || !selectedStrategies.length) return;
        setShowConfig(false);
        setExpandedIdx(null);
        if (labMode === 'CONFLUENCE') {
            if (selectedStrategies.length < 2) return;
            runCombo(activeSymbol, selectedTFs, selectedStrategies, candleLimit, lookback, strategyParams);
        } else if (labMode === 'BATCH') {
            if (!watchlist.length) return;
            runBatch(watchlist.map(w => w.symbol), selectedTFs, selectedStrategies, candleLimit, strategyParams);
        } else {
            runAll(activeSymbol, selectedTFs, selectedStrategies, candleLimit, strategyParams);
        }
    };

    const highResults = useMemo(() => results.filter(r => r.reliability === 'HIGH' || r.reliability === 'MEDIUM'), [results]);
    const insufficientCount = useMemo(() => results.filter(r => r.reliability === 'INSUFFICIENT').length, [results]);

    const filteredResults = useMemo(() => {
        if (indicatorTab === 'ALL') return results;
        return results.filter(r => {
            const count = strategyIndicatorCount.get(r.strategyId) ?? 0;
            if (indicatorTab === '1') return count <= 1;
            if (indicatorTab === '2') return count === 2;
            if (indicatorTab === '3+') return count >= 3;
            return true;
        });
    }, [results, indicatorTab, strategyIndicatorCount]);

    return (
        <div className="flex-1 min-h-0 flex flex-col text-text bg-bg-panel">

            {/* ── FIXED HEADER ── título + botão run + progress */}
            <div className="shrink-0 border-b border-border-strong bg-bg-surface">
                <div className="flex items-center justify-between px-3 py-2.5">
                    <div>
                        <div className="text-[12px] font-black text-text-bright uppercase tracking-widest">⚗ Strategy Lab</div>
                        <div className="text-[12px] text-text-muted">Backtest em dados históricos reais</div>
                    </div>
                    <button
                        onClick={() => setShowConfig(p => !p)}
                        className="text-[12px] text-text-muted hover:text-text-bright border border-border-strong rounded-lg px-3 py-1.5 transition-colors"
                    >
                        {showConfig ? 'Ocultar' : 'Configurar'}
                    </button>
                </div>

                {/* Seletor de modo — Individual vs Confluência vs Batch */}
                <div className="px-3 pb-2">
                    <div className="flex rounded-lg overflow-hidden border border-border-strong">
                        <button
                            onClick={() => setLabMode('INDIVIDUAL')}
                            className={`flex-1 py-1.5 text-[12px] font-bold transition-colors ${labMode === 'INDIVIDUAL' ? 'bg-[#C6FF00] text-black' : 'bg-bg-surface text-text-muted hover:text-text-bright'}`}
                        >
                            Individual
                        </button>
                        <button
                            onClick={() => setLabMode('CONFLUENCE')}
                            className={`flex-1 py-1.5 text-[12px] font-bold transition-colors flex items-center justify-center gap-1 ${labMode === 'CONFLUENCE' ? 'bg-[#C6FF00] text-black' : 'bg-bg-surface text-text-muted hover:text-text-bright'}`}
                        >
                            🔗 Confluência
                        </button>
                        <button
                            onClick={() => setLabMode('BATCH')}
                            className={`flex-1 py-1.5 text-[12px] font-bold transition-colors flex items-center justify-center gap-1 ${labMode === 'BATCH' ? 'bg-[#00E5FF] text-black' : 'bg-bg-surface text-text-muted hover:text-text-bright'}`}
                        >
                            🔍 Varrer
                        </button>
                    </div>
                    {labMode === 'BATCH' && (
                        <div className="mt-1.5 text-[11px] text-text-muted bg-bg-surface rounded-lg px-2.5 py-2 border border-border-strong">
                            Testa as estratégias e TFs selecionados em <strong className="text-cyan">{watchlist.length} moedas</strong> do watchlist. Mostra as melhores combinações em ranking.
                        </div>
                    )}
                    {labMode === 'CONFLUENCE' && (
                        <div className="mt-1.5 text-[11px] text-text-muted bg-bg-surface rounded-lg px-2.5 py-2 border border-border-strong">
                            Entra <strong className="text-accent">somente</strong> quando todas as estratégias selecionadas concordam na mesma direção dentro de <strong className="text-accent">{lookback}</strong> candle{lookback > 1 ? 's' : ''}.
                            Selecione 2 ou mais estratégias abaixo.
                        </div>
                    )}
                </div>

                {/* Run button — sempre visível */}
                <div className="px-3 pb-3">
                    {labMode === 'BATCH' ? (
                        <>
                            <button
                                onClick={isBatchRunning ? stopBatch : handleRun}
                                disabled={!selectedTFs.length || !selectedStrategies.length || watchlist.length === 0}
                                className={`w-full py-3 rounded-lg text-[11px] font-black uppercase tracking-wide transition-all ${isBatchRunning ? 'bg-[#F23645] text-text-bright animate-pulse' : watchlist.length === 0 ? 'bg-bg-active text-text-muted cursor-not-allowed' : 'bg-[#00E5FF] hover:bg-[#00cce0] text-black shadow-lg'}`}
                            >
                                {isBatchRunning ? (
                                    <span className="flex items-center justify-center gap-2">
                                        <span className="w-2.5 h-2.5 rounded-full bg-white animate-pulse" />
                                        {batchProgress}% — {batchLog}
                                    </span>
                                ) : `🔍 Varrer ${watchlist.length} moedas × ${selectedTFs.length} TFs`}
                            </button>
                            {isBatchRunning && (
                                <div className="mt-2 h-1 bg-bg-active rounded-full overflow-hidden">
                                    <div className="h-full bg-[#00E5FF] transition-all duration-300" style={{ width: `${batchProgress}%` }} />
                                </div>
                            )}
                        </>
                    ) : (
                        <>
                            <button
                                onClick={isRunning ? undefined : handleRun}
                                disabled={isRunning || !selectedTFs.length || !selectedStrategies.length || (labMode === 'CONFLUENCE' && selectedStrategies.length < 2)}
                                className={`w-full py-3 rounded-lg text-[11px] font-black uppercase tracking-wide transition-all ${isRunning ? 'bg-bg-active text-text-muted cursor-not-allowed' : (labMode === 'CONFLUENCE' && selectedStrategies.length < 2) ? 'bg-bg-active text-text-muted cursor-not-allowed' : 'bg-[#C6FF00] hover:bg-[#b2e600] text-black shadow-lg'}`}
                            >
                                {isRunning ? (
                                    <span className="flex items-center justify-center gap-2">
                                        <span className="w-2.5 h-2.5 rounded-full bg-[#C6FF00] animate-pulse" />
                                        {progress}% — {log}
                                    </span>
                                ) : labMode === 'CONFLUENCE' ? (
                                    selectedStrategies.length < 2
                                        ? 'Selecione 2+ estratégias para Confluência'
                                        : `🔗 Confluência de ${selectedStrategies.length} estratégias × ${selectedTFs.length} TFs`
                                ) : (
                                    `Testar ${selectedStrategies.length} estratégias × ${selectedTFs.length} TFs`
                                )}
                            </button>
                            {isRunning && (
                                <div className="mt-2 h-1 bg-bg-active rounded-full overflow-hidden">
                                    <div className="h-full bg-[#C6FF00] transition-all duration-300" style={{ width: `${progress}%` }} />
                                </div>
                            )}
                        </>
                    )}
                </div>
            </div>

            {/* ── SCROLLABLE AREA — config + results ── */}
            <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar">

                {/* CONFIG SECTION */}
                {showConfig && (
                    <div className="p-3 border-b border-border-strong flex flex-col gap-4 bg-bg-panel">

                        {/* Símbolo */}
                        <div>
                            <label className="text-[12px] text-text-muted uppercase tracking-wide font-bold block mb-1.5">Símbolo</label>
                            <div className="flex items-center gap-2">
                                <input
                                    type="text"
                                    value={customSymbol}
                                    onChange={e => setCustomSymbol(e.target.value.toUpperCase())}
                                    placeholder={defaultSymbol}
                                    className="flex-1 bg-bg-surface border border-border-strong rounded-lg px-3 py-2 text-[11px] text-text-bright placeholder-[#787b86] outline-none focus:border-[#C6FF00] transition-colors"
                                />
                                <span className="text-[11px] text-accent font-black px-2">{activeSymbol}</span>
                            </div>
                        </div>

                        {/* Candles */}
                        <div>
                            <label className="text-[12px] text-text-muted uppercase tracking-wide font-bold block mb-1.5">Quantidade de Candles</label>
                            <div className="flex gap-2">
                                {CANDLE_OPTIONS.map(o => (
                                    <button
                                        key={o.value}
                                        onClick={() => setCandleLimit(o.value)}
                                        className={`flex-1 py-2 rounded-lg border text-[12px] font-bold transition-colors ${candleLimit === o.value ? 'bg-[#C6FF00] text-black border-[#C6FF00]' : 'bg-bg-surface text-text-muted border-border-strong hover:text-text-bright'}`}
                                    >
                                        {o.label}
                                    </button>
                                ))}
                            </div>
                        </div>

                        {/* Coverage table */}
                        <CoverageTable timeframes={selectedTFs} limit={candleLimit} />

                        {/* Timeframes */}
                        <div>
                            <label className="text-[12px] text-text-muted uppercase tracking-wide font-bold block mb-1.5">Timeframes</label>
                            <div className="flex flex-wrap gap-2">
                                {ALL_TIMEFRAMES.map(tf => {
                                    const days = coverageDaysFor(tf, candleLimit);
                                    const ok = days >= 90; const warn = days >= 30;
                                    const sel = selectedTFs.includes(tf);
                                    return (
                                        <button key={tf} onClick={() => toggleTF(tf)}
                                            className={`px-3 py-1.5 rounded-lg border text-[12px] font-bold transition-colors ${sel
                                                ? ok ? 'bg-green-soft border-[#089981] text-green'
                                                    : warn ? 'bg-[#FFD700]/20 border-[#FFD700] text-amber'
                                                    : 'bg-red-soft border-[#F23645] text-red'
                                                : 'bg-bg-surface border-border-strong text-text-muted hover:text-text-bright'}`}>
                                            {tf}
                                        </button>
                                    );
                                })}
                            </div>
                        </div>

                        {/* Lookback — só em modo confluência */}
                        {labMode === 'CONFLUENCE' && (
                            <div>
                                <label className="text-[12px] text-text-muted uppercase tracking-wide font-bold block mb-1.5">
                                    Janela de Confluência
                                    <InfoTip text={'Janela de Candles\n\nQuantos candles para trás o sistema olha para considerar que uma estratégia "concordou".\n\nEx: janela=3 → se Estratégia A disparou no candle atual e Estratégia B disparou há 2 candles, ambas estão dentro da janela → entrada confirmada.\n\nJanela menor (1) = confluência exata, raríssima mas altíssima qualidade.\nJanela maior (5) = mais flexível, mais trades, qualidade levemente menor.'} />
                                </label>
                                <div className="flex gap-2">
                                    {[1, 2, 3, 5].map(v => (
                                        <button
                                            key={v}
                                            onClick={() => setLookback(v)}
                                            className={`flex-1 py-2 rounded-lg border text-[12px] font-bold transition-colors ${lookback === v ? 'bg-[#C6FF00] text-black border-[#C6FF00]' : 'bg-bg-surface text-text-muted border-border-strong hover:text-text-bright'}`}
                                        >
                                            {v} {v === 1 ? 'candle' : 'candles'}
                                        </button>
                                    ))}
                                </div>
                            </div>
                        )}

                        {/* Strategies */}
                        <div>
                            <div className="flex items-center justify-between mb-1.5">
                                <label className="text-[12px] text-text-muted uppercase tracking-wide font-bold">
                                    {labMode === 'CONFLUENCE' ? 'Estratégias a Combinar (mín. 2)' : 'Estratégias'}
                                </label>
                                <button
                                    onClick={() => setSelectedStrategies(
                                        selectedStrategies.length === STRATEGY_LIST.length ? [] : STRATEGY_LIST.map(s => s.id)
                                    )}
                                    className="text-[12px] text-accent hover:underline"
                                >
                                    {selectedStrategies.length === STRATEGY_LIST.length ? 'desmarcar todas' : 'marcar todas'}
                                </button>
                            </div>
                            <div className="flex flex-col gap-1.5">
                                {STRATEGY_LIST.map(s => {
                                    const sel = selectedStrategies.includes(s.id);
                                    const hasParams = !!s.defaultParams;
                                    const paramsOpen = expandedParamsId === s.id && sel && hasParams;
                                    const customP = strategyParams[s.id] ?? {};
                                    const merged = { ...KIM_DEFAULTS, ...s.defaultParams, ...customP };
                                    return (
                                        <div key={s.id} className="flex flex-col">
                                            <div className={`flex items-start gap-2.5 p-2.5 rounded-lg border text-left transition-colors cursor-pointer ${sel ? 'border-[#C6FF00]/40 bg-[#C6FF00]/5' : 'border-border-strong bg-bg-surface hover:border-border-focus'}`}
                                                onClick={() => toggleStrategy(s.id)}>
                                                <div className={`w-4 h-4 rounded border shrink-0 mt-0.5 flex items-center justify-center ${sel ? 'border-[#C6FF00] bg-[#C6FF00]' : 'border-[#787b86]'}`}>
                                                    {sel && (
                                                        <svg className="w-2.5 h-2.5 text-black" fill="currentColor" viewBox="0 0 20 20">
                                                            <path fillRule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clipRule="evenodd" />
                                                        </svg>
                                                    )}
                                                </div>
                                                <div className="flex-1 min-w-0">
                                                    <div className="text-[11px] font-bold text-text-bright leading-tight">{s.name}</div>
                                                    <div className="text-[11px] text-text-muted leading-snug mt-0.5">{s.description}</div>
                                                </div>
                                                {sel && hasParams && (
                                                    <button
                                                        onClick={e => { e.stopPropagation(); setExpandedParamsId(paramsOpen ? null : s.id); }}
                                                        className="shrink-0 text-[11px] px-1.5 py-0.5 rounded border border-[#C6FF00]/40 text-accent hover:bg-[#C6FF00]/10 font-bold transition-colors"
                                                        title="Editar parâmetros"
                                                    >
                                                        ⚙
                                                    </button>
                                                )}
                                            </div>
                                            {paramsOpen && s.defaultParams && (
                                                <div className="ml-6 mt-0.5 p-2.5 bg-bg border border-[#C6FF00]/20 rounded-lg text-[11px]">
                                                    <div className="text-accent font-black uppercase tracking-widest mb-2">Parâmetros — calibração Kim</div>
                                                    <div className="grid grid-cols-2 gap-2">
                                                        {'adxPeriod' in s.defaultParams && (
                                                            <label className="flex flex-col gap-0.5">
                                                                <span className="text-text-muted">ADX (períodos)</span>
                                                                <input type="number" min={3} max={50} value={merged.adxPeriod}
                                                                    onChange={e => updateParam(s.id, 'adxPeriod', +e.target.value)}
                                                                    className="bg-bg-surface border border-border-strong rounded px-2 py-1 text-text-bright outline-none focus:border-[#C6FF00] w-full" />
                                                            </label>
                                                        )}
                                                        {'bbPeriod' in s.defaultParams && (
                                                            <label className="flex flex-col gap-0.5">
                                                                <span className="text-text-muted">BB (períodos)</span>
                                                                <input type="number" min={3} max={50} value={merged.bbPeriod}
                                                                    onChange={e => updateParam(s.id, 'bbPeriod', +e.target.value)}
                                                                    className="bg-bg-surface border border-border-strong rounded px-2 py-1 text-text-bright outline-none focus:border-[#C6FF00] w-full" />
                                                            </label>
                                                        )}
                                                        {'bbDev' in s.defaultParams && (
                                                            <label className="flex flex-col gap-0.5">
                                                                <span className="text-text-muted">BB (desvio)</span>
                                                                <input type="number" min={0.5} max={5} step={0.5} value={merged.bbDev}
                                                                    onChange={e => updateParam(s.id, 'bbDev', +e.target.value)}
                                                                    className="bg-bg-surface border border-border-strong rounded px-2 py-1 text-text-bright outline-none focus:border-[#C6FF00] w-full" />
                                                            </label>
                                                        )}
                                                        {'trixPeriod' in s.defaultParams && (
                                                            <label className="flex flex-col gap-0.5">
                                                                <span className="text-text-muted">TRIX (períodos)</span>
                                                                <input type="number" min={3} max={50} value={merged.trixPeriod}
                                                                    onChange={e => updateParam(s.id, 'trixPeriod', +e.target.value)}
                                                                    className="bg-bg-surface border border-border-strong rounded px-2 py-1 text-text-bright outline-none focus:border-[#C6FF00] w-full" />
                                                            </label>
                                                        )}
                                                        {'trixSignal' in s.defaultParams && (
                                                            <label className="flex flex-col gap-0.5">
                                                                <span className="text-text-muted">TRIX (signal)</span>
                                                                <input type="number" min={2} max={20} value={merged.trixSignal}
                                                                    onChange={e => updateParam(s.id, 'trixSignal', +e.target.value)}
                                                                    className="bg-bg-surface border border-border-strong rounded px-2 py-1 text-text-bright outline-none focus:border-[#C6FF00] w-full" />
                                                            </label>
                                                        )}
                                                        {'rsiPeriod' in s.defaultParams && (
                                                            <label className="flex flex-col gap-0.5">
                                                                <span className="text-text-muted">IFR (períodos)</span>
                                                                <input type="number" min={2} max={50} value={merged.rsiPeriod}
                                                                    onChange={e => updateParam(s.id, 'rsiPeriod', +e.target.value)}
                                                                    className="bg-bg-surface border border-border-strong rounded px-2 py-1 text-text-bright outline-none focus:border-[#C6FF00] w-full" />
                                                            </label>
                                                        )}
                                                        {'stochPeriod' in s.defaultParams && (
                                                            <label className="flex flex-col gap-0.5">
                                                                <span className="text-text-muted">Estoc. (períodos)</span>
                                                                <input type="number" min={3} max={30} value={merged.stochPeriod}
                                                                    onChange={e => updateParam(s.id, 'stochPeriod', +e.target.value)}
                                                                    className="bg-bg-surface border border-border-strong rounded px-2 py-1 text-text-bright outline-none focus:border-[#C6FF00] w-full" />
                                                            </label>
                                                        )}
                                                        {'stochSmooth' in s.defaultParams && (
                                                            <label className="flex flex-col gap-0.5">
                                                                <span className="text-text-muted">Estoc. (suaviz.)</span>
                                                                <input type="number" min={1} max={10} value={merged.stochSmooth}
                                                                    onChange={e => updateParam(s.id, 'stochSmooth', +e.target.value)}
                                                                    className="bg-bg-surface border border-border-strong rounded px-2 py-1 text-text-bright outline-none focus:border-[#C6FF00] w-full" />
                                                            </label>
                                                        )}
                                                    </div>
                                                    <button
                                                        onClick={() => setStrategyParams(prev => { const n = { ...prev }; delete n[s.id]; return n; })}
                                                        className="mt-2 text-[11px] text-text-muted hover:text-red transition-colors"
                                                    >
                                                        Restaurar defaults Kim
                                                    </button>
                                                </div>
                                            )}
                                        </div>
                                    );
                                })}
                            </div>
                        </div>
                    </div>
                )}

                {/* RESULTS SUMMARY + SORT */}
                {results.length > 0 && !isRunning && (
                    <div className="border-b border-border-strong bg-bg px-3 py-2.5">
                        <div className="flex items-center justify-between mb-2 text-[12px]">
                            <span className="text-text-muted">{highResults.length} confiáveis</span>
                            {highResults[0] && (
                                <span className="text-green font-bold text-center">
                                    ★ {highResults[0].strategyName.split(' ')[0]} {highResults[0].timeframe} — Score {highResults[0].score}
                                </span>
                            )}
                            {insufficientCount > 0 && (
                                <span className="text-red">{insufficientCount} inválidos</span>
                            )}
                        </div>
                        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar mb-2">
                            <span className="text-[11px] text-text-muted whitespace-nowrap shrink-0">Ordenar:</span>
                            {SORT_OPTIONS.map(o => (
                                <button key={o.key} onClick={() => applySort(o.key)}
                                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold whitespace-nowrap transition-colors ${sortKey === o.key ? 'bg-[#C6FF00] text-black' : 'bg-bg-active text-text-muted hover:text-text-bright'}`}>
                                    {o.label}
                                </button>
                            ))}
                        </div>
                        {/* Indicator count tabs */}
                        <div className="flex rounded-lg overflow-hidden border border-border-strong text-[11px] font-bold">
                            {([
                                { key: 'ALL' as IndicatorTab,  label: 'Todos' },
                                { key: '1'   as IndicatorTab,  label: '≤1 Indicador' },
                                { key: '2'   as IndicatorTab,  label: '2 Indicadores' },
                                { key: '3+'  as IndicatorTab,  label: '3+ Indicadores' },
                            ] as { key: IndicatorTab; label: string }[]).map(t => (
                                <button
                                    key={t.key}
                                    onClick={() => setIndicatorTab(t.key)}
                                    className={`flex-1 py-1.5 transition-colors whitespace-nowrap ${indicatorTab === t.key ? 'bg-[#C6FF00] text-black' : 'bg-bg-surface text-text-muted hover:text-text-bright'}`}
                                >
                                    {t.label}
                                </button>
                            ))}
                        </div>
                    </div>
                )}

                {/* RESULTS LIST */}
                {labMode !== 'BATCH' && (
                    <div className="p-3 flex flex-col gap-3">
                        {!isRunning && results.length === 0 && (
                            <div className="flex flex-col items-center justify-center py-20 text-center gap-4 opacity-40">
                                <svg className="w-12 h-12 text-text-muted" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1} d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />
                                </svg>
                                <div>
                                    <p className="text-[13px] font-bold text-text-bright">Configure e inicie a varredura</p>
                                    <p className="text-[11px] text-text-muted mt-1">Selecione timeframes, estratégias<br />e clique em Testar.</p>
                                </div>
                            </div>
                        )}

                        {results.length > 0 && filteredResults.length === 0 && (
                            <div className="text-center py-8 text-[11px] text-text-muted">
                                Nenhum resultado para este filtro.
                            </div>
                        )}

                        {filteredResults.map((r, i) => (
                            <React.Fragment key={`${r.strategyId}-${r.timeframe}`}>
                                <ResultCard
                                    r={r}
                                    rank={i + 1}
                                    expanded={expandedIdx === i}
                                    onToggle={() => setExpandedIdx(expandedIdx === i ? null : i)}
                                    onOpen={onOpenSymbol ? () => onOpenSymbol(activeSymbol, r.timeframe) : undefined}
                                    onTrack={onAddTrade ? (type) => onAddTrade(activeSymbol, type, r.timeframe, r.score) : undefined}
                                />
                            </React.Fragment>
                        ))}
                    </div>
                )}

                {/* BATCH LEADERBOARD */}
                {labMode === 'BATCH' && (
                    <div className="p-3 flex flex-col gap-2">
                        {!isBatchRunning && batchResults.length === 0 && (
                            <div className="flex flex-col items-center justify-center py-20 text-center gap-4 opacity-40">
                                <svg className="w-12 h-12 text-text-muted" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
                                </svg>
                                <div>
                                    <p className="text-[13px] font-bold text-text-bright">Varredura de Watchlist</p>
                                    <p className="text-[11px] text-text-muted mt-1">Clique em Varrer para encontrar<br />as melhores moedas × estratégias.</p>
                                </div>
                            </div>
                        )}

                        {batchResults.length > 0 && (
                            <>
                                <div className="grid grid-cols-5 text-[11px] text-text-muted font-bold uppercase tracking-wider px-2 pb-1 border-b border-border-strong">
                                    <span>#</span><span>Moeda</span><span>Estratégia / TF</span><span className="text-right">Score</span><span className="text-right">WR</span>
                                </div>
                                {batchResults.map((row, i) => {
                                    const rel = RELIABILITY_BADGE[row.reliability];
                                    const pnlColor = row.totalReturn >= 0 ? 'text-green' : 'text-red';
                                    return (
                                        <div key={row.symbol} className={`grid grid-cols-5 items-center gap-1 px-2 py-2 rounded-lg border text-[12px] ${i === 0 ? 'border-[#C6FF00]/40 bg-[#C6FF00]/5' : 'border-border-strong bg-bg-surface'}`}>
                                            <span className="text-text-muted font-mono">#{i + 1}</span>
                                            <span className="font-black text-text-bright">{row.symbol.replace('USDT','')}</span>
                                            <div className="flex flex-col gap-0.5 min-w-0">
                                                <span className="text-[11px] text-text truncate leading-tight">{row.bestStrategyName}</span>
                                                <div className="flex gap-1 items-center">
                                                    <span className="text-[11px] bg-bg-panel border border-border-strong px-1 rounded font-mono text-text-muted">{row.bestTF}</span>
                                                    <span className={`text-[11px] font-bold ${rel.color}`}>{rel.label}</span>
                                                </div>
                                            </div>
                                            <div className="flex flex-col items-end gap-0.5">
                                                <span className="text-accent font-black">{row.bestScore}</span>
                                                <span className={`text-[11px] font-bold ${pnlColor}`}>{row.totalReturn >= 0 ? '+' : ''}{fmt(row.totalReturn)}%</span>
                                            </div>
                                            <div className="flex flex-col items-end gap-0.5">
                                                <span className={`font-bold ${row.winRate >= 55 ? 'text-green' : row.winRate >= 45 ? 'text-amber' : 'text-red'}`}>{fmt(row.winRate, 0)}%</span>
                                                <span className="text-[11px] text-text-muted">PF {fmt(row.profitFactor)}</span>
                                            </div>
                                        </div>
                                    );
                                })}
                            </>
                        )}
                    </div>
                )}
            </div>
        </div>
    );
};

export default BacktestPanel;
