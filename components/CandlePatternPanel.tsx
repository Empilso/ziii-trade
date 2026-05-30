import React, { useState } from 'react'
import {
    useCandlePatternScanner,
    CANDLE_SCAN_TFS,
    PATTERN_LABELS,
} from '../hooks/useCandlePatternScanner'
import type { CandleSignal, CandleScanTF } from '../hooks/useCandlePatternScanner'
import ScannerMarketFilter, { DEFAULT_SCANNER_MARKET } from './ScannerMarketFilter'
import type { ScannerMarket } from '../services/exchangeTypes'

// ── Cores por padrão / direção ────────────────────────────────────────────────

const DIR_COLOR = { BUY: '#C6FF00', SELL: '#F23645', WATCH: '#FF9800' } as const
const DIR_BG    = {
    BUY:   'rgba(198,255,0,0.10)',
    SELL:  'rgba(242,54,69,0.12)',
    WATCH: 'rgba(255,152,0,0.10)',
} as const

function scoreColor(score: number): string {
    if (score >= 80) return '#C6FF00'
    if (score >= 65) return '#FF9800'
    return 'var(--text-muted)'
}

// ── Filtros ───────────────────────────────────────────────────────────────────

type DirFilter = 'ALL' | 'BUY' | 'SELL' | 'WATCH'

// ── Row da tabela ─────────────────────────────────────────────────────────────

interface SignalRowProps {
    sig: CandleSignal
    onOpenChart?: (symbol: string, tf: string) => void
    onAddTrade?:  (symbol: string, direction: 'BUY' | 'SELL', price: number, tf: string, score: number) => void
}

