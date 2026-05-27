import React, { useState, useMemo, useEffect } from 'react';
import type { PairAnalysis } from '../config/leadLagConfig';
import { CONFIDENCE_COLOR, REGIME_COLOR, INTERVAL_MINUTES } from '../config/leadLagConfig';
import { useLeadLagScanner } from '../hooks/useLeadLagScanner';
import LeadLagConfigModal from './LeadLagConfigModal';
import LeadLagPairModal from './LeadLagPairModal';
import ScannerMarketFilter, { DEFAULT_SCANNER_MARKET } from './ScannerMarketFilter';
import type { ScannerMarket } from '../services/exchangeTypes';
import { fetchScannerSymbols } from '../services/exchangeManager';

// ── Mini sparkline (rolling correlation) ─────────────────────────────────────
function Sparkline({ data }: { data: number[] }) {
    const pts = data.slice(-30);
    if (pts.length < 3) return <span className="text-text-dim text-[11px]">--</span>;
    const W = 52, H = 16;
    const minV = Math.min(...pts), maxV = Math.max(...pts);
    const range = maxV - minV || 0.01;
    const points = pts.map((v, i) => {
        const x = (i / (pts.length - 1)) * W;
        const y = H - ((v - minV) / range) * H;
        return `${x.toFixed(1)},${y.toFixed(1)}`;
    }).join(' ');
    const last = pts[pts.length - 1];
    const color = last >= 0.75 ? '#C6FF00' : last >= 0.5 ? '#FF9800' : '#F23645';
    return (
        <svg width={W} height={H} style={{ minWidth: W }}>
            <polyline points={points} fill="none" stroke={color} strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round" />
        </svg>
    );
}

// ── Heatmap Matrix ────────────────────────────────────────────────────────────
function Heatmap({ pairs, anchorAsset }: { pairs: PairAnalysis[]; anchorAsset: string }) {
    const symbols = useMemo(() => {
        const set = new Set<string>([anchorAsset]);
        pairs.slice(0, 9).forEach(p => set.add(p.symbolB));
        return [...set];
    }, [pairs, anchorAsset]);

    // Matriz de correlação entre todos os pares usando peakCorrelation
    const matrix = useMemo(() => {
        const m: Record<string, Record<string, number>> = {};
        symbols.forEach(a => {
            m[a] = {};
            symbols.forEach(b => {
                if (a === b) { m[a][b] = 1; return; }
                const pair = pairs.find(p =>
                    (p.symbolA === a && p.symbolB === b) ||
                    (p.symbolA === b && p.symbolB === a)
                );
                m[a][b] = pair ? pair.peakCorrelation : 0;
            });
        });
        return m;
    }, [symbols, pairs]);

    const corrToColor = (v: number) => {
        const clamped = Math.max(-1, Math.min(1, v));
        if (clamped >= 0) {
            const g = Math.round(255 * clamped);
            const r = Math.round(100 * (1 - clamped));
            return `rgb(${r},${g},${Math.round(50 * (1 - clamped))})`;
        } else {
            const r = Math.round(255 * (-clamped));
            return `rgb(${r},${Math.round(40 * (1 + clamped))},${Math.round(40 * (1 + clamped))})`;
        }
    };

    const shortSym = (s: string) => s.replace('USDT', '');

    return (
        <div className="overflow-x-auto custom-scrollbar">
            <table className="border-collapse text-center" style={{ fontSize: 8 }}>
                <thead>
                    <tr>
                        <th className="w-10 bg-bg-panel" />
                        {symbols.map(s => (
                            <th key={s} className="px-1 py-1 text-text-muted font-black uppercase whitespace-nowrap" style={{ minWidth: 36 }}>
                                {shortSym(s)}
                            </th>
                        ))}
                    </tr>
                </thead>
                <tbody>
                    {symbols.map(rowSym => (
                        <tr key={rowSym}>
                            <td className="pr-1 text-right text-text-muted font-black uppercase whitespace-nowrap">{shortSym(rowSym)}</td>
                            {symbols.map(colSym => {
                                const v = matrix[rowSym]?.[colSym] ?? 0;
                                return (
                                    <td key={colSym} title={`${shortSym(rowSym)} × ${shortSym(colSym)}: ${(v * 100).toFixed(0)}%`}
                                        className="border border-[#0d1117]/50"
                                        style={{ backgroundColor: corrToColor(v), width: 36, height: 28 }}>
                                        <span className="font-black" style={{ color: Math.abs(v) > 0.5 ? '#000' : '#ffffff88', fontSize: 7 }}>
                                            {rowSym === colSym ? '—' : (v * 100).toFixed(0)}
                                        </span>
                                    </td>
                                );
                            })}
                        </tr>
                    ))}
                </tbody>
            </table>
        </div>
    );
}

