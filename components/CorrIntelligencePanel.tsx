import React, { useState, useCallback } from 'react';
import ReactDOM from 'react-dom';
import { useCorrIntelligence } from '../hooks/useCorrIntelligence';
import { CI_ACTION_COLOR, CI_ACTION_LABEL, CI_STRATEGIES, CI_DEFAULT_CONFIG, type PairIntelligence, type CorrConfig, type CIStrategy } from '../config/corrIntelligenceConfig';
import DualChartModal from './DualChartModal';

// ── Mini sparkline SVG ────────────────────────────────────────────────────────
const Spark: React.FC<{ data: number[]; color: string; height?: number }> = ({ data, color, height = 24 }) => {
    if (data.length < 2) return <span className="text-text-dim text-[11px]">—</span>;
    const w = 60;
    const min = Math.min(...data), max = Math.max(...data);
    const range = max - min || 1;
    const pts = data.slice(-30).map((v, i, arr) =>
        `${(i / (arr.length - 1)) * w},${height - ((v - min) / range) * height}`
    ).join(' ');
    return (
        <svg width={w} height={height} viewBox={`0 0 ${w} ${height}`} className="shrink-0">
            <polyline points={pts} fill="none" stroke={color} strokeWidth="1.2" />
        </svg>
    );
};

// ── Score bar ─────────────────────────────────────────────────────────────────
const ScoreBar: React.FC<{ score: number; color: string }> = ({ score, color }) => (
    <div className="flex items-center gap-1.5">
        <div className="w-16 h-1.5 bg-bg rounded-full overflow-hidden">
            <div className="h-full rounded-full transition-all" style={{ width: `${score}%`, backgroundColor: color }} />
        </div>
        <span className="text-[12px] font-black tabular-nums" style={{ color }}>{score.toFixed(0)}</span>
    </div>
);

