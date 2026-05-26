import React, { useState } from 'react'
import type { DoubleBreakPattern } from '../config/doubleBreakConfig'
import { useDoubleBreakScanner } from '../hooks/useDoubleBreakScanner'
import DoubleBreakConfigPanel from './DoubleBreakConfigPanel'
import DoubleBreakChart from './DoubleBreakChart'

// ── Confidence badge ──────────────────────────────────────────────────────────

function ConfidenceBadge({ confidence, colorHigh, colorMedium, colorLow }: {
    confidence: DoubleBreakPattern['confidence']
    colorHigh: string
    colorMedium: string
    colorLow: string
}) {
    const color =
        confidence === 'HIGH' ? colorHigh
        : confidence === 'MEDIUM' ? colorMedium
        : colorLow

    const bg =
        confidence === 'HIGH' ? 'bg-[#C6FF00]/10'
        : confidence === 'MEDIUM' ? 'bg-[#FF9800]/10'
        : 'bg-[#787b86]/10'

    return (
        <span
            className={`text-[7px] font-black uppercase px-1.5 py-0.5 rounded-full ${bg}`}
            style={{ color }}
        >
            {confidence === 'HIGH' ? 'ALTA' : confidence === 'MEDIUM' ? 'MED' : 'BAIXA'}
        </span>
    )
}

// ── Pattern Card ──────────────────────────────────────────────────────────────

interface PatternCardProps {
    pattern: DoubleBreakPattern
    colorHigh: string
    colorMedium: string
    colorLow: string
    onDismiss: (id: string) => void
    onPin: (id: string) => void
    onViewChart: (p: DoubleBreakPattern) => void
}