const SignalRow: React.FC<SignalRowProps> = ({ sig, onOpenChart, onAddTrade }) => {
    const [open, setOpen] = useState(false)
    const dc = DIR_COLOR[sig.direction]
    const db = DIR_BG[sig.direction]

    return (
        <>
            <div
                className="grid items-center px-3 py-2 border-b border-border cursor-pointer hover:bg-bg-active transition-colors"
                style={{
                    gridTemplateColumns: '1fr 3rem 6rem 3.5rem 3.5rem 2.5rem',
                    background: open ? 'rgba(255,255,255,0.04)' : undefined,
                }}
                onClick={() => setOpen(v => !v)}
            >
                {/* Símbolo */}
                <div className="flex flex-col min-w-0">
                    <span className="text-[11px] font-black text-text-bright truncate">
                        {sig.symbol.replace('USDT', '')}
                        <span className="text-text-dim font-normal text-[9px] ml-0.5">USDT</span>
                    </span>
                    <span className="text-[9px] text-text-dim font-mono truncate">
                        {sig.price > 1 ? sig.price.toFixed(2) : sig.price.toPrecision(4)}
                    </span>
                </div>

                {/* TF */}
                <span className="text-[10px] font-black uppercase text-text-muted text-center">{sig.tf}</span>

                {/* Padrão */}
                <span
                    className="text-[9px] font-black uppercase truncate px-1.5 py-0.5 rounded text-center"
                    style={{ background: db, color: dc, border: `1px solid ${dc}30` }}
                >
                    {PATTERN_LABELS[sig.pattern]}
                </span>

                {/* Score */}
                <span className="text-[11px] font-black text-right" style={{ color: scoreColor(sig.score) }}>
                    {sig.score}
                </span>

                {/* RVOL */}
                <span className="text-[10px] font-mono text-right" style={{ color: sig.rvol >= 1.5 ? '#FF9800' : 'var(--text-dim)' }}>
                    {sig.rvol.toFixed(1)}x
                </span>

                {/* Seta expand */}
                <span className="text-[10px] text-text-dim text-right">{open ? '▲' : '▼'}</span>
            </div>

            {open && (
                <div
                    className="px-4 py-2.5 border-b border-border-strong flex flex-col gap-2"
                    style={{ background: 'rgba(255,255,255,0.025)' }}
                >
                    {/* Detalhes */}
                    <div className="flex gap-4 flex-wrap">
                        <div className="flex flex-col gap-0.5">
                            <span className="text-[9px] uppercase text-text-dim font-black">Direção</span>
                            <span className="text-[11px] font-black" style={{ color: dc }}>
                                {sig.direction === 'BUY' ? '▲ COMPRA' : sig.direction === 'SELL' ? '▼ VENDA' : '◈ WATCH'}
                            </span>
                        </div>
                        <div className="flex flex-col gap-0.5">
                            <span className="text-[9px] uppercase text-text-dim font-black">RSI</span>
                            <span className="text-[11px] font-mono"
                                style={{ color: sig.rsi < 30 ? '#C6FF00' : sig.rsi > 70 ? '#F23645' : 'var(--text)' }}>
                                {sig.rsi.toFixed(1)}
                            </span>
                        </div>
                        <div className="flex flex-col gap-0.5">
                            <span className="text-[9px] uppercase text-text-dim font-black">Vol Rel</span>
                            <span className="text-[11px] font-mono"
                                style={{ color: sig.rvol >= 1.5 ? '#FF9800' : 'var(--text)' }}>
                                {sig.rvol.toFixed(2)}x
                            </span>
                        </div>
                        {sig.nearLevel && (
                            <div className="flex flex-col gap-0.5">
                                <span className="text-[9px] uppercase text-text-dim font-black">Nível</span>
                                <span className="text-[10px] font-mono"
                                    style={{ color: sig.nearLevelType === 'BOTTOM' ? '#C6FF00' : '#F23645' }}>
                                    {sig.nearLevelType === 'BOTTOM' ? 'Suporte' : 'Resistência'}
                                    {sig.nearLevelPrice ? ` @ ${sig.nearLevelPrice > 1 ? sig.nearLevelPrice.toFixed(2) : sig.nearLevelPrice.toPrecision(4)}` : ''}
                                </span>
                            </div>
                        )}
                    </div>

                    {/* Score bar */}
                    <div className="flex items-center gap-2">
                        <span className="text-[9px] text-text-dim uppercase font-black w-10 shrink-0">Score</span>
                        <div className="flex-1 h-1 rounded-full bg-bg-active">
                            <div className="h-1 rounded-full transition-all" style={{ width: `${sig.score}%`, background: scoreColor(sig.score) }} />
                        </div>
                        <span className="text-[10px] font-black w-8 text-right" style={{ color: scoreColor(sig.score) }}>{sig.score}</span>
                    </div>

                    {/* Ações */}
                    <div className="flex items-center gap-2 pt-0.5">
                        {onOpenChart && (
                            <button
                                onClick={e => { e.stopPropagation(); onOpenChart(sig.symbol, sig.tf) }}
                                className="flex items-center gap-1 px-2.5 py-1 rounded text-[10px] font-black uppercase transition-all"
                                style={{
                                    background: 'rgba(255,255,255,0.07)',
                                    color: 'var(--text-bright)',
                                    border: '1px solid rgba(255,255,255,0.12)',
                                }}
                            >
                                📈 Ver no Gráfico
                            </button>
                        )}
                        {onAddTrade && sig.direction !== 'WATCH' && (
                            <button
                                onClick={e => { e.stopPropagation(); onAddTrade(sig.symbol, sig.direction as 'BUY' | 'SELL', sig.price, sig.tf, sig.score) }}
                                className="flex items-center gap-1 px-2.5 py-1 rounded text-[10px] font-black uppercase transition-all ml-auto"
                                style={{
                                    background: sig.direction === 'BUY' ? 'rgba(198,255,0,0.12)' : 'rgba(242,54,69,0.15)',
                                    color: sig.direction === 'BUY' ? '#C6FF00' : '#F23645',
                                    border: `1px solid ${sig.direction === 'BUY' ? 'rgba(198,255,0,0.3)' : 'rgba(242,54,69,0.3)'}`,
                                }}
                            >
                                + Acompanhar
                            </button>
                        )}
                    </div>
                </div>
            )}
        </>
    )
}

// ── Painel principal ──────────────────────────────────────────────────────────

interface CandlePatternPanelProps {
    onSelectSymbol?: (symbol: string, tf: string) => void
    onAddTrade?:     (symbol: string, direction: 'BUY' | 'SELL', price: number, tf: string, score: number) => void
}

