import React, { useState } from 'react';
import type { ScannerConfig } from '../config/leadLagConfig';
import { DEFAULT_CONFIG, QUICK_SETS } from '../config/leadLagConfig';

interface Props {
    config: ScannerConfig;
    onSave: (cfg: ScannerConfig) => void;
    onClose: () => void;
}

function Toggle({ value, onChange, label }: { value: boolean; onChange: (v: boolean) => void; label: string }) {
    return (
        <label className="flex items-center justify-between cursor-pointer select-none">
            <span className="text-[12px] text-[#a0a4b0] font-medium">{label}</span>
            <button
                onClick={() => onChange(!value)}
                className={`relative w-9 h-5 rounded-full transition-all duration-200 ${value ? 'bg-[#C6FF00]' : 'bg-bg-active'}`}
            >
                <span className={`absolute top-0.5 w-4 h-4 rounded-full bg-white shadow transition-all duration-200 ${value ? 'left-4' : 'left-0.5'}`} />
            </button>
        </label>
    );
}

function Slider({ label, value, min, max, step = 1, format, onChange }: {
    label: string; value: number; min: number; max: number; step?: number;
    format?: (v: number) => string; onChange: (v: number) => void;
}) {
    return (
        <div>
            <div className="flex items-center justify-between mb-1">
                <span className="text-[12px] text-[#a0a4b0]">{label}</span>
                <span className="text-[12px] font-black text-accent">{format ? format(value) : value}</span>
            </div>
            <input type="range" min={min} max={max} step={step} value={value}
                onChange={e => onChange(parseFloat(e.target.value))}
                className="w-full accent-[#C6FF00] h-1 cursor-pointer" />
        </div>
    );
}