// ── Pair card ─────────────────────────────────────────────────────────────────
const PairCard: React.FC<{
    pair: PairIntelligence;
    onOpenChart: (p: PairIntelligence) => void;
    onPin: (sym: string) => void;
    onDismiss: (sym: string) => void;
}> = ({ pair, onOpenChart, onPin, onDismiss }) => {
    const [expanded, setExpanded] = useState(false);
    const ac = CI_ACTION_COLOR[pair.actionSignal];
    const symA = pair.symbolA.replace('USDT', '');
    const symB = pair.symbolB.replace('USDT', '');

    const lagArrow = pair.dynamicLag.lagTrend === 'DECREASING' ? '↓' :
                     pair.dynamicLag.lagTrend === 'INCREASING' ? '↑' : '→';
    const lagColor = pair.dynamicLag.lagTrend === 'DECREASING' ? '#C6FF00' :
                     pair.dynamicLag.lagTrend === 'INCREASING' ? '#FF9800' : '#787b86';

    return (
        <div className={`bg-bg-surface border rounded-xl overflow-hidden transition-all ${pair.pinned ? 'border-[#C6FF00]/40' : 'border-border-strong'}`}>
            {/* Compact row */}
            <div className="flex items-center gap-2 px-3 py-2.5 cursor-pointer select-none"
                onClick={() => setExpanded(e => !e)}>
                {/* Action badge */}
                <div className="shrink-0 px-1.5 py-0.5 rounded text-[11px] font-black uppercase min-w-[38px] text-center"
                    style={{ backgroundColor: ac + '20', color: ac }}>
                    {CI_ACTION_LABEL[pair.actionSignal]}
                </div>
                {/* Symbol */}
                <div className="flex-1 min-w-0">
                    <div className="text-[12px] font-black text-white leading-none">{symA} → {symB}</div>
                    <div className="text-[11px] text-text-dim truncate mt-0.5">{pair.primaryInsight}</div>
                </div>
                {/* Key metrics */}
                <div className="shrink-0 flex items-center gap-2 text-[11px]">
                    <span style={{ color: lagColor }}>{lagArrow} {Math.abs(pair.dynamicLag.currentLagHours).toFixed(1)}h</span>
                    <span className="text-text-dim">Z{pair.zSpread.currentSpread > 0 ? '+' : ''}{pair.zSpread.currentSpread.toFixed(1)}</span>
                    <span className="text-text-muted">G:{pair.granger.grangerScore.toFixed(0)}</span>
                </div>
                {/* Score */}
                <ScoreBar score={pair.compositeScore} color={ac} />
                {/* Expand arrow */}
                <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="#555e6e" strokeWidth="2.5"
                    className={`shrink-0 transition-transform ${expanded ? 'rotate-180' : ''}`}>
                    <polyline points="6 9 12 15 18 9" />
                </svg>
            </div>

            {/* Expanded */}
            {expanded && (
                <div className="border-t border-border-strong px-3 pb-3 pt-2 space-y-3">
                    <div className="grid grid-cols-2 gap-2">

                        {/* Lag dinâmico */}
                        <div className="bg-bg-panel rounded-lg p-2.5">
                            <div className="text-[11px] text-text-muted font-black uppercase tracking-widest mb-1">LAG DINÂMICO</div>
                            <div className="flex items-end justify-between">
                                <div>
                                    <div className="text-[11px] font-black text-white">{Math.abs(pair.dynamicLag.currentLagHours).toFixed(1)}h</div>
                                    <div className="text-[11px] font-black mt-0.5" style={{ color: lagColor }}>
                                        {lagArrow} {pair.dynamicLag.lagTrend}
                                    </div>
                                    <div className="text-[11px] text-text-dim">slope {pair.dynamicLag.lagSlope.toFixed(2)}/c</div>
                                </div>
                                <Spark data={pair.dynamicLag.lagHistory} color={lagColor} height={28} />
                            </div>
                        </div>

                        {/* Corr MACD */}
                        <div className="bg-bg-panel rounded-lg p-2.5">
                            <div className="text-[11px] text-text-muted font-black uppercase tracking-widest mb-1">CORR MACD</div>
                            <div className="flex items-end justify-between">
                                <div>
                                    <div className="text-[11px] font-black text-white">{pair.corrMACD.currentSignal.replace('_', ' ')}</div>
                                    <div className="text-[11px] text-text-dim mt-0.5">
                                        {pair.corrMACD.corrShort.length > 0
                                            ? `${(pair.corrMACD.corrShort[pair.corrMACD.corrShort.length-1]*100).toFixed(0)}%`
                                            : '—'} curta ·{' '}
                                        {pair.corrMACD.corrLong.length > 0
                                            ? `${(pair.corrMACD.corrLong[pair.corrMACD.corrLong.length-1]*100).toFixed(0)}%`
                                            : '—'} longa
                                    </div>
                                    <div className="text-[11px] mt-0.5" style={{ color: pair.corrMACD.momentum > 0 ? '#00FF88' : '#FF4444' }}>
                                        momentum {pair.corrMACD.momentum > 0 ? '+' : ''}{(pair.corrMACD.momentum * 100).toFixed(2)}
                                    </div>
                                </div>
                                <Spark data={pair.corrMACD.histogram} color={pair.corrMACD.momentum > 0 ? '#00FF88' : '#FF4444'} height={28} />
                            </div>
                        </div>

                        {/* Z-Spread */}
                        <div className="bg-bg-panel rounded-lg p-2.5">
                            <div className="text-[11px] text-text-muted font-black uppercase tracking-widest mb-1">Z-SPREAD</div>
                            <div className="flex items-end justify-between">
                                <div>
                                    <div className="text-[11px] font-black" style={{ color: pair.zSpread.currentSpread > 0 ? '#FF4444' : '#00FF88' }}>
                                        {pair.zSpread.currentSpread > 0 ? '+' : ''}{pair.zSpread.currentSpread.toFixed(2)}σ
                                    </div>
                                    <div className="text-[11px] text-text-dim mt-0.5">{pair.zSpread.regime.replace(/_/g,' ')}</div>
                                    <div className="text-[11px] text-text-muted">rev {pair.zSpread.meanReversionProb.toFixed(0)}% · avg {pair.zSpread.historicalReversionAvgCandles}c</div>
                                </div>
                                <Spark data={pair.zSpread.spread.slice(-40)} color={pair.zSpread.currentSpread > 0 ? '#FF4444' : '#00FF88'} height={28} />
                            </div>
                        </div>

                        {/* Granger */}
                        <div className="bg-bg-panel rounded-lg p-2.5">
                            <div className="text-[11px] text-text-muted font-black uppercase tracking-widest mb-1">GRANGER</div>
                            <div>
                                <div className="flex items-center gap-1.5">
                                    <div className="text-[11px] font-black text-white">{pair.granger.grangerScore.toFixed(0)}</div>
                                    <div className="text-[11px] font-black text-text-dim">/100</div>
                                    {pair.granger.isStatisticallySignificant && (
                                        <span className="text-[11px] text-accent font-black">✓ SIG</span>
                                    )}
                                </div>
                                <div className="text-[11px] font-bold text-white mt-0.5">
                                    {pair.granger.direction === 'A_CAUSES_B' ? `${symA}→${symB}` :
                                     pair.granger.direction === 'B_CAUSES_A' ? `${symB}→${symA}` :
                                     pair.granger.direction === 'BIDIRECTIONAL' ? '⇄ Bidirecional' : '— Inconclusivo'}
                                </div>
                                <div className="text-[11px] text-text-dim">melhor lag: {pair.granger.bestGrangerLag}c</div>
                            </div>
                        </div>
                    </div>

                    {/* Score barra completa */}
                    <div>
                        <div className="flex items-center justify-between mb-1">
                            <span className="text-[11px] text-text-muted font-black uppercase tracking-widest">Score Composto</span>
                            <span className="text-[12px] font-black" style={{ color: ac }}>{pair.compositeScore.toFixed(0)}/100</span>
                        </div>
                        <div className="h-2 bg-bg rounded-full overflow-hidden">
                            <div className="h-full rounded-full transition-all" style={{ width: `${pair.compositeScore}%`, backgroundColor: ac }} />
                        </div>
                    </div>

                    {/* Actions */}
                    <div className="flex gap-1.5 pt-0.5">
                        <button onClick={() => onOpenChart(pair)}
                            className="flex-1 py-1.5 text-[11px] font-black uppercase rounded-lg transition-all"
                            style={{ backgroundColor: ac + '20', color: ac, border: `1px solid ${ac}40` }}>
                            📊 Dual Chart
                        </button>
                        <button onClick={() => onPin(pair.symbolB)}
                            className={`px-3 py-1.5 text-[11px] font-black uppercase rounded-lg border transition-all ${pair.pinned ? 'bg-[#C6FF00]/10 border-[#C6FF00]/40 text-accent' : 'border-border-strong text-text-dim hover:text-white'}`}>
                            {pair.pinned ? '📌' : '📌'}
                        </button>
                        <button onClick={() => onDismiss(pair.symbolB)}
                            className="px-3 py-1.5 text-[11px] font-black uppercase rounded-lg border border-border-strong text-text-dim hover:text-red transition-all">
                            ✕
                        </button>
                    </div>
                </div>
            )}
        </div>
    );
};

