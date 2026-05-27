import React, { useState } from 'react';
import { TraderProfile, ChampionTrade, ChampionIndicatorSnapshot } from '../hooks/useChampionTrades';

// ─── PROPS ────────────────────────────────────────────────────────────────────

interface ChampionPanelProps {
    traders: TraderProfile[];
    analyzing: boolean;
    analyzeProgress: { done: number; total: number } | null;
    addTrader: (name: string) => void;
    removeTrader: (name: string) => void;
    importTrades: (traderName: string, rawText: string, leverage?: number) => void;
    analyzeAll: () => void;
    clearAll: () => void;
    clearTraderTrades: (name: string) => void;
    onOpenSymbol?: (symbol: string, interval: string, timestamp?: number) => void;
}

type PanelTab = 'IMPORTAR' | 'ANALISE' | 'COMPARAR';

// ─── HELPERS ──────────────────────────────────────────────────────────────────

const detectInterval = (holdTimeMs: number): string => {
    if (holdTimeMs < 5 * 60 * 1000)    return '1m';
    if (holdTimeMs < 30 * 60 * 1000)   return '5m';
    if (holdTimeMs < 2 * 3600 * 1000)  return '15m';
    if (holdTimeMs < 12 * 3600 * 1000) return '1h';
    return '4h';
};

const holdLabel = (min: number): string =>
    min < 60 ? `${min.toFixed(0)}m`
    : min < 1440 ? `${(min / 60).toFixed(1)}h`
    : `${(min / 1440).toFixed(1)}d`;

// ─── INDICATOR SNAPSHOT CARD ─────────────────────────────────────────────────

const IndicatorSnapshotCard = ({ ind, type }: { ind: ChampionIndicatorSnapshot; type: 'LONG' | 'SHORT' }) => {
    const trendLabel = ind.adxTrend === 'rising' ? '↑ SUBINDO' : ind.adxTrend === 'falling' ? '↓ CAINDO' : '→ ESTÁVEL';
    const trendColor = ind.adxTrend === 'rising' ? '#C6FF00' : ind.adxTrend === 'falling' ? '#F23645' : '#FF9800';

    const diMatch = type === 'LONG' ? ind.pdi > ind.ndi : ind.ndi > ind.pdi;
    const didiLabel = ind.didiAligned ? `Alinhado ${type} ✓` : 'Divergindo ✗';
    const trixMatch = type === 'LONG' ? ind.trixAboveSignal : !ind.trixAboveSignal;
    const rsiZone = ind.rsiAtEntry < 30 ? 'sobrevenda' : ind.rsiAtEntry > 70 ? 'sobrecompra' : ind.rsiAtEntry < 45 ? 'zona baixa' : ind.rsiAtEntry > 55 ? 'zona alta' : 'zona neutra';
    const rvolLabel = ind.rvolAtEntry > 2 ? 'volume muito alto' : ind.rvolAtEntry > 1.3 ? 'volume alto' : ind.rvolAtEntry > 0.8 ? 'volume normal' : 'volume baixo';

    const Row = ({ label, value, color }: { label: string; value: string; color?: string }) => (
        <div className="flex items-center justify-between py-1 border-b border-border-strong/50 last:border-0">
            <span className="text-[11px] text-text-muted font-bold uppercase tracking-wider">{label}</span>
            <span className="text-[11px] font-black" style={{ color: color ?? '#d1d4dc' }}>{value}</span>
        </div>
    );

    return (
        <div className="mt-2 rounded-lg border border-border-strong bg-bg-panel p-2">
            <Row label="ADX" value={`${ind.adx.toFixed(1)} ${trendLabel}`} color={trendColor} />
            <Row label="+DI / -DI" value={`${ind.pdi.toFixed(1)} / ${ind.ndi.toFixed(1)}${diMatch ? ' ✓' : ' ✗'}`} color={diMatch ? '#089981' : '#F23645'} />
            <Row label="DIDI" value={didiLabel} color={ind.didiAligned ? '#00E5FF' : '#787b86'} />
            <Row label="BB" value={`${ind.bbIsOpening ? 'Abrindo' : 'Fechando'} (width ${ind.bbWidthPct.toFixed(1)}%)`} color={ind.bbIsOpening ? '#E040FB' : '#787b86'} />
            <Row label="TRIX" value={`${ind.trixAboveSignal ? 'Acima' : 'Abaixo'} do sinal${trixMatch ? ' ✓' : ' ✗'}`} color={trixMatch ? '#FF9800' : '#787b86'} />
            <Row label="RSI" value={`${ind.rsiAtEntry.toFixed(1)} (${rsiZone})`} color={ind.rsiAtEntry < 35 || ind.rsiAtEntry > 65 ? '#FF4081' : '#d1d4dc'} />
            <Row label="RVOL" value={`${ind.rvolAtEntry.toFixed(1)}x (${rvolLabel})`} color={ind.rvolAtEntry > 1.3 ? '#69F0AE' : '#787b86'} />
            <Row label="REGIME" value={ind.regime === 'TREND' ? 'TENDÊNCIA ✓' : 'LATERAL ✗'} color={ind.regime === 'TREND' ? '#C6FF00' : '#FF9800'} />
            {ind.dominantPattern !== '—' && (
                <div className="mt-1.5 pt-1.5 border-t border-border-strong">
                    <span className="text-[11px] text-text-muted font-bold uppercase tracking-wider">Padrão Assinatura</span>
                    <div className="mt-0.5 text-[11px] font-black text-purple">{ind.dominantPattern}</div>
                </div>
            )}
        </div>
    );
};