export default function LeadLagConfigModal({ config, onSave, onClose }: Props) {
    const [draft, setDraft] = useState<ScannerConfig>({ ...config });
    const [activeSection, setActiveSection] = useState<'universe' | 'analysis' | 'filters' | 'alerts'>('universe');
    const [newSymbol, setNewSymbol] = useState('');

    const upd = <K extends keyof ScannerConfig>(k: K, v: ScannerConfig[K]) =>
        setDraft(p => ({ ...p, [k]: v }));

    const addSymbol = () => {
        const s = newSymbol.trim().toUpperCase();
        if (!s) return;
        const sym = s.endsWith('USDT') ? s : s + 'USDT';
        if (!draft.universe.includes(sym)) upd('universe', [...draft.universe, sym]);
        setNewSymbol('');
    };

    const removeSymbol = (s: string) => upd('universe', draft.universe.filter(x => x !== s));

    const SECTIONS = [
        { id: 'universe', label: 'Universo', icon: '🌐' },
        { id: 'analysis', label: 'Análise', icon: '📊' },
        { id: 'filters',  label: 'Filtros',  icon: '🔽' },
        { id: 'alerts',   label: 'Alertas',  icon: '🔔' },
    ] as const;

    return (
        <div className="fixed inset-0 z-[200] flex items-center justify-center">
            <div className="fixed inset-0 bg-black/70 backdrop-blur-sm" onClick={onClose} />
            <div className="relative z-10 bg-bg-panel border border-border-strong rounded-lg shadow-2xl w-full max-w-xl mx-4 flex flex-col overflow-hidden" style={{ maxHeight: '88vh' }}>

                {/* Header */}
                <div className="flex items-center justify-between px-5 py-3 border-b border-border-strong bg-bg-surface shrink-0">
                    <div>
                        <div className="text-text-bright font-black text-sm">Configurações — Lead-Lag Scanner</div>
                        <div className="text-[11px] text-text-muted mt-0.5">{draft.universe.length} símbolos · âncora {draft.anchorAsset}</div>
                    </div>
                    <button onClick={onClose} className="text-text-muted hover:text-text-bright p-1.5 rounded-lg hover:bg-bg-active transition-all">
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
                    </button>
                </div>

                {/* Section tabs */}
                <div className="flex border-b border-border-strong shrink-0">
                    {SECTIONS.map(s => (
                        <button key={s.id} onClick={() => setActiveSection(s.id)}
                            className={`flex-1 py-2 text-[11px] font-black uppercase transition-all ${activeSection === s.id ? 'border-b-2 border-[#C6FF00] text-accent bg-[#C6FF00]/5' : 'text-text-dim hover:text-text-bright border-b-2 border-transparent'}`}>
                            {s.icon} {s.label}
                        </button>
                    ))}
                </div>

                {/* Body */}
                <div className="flex-1 overflow-y-auto custom-scrollbar p-4 space-y-4">

                    {/* ── UNIVERSO ── */}
                    {activeSection === 'universe' && (
                        <div className="space-y-4">
                            {/* Âncora */}
                            <div>
                                <label className="text-[11px] text-text-muted font-black uppercase tracking-widest block mb-1.5">Ativo Âncora</label>
                                <input value={draft.anchorAsset}
                                    onChange={e => upd('anchorAsset', e.target.value.toUpperCase())}
                                    className="w-full bg-bg border border-border-strong rounded-lg px-3 py-2 text-xs text-text-bright font-bold uppercase focus:outline-none focus:border-[#C6FF00]/50" />
                            </div>

                            {/* Quick sets */}
                            <div>
                                <label className="text-[11px] text-text-muted font-black uppercase tracking-widest block mb-1.5">Sets Rápidos</label>
                                <div className="flex flex-wrap gap-1.5">
                                    {Object.entries(QUICK_SETS).map(([name, syms]) => (
                                        <button key={name} onClick={() => upd('universe', syms)}
                                            className="px-2.5 py-1 text-[11px] font-black uppercase rounded-lg bg-bg-surface border border-border-strong text-text-muted hover:text-text-bright hover:border-[#C6FF00]/30 transition-all">
                                            {name}
                                        </button>
                                    ))}
                                </div>
                            </div>

                            {/* Add symbol */}
                            <div>
                                <label className="text-[11px] text-text-muted font-black uppercase tracking-widest block mb-1.5">Adicionar Símbolo</label>
                                <div className="flex gap-2">
                                    <input value={newSymbol} onChange={e => setNewSymbol(e.target.value)}
                                        onKeyDown={e => e.key === 'Enter' && addSymbol()}
                                        placeholder="SOLUSDT ou SOL"
                                        className="flex-1 bg-bg border border-border-strong rounded-lg px-3 py-1.5 text-xs text-text-bright uppercase placeholder:text-text-dim focus:outline-none focus:border-[#C6FF00]/50" />
                                    <button onClick={addSymbol}
                                        className="px-3 py-1.5 bg-[#C6FF00] text-black text-[11px] font-black uppercase rounded-lg hover:bg-[#d4ff33] transition-all">
                                        + ADD
                                    </button>
                                </div>
                            </div>

                            {/* Symbol list */}
                            <div>
                                <div className="flex items-center justify-between mb-1.5">
                                    <label className="text-[11px] text-text-muted font-black uppercase tracking-widest">Símbolos ({draft.universe.length})</label>
                                    <button onClick={() => upd('universe', [])} className="text-[11px] text-red hover:text-[#FF6B6B]">Limpar tudo</button>
                                </div>
                                <div className="flex flex-wrap gap-1 max-h-40 overflow-y-auto custom-scrollbar">
                                    {draft.universe.map(sym => (
                                        <span key={sym} className="flex items-center gap-1 px-2 py-0.5 bg-bg-surface border border-border-strong rounded-full text-[11px] font-bold text-text-bright">
                                            {sym.replace('USDT', '')}
                                            <button onClick={() => removeSymbol(sym)} className="text-text-dim hover:text-red ml-0.5 leading-none">×</button>
                                        </span>
                                    ))}
                                </div>
                            </div>

                            <Slider label="Máx. pares a analisar" value={draft.maxPairsToAnalyze}
                                min={10} max={100} onChange={v => upd('maxPairsToAnalyze', v)} />
                        </div>
                    )}

                    {/* ── ANÁLISE ── */}
                    {activeSection === 'analysis' && (
                        <div className="space-y-4">
                            {/* Interval */}
                            <div>
                                <label className="text-[11px] text-text-muted font-black uppercase tracking-widest block mb-1.5">Timeframe</label>
                                <div className="flex gap-1.5">
                                    {(['15m','1h','4h','1d'] as const).map(iv => (
                                        <button key={iv} onClick={() => upd('interval', iv)}
                                            className={`flex-1 py-1.5 text-[11px] font-black uppercase rounded-lg border transition-all ${draft.interval === iv ? 'bg-[#C6FF00]/10 border-[#C6FF00]/40 text-accent' : 'border-border-strong text-text-dim hover:text-text-bright'}`}>
                                            {iv}
                                        </button>
                                    ))}
                                </div>
                            </div>

                            <Slider label="Candles históricos" value={draft.candleLimit} min={100} max={1000} step={50}
                                format={v => `${v} candles`} onChange={v => upd('candleLimit', v)} />

                            <Slider label="Lag máximo" value={draft.maxLag} min={1} max={100}
                                format={v => `${v} candles`} onChange={v => upd('maxLag', v)} />

                            <Slider label="Janela rolante (Rolling)" value={draft.rollingWindow} min={10} max={200}
                                format={v => `${v} candles`} onChange={v => upd('rollingWindow', v)} />

                            <Toggle label="Usar cache (15min)" value={draft.useCache} onChange={v => upd('useCache', v)} />
                        </div>
                    )}

                    {/* ── FILTROS ── */}
                    {activeSection === 'filters' && (
                        <div className="space-y-4">
                            <Slider label="Correlação mínima" value={draft.minCorrelation} min={0.1} max={0.99} step={0.01}
                                format={v => `${(v * 100).toFixed(0)}%`} onChange={v => upd('minCorrelation', v)} />

                            <div>
                                <div className="flex items-center justify-between mb-1">
                                    <span className="text-[12px] text-[#a0a4b0]">Volume mínimo 24h (USDT)</span>
                                    <span className="text-[12px] font-black text-accent">{(draft.minVolume24h / 1_000_000).toFixed(1)}M</span>
                                </div>
                                <input type="number" value={draft.minVolume24h}
                                    onChange={e => upd('minVolume24h', parseInt(e.target.value) || 0)}
                                    className="w-full bg-bg border border-border-strong rounded-lg px-3 py-1.5 text-xs text-text-bright focus:outline-none focus:border-[#C6FF00]/50" />
                            </div>

                            <div>
                                <label className="text-[11px] text-text-muted font-black uppercase tracking-widest block mb-1.5">Confiança mínima</label>
                                <div className="flex gap-1.5">
                                    {(['HIGH','MEDIUM','LOW'] as const).map(c => (
                                        <button key={c} onClick={() => upd('minConfidence', c)}
                                            className={`flex-1 py-1.5 text-[11px] font-black uppercase rounded-lg border transition-all ${draft.minConfidence === c ? 'bg-[#C6FF00]/10 border-[#C6FF00]/40 text-accent' : 'border-border-strong text-text-dim hover:text-text-bright'}`}>
                                            {c}
                                        </button>
                                    ))}
                                </div>
                            </div>

                            <Toggle label="Excluir stablecoins" value={draft.excludeStablecoins} onChange={v => upd('excludeStablecoins', v)} />
                            <Toggle label="Apenas correlação positiva" value={draft.onlyPositiveCorr} onChange={v => upd('onlyPositiveCorr', v)} />
                        </div>
                    )}

                    {/* ── ALERTAS ── */}
                    {activeSection === 'alerts' && (
                        <div className="space-y-4">
                            <Toggle label="Alertar novos líderes detectados" value={draft.alertOnNewLead} onChange={v => upd('alertOnNewLead', v)} />

                            <Slider label="Threshold de correlação p/ alerta" value={draft.alertThreshold} min={0.5} max={0.99} step={0.01}
                                format={v => `${(v * 100).toFixed(0)}%`} onChange={v => upd('alertThreshold', v)} />

                            <Slider label="Lag máximo p/ alerta (candles)" value={draft.alertLagMax} min={1} max={24}
                                format={v => `${v}c`} onChange={v => upd('alertLagMax', v)} />
                        </div>
                    )}
                </div>

                {/* Footer */}
                <div className="flex items-center gap-2 p-4 border-t border-border-strong bg-bg-surface shrink-0">
                    <button onClick={() => { setDraft({ ...DEFAULT_CONFIG }); }}
                        className="px-3 py-1.5 text-[11px] font-black uppercase rounded-lg border border-border-strong text-text-muted hover:text-text-bright hover:bg-bg-active transition-all">
                        Resetar Padrão
                    </button>
                    <button onClick={() => {
                        const json = JSON.stringify(draft, null, 2);
                        const blob = new Blob([json], { type: 'application/json' });
                        const url = URL.createObjectURL(blob);
                        const a = document.createElement('a'); a.href = url; a.download = 'leadlag_config.json'; a.click();
                        URL.revokeObjectURL(url);
                    }} className="px-3 py-1.5 text-[11px] font-black uppercase rounded-lg border border-border-strong text-text-muted hover:text-text-bright hover:bg-bg-active transition-all">
                        Exportar JSON
                    </button>
                    <div className="flex-1" />
                    <button onClick={onClose} className="px-4 py-1.5 text-[11px] font-black uppercase rounded-lg border border-border-strong text-text-muted hover:text-text-bright transition-all">
                        Cancelar
                    </button>
                    <button onClick={() => { onSave(draft); onClose(); }}
                        className="px-5 py-1.5 text-[11px] font-black uppercase rounded-lg bg-[#C6FF00] text-black hover:bg-[#d4ff33] transition-all">
                        Salvar
                    </button>
                </div>
            </div>
        </div>
    );
}