// ── Card de par ───────────────────────────────────────────────────────────────
const PairCard: React.FC<{ pair: PairAnalysis; intervalMinutes: number; onClick: () => void }> = ({ pair, intervalMinutes, onClick }) => {
    const symB = pair.symbolB.replace('USDT', '');
    const lagH = Math.abs(pair.bestLagHours).toFixed(1);
    const corrPct = (pair.peakCorrelation * 100).toFixed(0);
    const confColor = CONFIDENCE_COLOR[pair.confidence];
    const corrColor = pair.peakCorrelation >= 0.8 ? '#C6FF00' : pair.peakCorrelation >= 0.6 ? '#FF9800' : '#787b86';

    const dirLabel = pair.lagDirection === 'B_LEADS'
        ? `${lagH}h antes`
        : pair.lagDirection === 'A_LEADS'
        ? `${lagH}h depois`
        : 'simultâneo';

    const dirIcon = pair.lagDirection === 'B_LEADS' ? '◄' : pair.lagDirection === 'A_LEADS' ? '►' : '◆';

    return (
        <button onClick={onClick}
            className="w-full flex items-center gap-2 px-3 py-2 rounded-lg bg-bg-surface border border-transparent hover:border-border-strong hover:bg-[#252932] transition-all text-left group">
            {/* Confidence dot */}
            <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: confColor }} />

            {/* Symbol */}
            <span className="text-xs font-black text-text-bright w-10 shrink-0">{symB}</span>

            {/* Direction + lag */}
            <span className="text-[11px] text-text-muted flex items-center gap-0.5 flex-1">
                <span style={{ color: pair.lagDirection === 'B_LEADS' ? '#C6FF00' : '#FF9800' }}>{dirIcon}</span>
                {dirLabel}
            </span>

            {/* Correlation bar */}
            <div className="w-16 flex items-center gap-1 shrink-0">
                <div className="flex-1 h-1.5 bg-bg rounded-full overflow-hidden">
                    <div className="h-full rounded-full transition-all" style={{ width: `${Math.abs(pair.peakCorrelation) * 100}%`, backgroundColor: corrColor }} />
                </div>
                <span className="text-[11px] font-black w-6 text-right" style={{ color: corrColor }}>{corrPct}%</span>
            </div>

            {/* Beta */}
            <span className="text-[11px] text-text-dim w-9 text-right shrink-0">β{pair.beta.toFixed(2)}</span>

            {/* Sparkline */}
            <div className="shrink-0">
                <Sparkline data={pair.rollingCorr} />
            </div>

            {/* Regime */}
            <span className="text-[11px] font-black w-4 shrink-0 text-right" style={{ color: REGIME_COLOR[pair.regime] }}>
                {pair.regime[0]}
            </span>
        </button>
    );
}

// ── Insights panel ────────────────────────────────────────────────────────────
function InsightsPanel({ insights }: { insights: ReturnType<typeof useLeadLagScanner>['insights'] }) {
    if (insights.length === 0) return (
        <div className="flex flex-col items-center justify-center h-32 text-text-dim text-xs gap-2">
            <svg width="24" height="24" fill="none" stroke="currentColor" strokeWidth="1.5" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>
            Execute um scan para ver insights
        </div>
    );

    const ICONS: Record<string, string> = {
        pattern: '🔑', opportunity: '⚡', regime: '📊', divergence: '⚠',
    };
    const COLORS: Record<string, string> = {
        pattern: '#C6FF00', opportunity: '#00E5FF', regime: '#FF9800', divergence: '#F23645',
    };

    return (
        <div className="space-y-2.5 p-1">
            {insights.map((ins, i) => (
                <div key={i} className="rounded-lg p-3 bg-bg-surface border-l-2" style={{ borderColor: COLORS[ins.type] }}>
                    <div className="flex items-center gap-1.5 mb-1">
                        <span className="text-sm">{ICONS[ins.type]}</span>
                        <span className="text-[11px] font-black uppercase tracking-wider" style={{ color: COLORS[ins.type] }}>{ins.title}</span>
                    </div>
                    <p className="text-[12px] text-[#a0a4b0] leading-relaxed">{ins.body}</p>
                </div>
            ))}
        </div>
    );
}