// ── Config Modal ──────────────────────────────────────────────────────────────
const ConfigModal: React.FC<{ config: CorrConfig; onSave: (c: CorrConfig) => void; onClose: () => void }> = ({ config, onSave, onClose }) => {
    const [draft, setDraft] = useState<CorrConfig>({ ...config });
    const upd = <K extends keyof CorrConfig>(k: K, v: CorrConfig[K]) => setDraft(p => ({ ...p, [k]: v }));

    const INTERVALS = ['5m', '15m', '1h', '4h', '1d'] as const;
    const SIGNALS   = ['STRONG_FOLLOW', 'LIKELY_FOLLOW', 'WATCH', 'DIVERGING', 'NEUTRAL'] as const;

    const [sec, setSec] = useState<'universe' | 'lag' | 'macd' | 'zspread' | 'granger' | 'weights' | 'filters'>('universe');

    const updW = (k: keyof CorrConfig['weights'], v: number) => {
        const w = { ...draft.weights, [k]: v };
        const sum = w.lag + w.macd + w.zspread + w.granger;
        upd('weights', sum > 0 ? { lag: w.lag/sum, macd: w.macd/sum, zspread: w.zspread/sum, granger: w.granger/sum } : w);
    };

    const Slider = ({ label, val, min, max, step = 1, fmt, on }: { label: string; val: number; min: number; max: number; step?: number; fmt?: (v: number) => string; on: (v: number) => void }) => (
        <div>
            <div className="flex justify-between mb-1">
                <span className="text-[11px] text-[#a0a4b0]">{label}</span>
                <span className="text-[11px] font-black text-accent">{fmt ? fmt(val) : val}</span>
            </div>
            <input type="range" min={min} max={max} step={step} value={val}
                onChange={e => on(parseFloat(e.target.value))}
                className="w-full accent-[#C6FF00] h-1 cursor-pointer" />
        </div>
    );

    const SECS = [
        { id: 'universe', label: '🌐' }, { id: 'lag', label: 'L' },
        { id: 'macd', label: 'M' }, { id: 'zspread', label: 'Z' },
        { id: 'granger', label: 'G' }, { id: 'weights', label: 'W' },
        { id: 'filters', label: '🔽' },
    ] as const;

    return (
        <div className="fixed inset-0 z-[250] flex items-center justify-center">
            <div className="fixed inset-0 bg-black/70 backdrop-blur-sm" onClick={onClose} />
            <div className="relative z-10 bg-bg-panel border border-border-strong rounded-2xl shadow-2xl w-full max-w-lg mx-4 flex flex-col overflow-hidden" style={{ maxHeight: '88vh' }}>
                <div className="flex items-center justify-between px-5 py-3 border-b border-border-strong bg-bg-surface shrink-0">
                    <div className="text-white font-black text-sm">Config — Corr Intelligence</div>
                    <button onClick={onClose} className="text-text-muted hover:text-white p-1.5 rounded-lg hover:bg-bg-active">
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
                    </button>
                </div>

                {/* Section tabs */}
                <div className="flex border-b border-border-strong shrink-0">
                    {SECS.map(s => (
                        <button key={s.id} onClick={() => setSec(s.id as typeof sec)}
                            className={`flex-1 py-2 text-[11px] font-black uppercase border-b-2 transition-all ${sec === s.id ? 'border-[#C6FF00] text-accent bg-[#C6FF00]/5' : 'border-transparent text-text-dim hover:text-white'}`}>
                            {s.label}
                        </button>
                    ))}
                </div>

                <div className="flex-1 overflow-y-auto custom-scrollbar p-4 space-y-3">

                    {sec === 'universe' && (
                        <>
                            <div>
                                <label className="text-[11px] text-text-muted font-black uppercase block mb-1">Âncora</label>
                                <input value={draft.anchorAsset} onChange={e => upd('anchorAsset', e.target.value.toUpperCase())}
                                    className="w-full bg-bg border border-border-strong rounded-lg px-3 py-2 text-xs text-white font-bold uppercase focus:outline-none focus:border-[#C6FF00]/50" />
                            </div>
                            <div>
                                <label className="text-[11px] text-text-muted font-black uppercase block mb-1">Timeframe</label>
                                <div className="flex gap-1.5">
                                    {INTERVALS.map(iv => (
                                        <button key={iv} onClick={() => upd('interval', iv)}
                                            className={`flex-1 py-1.5 text-[11px] font-black uppercase rounded-lg border transition-all ${draft.interval === iv ? 'bg-[#C6FF00]/10 border-[#C6FF00]/40 text-accent' : 'border-border-strong text-text-dim hover:text-white'}`}>
                                            {iv}
                                        </button>
                                    ))}
                                </div>
                            </div>
                            <Slider label="Candles históricos" val={draft.candleLimit} min={100} max={1000} step={50}
                                fmt={v => `${v}`} on={v => upd('candleLimit', v)} />
                            <Slider label="Auto-scan (s)" val={draft.autoScanInterval} min={0} max={3600} step={30}
                                fmt={v => v === 0 ? 'OFF' : `${v}s`} on={v => upd('autoScanInterval', v)} />
                            <Slider label="Máx. pares" val={draft.maxPairs} min={5} max={50}
                                on={v => upd('maxPairs', v)} />
                            <div>
                                <div className="text-[11px] text-text-muted font-black uppercase mb-1">Símbolos ({draft.symbols.length})</div>
                                <div className="flex flex-wrap gap-1 max-h-32 overflow-y-auto custom-scrollbar">
                                    {draft.symbols.map(sym => (
                                        <span key={sym} className="flex items-center gap-1 px-2 py-0.5 bg-bg-surface border border-border-strong rounded-full text-[11px] font-bold text-white">
                                            {sym.replace('USDT', '')}
                                            <button onClick={() => upd('symbols', draft.symbols.filter(s => s !== sym))} className="text-text-dim hover:text-red">×</button>
                                        </span>
                                    ))}
                                </div>
                            </div>
                        </>
                    )}

                    {sec === 'lag' && (
                        <>
                            <Slider label="Max lag (candles)" val={draft.maxLag} min={1} max={100} on={v => upd('maxLag', v)} />
                            <Slider label="Janela rolling" val={draft.lagRollingWindow} min={20} max={200} on={v => upd('lagRollingWindow', v)} />
                            <Slider label="Janela tendência" val={draft.lagTrendWindow} min={3} max={30} on={v => upd('lagTrendWindow', v)} />
                        </>
                    )}

                    {sec === 'macd' && (
                        <>
                            <Slider label="Janela curta" val={draft.corrShortWindow} min={3} max={30} on={v => upd('corrShortWindow', v)} />
                            <Slider label="Janela longa" val={draft.corrLongWindow} min={20} max={200} on={v => upd('corrLongWindow', v)} />
                            <Slider label="Período signal" val={draft.corrSignalPeriod} min={3} max={20} on={v => upd('corrSignalPeriod', v)} />
                        </>
                    )}

                    {sec === 'zspread' && (
                        <>
                            <Slider label="Janela Z-Score" val={draft.zscoreWindow} min={20} max={200} on={v => upd('zscoreWindow', v)} />
                            <Slider label="Threshold alto (σ)" val={draft.zThresholdHigh} min={0.5} max={3.0} step={0.1}
                                fmt={v => `${v.toFixed(1)}σ`} on={v => upd('zThresholdHigh', v)} />
                            <Slider label="Threshold baixo (σ)" val={draft.zThresholdLow} min={0.1} max={1.0} step={0.1}
                                fmt={v => `${v.toFixed(1)}σ`} on={v => upd('zThresholdLow', v)} />
                            <Slider label="Período MA spread" val={draft.spreadMAperiod} min={3} max={30} on={v => upd('spreadMAperiod', v)} />
                        </>
                    )}

                    {sec === 'granger' && (
                        <>
                            <Slider label="Max lag testado" val={draft.grangerMaxLag} min={1} max={20} on={v => upd('grangerMaxLag', v)} />
                            <Slider label="Score mínimo" val={draft.grangerMinScore} min={40} max={90}
                                fmt={v => `${v}/100`} on={v => upd('grangerMinScore', v)} />
                        </>
                    )}

                    {sec === 'weights' && (
                        <div className="space-y-3">
                            <div className="text-[11px] text-text-dim">Pesos são normalizados automaticamente para somarem 100%.</div>
                            {(['lag', 'macd', 'zspread', 'granger'] as const).map(k => (
                                <Slider key={k} label={k.toUpperCase()} val={Math.round(draft.weights[k] * 100)} min={0} max={100}
                                    fmt={v => `${v}%`} on={v => updW(k, v / 100)} />
                            ))}
                        </div>
                    )}

                    {sec === 'filters' && (
                        <>
                            <Slider label="Score mínimo" val={draft.minCompositeScore} min={0} max={100}
                                fmt={v => `${v}/100`} on={v => upd('minCompositeScore', v)} />
                            <Slider label="Pearson mínimo" val={draft.minPearsonCorr} min={0.3} max={0.99} step={0.01}
                                fmt={v => `${(v*100).toFixed(0)}%`} on={v => upd('minPearsonCorr', v)} />
                            <div>
                                <div className="text-[11px] text-text-muted font-black uppercase mb-1.5">Signals para mostrar</div>
                                <div className="flex flex-wrap gap-1.5">
                                    {SIGNALS.map(s => {
                                        const on = draft.actionSignalFilter.includes(s);
                                        return (
                                            <button key={s} onClick={() => upd('actionSignalFilter', on
                                                ? draft.actionSignalFilter.filter(x => x !== s)
                                                : [...draft.actionSignalFilter, s])}
                                                className={`px-2.5 py-1 text-[11px] font-black uppercase rounded-lg border transition-all ${on ? 'bg-[#C6FF00]/10 border-[#C6FF00]/40 text-accent' : 'border-border-strong text-text-dim'}`}>
                                                {s.replace('_', ' ')}
                                            </button>
                                        );
                                    })}
                                </div>
                            </div>
                            <div className="flex items-center justify-between">
                                <span className="text-[11px] text-[#a0a4b0]">Alertar STRONG FOLLOW</span>
                                <button onClick={() => upd('alertOnStrongFollow', !draft.alertOnStrongFollow)}
                                    className={`relative w-9 h-5 rounded-full transition-all ${draft.alertOnStrongFollow ? 'bg-[#C6FF00]' : 'bg-bg-active'}`}>
                                    <span className={`absolute top-0.5 w-4 h-4 rounded-full bg-white shadow transition-all ${draft.alertOnStrongFollow ? 'left-4' : 'left-0.5'}`} />
                                </button>
                            </div>
                            <div className="flex items-center justify-between">
                                <span className="text-[11px] text-[#a0a4b0]">Alertar Mean Reversion</span>
                                <button onClick={() => upd('alertOnMeanReversion', !draft.alertOnMeanReversion)}
                                    className={`relative w-9 h-5 rounded-full transition-all ${draft.alertOnMeanReversion ? 'bg-[#C6FF00]' : 'bg-bg-active'}`}>
                                    <span className={`absolute top-0.5 w-4 h-4 rounded-full bg-white shadow transition-all ${draft.alertOnMeanReversion ? 'left-4' : 'left-0.5'}`} />
                                </button>
                            </div>
                        </>
                    )}
                </div>

                <div className="flex items-center gap-2 p-4 border-t border-border-strong bg-bg-surface shrink-0">
                    <button onClick={onClose} className="px-4 py-1.5 text-[11px] font-black uppercase rounded-lg border border-border-strong text-text-muted hover:text-white transition-all">
                        Cancelar
                    </button>
                    <button onClick={() => setDraft({ ...CI_DEFAULT_CONFIG })}
                        className="px-3 py-1.5 text-[11px] font-black uppercase rounded-lg border border-border-strong text-text-dim hover:text-[#FF9800] transition-all">
                        Reset
                    </button>
                    <div className="flex-1" />
                    <button onClick={() => { onSave(draft); onClose(); }}
                        className="px-5 py-1.5 text-[11px] font-black uppercase rounded-lg bg-[#C6FF00] text-black hover:bg-[#d4ff33] transition-all">
                        Salvar
                    </button>
                </div>
            </div>
        </div>
    );
};