// ─── TRADE ROW ────────────────────────────────────────────────────────────────

const TradeRow: React.FC<{
    trade: ChampionTrade;
    onOpenSymbol?: (symbol: string, interval: string, timestamp?: number) => void;
}> = ({ trade, onOpenSymbol }) => {
    const [expanded, setExpanded] = useState(false);

    const pnlColor = trade.pnlPercent >= 0 ? '#089981' : '#F23645';
    const typeColor = trade.type === 'LONG' ? '#089981' : '#F23645';
    const entryMs = new Date(trade.entryTime).getTime();
    const exitMs = new Date(trade.exitTime).getTime();
    const holdMin = Math.abs((exitMs - entryMs) / 60000);
    const interval = detectInterval(Math.abs(exitMs - entryMs));
    const entryDate = new Date(trade.entryTime);

    const handleOpenChart = (e: React.MouseEvent) => {
        e.stopPropagation();
        if (onOpenSymbol && trade.symbol) {
            onOpenSymbol(trade.symbol, interval, isNaN(entryMs) ? undefined : entryMs);
        }
    };

    return (
        <div className="rounded-lg border border-border-strong bg-[#1a1e2b] mb-2 overflow-hidden">
            {/* Header row — clickable to expand */}
            <div
                className="flex items-center justify-between p-2.5 cursor-pointer select-none hover:bg-bg-active/20 transition-colors"
                onClick={() => setExpanded(v => !v)}
            >
                <div className="flex items-center gap-2">
                    <span className="text-[12px] font-black text-text-bright">{trade.symbol.replace('USDT', '')}</span>
                    <span className="text-[11px] font-bold px-1.5 py-0.5 rounded" style={{ color: typeColor, backgroundColor: `${typeColor}15`, border: `1px solid ${typeColor}30` }}>
                        {trade.type} {trade.leverage}x
                    </span>
                    {trade.indicators && (
                        <span className="text-[11px] font-bold px-1 py-0.5 rounded" style={{ color: '#E040FB', backgroundColor: '#E040FB10' }}>
                            {trade.indicators.regime}
                        </span>
                    )}
                </div>
                <div className="flex items-center gap-1.5">
                    <span className="text-[12px] font-black" style={{ color: pnlColor }}>
                        {trade.pnlPercent >= 0 ? '+' : ''}{trade.pnlPercent.toFixed(2)}%
                    </span>
                    <span className="text-[11px] text-text-muted">{expanded ? '▲' : '▼'}</span>
                </div>
            </div>

            {/* Expanded detail */}
            {expanded && (
                <div className="px-2.5 pb-2.5">
                    <div className="flex items-center justify-between text-[11px] text-text-muted mb-1">
                        <span>Entry: <span className="text-text">${trade.entryPrice.toFixed(4)}</span></span>
                        <span>Exit: <span className="text-text">${trade.exitPrice.toFixed(4)}</span></span>
                        <span>Hold: <span className="text-text">{holdLabel(holdMin)}</span></span>
                    </div>
                    {trade.pnlUsdt !== 0 && (
                        <div className="text-[11px] mb-1" style={{ color: pnlColor }}>
                            {trade.pnlUsdt >= 0 ? '+' : ''}${trade.pnlUsdt.toFixed(2)} USDT
                        </div>
                    )}
                    <div className="text-[11px] text-text-muted mb-1.5">
                        {entryDate.toLocaleDateString('pt-BR')} {entryDate.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
                        <span className="ml-1 text-text-muted">· {interval}</span>
                    </div>

                    {/* Open chart button */}
                    {onOpenSymbol && (
                        <button
                            onClick={handleOpenChart}
                            className="w-full mb-2 py-1 rounded text-[11px] font-black uppercase tracking-widest border border-border-strong text-text-muted hover:text-text-bright hover:border-white/20 transition-colors"
                        >
                            Ver no Gráfico →
                        </button>
                    )}

                    {/* Indicator snapshot */}
                    {trade.indicators ? (
                        <>
                            <IndicatorSnapshotCard ind={trade.indicators} type={trade.type} />
                            <button
                                className="w-full mt-2 py-1.5 rounded text-[11px] font-black uppercase tracking-widest border transition-colors"
                                style={{ borderColor: '#C6FF0040', color: '#C6FF00', backgroundColor: '#C6FF0008' }}
                                onClick={e => { e.stopPropagation(); alert('Em breve: criação de alerta com esse padrão!'); }}
                            >
                                Criar Alerta com esse Padrão
                            </button>
                        </>
                    ) : (
                        <div className="text-[11px] text-text-muted text-center py-2 italic">
                            Sem análise de indicadores. Use "Analisar Indicadores" na aba IMPORTAR.
                        </div>
                    )}
                </div>
            )}
        </div>
    );
};

// ─── STAT CARD ────────────────────────────────────────────────────────────────

const StatCard = ({ label, value, color }: { label: string; value: string; color?: string }) => (
    <div className="bg-[#1a1e2b] rounded-lg p-2 border border-border-strong">
        <div className="text-[11px] text-text-muted uppercase tracking-widest font-bold mb-1">{label}</div>
        <div className="text-[13px] font-black" style={{ color: color ?? '#d1d4dc' }}>{value}</div>
    </div>
);

// ─── COMPARE CARD ─────────────────────────────────────────────────────────────

const CompareCard: React.FC<{ profile: TraderProfile; rank: number }> = ({ profile, rank }) => {
    const s = profile.stats;
    const pnlColor = s.totalPnl >= 0 ? '#089981' : '#F23645';
    const winColor = s.winRate >= 60 ? '#089981' : s.winRate >= 45 ? '#FF9800' : '#F23645';
    const rankColors = ['#FFD700', '#C0C0C0', '#CD7F32'];
    const rankColor = rank <= 3 ? rankColors[rank - 1] : '#787b86';

    return (
        <div className="rounded-lg border border-border-strong bg-[#1a1e2b] p-3">
            <div className="flex items-center gap-2 mb-2.5">
                <span className="text-[12px] font-black w-5 text-center" style={{ color: rankColor }}>#{rank}</span>
                <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: profile.color }} />
                <span className="text-[12px] font-black text-text-bright flex-1">{profile.name}</span>
                <span className="text-[11px] text-text-muted">{s.totalTrades} trades</span>
            </div>
            <div className="grid grid-cols-3 gap-1.5 mb-2">
                <div className="text-center">
                    <div className="text-[11px] text-text-muted uppercase font-bold">Taxa de Acerto</div>
                    <div className="text-[11px] font-black" style={{ color: winColor }}>{s.winRate.toFixed(1)}%</div>
                </div>
                <div className="text-center">
                    <div className="text-[11px] text-text-muted uppercase font-bold">PnL Médio</div>
                    <div className="text-[11px] font-black" style={{ color: s.avgPnl >= 0 ? '#089981' : '#F23645' }}>
                        {s.avgPnl >= 0 ? '+' : ''}{s.avgPnl.toFixed(1)}%
                    </div>
                </div>
                <div className="text-center">
                    <div className="text-[11px] text-text-muted uppercase font-bold">PnL Total</div>
                    <div className="text-[11px] font-black" style={{ color: pnlColor }}>
                        ${Math.abs(s.totalPnl) >= 1000 ? `${(s.totalPnl / 1000).toFixed(1)}k` : s.totalPnl.toFixed(0)}
                    </div>
                </div>
            </div>
            <div className="flex flex-wrap gap-1">
                {s.favoriteSymbols.map(sym => (
                    <span key={sym} className="text-[11px] font-bold px-1.5 py-0.5 rounded" style={{ color: profile.color, backgroundColor: `${profile.color}12`, border: `1px solid ${profile.color}25` }}>
                        {sym}
                    </span>
                ))}
                {s.dominantPattern !== '—' && (
                    <span className="text-[11px] font-bold px-1.5 py-0.5 rounded text-purple bg-[#E040FB]/10 border border-[#E040FB]/25">
                        {s.dominantPattern.split(' + ')[0]}
                    </span>
                )}
                <span className="text-[11px] text-text-muted px-1.5 py-0.5">{s.avgLeverage.toFixed(0)}x avg lev</span>
            </div>
        </div>
    );
};