// ── Painel principal ──────────────────────────────────────────────────────────
type TabId = 'LEADERS' | 'FOLLOWERS' | 'HEATMAP' | 'INSIGHTS';

export default function LeadLagScannerPanel() {
    const scanner = useLeadLagScanner();
    const {
        config, updateConfig,
        leaders, followers, simultaneous, pairs, insights,
        phase, progress, progressLabel, lastScan, error,
        startScan, stopScan, setMarket, isScanning, exportCSV,
    } = scanner;

    const [tab, setTab] = useState<TabId>('LEADERS');
    const [showConfig, setShowConfig] = useState(false);
    const [scanMarket, setScanMarket] = useState<ScannerMarket>(() => {
        try { return JSON.parse(localStorage.getItem('ziii_leadlag_market') ?? 'null') ?? DEFAULT_SCANNER_MARKET; }
        catch { return DEFAULT_SCANNER_MARKET; }
    });

    useEffect(() => {
        localStorage.setItem('ziii_leadlag_market', JSON.stringify(scanMarket));
        setMarket(scanMarket.marketType);
        fetchScannerSymbols(scanMarket).then(syms => {
            if (syms.length > 0) updateConfig({ universe: syms });
        });
    }, [scanMarket]);
    const [selectedPair, setSelectedPair] = useState<PairAnalysis | null>(null);
    const [anchorDraft, setAnchorDraft] = useState(config.anchorAsset);

    const intervalMinutes = INTERVAL_MINUTES[config.interval] ?? 60;

    const tabData: Record<TabId, PairAnalysis[]> = {
        LEADERS:   leaders,
        FOLLOWERS: followers,
        HEATMAP:   pairs,
        INSIGHTS:  [],
    };

    const TABS: { id: TabId; label: string; count?: number }[] = [
        { id: 'LEADERS',   label: 'Líderes',    count: leaders.length },
        { id: 'FOLLOWERS', label: 'Seguidores',  count: followers.length },
        { id: 'HEATMAP',   label: 'Heatmap' },
        { id: 'INSIGHTS',  label: 'Insights',   count: insights.length || undefined },
    ];

    return (
        <div className="flex flex-col h-full min-h-0">
            {/* ── Header ── */}
            <div className="shrink-0 bg-bg-surface border-b border-border-strong px-3 py-2.5 space-y-2">
                {/* Row 1: title + buttons */}
                <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#C6FF00" strokeWidth="2.5"><circle cx="12" cy="12" r="2"/><path d="M12 2v4M12 18v4M4.93 4.93l2.83 2.83M16.24 16.24l2.83 2.83M2 12h4M18 12h4M4.93 19.07l2.83-2.83M16.24 7.76l2.83-2.83"/></svg>
                        <span className="text-[11px] font-black text-text-bright uppercase tracking-widest">Lead-Lag</span>
                        {pairs.length > 0 && (
                            <span className="text-[11px] font-black px-1.5 py-0.5 rounded-full bg-[#C6FF00]/10 text-accent">
                                {pairs.length} pares
                            </span>
                        )}
                    </div>
                    <div className="flex items-center gap-1">
                        <ScannerMarketFilter value={scanMarket} onChange={setScanMarket} disabled={isScanning} />
                        {pairs.length > 0 && (
                            <button onClick={exportCSV} title="Exportar CSV"
                                className="p-1.5 rounded-lg border border-border-strong text-text-muted hover:text-text-bright hover:bg-bg-active transition-all">
                                <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
                            </button>
                        )}
                        <button onClick={() => setShowConfig(true)}
                            className="p-1.5 rounded-lg border border-border-strong text-text-muted hover:text-text-bright hover:bg-bg-active transition-all">
                            <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 00.33 1.82l.06.06a2 2 0 010 2.83 2 2 0 01-2.83 0l-.06-.06a1.65 1.65 0 00-1.82-.33 1.65 1.65 0 00-1 1.51V21a2 2 0 01-4 0v-.09A1.65 1.65 0 009 19.4a1.65 1.65 0 00-1.82.33l-.06.06a2 2 0 01-2.83-2.83l.06-.06A1.65 1.65 0 004.68 15a1.65 1.65 0 00-1.51-1H3a2 2 0 010-4h.09A1.65 1.65 0 004.6 9a1.65 1.65 0 00-.33-1.82l-.06-.06a2 2 0 012.83-2.83l.06.06A1.65 1.65 0 009 4.68a1.65 1.65 0 001-1.51V3a2 2 0 014 0v.09a1.65 1.65 0 001 1.51 1.65 1.65 0 001.82-.33l.06-.06a2 2 0 012.83 2.83l-.06.06A1.65 1.65 0 0019.4 9a1.65 1.65 0 001.51 1H21a2 2 0 010 4h-.09a1.65 1.65 0 00-1.51 1z"/></svg>
                        </button>
                        <button onClick={isScanning ? stopScan : () => startScan(scanMarket.marketType)}
                            className={`px-3 py-1 text-[11px] font-black uppercase rounded-lg border transition-all ${isScanning ? 'bg-[#F23645]/10 border-[#F23645]/40 text-red hover:bg-red-soft' : 'bg-[#C6FF00]/10 border-[#C6FF00]/40 text-accent hover:bg-accent-soft'}`}>
                            {isScanning ? '■ STOP' : '▶ SCAN'}
                        </button>
                    </div>
                </div>

                {/* Row 2: âncora + interval + info */}
                <div className="flex items-center gap-2 flex-wrap">
                    <div className="flex items-center gap-1">
                        <span className="text-[11px] text-text-dim font-black uppercase">Âncora</span>
                        <input value={anchorDraft}
                            onChange={e => setAnchorDraft(e.target.value.toUpperCase())}
                            onBlur={() => updateConfig({ anchorAsset: anchorDraft })}
                            onKeyDown={e => e.key === 'Enter' && updateConfig({ anchorAsset: anchorDraft })}
                            className="w-20 bg-bg border border-border-strong rounded px-1.5 py-0.5 text-[11px] font-black text-text-bright uppercase focus:outline-none focus:border-[#C6FF00]/50" />
                    </div>
                    <div className="flex gap-0.5">
                        {(['15m','1h','4h','1d'] as const).map(iv => (
                            <button key={iv} onClick={() => updateConfig({ interval: iv })}
                                className={`px-1.5 py-0.5 text-[11px] font-black uppercase rounded transition-all ${config.interval === iv ? 'bg-[#C6FF00]/10 text-accent' : 'text-text-dim hover:text-text-bright'}`}>
                                {iv}
                            </button>
                        ))}
                    </div>
                    <div className="text-[11px] text-text-dim ml-auto">
                        {config.universe.length} sym · {config.candleLimit}c
                        {lastScan && ` · ${lastScan.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`}
                    </div>
                </div>

                {/* Progress bar */}
                {isScanning && (
                    <div>
                        <div className="flex justify-between items-center mb-1">
                            <span className="text-[11px] text-text-muted">{progressLabel}</span>
                            <span className="text-[11px] font-black text-accent">{progress}%</span>
                        </div>
                        <div className="w-full h-1 bg-bg rounded-full overflow-hidden">
                            <div className="h-full bg-[#C6FF00] rounded-full transition-all duration-300" style={{ width: `${progress}%` }} />
                        </div>
                    </div>
                )}

                {/* Error */}
                {error && phase === 'ERROR' && (
                    <div className="text-[11px] text-red bg-[#F23645]/10 rounded-lg px-2 py-1">{error}</div>
                )}
            </div>

            {/* ── Tabs ── */}
            <div className="flex border-b border-border-strong shrink-0 bg-bg">
                {TABS.map(t => (
                    <button key={t.id} onClick={() => setTab(t.id)}
                        className={`flex-1 py-1.5 text-[11px] font-black uppercase transition-all relative ${tab === t.id ? 'border-b-2 border-[#C6FF00] text-accent bg-[#C6FF00]/5' : 'border-b-2 border-transparent text-text-dim hover:text-text-bright hover:bg-white/5'}`}>
                        {t.label}
                        {t.count !== undefined && t.count > 0 && (
                            <span className="ml-1 text-[11px] bg-accent-soft text-accent px-1 rounded-full">{t.count}</span>
                        )}
                    </button>
                ))}
            </div>

            {/* ── Content ── */}
            <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar p-2">

                {/* IDLE / empty state */}
                {!isScanning && pairs.length === 0 && phase !== 'ERROR' && (
                    <div className="flex flex-col items-center justify-center h-40 gap-3">
                        <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="#2a2e39" strokeWidth="1.5"><circle cx="12" cy="12" r="2"/><path d="M12 2v4M12 18v4M4.93 4.93l2.83 2.83M16.24 16.24l2.83 2.83M2 12h4M18 12h4M4.93 19.07l2.83-2.83M16.24 7.76l2.83-2.83"/></svg>
                        <p className="text-[11px] text-text-dim text-center">
                            Clique em <span className="text-accent font-black">▶ SCAN</span> para detectar<br />
                            correlações e defasagens entre {config.anchorAsset.replace('USDT', '')} e {config.universe.length} ativos
                        </p>
                    </div>
                )}

                {/* Leaders tab */}
                {tab === 'LEADERS' && (
                    <div className="space-y-1">
                        {leaders.length === 0 && !isScanning && pairs.length > 0 && (
                            <p className="text-[11px] text-text-dim text-center py-8">Nenhum líder encontrado com os filtros atuais.</p>
                        )}
                        {leaders.map(p => (
                            <PairCard key={p.symbolB} pair={p} intervalMinutes={intervalMinutes} onClick={() => setSelectedPair(p)} />
                        ))}
                    </div>
                )}

                {/* Followers tab */}
                {tab === 'FOLLOWERS' && (
                    <div className="space-y-1">
                        {followers.length === 0 && !isScanning && pairs.length > 0 && (
                            <p className="text-[11px] text-text-dim text-center py-8">Nenhum seguidor encontrado com os filtros atuais.</p>
                        )}
                        {followers.map(p => (
                            <PairCard key={p.symbolB} pair={p} intervalMinutes={intervalMinutes} onClick={() => setSelectedPair(p)} />
                        ))}
                    </div>
                )}

                {/* Heatmap tab */}
                {tab === 'HEATMAP' && (
                    <div>
                        {pairs.length < 2 ? (
                            <p className="text-[11px] text-text-dim text-center py-8">Execute o scan para gerar o heatmap.</p>
                        ) : (
                            <div className="space-y-2">
                                <p className="text-[11px] text-text-dim">Correlação de Pearson entre pares — hover para detalhes</p>
                                <Heatmap pairs={pairs} anchorAsset={config.anchorAsset} />
                                {simultaneous.length > 0 && (
                                    <div className="mt-3">
                                        <div className="text-[11px] text-text-muted font-black uppercase tracking-widest mb-1.5">Simultâneos</div>
                                        {simultaneous.map(p => (
                                            <PairCard key={p.symbolB} pair={p} intervalMinutes={intervalMinutes} onClick={() => setSelectedPair(p)} />
                                        ))}
                                    </div>
                                )}
                            </div>
                        )}
                    </div>
                )}

                {/* Insights tab */}
                {tab === 'INSIGHTS' && <InsightsPanel insights={insights} />}
            </div>

            {/* ── Column headers (for leader/follower tabs) ── */}
            {(tab === 'LEADERS' || tab === 'FOLLOWERS') && (tabData[tab].length > 0) && (
                <div className="shrink-0 flex items-center gap-2 px-3 py-1 bg-bg border-t border-border-strong text-[11px] text-text-dim font-black uppercase">
                    <span className="w-2 shrink-0" />
                    <span className="w-10 shrink-0">Sym</span>
                    <span className="flex-1">Defasagem</span>
                    <span className="w-24 shrink-0 text-right">Correlação</span>
                    <span className="w-9 shrink-0 text-right">Beta</span>
                    <span className="w-14 shrink-0 text-right">Rolling</span>
                    <span className="w-4 shrink-0 text-right">R</span>
                </div>
            )}

            {/* Modals */}
            {showConfig && (
                <LeadLagConfigModal
                    config={config}
                    onSave={cfg => { Object.assign(config, cfg); scanner.updateConfig(cfg); }}
                    onClose={() => setShowConfig(false)}
                />
            )}
            {selectedPair && (
                <LeadLagPairModal
                    pair={selectedPair}
                    intervalMinutes={intervalMinutes}
                    onClose={() => setSelectedPair(null)}
                />
            )}
        </div>
    );
}