const PatternCard: React.FC<PatternCardProps> = ({
    pattern: p,
    colorHigh, colorMedium, colorLow,
    onDismiss, onPin, onViewChart,
}) => {
    const sym = p.symbol.replace('USDT', '')
    const dirColor = p.patternType === 'BULL_TRAP' ? '#F23645' : '#26a69a'
    const dirIcon = p.patternType === 'BULL_TRAP' ? '▲' : '▼'
    const dirLabel = p.patternType === 'BULL_TRAP' ? 'BULL TRAP' : 'BEAR TRAP'
    const rangeSize = p.rangeHigh - p.rangeLow
    const detectedDate = new Date(p.detectedAt)

    return (
        <div className="rounded-xl bg-[#1e222d] border border-[#2a2e39] hover:border-[#3a3f4e] transition-all animate-fade-in overflow-hidden">
            {/* Header */}
            <div className="flex items-center gap-2 px-3 py-2 border-b border-[#2a2e39]/50">
                <span className="text-[9px] font-black" style={{ color: dirColor }}>
                    {dirIcon}
                </span>
                <ConfidenceBadge
                    confidence={p.confidence}
                    colorHigh={colorHigh}
                    colorMedium={colorMedium}
                    colorLow={colorLow}
                />
                <span className="text-[11px] font-black text-white">{sym}</span>
                <span className="text-[8px] font-black uppercase" style={{ color: dirColor }}>
                    {dirLabel}
                </span>
                <span className="text-[7px] text-[#555e6e] bg-[#0d1117] px-1.5 py-0.5 rounded-full">{p.interval}</span>
                <div className="flex-1" />
                <span className="text-[8px] font-black text-[#a0a4b0]">
                    score: <span className="text-[#C6FF00]">{p.score.toFixed(0)}</span>
                </span>
                <button
                    type="button"
                    title={p.isPinned ? 'Desafixar' : 'Fixar'}
                    onClick={() => onPin(p.id)}
                    className={`p-1 rounded transition-all hover:bg-[#2a2e39] ${p.isPinned ? 'text-[#C6FF00]' : 'text-[#555e6e] hover:text-white'}`}
                >
                    <svg width="9" height="9" viewBox="0 0 24 24" fill={p.isPinned ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2.5">
                        <path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z" />
                    </svg>
                </button>
                <button
                    type="button"
                    title="Descartar"
                    onClick={() => onDismiss(p.id)}
                    className="p-1 rounded text-[#555e6e] hover:text-[#F23645] hover:bg-[#F23645]/10 transition-all"
                >
                    <svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                        <line x1="18" y1="6" x2="6" y2="18" />
                        <line x1="6" y1="6" x2="18" y2="18" />
                    </svg>
                </button>
            </div>

            {/* Body */}
            <div className="px-3 py-2 space-y-1.5">
                {/* Range */}
                <div className="flex items-center gap-1 text-[9px]">
                    <span className="text-[#555e6e] w-14 shrink-0">Range:</span>
                    <span className="text-white font-black">
                        {p.rangeLow.toFixed(4)} – {p.rangeHigh.toFixed(4)}
                    </span>
                    <span className="text-[#787b86]">
                        ({rangeSize.toFixed(4)})
                    </span>
                    <span className="ml-auto text-[#555e6e]">{p.rangeCandles}c</span>
                </div>

                {/* Breaks */}
                <div className="flex items-center gap-1 text-[9px]">
                    <span className="text-[#555e6e] w-14 shrink-0">Break 1→2:</span>
                    <span className="font-black" style={{ color: dirColor }}>
                        {p.break1Price.toFixed(4)}
                    </span>
                    <span className="text-[#555e6e]">→</span>
                    <span className="font-black" style={{ color: dirColor }}>
                        {p.break2Price.toFixed(4)}
                    </span>
                    <span className="ml-auto text-[#555e6e]">{p.candlesBetweenBreaks}c entre</span>
                </div>

                {/* Correction + volume */}
                <div className="flex items-center gap-2 text-[9px]">
                    <span className="text-[#555e6e] w-14 shrink-0">Correção:</span>
                    <span className="font-black text-[#F23645]">
                        {p.correctionPct < 0 ? '' : '-'}{Math.abs(p.correctionPct).toFixed(2)}%
                    </span>
                    <span className="text-[#555e6e]">em</span>
                    <span className="text-white font-black">{p.correctionCandles}c</span>
                    <div className="flex-1" />
                    <span className="text-[#555e6e]">Vol:</span>
                    <span className="font-black text-[#a0a4b0]">{p.volumeMultiplier.toFixed(1)}×</span>
                </div>

                {/* Detected at */}
                <div className="flex items-center justify-between">
                    <span className="text-[7px] text-[#555e6e]">
                        {detectedDate.toLocaleDateString('pt-BR')} {detectedDate.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
                    </span>

                    {/* View chart button */}
                    <button
                        type="button"
                        onClick={() => onViewChart(p)}
                        className="flex items-center gap-1 px-2 py-1 text-[8px] font-black uppercase rounded-lg border border-[#2a2e39] text-[#787b86] hover:text-[#C6FF00] hover:border-[#C6FF00]/40 transition-all"
                    >
                        <svg width="8" height="8" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                            <polyline points="22 12 18 12 15 21 9 3 6 12 2 12" />
                        </svg>
                        Ver Gráfico
                    </button>
                </div>
            </div>
        </div>
    )
}

// ── Stats Grid Card ───────────────────────────────────────────────────────────

function StatCard({ label, value, accent = false }: { label: string; value: string | number; accent?: boolean }) {
    return (
        <div className="rounded-xl bg-[#1e222d] border border-[#2a2e39] px-3 py-3 flex flex-col gap-1">
            <div className="text-[8px] font-black uppercase tracking-widest text-[#555e6e]">{label}</div>
            <div className={`text-lg font-black ${accent ? 'text-[#C6FF00]' : 'text-white'}`}>{value}</div>
        </div>
    )
}

// ── Progress bar ──────────────────────────────────────────────────────────────

function ProgressBar({ progress, label }: { progress: number; label: string }) {
    return (
        <div className="px-3 py-2">
            <div className="flex justify-between items-center mb-1">
                <span className="text-[8px] text-[#787b86]">{label}</span>
                <span className="text-[8px] font-black text-[#C6FF00]">{progress}%</span>
            </div>
            <div className="w-full h-1 bg-[#0d1117] rounded-full overflow-hidden">
                <div
                    className="h-full bg-[#C6FF00] rounded-full transition-all duration-300"
                    style={{ width: `${progress}%` }}
                />
            </div>
        </div>
    )
}

// ── Empty State ───────────────────────────────────────────────────────────────

function EmptyState({ onScan }: { onScan: () => void }) {
    return (
        <div className="flex flex-col items-center justify-center h-48 gap-4">
            <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="#2a2e39" strokeWidth="1.2">
                <path d="M2 12h4M18 12h4M12 2v4M12 18v4" />
                <path d="M4.93 4.93l2.83 2.83M16.24 16.24l2.83 2.83M4.93 19.07l2.83-2.83M16.24 7.76l2.83-2.83" />
                <circle cx="12" cy="12" r="3" />
            </svg>
            <p className="text-[9px] text-[#555e6e] text-center leading-relaxed">
                Nenhum padrão detectado.<br />
                Clique em{' '}
                <button
                    type="button"
                    onClick={onScan}
                    className="text-[#C6FF00] font-black hover:underline"
                >
                    ▶ SCAN
                </button>{' '}
                para iniciar.
            </p>
        </div>
    )
}

// ── Tab type ──────────────────────────────────────────────────────────────────

type TabId = 'PATTERNS' | 'STATS' | 'CONFIG'

// ── Main Panel ────────────────────────────────────────────────────────────────

export default function DoubleBreakPanel() {
    const {
        config, updateConfig, resetConfig,
        patterns, freshPatterns, highPatterns, stats,
        phase, progress, progressLabel, lastScan, error,
        startScan, stopScan, isScanning,
        dismissPattern, pinPattern,
        exportCSV,
    } = useDoubleBreakScanner()

    const [tab, setTab] = useState<TabId>('PATTERNS')
    const [selectedPattern, setSelectedPattern] = useState<DoubleBreakPattern | null>(null)

    const TABS: { id: TabId; label: string; count?: number }[] = [
        { id: 'PATTERNS', label: `Padrões`, count: patterns.length || undefined },
        { id: 'STATS', label: 'Estatísticas' },
        { id: 'CONFIG', label: 'Config' },
    ]

    const autoMinutes = config.autoScanInterval > 0
        ? Math.round(config.autoScanInterval / 60)
        : 0

    return (
        <div className="flex flex-col h-full min-h-0">

            {/* ── Header ── */}
            <div className="shrink-0 bg-[#1e222d] border-b border-[#2a2e39] px-3 py-2.5 space-y-2">

                {/* Row 1: title + actions */}
                <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                        {/* Icon */}
                        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#C6FF00" strokeWidth="2.5">
                            <path d="M3 3h18v18H3z" />
                            <path d="M3 9h18M3 15h18M9 3v18M15 3v18" />
                        </svg>
                        <span className="text-[11px] font-black text-white uppercase tracking-widest">Double Break</span>

                        {/* Auto badge */}
                        {autoMinutes > 0 && (
                            <span className="text-[7px] font-black px-1.5 py-0.5 rounded-full bg-[#FF9800]/10 text-[#FF9800] border border-[#FF9800]/20">
                                AUTO {autoMinutes}m
                            </span>
                        )}

                        {patterns.length > 0 && (
                            <span className="text-[7px] font-black px-1.5 py-0.5 rounded-full bg-[#C6FF00]/10 text-[#C6FF00]">
                                {patterns.length}
                            </span>
                        )}
                    </div>

                    <div className="flex items-center gap-1">
                        {/* Export CSV */}
                        {patterns.length > 0 && (
                            <button
                                type="button"
                                onClick={exportCSV}
                                title="Exportar CSV"
                                className="p-1.5 rounded-lg border border-[#2a2e39] text-[#787b86] hover:text-white hover:bg-[#2a2e39] transition-all"
                            >
                                <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                                    <path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4" />
                                    <polyline points="7 10 12 15 17 10" />
                                    <line x1="12" y1="15" x2="12" y2="3" />
                                </svg>
                            </button>
                        )}

                        {/* Config shortcut */}
                        <button
                            type="button"
                            onClick={() => setTab('CONFIG')}
                            title="Configurações"
                            className={`p-1.5 rounded-lg border transition-all ${tab === 'CONFIG' ? 'border-[#C6FF00]/40 text-[#C6FF00] bg-[#C6FF00]/10' : 'border-[#2a2e39] text-[#787b86] hover:text-white hover:bg-[#2a2e39]'}`}
                        >
                            <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                                <circle cx="12" cy="12" r="3" />
                                <path d="M19.4 15a1.65 1.65 0 00.33 1.82l.06.06a2 2 0 010 2.83 2 2 0 01-2.83 0l-.06-.06a1.65 1.65 0 00-1.82-.33 1.65 1.65 0 00-1 1.51V21a2 2 0 01-4 0v-.09A1.65 1.65 0 009 19.4a1.65 1.65 0 00-1.82.33l-.06.06a2 2 0 01-2.83-2.83l.06-.06A1.65 1.65 0 004.68 15a1.65 1.65 0 00-1.51-1H3a2 2 0 010-4h.09A1.65 1.65 0 004.6 9a1.65 1.65 0 00-.33-1.82l-.06-.06a2 2 0 012.83-2.83l.06.06A1.65 1.65 0 009 4.68a1.65 1.65 0 001-1.51V3a2 2 0 014 0v.09a1.65 1.65 0 001 1.51 1.65 1.65 0 001.82-.33l.06-.06a2 2 0 012.83 2.83l-.06.06A1.65 1.65 0 0019.4 9a1.65 1.65 0 001.51 1H21a2 2 0 010 4h-.09a1.65 1.65 0 00-1.51 1z" />
                            </svg>
                        </button>

                        {/* Scan / Stop */}
                        <button
                            type="button"
                            onClick={isScanning ? stopScan : startScan}
                            className={`px-3 py-1 text-[8px] font-black uppercase rounded-lg border transition-all ${
                                isScanning
                                    ? 'bg-[#F23645]/10 border-[#F23645]/40 text-[#F23645] hover:bg-[#F23645]/20'
                                    : 'bg-[#C6FF00]/10 border-[#C6FF00]/40 text-[#C6FF00] hover:bg-[#C6FF00]/20'
                            }`}
                        >
                            {isScanning ? '■ STOP' : '▶ SCAN'}
                        </button>
                    </div>
                </div>

                {/* Row 2: stats strip */}
                {(patterns.length > 0 || lastScan) && (
                    <div className="flex items-center gap-3 flex-wrap">
                        <div className="flex items-center gap-1">
                            <span className="text-[7px] font-black text-[#C6FF00]">HIGH</span>
                            <span className="text-[7px] font-black text-white">{stats.highConfidence}</span>
                        </div>
                        <div className="flex items-center gap-1">
                            <span className="text-[7px] font-black text-[#FF9800]">MED</span>
                            <span className="text-[7px] font-black text-white">{stats.mediumConfidence}</span>
                        </div>
                        {stats.mostActiveSymbol !== '—' && (
                            <div className="flex items-center gap-1">
                                <span className="text-[7px] text-[#555e6e]">Ativo:</span>
                                <span className="text-[7px] font-black text-white">{stats.mostActiveSymbol.replace('USDT', '')}</span>
                            </div>
                        )}
                        {stats.avgCorrectionPct > 0 && (
                            <div className="flex items-center gap-1">
                                <span className="text-[7px] text-[#555e6e]">Corr avg:</span>
                                <span className="text-[7px] font-black text-[#F23645]">-{stats.avgCorrectionPct.toFixed(1)}%</span>
                            </div>
                        )}
                        <div className="text-[7px] text-[#555e6e] ml-auto">
                            {config.symbols.length} sym · {config.candleLimit}c
                            {lastScan && ` · ${lastScan.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`}
                        </div>
                    </div>
                )}

                {/* Progress */}
                {isScanning && (
                    <ProgressBar progress={progress} label={progressLabel} />
                )}

                {/* Error */}
                {error && phase === 'ERROR' && (
                    <div className="text-[9px] text-[#F23645] bg-[#F23645]/10 rounded-lg px-2 py-1.5">
                        {error}
                    </div>
                )}

                {/* Fresh patterns notification */}
                {!isScanning && freshPatterns.length > 0 && phase === 'DONE' && (
                    <div className="flex items-center gap-1.5 text-[8px] text-[#C6FF00] bg-[#C6FF00]/5 rounded-lg px-2 py-1">
                        <span className="w-1.5 h-1.5 rounded-full bg-[#C6FF00] animate-pulse shrink-0" />
                        {freshPatterns.length} padrão(s) detectado(s) neste scan
                    </div>
                )}
            </div>

            {/* ── Tabs ── */}
            <div className="flex border-b border-[#2a2e39] shrink-0 bg-[#0d1117]">
                {TABS.map(t => (
                    <button
                        key={t.id}
                        type="button"
                        onClick={() => setTab(t.id)}
                        className={`flex-1 py-1.5 text-[7px] font-black uppercase transition-all relative ${
                            tab === t.id
                                ? 'border-b-2 border-[#C6FF00] text-[#C6FF00] bg-[#C6FF00]/5'
                                : 'border-b-2 border-transparent text-[#555e6e] hover:text-white hover:bg-white/5'
                        }`}
                    >
                        {t.label}
                        {t.count !== undefined && t.count > 0 && (
                            <span className="ml-1 text-[6px] bg-[#C6FF00]/20 text-[#C6FF00] px-1 rounded-full">
                                {t.count}
                            </span>
                        )}
                    </button>
                ))}
            </div>

            {/* ── Content ── */}
            <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar">

                {/* ── PATTERNS TAB ── */}
                {tab === 'PATTERNS' && (
                    <div className="p-2 space-y-2">
                        {/* Empty state */}
                        {!isScanning && patterns.length === 0 && (
                            <EmptyState onScan={startScan} />
                        )}

                        {/* Scanning placeholder */}
                        {isScanning && patterns.length === 0 && (
                            <div className="flex flex-col items-center justify-center h-40 gap-2">
                                <div className="w-6 h-6 border-2 border-[#C6FF00]/30 border-t-[#C6FF00] rounded-full animate-spin" />
                                <span className="text-[9px] text-[#787b86]">Detectando padrões...</span>
                            </div>
                        )}

                        {/* HIGH section */}
                        {highPatterns.length > 0 && (
                            <div>
                                <div className="flex items-center gap-1.5 mb-1.5">
                                    <span className="w-1.5 h-1.5 rounded-full bg-[#C6FF00]" />
                                    <span className="text-[8px] font-black uppercase tracking-widest text-[#C6FF00]">
                                        Alta Confiança ({highPatterns.length})
                                    </span>
                                </div>
                                <div className="space-y-2">
                                    {highPatterns.map(p => (
                                        <PatternCard
                                            key={p.id}
                                            pattern={p}
                                            colorHigh={config.colorHigh}
                                            colorMedium={config.colorMedium}
                                            colorLow={config.colorLow}
                                            onDismiss={dismissPattern}
                                            onPin={pinPattern}
                                            onViewChart={setSelectedPattern}
                                        />
                                    ))}
                                </div>
                            </div>
                        )}

                        {/* Other patterns */}
                        {patterns.filter(p => p.confidence !== 'HIGH').length > 0 && (
                            <div>
                                {highPatterns.length > 0 && (
                                    <div className="flex items-center gap-1.5 mb-1.5 mt-2">
                                        <span className="w-1.5 h-1.5 rounded-full bg-[#FF9800]" />
                                        <span className="text-[8px] font-black uppercase tracking-widest text-[#787b86]">
                                            Outros ({patterns.filter(p => p.confidence !== 'HIGH').length})
                                        </span>
                                    </div>
                                )}
                                <div className="space-y-2">
                                    {patterns.filter(p => p.confidence !== 'HIGH').map(p => (
                                        <PatternCard
                                            key={p.id}
                                            pattern={p}
                                            colorHigh={config.colorHigh}
                                            colorMedium={config.colorMedium}
                                            colorLow={config.colorLow}
                                            onDismiss={dismissPattern}
                                            onPin={pinPattern}
                                            onViewChart={setSelectedPattern}
                                        />
                                    ))}
                                </div>
                            </div>
                        )}
                    </div>
                )}

                {/* ── STATS TAB ── */}
                {tab === 'STATS' && (
                    <div className="p-3">
                        {patterns.length === 0 && !isScanning ? (
                            <EmptyState onScan={startScan} />
                        ) : (
                            <div className="space-y-3">
                                <div className="grid grid-cols-2 gap-2">
                                    <StatCard
                                        label="Total escaneados"
                                        value={stats.totalScanned}
                                    />
                                    <StatCard
                                        label="Padrões encontrados"
                                        value={stats.patternsFound}
                                        accent
                                    />
                                    <StatCard
                                        label="Alta confiança"
                                        value={stats.highConfidence}
                                        accent
                                    />
                                    <StatCard
                                        label="Média confiança"
                                        value={stats.mediumConfidence}
                                    />
                                </div>
                                <div className="grid grid-cols-2 gap-2">
                                    <StatCard
                                        label="Correção média"
                                        value={`-${stats.avgCorrectionPct.toFixed(2)}%`}
                                    />
                                    <StatCard
                                        label="Ativo mais ativo"
                                        value={stats.mostActiveSymbol.replace('USDT', '')}
                                        accent
                                    />
                                </div>

                                {/* Pattern type breakdown */}
                                {patterns.length > 0 && (
                                    <div className="rounded-xl bg-[#1e222d] border border-[#2a2e39] px-3 py-3">
                                        <div className="text-[8px] font-black uppercase tracking-widest text-[#555e6e] mb-2">
                                            Por tipo
                                        </div>
                                        <div className="flex gap-4">
                                            <div className="flex items-center gap-1.5">
                                                <span className="w-2 h-2 rounded-full bg-[#F23645]" />
                                                <span className="text-[9px] text-white font-black">
                                                    Bull Trap: {patterns.filter(p => p.patternType === 'BULL_TRAP').length}
                                                </span>
                                            </div>
                                            <div className="flex items-center gap-1.5">
                                                <span className="w-2 h-2 rounded-full bg-[#26a69a]" />
                                                <span className="text-[9px] text-white font-black">
                                                    Bear Trap: {patterns.filter(p => p.patternType === 'BEAR_TRAP').length}
                                                </span>
                                            </div>
                                        </div>
                                    </div>
                                )}

                                {/* Last scan info */}
                                {lastScan && (
                                    <div className="rounded-xl bg-[#1e222d] border border-[#2a2e39] px-3 py-3">
                                        <div className="text-[8px] font-black uppercase tracking-widest text-[#555e6e] mb-1">
                                            Último scan
                                        </div>
                                        <div className="text-[10px] text-white font-black">
                                            {lastScan.toLocaleString('pt-BR')}
                                        </div>
                                    </div>
                                )}
                            </div>
                        )}
                    </div>
                )}

                {/* ── CONFIG TAB ── */}
                {tab === 'CONFIG' && (
                    <div className="p-2">
                        <DoubleBreakConfigPanel
                            config={config}
                            onUpdate={updateConfig}
                            onReset={resetConfig}
                        />
                    </div>
                )}
            </div>

            {/* ── Chart Modal ── */}
            {selectedPattern && (
                <DoubleBreakChart
                    pattern={selectedPattern}
                    config={config}
                    onClose={() => setSelectedPattern(null)}
                />
            )}
        </div>
    )
}