// ── Main Panel ────────────────────────────────────────────────────────────────
export default function CorrIntelligencePanel() {
    const {
        config, updateConfig,
        pairs, phase, progress, progressLabel, lastScan, error,
        startScan, stopScan, isScanning,
        selectedPair, selectPair, closePair,
        pinPair, dismissPair, exportCSV,
    } = useCorrIntelligence();

    const [showConfig,      setShowConfig]      = useState(false);
    const [sortBy,          setSortBy]          = useState<'score' | 'lag' | 'zscore' | 'granger'>('score');
    const [filterSig,       setFilterSig]       = useState<string[]>(['STRONG_FOLLOW', 'LIKELY_FOLLOW', 'WATCH']);
    const [activeStrategy,  setActiveStrategy]  = useState<string | null>(null);

    const applyStrategy = useCallback((s: CIStrategy) => {
        setActiveStrategy(s.id);
        updateConfig(s.config);
        if (s.config.actionSignalFilter) setFilterSig(s.config.actionSignalFilter);
    }, [updateConfig]);

    const handleSave = useCallback((c: typeof config) => {
        updateConfig(c);
        setFilterSig(c.actionSignalFilter);
        setActiveStrategy(null);
    }, [updateConfig]);

    const sorted = [...pairs].sort((a, b) => {
        if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
        if (sortBy === 'score')   return b.compositeScore - a.compositeScore;
        if (sortBy === 'lag')     return Math.abs(b.dynamicLag.currentLag) - Math.abs(a.dynamicLag.currentLag);
        if (sortBy === 'zscore')  return Math.abs(b.zSpread.currentSpread) - Math.abs(a.zSpread.currentSpread);
        if (sortBy === 'granger') return b.granger.grangerScore - a.granger.grangerScore;
        return 0;
    }).filter(p => filterSig.includes(p.actionSignal));

    const strongCount = pairs.filter(p => p.actionSignal === 'STRONG_FOLLOW').length;

    return (
        <div className="flex flex-col h-full min-h-0">
            {/* Header */}
            <div className="shrink-0 px-3 py-2 border-b border-border-strong bg-bg">
                <div className="flex items-center gap-2">
                    <span className="text-[11px] font-black text-accent uppercase tracking-wide flex-1">
                        Corr Intelligence
                        {strongCount > 0 && (
                            <span className="ml-1 px-1.5 py-0.5 bg-[#FF4444]/20 text-[#FF4444] rounded-full text-[11px]">{strongCount}</span>
                        )}
                    </span>

                    {/* Sort */}
                    <select value={sortBy} onChange={e => setSortBy(e.target.value as typeof sortBy)}
                        className="bg-bg-surface border border-border-strong rounded text-[11px] text-text-muted px-1.5 py-1 focus:outline-none cursor-pointer">
                        <option value="score">Score</option>
                        <option value="lag">Lag</option>
                        <option value="zscore">Z-Spread</option>
                        <option value="granger">Granger</option>
                    </select>

                    {/* Config */}
                    <button onClick={() => setShowConfig(true)}
                        className="p-1.5 rounded-lg text-text-dim hover:text-white hover:bg-bg-active transition-all">
                        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                            <circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>
                        </svg>
                    </button>

                    {/* Scan button */}
                    <button onClick={isScanning ? stopScan : startScan}
                        className={`px-3 py-1.5 text-[11px] font-black uppercase rounded-lg transition-all ${
                            isScanning
                                ? 'bg-red-soft text-red border border-[#F23645]/40'
                                : 'bg-accent-soft text-accent border border-[#C6FF00]/40 hover:bg-[#C6FF00]/30'
                        }`}>
                        {isScanning ? '■ STOP' : '▶ SCAN'}
                    </button>
                </div>

                {/* Strategy pills */}
                <div className="flex gap-1 mt-1.5 overflow-x-auto" style={{ scrollbarWidth: 'none' }}>
                    {CI_STRATEGIES.map(s => (
                        <button key={s.id} onClick={() => applyStrategy(s)} title={s.description}
                            className={`shrink-0 px-2 py-0.5 text-[11px] font-black uppercase rounded border transition-all ${
                                activeStrategy === s.id
                                    ? 'bg-[#C6FF00]/15 border-[#C6FF00]/50 text-accent'
                                    : 'border-border-strong text-text-dim hover:text-white hover:border-text-dim'
                            }`}>
                            {s.name}
                        </button>
                    ))}
                    {activeStrategy && (
                        <button onClick={() => setActiveStrategy(null)} title="Limpar estratégia"
                            className="shrink-0 px-1.5 py-0.5 text-[11px] text-text-dim hover:text-white rounded border border-transparent hover:border-border-strong transition-all">
                            ✕
                        </button>
                    )}
                </div>

                {/* Scan info */}
                <div className="flex items-center gap-3 mt-1 text-[11px] text-text-dim">
                    <span>Âncora: <span className="text-text-muted">{config.anchorAsset.replace('USDT','')}</span></span>
                    <span>{config.interval}</span>
                    <span>{pairs.length}/{config.maxPairs} pares</span>
                    {lastScan && <span>scan {lastScan.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</span>}
                    {config.autoScanInterval > 0 && <span className="text-accent">AUTO {config.autoScanInterval}s</span>}
                </div>

                {/* Filter signals */}
                <div className="flex gap-1 mt-1.5 flex-wrap">
                    {(['STRONG_FOLLOW', 'LIKELY_FOLLOW', 'WATCH', 'DIVERGING', 'NEUTRAL'] as const).map(sig => {
                        const on = filterSig.includes(sig);
                        const c  = { STRONG_FOLLOW: '#FF4444', LIKELY_FOLLOW: '#FFB800', WATCH: '#888888', DIVERGING: '#00FF88', NEUTRAL: '#555e6e' }[sig];
                        return (
                            <button key={sig} onClick={() => setFilterSig(f => f.includes(sig) ? f.filter(x => x !== sig) : [...f, sig])}
                                className="px-1.5 py-0.5 text-[11px] font-black uppercase rounded transition-all"
                                style={{ backgroundColor: on ? c + '20' : 'transparent', color: on ? c : '#555e6e', border: `1px solid ${on ? c + '40' : '#2a2e39'}` }}>
                                {sig.replace('_', ' ').replace('FOLLOW', '').trim() || sig}
                            </button>
                        );
                    })}
                </div>

                {/* Progress */}
                {isScanning && (
                    <div className="mt-2">
                        <div className="flex justify-between text-[11px] text-text-dim mb-1">
                            <span>{progressLabel}</span>
                            <span>{progress}%</span>
                        </div>
                        <div className="h-1 bg-bg-surface rounded-full overflow-hidden">
                            <div className="h-full bg-[#C6FF00] rounded-full transition-all" style={{ width: `${progress}%` }} />
                        </div>
                    </div>
                )}
            </div>

            {/* List */}
            <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar p-2 space-y-1.5">
                {error && (
                    <div className="text-red text-[11px] p-3 bg-[#F23645]/10 rounded-lg border border-[#F23645]/20">{error}</div>
                )}

                {!isScanning && pairs.length === 0 && !error && (
                    <div className="flex flex-col items-center justify-center h-full gap-3 text-center py-12">
                        <div className="text-3xl">🔬</div>
                        <div className="text-text-muted text-[11px] font-black uppercase">Nenhum par analisado</div>
                        <div className="text-text-dim text-[11px]">Clique em SCAN para iniciar a análise de correlação.</div>
                        <button onClick={startScan}
                            className="mt-2 px-4 py-2 text-[11px] font-black uppercase rounded-lg bg-accent-soft text-accent border border-[#C6FF00]/40 hover:bg-[#C6FF00]/30 transition-all">
                            ▶ Iniciar Scan
                        </button>
                    </div>
                )}

                {sorted.map(p => (
                    <PairCard key={`${p.symbolA}-${p.symbolB}`}
                        pair={p}
                        onOpenChart={selectPair}
                        onPin={pinPair}
                        onDismiss={dismissPair}
                    />
                ))}

                {sorted.length === 0 && pairs.length > 0 && (
                    <div className="text-text-dim text-[11px] text-center py-6">
                        Nenhum par no filtro atual — ajuste os signals acima.
                    </div>
                )}
            </div>

            {/* Footer */}
            {pairs.length > 0 && (
                <div className="shrink-0 px-3 py-2 border-t border-border-strong flex items-center justify-between">
                    <span className="text-[11px] text-text-dim">{sorted.length} pares visíveis / {pairs.length} total</span>
                    <button onClick={exportCSV} className="text-[11px] text-text-dim hover:text-accent transition-all">
                        ↓ CSV
                    </button>
                </div>
            )}

            {/* Modais */}
            {showConfig && (
                <ConfigModal config={config} onSave={handleSave} onClose={() => setShowConfig(false)} />
            )}
            {selectedPair && ReactDOM.createPortal(
                <DualChartModal pair={selectedPair} onClose={closePair} />,
                document.body
            )}
        </div>
    );
}