export default function CandlePatternPanel({ onSelectSymbol, onAddTrade }: CandlePatternPanelProps = {}) {
    const scanner = useCandlePatternScanner()
    const [market,    setMarket]    = useState<ScannerMarket>(DEFAULT_SCANNER_MARKET)
    const [dirFilter, setDirFilter] = useState<DirFilter>('ALL')
    const [minScore,  setMinScore]  = useState(50)

    const isRunning = scanner.phase === 'FETCHING' || scanner.phase === 'ANALYZING'

    const toggleTF = (tf: CandleScanTF) => {
        const next = scanner.activeTFs.includes(tf)
            ? scanner.activeTFs.filter(t => t !== tf)
            : [...scanner.activeTFs, tf].sort((a, b) => CANDLE_SCAN_TFS.indexOf(a) - CANDLE_SCAN_TFS.indexOf(b))
        if (next.length > 0) scanner.updateActiveTFs(next)
    }

    const filtered: CandleSignal[] = scanner.signals.filter((s: CandleSignal) => {
        if (dirFilter !== 'ALL' && s.direction !== dirFilter) return false
        if (s.score < minScore) return false
        return true
    })

    return (
        <div className="flex flex-col h-full min-h-0">

            {/* ── Header ── */}
            <div className="shrink-0 border-b border-border-strong px-3 py-2 flex flex-col gap-2">

                {/* Linha 1: título + mercado + botão scan */}
                <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                        <span className="text-[11px] font-black uppercase tracking-wide text-text-bright">
                            Candle Patterns
                        </span>
                        {scanner.lastScan && (
                            <span className="text-[9px] text-text-dim">
                                {scanner.lastScan.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
                            </span>
                        )}
                    </div>

                    <div className="flex items-center gap-1.5">
                        <ScannerMarketFilter value={market} onChange={setMarket} />
                        <button
                            onClick={() => isRunning ? scanner.stop() : scanner.scan(market)}
                            className="px-2.5 py-1 rounded text-[10px] font-black uppercase transition-all"
                            style={{
                                background: isRunning ? 'rgba(242,54,69,0.15)' : 'rgba(198,255,0,0.12)',
                                color:      isRunning ? '#F23645' : '#C6FF00',
                                border:     isRunning ? '1px solid rgba(242,54,69,0.35)' : '1px solid rgba(198,255,0,0.30)',
                            }}
                        >
                            {isRunning ? '■ Stop' : '▶ Scan'}
                        </button>
                    </div>
                </div>

                {/* Linha 2: TF toggles */}
                <div className="flex items-center gap-1 flex-wrap">
                    {CANDLE_SCAN_TFS.map(tf => (
                        <button
                            key={tf}
                            onClick={() => toggleTF(tf)}
                            className="px-1.5 py-0.5 rounded text-[9px] font-black uppercase transition-all"
                            style={{
                                background: scanner.activeTFs.includes(tf) ? 'rgba(255,152,0,0.18)' : 'rgba(255,255,255,0.04)',
                                color:      scanner.activeTFs.includes(tf) ? '#FF9800' : 'var(--text-dim)',
                                border:     `1px solid ${scanner.activeTFs.includes(tf) ? 'rgba(255,152,0,0.35)' : 'transparent'}`,
                            }}
                        >
                            {tf}
                        </button>
                    ))}
                </div>

                {/* Linha 3: filtros direção + score mínimo */}
                <div className="flex items-center gap-2 flex-wrap">
                    <div className="flex rounded overflow-hidden border border-border-strong">
                        {(['ALL', 'BUY', 'SELL', 'WATCH'] as DirFilter[]).map(d => (
                            <button
                                key={d}
                                onClick={() => setDirFilter(d)}
                                className="px-2 py-0.5 text-[9px] font-black uppercase transition-all"
                                style={{
                                    background: dirFilter === d
                                        ? (d === 'BUY' ? 'rgba(198,255,0,0.25)' : d === 'SELL' ? 'rgba(242,54,69,0.25)' : d === 'WATCH' ? 'rgba(255,152,0,0.25)' : 'rgba(255,255,255,0.12)')
                                        : 'transparent',
                                    color: dirFilter === d
                                        ? (d === 'BUY' ? '#C6FF00' : d === 'SELL' ? '#F23645' : d === 'WATCH' ? '#FF9800' : 'white')
                                        : 'var(--text-dim)',
                                }}
                            >
                                {d}
                            </button>
                        ))}
                    </div>

                    <div className="flex items-center gap-1.5 ml-auto">
                        <span className="text-[9px] text-text-dim uppercase font-black">Min</span>
                        {[40, 50, 60, 70].map(v => (
                            <button
                                key={v}
                                onClick={() => setMinScore(v)}
                                className="px-1.5 py-0.5 rounded text-[9px] font-black transition-all"
                                style={{
                                    background: minScore === v ? 'rgba(255,255,255,0.12)' : 'rgba(255,255,255,0.04)',
                                    color:      minScore === v ? 'var(--text-bright)' : 'var(--text-dim)',
                                    border:     `1px solid ${minScore === v ? 'rgba(255,255,255,0.2)' : 'transparent'}`,
                                }}
                            >
                                {v}
                            </button>
                        ))}
                    </div>
                </div>
            </div>

            {/* ── Progress bar ── */}
            {isRunning && (
                <div className="shrink-0 px-3 py-1.5 border-b border-border bg-bg-surface flex items-center gap-2">
                    <div className="flex-1 h-1 rounded-full bg-bg-active">
                        <div
                            className="h-1 rounded-full transition-all"
                            style={{ width: `${scanner.progress}%`, background: '#FF9800' }}
                        />
                    </div>
                    <span className="text-[9px] text-text-dim font-mono shrink-0">{scanner.progressLabel}</span>
                </div>
            )}

            {/* ── Erro ── */}
            {scanner.error && (
                <div className="shrink-0 px-3 py-2 bg-red-900/20 border-b border-red-800/30">
                    <span className="text-[10px] text-red-400">{scanner.error}</span>
                </div>
            )}

            {/* ── Cabeçalho da tabela ── */}
            {filtered.length > 0 && (
                <div
                    className="shrink-0 grid items-center px-3 py-1.5 border-b border-border-strong bg-bg-surface"
                    style={{ gridTemplateColumns: '1fr 3rem 6rem 3.5rem 3.5rem 2.5rem' }}
                >
                    <span className="text-[9px] font-black uppercase text-text-dim">Símbolo</span>
                    <span className="text-[9px] font-black uppercase text-text-dim text-center">TF</span>
                    <span className="text-[9px] font-black uppercase text-text-dim text-center">Padrão</span>
                    <span className="text-[9px] font-black uppercase text-text-dim text-right">Score</span>
                    <span className="text-[9px] font-black uppercase text-text-dim text-right">RVOL</span>
                    <span className="text-[9px] font-black uppercase text-text-dim text-right"></span>
                </div>
            )}

            {/* ── Lista de sinais ── */}
            <div className="flex-1 min-h-0 overflow-y-auto">
                {scanner.phase === 'IDLE' && scanner.signals.length === 0 && (
                    <div className="flex flex-col items-center justify-center h-32 gap-2">
                        <span className="text-[11px] text-text-dim">Clique em Scan para detectar padrões</span>
                        <span className="text-[9px] text-text-dim opacity-60">
                            Engulfing · Martelo · Morning Star · Inside Bar
                        </span>
                    </div>
                )}

                {scanner.phase === 'DONE' && filtered.length === 0 && (
                    <div className="flex items-center justify-center h-24">
                        <span className="text-[11px] text-text-dim">
                            Nenhum padrão encontrado com os filtros atuais
                        </span>
                    </div>
                )}

                {filtered.map((sig, idx) => (
                    <SignalRow
                        key={`${sig.symbol}-${sig.tf}-${sig.pattern}-${idx}`}
                        sig={sig}
                        onOpenChart={onSelectSymbol}
                        onAddTrade={onAddTrade}
                    />
                ))}
            </div>

            {/* ── Footer com contagem ── */}
            {scanner.phase === 'DONE' && (
                <div className="shrink-0 px-3 py-1.5 border-t border-border flex items-center justify-between">
                    <span className="text-[9px] text-text-dim">
                        {filtered.length} sinal{filtered.length !== 1 ? 'is' : ''} encontrado{filtered.length !== 1 ? 's' : ''}
                    </span>
                    <span className="text-[9px] text-text-dim">
                        {scanner.signals.length} total · min score {minScore}
                    </span>
                </div>
            )}
        </div>
    )
}