// ─── MAIN PANEL ───────────────────────────────────────────────────────────────

const ChampionPanel: React.FC<ChampionPanelProps> = ({
    traders, analyzing, analyzeProgress,
    addTrader, removeTrader, importTrades, analyzeAll, clearAll, clearTraderTrades,
    onOpenSymbol,
}) => {
    const [tab, setTab] = useState<PanelTab>('IMPORTAR');
    const [selectedTrader, setSelectedTrader] = useState<string>('');
    const [newTraderName, setNewTraderName] = useState('');
    const [showAddTrader, setShowAddTrader] = useState(false);
    const [leverage, setLeverage] = useState(10);
    const [rawText, setRawText] = useState('');
    const [importMsg, setImportMsg] = useState<string | null>(null);
    const [analyseTrader, setAnalyseTrader] = useState<string>('');

    const analyseProfile = traders.find(t => t.name === analyseTrader) ?? traders[0] ?? null;
    const progressPct = analyzeProgress ? Math.round((analyzeProgress.done / analyzeProgress.total) * 100) : 0;

    const handleAddTrader = () => {
        const name = newTraderName.trim();
        if (!name) return;
        addTrader(name);
        setSelectedTrader(name);
        setNewTraderName('');
        setShowAddTrader(false);
    };

    const handleImport = () => {
        if (!rawText.trim()) return;

        // Auto-create trader from the "new trader" field if nothing selected yet
        let traderToUse = selectedTrader;
        if (!traderToUse && newTraderName.trim()) {
            const name = newTraderName.trim();
            addTrader(name);
            setSelectedTrader(name);
            setNewTraderName('');
            setShowAddTrader(false);
            traderToUse = name;
        }
        if (!traderToUse) return;

        importTrades(traderToUse, rawText.trim(), leverage);
        setImportMsg(`Importado! Verifique a aba ANÁLISE.`);
        setRawText('');
        setTimeout(() => setImportMsg(null), 3000);
    };

    return (
        <div className="flex-1 min-h-0 flex flex-col bg-bg-panel">
            {/* Header */}
            <div className="shrink-0 px-3 py-2.5 border-b border-border-strong bg-bg-surface">
                <div className="flex items-center gap-2">
                    <span className="w-1.5 h-3 rounded-full" style={{ backgroundColor: '#E040FB' }} />
                    <span className="text-[12px] font-black uppercase tracking-widest text-text-bright">Champion Analyzer</span>
                </div>
                <p className="text-[11px] text-text-muted mt-0.5 uppercase tracking-wider font-bold opacity-60">
                    Analise o estilo de operação dos melhores traders
                </p>
            </div>

            {/* Tabs */}
            <div className="shrink-0 flex border-b border-border-strong">
                {(['IMPORTAR', 'ANALISE', 'COMPARAR'] as PanelTab[]).map(t => {
                    const colors: Record<PanelTab, string> = { IMPORTAR: '#C6FF00', ANALISE: '#00E5FF', COMPARAR: '#E040FB' };
                    const active = tab === t;
                    return (
                        <button key={t} onClick={() => setTab(t)}
                            className="flex-1 py-2.5 text-[11px] font-black uppercase tracking-widest border-b-2 transition-all duration-200"
                            style={{ borderColor: active ? colors[t] : 'transparent', color: active ? colors[t] : '#787b86', backgroundColor: active ? `${colors[t]}08` : 'transparent' }}
                        >
                            {t === 'ANALISE' ? 'ANÁLISE' : t}
                        </button>
                    );
                })}
            </div>

            {/* Scrollable content */}
            <div className="flex-1 min-h-0 overflow-y-auto" style={{ scrollbarWidth: 'thin', scrollbarColor: '#2a2e39 transparent' }}>

                {/* ─── IMPORTAR ─── */}
                {tab === 'IMPORTAR' && (
                    <div className="p-3 flex flex-col gap-3">
                        {/* Trader selector */}
                        <div>
                            <label className="text-[11px] text-text-muted uppercase tracking-widest font-bold block mb-1">Trader</label>
                            <div className="flex gap-2">
                                <select value={selectedTrader} onChange={e => setSelectedTrader(e.target.value)}
                                    className="flex-1 text-[12px] font-bold rounded px-2 py-1.5 border border-border-strong bg-[#1a1e2b] text-text-bright outline-none focus:border-[#C6FF00]/50">
                                    <option value="">— Selecionar trader —</option>
                                    {traders.map(t => (
                                        <option key={t.name} value={t.name}>{t.name} ({t.trades.length} trades)</option>
                                    ))}
                                </select>
                                <button onClick={() => setShowAddTrader(v => !v)}
                                    className="px-2.5 rounded text-[12px] font-black border border-border-strong bg-[#1a1e2b] text-accent hover:bg-[#C6FF00]/10 transition-colors" title="Adicionar trader">+</button>
                            </div>
                        </div>

                        {showAddTrader && (
                            <div className="flex gap-2">
                                <input
                                    className="flex-1 text-[12px] font-bold rounded px-2 py-1.5 border border-border-strong bg-[#1a1e2b] text-text-bright outline-none focus:border-[#C6FF00]/50 placeholder:text-text-muted"
                                    placeholder="Nome do trader..."
                                    value={newTraderName}
                                    onChange={e => setNewTraderName(e.target.value)}
                                    onKeyDown={e => e.key === 'Enter' && handleAddTrader()}
                                />
                                <button onClick={handleAddTrader} className="px-2.5 rounded text-[11px] font-black bg-[#C6FF00] text-black hover:opacity-90 transition-opacity">OK</button>
                            </div>
                        )}

                        <div>
                            <label className="text-[11px] text-text-muted uppercase tracking-widest font-bold block mb-1">Alavancagem padrão (se não constar no CSV)</label>
                            <div className="flex items-center gap-2">
                                <input type="number" min={1} max={125} value={leverage} onChange={e => setLeverage(Math.max(1, parseInt(e.target.value) || 10))}
                                    className="w-20 text-[12px] font-bold rounded px-2 py-1.5 border border-border-strong bg-[#1a1e2b] text-text-bright outline-none focus:border-[#C6FF00]/50 text-center" />
                                <span className="text-[11px] text-text-muted">x</span>
                            </div>
                        </div>

                        <div>
                            <label className="text-[11px] text-text-muted uppercase tracking-widest font-bold block mb-1">Histórico de trades (cole o CSV da Binance Futures aqui)</label>
                            <textarea
                                className="w-full h-40 text-[11px] font-mono rounded px-2 py-2 border border-border-strong bg-[#1a1e2b] text-text outline-none focus:border-[#C6FF00]/50 resize-none placeholder:text-text-muted/50"
                                placeholder={"Formatos suportados:\n• Posições Fechadas da Binance Futures\n• Histórico de Fills (Open + Close)\n• CSV genérico: Símbolo, Tipo, Lev, EntryPrice, ExitPrice, PnL%, PnLUSDT, Qty, DataEntrada, DataSaída"}
                                value={rawText}
                                onChange={e => setRawText(e.target.value)}
                            />
                        </div>

                        <button onClick={handleImport}
                            disabled={(!selectedTrader && !newTraderName.trim()) || !rawText.trim()}
                            className="w-full py-2 rounded text-[12px] font-black uppercase tracking-widest transition-all duration-200 disabled:opacity-40 disabled:cursor-not-allowed"
                            style={{ backgroundColor: '#C6FF00', color: '#131722' }}>
                            Importar Trades
                        </button>

                        {importMsg && (
                            <div className="text-[11px] font-bold text-center py-1.5 rounded border border-[#089981]/30 bg-[#089981]/10 text-green">{importMsg}</div>
                        )}

                        <div className="border-t border-border-strong pt-3">
                            <button onClick={analyzeAll} disabled={analyzing || traders.every(t => t.trades.length === 0)}
                                className="w-full py-2 rounded text-[12px] font-black uppercase tracking-widest border transition-all duration-200 disabled:opacity-40 disabled:cursor-not-allowed"
                                style={{ borderColor: '#E040FB', color: '#E040FB', backgroundColor: analyzing ? '#E040FB15' : 'transparent' }}>
                                {analyzing ? `Analisando... ${analyzeProgress?.done ?? 0}/${analyzeProgress?.total ?? 0}` : 'Analisar Indicadores (Todos)'}
                            </button>
                            {analyzing && analyzeProgress && (
                                <div className="mt-2">
                                    <div className="h-1.5 rounded-full bg-bg-active overflow-hidden">
                                        <div className="h-full rounded-full transition-all duration-300" style={{ width: `${progressPct}%`, backgroundColor: '#E040FB' }} />
                                    </div>
                                    <div className="text-[11px] text-text-muted text-center mt-1">{progressPct}% concluído</div>
                                </div>
                            )}
                        </div>

                        {traders.length > 0 && (
                            <div className="border-t border-border-strong pt-3">
                                <div className="text-[11px] text-text-muted uppercase tracking-widest font-bold mb-2">Traders Cadastrados</div>
                                {traders.map(t => (
                                    <div key={t.name} className="flex items-center justify-between py-1.5 px-2 rounded mb-1 bg-[#1a1e2b] border border-border-strong">
                                        <div className="flex items-center gap-2">
                                            <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: t.color }} />
                                            <span className="text-[11px] font-bold text-text-bright">{t.name}</span>
                                            <span className="text-[11px] text-text-muted">{t.trades.length} trades</span>
                                        </div>
                                        <div className="flex gap-1">
                                            <button onClick={() => clearTraderTrades(t.name)} className="text-[11px] px-1.5 py-0.5 rounded text-amber border border-[#FF9800]/30 hover:bg-[#FF9800]/10 transition-colors">Limpar</button>
                                            <button onClick={() => removeTrader(t.name)} className="text-[11px] px-1.5 py-0.5 rounded text-red border border-[#F23645]/30 hover:bg-[#F23645]/10 transition-colors">X</button>
                                        </div>
                                    </div>
                                ))}
                                <button onClick={clearAll} className="w-full mt-2 py-1.5 rounded text-[11px] font-bold text-red border border-[#F23645]/30 hover:bg-[#F23645]/10 transition-colors uppercase tracking-widest">Apagar Tudo</button>
                            </div>
                        )}
                    </div>
                )}

                {/* ─── ANÁLISE ─── */}
                {tab === 'ANALISE' && (
                    <div className="p-3 flex flex-col gap-3">
                        {traders.length === 0 ? (
                            <div className="text-center py-10 text-[11px] text-text-muted">Nenhum trader cadastrado.<br />Vá para IMPORTAR para adicionar.</div>
                        ) : (
                            <>
                                <select value={analyseProfile?.name ?? ''} onChange={e => setAnalyseTrader(e.target.value)}
                                    className="w-full text-[12px] font-bold rounded px-2 py-1.5 border border-border-strong bg-[#1a1e2b] text-text-bright outline-none focus:border-[#00E5FF]/50">
                                    {traders.map(t => <option key={t.name} value={t.name}>{t.name}</option>)}
                                </select>

                                {analyseProfile && (
                                    <>
                                        <div className="flex items-center gap-2">
                                            <span className="w-3 h-3 rounded-full shrink-0" style={{ backgroundColor: analyseProfile.color }} />
                                            <span className="text-[11px] font-black text-text-bright">{analyseProfile.name}</span>
                                            <span className="text-[11px] text-text-muted">{analyseProfile.trades.length} trades</span>
                                        </div>

                                        {analyseProfile.trades.length > 0 ? (
                                            <>
                                                <div className="grid grid-cols-2 gap-2">
                                                    <StatCard label="Taxa de Acerto" value={`${analyseProfile.stats.winRate.toFixed(1)}%`} color={analyseProfile.stats.winRate >= 50 ? '#089981' : '#F23645'} />
                                                    <StatCard label="PnL Médio" value={`${analyseProfile.stats.avgPnl >= 0 ? '+' : ''}${analyseProfile.stats.avgPnl.toFixed(2)}%`} color={analyseProfile.stats.avgPnl >= 0 ? '#089981' : '#F23645'} />
                                                    <StatCard label="PnL Total" value={`$${analyseProfile.stats.totalPnl.toFixed(2)}`} color={analyseProfile.stats.totalPnl >= 0 ? '#089981' : '#F23645'} />
                                                    <StatCard label="Alavancagem Média" value={`${analyseProfile.stats.avgLeverage.toFixed(1)}x`} />
                                                    <StatCard label="Tempo Médio" value={holdLabel(analyseProfile.stats.avgHoldTimeMin)} />
                                                    <StatCard label="W / L" value={`${analyseProfile.stats.wins} / ${analyseProfile.stats.losses}`} />
                                                </div>

                                                {analyseProfile.stats.favoriteSymbols.length > 0 && (
                                                    <div className="bg-[#1a1e2b] rounded-lg p-2 border border-border-strong">
                                                        <div className="text-[11px] text-text-muted uppercase tracking-widest font-bold mb-1.5">Moedas Favoritas</div>
                                                        <div className="flex flex-wrap gap-1.5">
                                                            {analyseProfile.stats.favoriteSymbols.map(s => (
                                                                <span key={s} className="text-[11px] font-black px-2 py-0.5 rounded" style={{ color: analyseProfile.color, backgroundColor: `${analyseProfile.color}15`, border: `1px solid ${analyseProfile.color}30` }}>{s}</span>
                                                            ))}
                                                        </div>
                                                    </div>
                                                )}

                                                <div className="bg-[#1a1e2b] rounded-lg p-2 border border-border-strong">
                                                    <div className="text-[11px] text-text-muted uppercase tracking-widest font-bold mb-1">Padrão Dominante</div>
                                                    <div className="text-[11px] font-black" style={{ color: '#E040FB' }}>{analyseProfile.stats.dominantPattern}</div>
                                                </div>

                                                {analyseProfile.stats.bestTrade && (
                                                    <div className="grid grid-cols-2 gap-2">
                                                        <div className="bg-[#1a1e2b] rounded-lg p-2 border border-[#089981]/30">
                                                            <div className="text-[11px] text-green uppercase tracking-widest font-bold mb-1">Melhor Trade</div>
                                                            <div className="text-[12px] font-black text-text-bright">{analyseProfile.stats.bestTrade.symbol.replace('USDT', '')}</div>
                                                            <div className="text-[12px] font-black text-green">+{analyseProfile.stats.bestTrade.pnlPercent.toFixed(2)}%</div>
                                                        </div>
                                                        {analyseProfile.stats.worstTrade && (
                                                            <div className="bg-[#1a1e2b] rounded-lg p-2 border border-[#F23645]/30">
                                                                <div className="text-[11px] text-red uppercase tracking-widest font-bold mb-1">Pior Trade</div>
                                                                <div className="text-[12px] font-black text-text-bright">{analyseProfile.stats.worstTrade.symbol.replace('USDT', '')}</div>
                                                                <div className="text-[12px] font-black text-red">{analyseProfile.stats.worstTrade.pnlPercent.toFixed(2)}%</div>
                                                            </div>
                                                        )}
                                                    </div>
                                                )}

                                                <div className="border-t border-border-strong pt-2">
                                                    <div className="text-[11px] text-text-muted uppercase tracking-widest font-bold mb-2">Trades ({analyseProfile.trades.length})</div>
                                                    {[...analyseProfile.trades]
                                                        .sort((a, b) => new Date(b.entryTime).getTime() - new Date(a.entryTime).getTime())
                                                        .map(trade => <TradeRow key={trade.id} trade={trade} onOpenSymbol={onOpenSymbol} />)
                                                    }
                                                </div>
                                            </>
                                        ) : (
                                            <div className="text-center py-8 text-[11px] text-text-muted">Nenhum trade importado para este trader.</div>
                                        )}
                                    </>
                                )}
                            </>
                        )}
                    </div>
                )}

                {/* ─── COMPARAR ─── */}
                {tab === 'COMPARAR' && (
                    <div className="p-3">
                        {traders.length === 0 ? (
                            <div className="text-center py-10 text-[11px] text-text-muted">Nenhum trader cadastrado.</div>
                        ) : traders.every(t => t.trades.length === 0) ? (
                            <div className="text-center py-10 text-[11px] text-text-muted">Nenhum trade importado ainda.</div>
                        ) : (
                            <>
                                <div className="text-[11px] text-text-muted uppercase tracking-widest font-bold mb-3">
                                    Comparativo — {traders.filter(t => t.trades.length > 0).length} traders
                                </div>
                                <div className="flex flex-col gap-2">
                                    {[...traders]
                                        .filter(t => t.trades.length > 0)
                                        .sort((a, b) => b.stats.winRate - a.stats.winRate)
                                        .map((t, rank) => <CompareCard key={t.name} profile={t} rank={rank + 1} />)
                                    }
                                </div>
                            </>
                        )}
                    </div>
                )}
            </div>
        </div>
    );
};

export default ChampionPanel;
