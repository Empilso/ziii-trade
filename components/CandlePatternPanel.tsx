import React, { useState } from 'react'
import {
    useCandlePatternScanner,
    CANDLE_SCAN_TFS,
    PATTERN_LABELS,
} from '../hooks/useCandlePatternScanner'
import type { CandleSignal, CandleScanTF, CandlePattern, TrendBias } from '../hooks/useCandlePatternScanner'
import ScannerMarketFilter, { DEFAULT_SCANNER_MARKET } from './ScannerMarketFilter'
import type { ScannerMarket } from '../services/exchangeTypes'

// ── Cores por padrão / direção ────────────────────────────────────────────────

// Bias MTF: cores e labels
const BIAS_COLOR: Record<TrendBias, string> = { BULL: '#089981', BEAR: '#F23645', NEUTRAL: 'var(--text-dim)' }
const BIAS_LABEL: Record<TrendBias, string> = { BULL: '↑ ALTA', BEAR: '↓ BAIXA', NEUTRAL: '◈ LATERAL' }

// Range position → label para o usuário
function rangePosLabel(pct: number | undefined, dir: string): { label: string; color: string } | null {
    if (pct === undefined) return null
    if (dir === 'BUY') {
        if (pct < 25) return { label: `FUNDO REAL (${pct}%)`, color: '#089981' }
        if (pct < 45) return { label: `FUNDO (${pct}%)`, color: '#4CAF50' }
        if (pct < 65) return { label: `MEIO DO RANGE (${pct}%)`, color: '#FF9800' }
        return { label: `ALTO NO RANGE (${pct}%) — CUIDADO`, color: '#F23645' }
    }
    if (dir === 'SELL') {
        if (pct > 75) return { label: `TOPO REAL (${pct}%)`, color: '#F23645' }
        if (pct > 55) return { label: `TOPO (${pct}%)`, color: '#FF5722' }
        if (pct > 35) return { label: `MEIO DO RANGE (${pct}%)`, color: '#FF9800' }
        return { label: `BAIXO NO RANGE (${pct}%) — CUIDADO`, color: '#089981' }
    }
    return null
}

// Range trading: BUY = FUNDO no suporte, SELL = TOPO na resistência
const DIR_COLOR = { BUY: '#089981', SELL: '#F23645', WATCH: '#FF9800' } as const
const DIR_BG    = {
    BUY:   'rgba(8,153,129,0.12)',   // verde suporte
    SELL:  'rgba(242,54,69,0.12)',   // vermelho resistência
    WATCH: 'rgba(255,152,0,0.10)',
} as const

// Label de range: mostra intenção real (fundo/topo) em vez de compra/venda genérico
const DIR_RANGE_LABEL = {
    BUY:   '↑ FUNDO',
    SELL:  '↓ TOPO',
    WATCH: '◈ OBS',
} as const

function scoreColor(score: number): string {
    if (score >= 80) return '#C6FF00'
    if (score >= 65) return '#FF9800'
    return 'var(--text-muted)'
}

// ── Filtros ───────────────────────────────────────────────────────────────────

type DirFilter = 'ALL' | 'BUY' | 'SELL' | 'WATCH'

// ── Descrições dos padrões ────────────────────────────────────────────────────
const PATTERN_DESC: Record<CandlePattern, string> = {
    ENGULFING_BULL: 'Vela verde engole completamente o corpo da vermelha anterior → compradores tomaram o controle. Mais forte quando em suporte ou com volume elevado.',
    ENGULFING_BEAR: 'Vela vermelha engole completamente o corpo da verde anterior → vendedores assumiram. Mais forte quando em resistência ou com volume elevado.',
    HAMMER:         'Pavio inferior longo (≥2× o corpo) com fechamento no topo do range → rejeição de venda agressiva. Setup de compra clássico em fundos.',
    SHOOTING_STAR:  'Pavio superior longo (≥2× o corpo) com fechamento na base do range → rejeição de compra agressiva. Setup de venda clássico em topos.',
    MORNING_STAR:   'Padrão de 3 candles: queda forte → doji/indecisão → alta forte. Reversão de fundo com alta probabilidade quando em suporte relevante.',
    EVENING_STAR:   'Padrão de 3 candles: alta forte → doji/indecisão → queda forte. Reversão de topo com alta probabilidade quando em resistência relevante.',
    INSIDE_BAR:     'Vela completamente dentro do range da anterior = compressão de volatilidade. Breakout da inside bar define a direção — aguardar rompimento.',
    DOJI_SQUEEZE:   'Doji (corpo mínimo) + Bollinger Bands estreitas = mercado em equilíbrio e coil. Explosão de volatilidade iminente — posicionar após o breakout.',
}

// ── Row da tabela ─────────────────────────────────────────────────────────────

interface SignalRowProps {
    sig: CandleSignal
    onOpenChart?: (symbol: string, tf: string) => void
    onAddTrade?:  (symbol: string, direction: 'BUY' | 'SELL', price: number, tf: string, score: number) => void
}

const RSIBar = ({ rsi }: { rsi: number }) => {
    const color = rsi < 30 ? '#C6FF00' : rsi > 70 ? '#F23645' : rsi > 55 ? '#FF9800' : '#787b86'
    const label = rsi < 30 ? 'Oversold' : rsi > 70 ? 'Overbought' : rsi > 55 ? 'Alto' : 'Neutro'
    return (
        <div className="flex flex-col gap-0.5">
            <div className="flex items-center justify-between mb-0.5">
                <span className="text-[9px] uppercase text-text-dim font-black tracking-wider">IFR (RSI)</span>
                <span className="text-[9px] font-black" style={{ color }}>{label}</span>
            </div>
            <div className="relative h-1.5 rounded-full bg-bg-active w-full">
                <div className="absolute inset-y-0 left-0 rounded-full transition-all" style={{ width: `${rsi}%`, background: color }} />
                <div className="absolute inset-y-0 w-px bg-text-dim opacity-50" style={{ left: '30%' }} />
                <div className="absolute inset-y-0 w-px bg-text-dim opacity-50" style={{ left: '70%' }} />
            </div>
            <span className="text-[10px] font-black font-mono" style={{ color }}>{rsi.toFixed(1)}</span>
        </div>
    )
}

const SignalRow: React.FC<SignalRowProps> = ({ sig, onOpenChart, onAddTrade }) => {
    const [open, setOpen] = useState(false)
    const dc = DIR_COLOR[sig.direction]
    const db = DIR_BG[sig.direction]

    const handleRowClick = () => {
        // Abre a moeda imediatamente + expande os detalhes
        if (onOpenChart) onOpenChart(sig.symbol, sig.tf)
        setOpen(v => !v)
    }

    const rsiZone = sig.rsi < 30 ? 'FUNDO' : sig.rsi > 70 ? 'TOPO' : null
    const volLabel = sig.rvol >= 3 ? 'EXPLOSIVO' : sig.rvol >= 2 ? 'MUITO ALTO' : sig.rvol >= 1.5 ? 'ALTO' : sig.rvol >= 1 ? 'NORMAL' : 'BAIXO'
    const volColor = sig.rvol >= 2 ? '#F23645' : sig.rvol >= 1.5 ? '#FF9800' : 'var(--text-dim)'

    return (
        <>
            {/* ── Linha principal — click abre a moeda ── */}
            <div
                className="grid items-center px-3 py-2 border-b border-border cursor-pointer hover:bg-bg-active transition-colors"
                style={{
                    gridTemplateColumns: '1fr 3rem 6rem 3.5rem 3rem 3rem 2rem',
                    background: open ? 'rgba(255,255,255,0.04)' : undefined,
                }}
                onClick={handleRowClick}
            >
                {/* Símbolo + preço */}
                <div className="flex flex-col min-w-0">
                    <div className="flex items-center gap-1">
                        <span className="text-[11px] font-black text-text-bright truncate">
                            {sig.symbol.replace('USDT', '')}
                        </span>
                        <span className="text-text-dim font-normal text-[9px]">/USDT</span>
                        {sig.nearLevel && (
                            <span className="text-[8px] font-black px-1 rounded ml-0.5"
                                style={{
                                    background: sig.nearLevelType === 'BOTTOM' ? 'rgba(198,255,0,0.15)' : 'rgba(242,54,69,0.15)',
                                    color: sig.nearLevelType === 'BOTTOM' ? '#C6FF00' : '#F23645',
                                }}>
                                {sig.nearLevelType === 'BOTTOM' ? 'S' : 'R'}
                            </span>
                        )}
                    </div>
                    <span className="text-[9px] text-text-dim font-mono">
                        {sig.price > 1 ? sig.price.toFixed(2) : sig.price.toPrecision(4)}
                    </span>
                </div>

                {/* TF + HTF bias */}
                <div className="flex flex-col items-center gap-0.5">
                    <span className="text-[10px] font-black uppercase text-text-muted">{sig.tf}</span>
                    {sig.htfBias && sig.htfBias !== 'NEUTRAL' && (
                        <span className="text-[7px] font-black px-0.5 rounded leading-tight"
                            style={{ color: BIAS_COLOR[sig.htfBias], background: `${BIAS_COLOR[sig.htfBias]}18` }}>
                            {BIAS_LABEL[sig.htfBias]}
                        </span>
                    )}
                </div>

                {/* Range position + padrão */}
                <div className="flex flex-col items-center gap-0.5">
                    <span
                        className="text-[8px] font-black uppercase px-1 py-0 rounded leading-tight"
                        style={{ background: db, color: dc }}
                    >
                        {DIR_RANGE_LABEL[sig.direction]}
                    </span>
                    <span className="text-[8px] text-text-dim truncate max-w-[5rem] text-center">
                        {PATTERN_LABELS[sig.pattern]}
                    </span>
                </div>

                {/* Score */}
                <span className="text-[11px] font-black text-right" style={{ color: scoreColor(sig.score) }}>
                    {sig.score}
                </span>

                {/* RVOL */}
                <span className="text-[10px] font-mono text-right" style={{ color: sig.rvol >= 1.5 ? '#FF9800' : 'var(--text-dim)' }}>
                    {sig.rvol.toFixed(1)}×
                </span>

                {/* Largura do range */}
                <span className="text-[9px] font-mono text-right"
                    style={{ color: sig.rangeWidthPct !== undefined
                        ? sig.rangeWidthPct >= 15 ? '#C6FF00' : sig.rangeWidthPct >= 8 ? '#FF9800' : 'var(--text-dim)'
                        : 'transparent' }}>
                    {sig.rangeWidthPct !== undefined ? `${sig.rangeWidthPct}%` : '—'}
                </span>

                {/* Seta expand */}
                <span className="text-[10px] text-text-dim text-right">{open ? '▲' : '▼'}</span>
            </div>

            {/* ── Painel expandido — informações completas ── */}
            {open && (
                <div
                    className="border-b border-border-strong flex flex-col gap-3 p-3"
                    style={{ background: 'rgba(255,255,255,0.02)' }}
                    onClick={e => e.stopPropagation()}
                >
                    {/* Cabeçalho: direção + badges de confluência */}
                    <div className="flex items-center justify-between flex-wrap gap-1.5">
                        <span
                            className="text-[12px] font-black px-3 py-1 rounded-md"
                            style={{ background: db, color: dc, border: `1px solid ${dc}40` }}
                        >
                            {sig.direction === 'BUY'
                                ? '↑ FUNDO NO SUPORTE'
                                : sig.direction === 'SELL'
                                ? '↓ TOPO NA RESISTÊNCIA'
                                : '◈ OBSERVAR'}
                        </span>
                        <div className="flex items-center gap-1.5 flex-wrap">
                            {/* Badge BOUNCE — o mais importante */}
                            {sig.nearLevel && (
                                <span className="text-[9px] font-black px-1.5 py-0.5 rounded"
                                    style={{ background: 'rgba(147,51,234,0.20)', color: '#c084fc', border: '1px solid rgba(147,51,234,0.45)' }}>
                                    ◈ BOUNCE {sig.nearLevelType === 'BOTTOM' ? 'SUPORTE' : 'RESIST.'}
                                </span>
                            )}
                            {rsiZone && (
                                <span className="text-[9px] font-black px-1.5 py-0.5 rounded"
                                    style={{
                                        background: sig.rsi < 30 ? 'rgba(198,255,0,0.15)' : 'rgba(242,54,69,0.15)',
                                        color: sig.rsi < 30 ? '#C6FF00' : '#F23645',
                                        border: `1px solid ${sig.rsi < 30 ? 'rgba(198,255,0,0.4)' : 'rgba(242,54,69,0.4)'}`,
                                    }}>
                                    RSI {rsiZone}
                                </span>
                            )}
                            {sig.rvol >= 1.5 && (
                                <span className="text-[9px] font-black px-1.5 py-0.5 rounded"
                                    style={{ background: 'rgba(255,152,0,0.15)', color: '#FF9800', border: '1px solid rgba(255,152,0,0.4)' }}>
                                    VOL {volLabel}
                                </span>
                            )}
                        </div>
                    </div>

                    {/* Descrição do padrão */}
                    <div className="rounded-lg p-2.5" style={{ background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.08)' }}>
                        <span className="text-[9px] uppercase text-text-dim font-black tracking-wider block mb-1">
                            {PATTERN_LABELS[sig.pattern]}
                        </span>
                        <p className="text-[11px] text-text leading-relaxed">{PATTERN_DESC[sig.pattern]}</p>
                    </div>

                    {/* Métricas: RSI + Volume + Score */}
                    <div className="grid grid-cols-2 gap-2.5">
                        {/* RSI visual */}
                        <div className="rounded-lg p-2.5" style={{ background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.08)' }}>
                            <RSIBar rsi={sig.rsi} />
                        </div>

                        {/* Volume relativo */}
                        <div className="rounded-lg p-2.5 flex flex-col gap-1" style={{ background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.08)' }}>
                            <span className="text-[9px] uppercase text-text-dim font-black tracking-wider">Volume Rel.</span>
                            <div className="flex items-baseline gap-1">
                                <span className="text-[16px] font-black font-mono leading-none" style={{ color: volColor }}>
                                    {sig.rvol.toFixed(1)}×
                                </span>
                                <span className="text-[9px] font-black" style={{ color: volColor }}>{volLabel}</span>
                            </div>
                            <div className="h-1 rounded-full bg-bg-active w-full">
                                <div className="h-1 rounded-full" style={{
                                    width: `${Math.min(100, sig.rvol / 4 * 100)}%`,
                                    background: volColor,
                                }} />
                            </div>
                        </div>
                    </div>

                    {/* Nível de suporte/resistência próximo */}
                    {sig.nearLevel && sig.nearLevelPrice && (
                        <div className="rounded-lg p-2.5 flex items-center gap-2.5"
                            style={{
                                background: sig.nearLevelType === 'BOTTOM' ? 'rgba(198,255,0,0.07)' : 'rgba(242,54,69,0.07)',
                                border: `1px solid ${sig.nearLevelType === 'BOTTOM' ? 'rgba(198,255,0,0.25)' : 'rgba(242,54,69,0.25)'}`,
                            }}>
                            <div className="w-0.5 self-stretch rounded-full"
                                style={{ background: sig.nearLevelType === 'BOTTOM' ? '#C6FF00' : '#F23645' }} />
                            <div className="flex flex-col gap-0.5">
                                <span className="text-[9px] uppercase font-black tracking-wider"
                                    style={{ color: sig.nearLevelType === 'BOTTOM' ? '#C6FF00' : '#F23645' }}>
                                    {sig.nearLevelType === 'BOTTOM' ? 'SUPORTE PRÓXIMO' : 'RESISTÊNCIA PRÓXIMA'}
                                </span>
                                <span className="text-[12px] font-black font-mono"
                                    style={{ color: sig.nearLevelType === 'BOTTOM' ? '#C6FF00' : '#F23645' }}>
                                    {sig.nearLevelPrice > 1 ? sig.nearLevelPrice.toFixed(4) : sig.nearLevelPrice.toPrecision(5)}
                                </span>
                                <span className="text-[9px] text-text-dim">
                                    Padrão formado <strong>sobre o nível</strong> → confluência técnica aumenta a probabilidade
                                </span>
                            </div>
                        </div>
                    )}

                    {/* Bias MTF — tendência do timeframe superior */}
                    {sig.htfBias && (
                        <div className="rounded-lg p-2.5 flex items-center gap-3"
                            style={{
                                background: sig.htfBias === 'NEUTRAL'
                                    ? 'rgba(255,255,255,0.03)'
                                    : sig.htfBias === 'BULL'
                                    ? 'rgba(8,153,129,0.08)' : 'rgba(242,54,69,0.08)',
                                border: `1px solid ${BIAS_COLOR[sig.htfBias]}30`,
                            }}>
                            <div className="w-0.5 self-stretch rounded-full" style={{ background: BIAS_COLOR[sig.htfBias] }} />
                            <div className="flex flex-col gap-0.5 flex-1">
                                <div className="flex items-center justify-between">
                                    <span className="text-[9px] uppercase font-black tracking-wider"
                                        style={{ color: BIAS_COLOR[sig.htfBias] }}>
                                        TENDÊNCIA {sig.htfTf?.toUpperCase() ?? 'HTF'}
                                    </span>
                                    <span className="text-[12px] font-black" style={{ color: BIAS_COLOR[sig.htfBias] }}>
                                        {BIAS_LABEL[sig.htfBias]}
                                    </span>
                                </div>
                                <p className="text-[9px] text-text-dim leading-snug">
                                    {sig.htfBias === 'NEUTRAL'
                                        ? 'Mercado lateral no HTF — aguardar definição antes de entrar.'
                                        : sig.htfBias === 'BULL' && sig.direction === 'BUY'
                                        ? 'Sinal a favor da tendência do HTF — alta confluência.'
                                        : sig.htfBias === 'BEAR' && sig.direction === 'SELL'
                                        ? 'Sinal a favor da tendência do HTF — alta confluência.'
                                        : 'Sinal contra a tendência HTF — setup de maior risco.'}
                                </p>
                                {sig.rangePct !== undefined && (() => {
                                    const rp = rangePosLabel(sig.rangePct, sig.direction)
                                    return rp ? (
                                        <span className="text-[9px] font-black mt-0.5" style={{ color: rp.color }}>
                                            {rp.label}
                                        </span>
                                    ) : null
                                })()}
                            </div>
                        </div>
                    )}

                    {/* Largura do Range — potencial de movimento */}
                    {sig.rangeWidthPct !== undefined && sig.rangeBottom !== undefined && sig.rangeTop !== undefined && (
                        <div className="rounded-lg p-2.5 flex flex-col gap-1.5"
                            style={{ background: 'rgba(41,98,255,0.07)', border: '1px solid rgba(41,98,255,0.25)' }}>
                            <div className="flex items-center justify-between">
                                <span className="text-[9px] uppercase font-black tracking-wider text-[#2962FF]">LARGURA DO RANGE</span>
                                <span className="text-[13px] font-black font-mono"
                                    style={{ color: sig.rangeWidthPct >= 15 ? '#C6FF00' : sig.rangeWidthPct >= 8 ? '#FF9800' : 'var(--text-muted)' }}>
                                    {sig.rangeWidthPct.toFixed(1)}%
                                </span>
                            </div>
                            <div className="flex items-center gap-2 text-[9px] font-mono">
                                <span style={{ color: '#089981' }}>S {sig.rangeBottom > 1 ? sig.rangeBottom.toFixed(2) : sig.rangeBottom.toPrecision(4)}</span>
                                <div className="flex-1 h-0.5 rounded-full relative" style={{ background: 'rgba(255,255,255,0.08)' }}>
                                    {/* Marca posição atual no range */}
                                    <div className="absolute top-1/2 -translate-y-1/2 w-1.5 h-1.5 rounded-full border-2 border-white"
                                        style={{
                                            left: `${Math.min(95, Math.max(5, (sig.price - sig.rangeBottom) / (sig.rangeTop - sig.rangeBottom) * 100))}%`,
                                            background: sig.direction === 'BUY' ? '#089981' : '#F23645',
                                        }}
                                    />
                                </div>
                                <span style={{ color: '#F23645' }}>R {sig.rangeTop > 1 ? sig.rangeTop.toFixed(2) : sig.rangeTop.toPrecision(4)}</span>
                            </div>
                            <p className="text-[9px] text-text-dim leading-snug">
                                {sig.rangeWidthPct >= 15
                                    ? 'Range amplo — boa relação risco/retorno para operar.'
                                    : sig.rangeWidthPct >= 8
                                    ? 'Range moderado — válido com stop apertado.'
                                    : 'Range estreito — cuidado, pouco espaço para RR favorável.'}
                            </p>
                        </div>
                    )}

                    {/* Score breakdown */}
                    <div className="flex items-center gap-2">
                        <span className="text-[9px] text-text-dim uppercase font-black tracking-wider w-12 shrink-0">Score</span>
                        <div className="flex-1 h-1.5 rounded-full bg-bg-active">
                            <div className="h-1.5 rounded-full transition-all" style={{ width: `${sig.score}%`, background: scoreColor(sig.score) }} />
                        </div>
                        <span className="text-[12px] font-black font-mono w-8 text-right" style={{ color: scoreColor(sig.score) }}>{sig.score}</span>
                    </div>

                    {/* Ações */}
                    <div className="flex items-center gap-2">
                        <button
                            onClick={() => onOpenChart?.(sig.symbol, sig.tf)}
                            className="flex-1 flex items-center justify-center gap-1.5 py-1.5 rounded-lg text-[11px] font-black uppercase transition-all"
                            style={{ background: 'rgba(255,255,255,0.08)', color: 'var(--text-bright)', border: '1px solid rgba(255,255,255,0.15)' }}
                        >
                            Ver Gráfico {sig.tf}
                        </button>
                        {onAddTrade && sig.direction !== 'WATCH' && (
                            <button
                                onClick={() => onAddTrade(sig.symbol, sig.direction as 'BUY' | 'SELL', sig.price, sig.tf, sig.score)}
                                className="flex-1 flex items-center justify-center gap-1.5 py-1.5 rounded-lg text-[11px] font-black uppercase transition-all"
                                style={{
                                    background: sig.direction === 'BUY' ? 'rgba(8,153,129,0.18)' : 'rgba(242,54,69,0.18)',
                                    color: sig.direction === 'BUY' ? '#089981' : '#F23645',
                                    border: `1px solid ${sig.direction === 'BUY' ? 'rgba(8,153,129,0.40)' : 'rgba(242,54,69,0.35)'}`,
                                }}
                            >
                                {sig.direction === 'BUY' ? '↑ Fundo — Entrar Long' : '↓ Topo — Entrar Short'}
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
    const [market,        setMarket]        = useState<ScannerMarket>(DEFAULT_SCANNER_MARKET)
    const [dirFilter,     setDirFilter]     = useState<DirFilter>('ALL')
    const [minScore,      setMinScore]      = useState(68)
    // S/R ONLY: só mostra sinais onde o candle está batendo em nível técnico real
    const [srOnly,        setSrOnly]        = useState(true)
    // TENDÊNCIA: Elder Triple Screen — só sinais a favor da maré HTF
    const [trendOnly,     setTrendOnly]     = useState(false)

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
        if (srOnly && !s.nearLevel) return false
        // TENDÊNCIA: só sinais alinhados com o HTF (elimina sinais contra a maré)
        if (trendOnly && s.htfBias && s.htfBias !== 'NEUTRAL') {
            const aligned = (s.direction === 'BUY' && s.htfBias === 'BULL') ||
                            (s.direction === 'SELL' && s.htfBias === 'BEAR')
            if (!aligned) return false
        }
        return true
    })

    const bounceCount = scanner.signals.filter(s => s.nearLevel).length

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

                {/* Linha 3: filtros direção + S/R ONLY + score mínimo */}
                <div className="flex items-center gap-2 flex-wrap">
                    <div className="flex rounded overflow-hidden border border-border-strong">
                        {([
                            { id: 'ALL',  label: 'TODOS' },
                            { id: 'BUY',  label: '↑ FUNDO' },
                            { id: 'SELL', label: '↓ TOPO' },
                        ] as { id: DirFilter; label: string }[]).map(d => (
                            <button
                                key={d.id}
                                onClick={() => setDirFilter(d.id)}
                                className="px-2 py-0.5 text-[9px] font-black uppercase transition-all"
                                style={{
                                    background: dirFilter === d.id
                                        ? (d.id === 'BUY' ? 'rgba(8,153,129,0.25)' : d.id === 'SELL' ? 'rgba(242,54,69,0.25)' : 'rgba(255,255,255,0.12)')
                                        : 'transparent',
                                    color: dirFilter === d.id
                                        ? (d.id === 'BUY' ? '#089981' : d.id === 'SELL' ? '#F23645' : 'white')
                                        : 'var(--text-dim)',
                                }}
                            >
                                {d.label}
                            </button>
                        ))}
                    </div>

                    {/* S/R BOUNCE toggle — o filtro mais importante */}
                    <button
                        onClick={() => setSrOnly(v => !v)}
                        className="flex items-center gap-1 px-2 py-0.5 rounded text-[9px] font-black uppercase transition-all"
                        style={{
                            background: srOnly ? 'rgba(147,51,234,0.20)' : 'rgba(255,255,255,0.04)',
                            color:      srOnly ? '#c084fc' : 'var(--text-dim)',
                            border:     `1px solid ${srOnly ? 'rgba(147,51,234,0.45)' : 'rgba(255,255,255,0.08)'}`,
                        }}
                        title="Mostra apenas padrões que batem em suporte ou resistência técnica"
                    >
                        ◈ S/R ONLY
                    </button>

                    {/* Toggle TENDÊNCIA — Elder Triple Screen: só a favor da maré HTF */}
                    <button
                        onClick={() => setTrendOnly(v => !v)}
                        className="flex items-center gap-1 px-2 py-0.5 rounded text-[9px] font-black uppercase transition-all"
                        style={{
                            background: trendOnly ? 'rgba(41,98,255,0.22)' : 'rgba(255,255,255,0.04)',
                            color:      trendOnly ? '#2962FF' : 'var(--text-dim)',
                            border:     `1px solid ${trendOnly ? 'rgba(41,98,255,0.50)' : 'rgba(255,255,255,0.08)'}`,
                        }}
                        title="Filtra apenas sinais a favor da tendência do timeframe superior (Elder Triple Screen)"
                    >
                        ⚡ TENDÊNCIA
                    </button>

                    <div className="flex items-center gap-1 ml-auto">
                        <span className="text-[9px] text-text-dim uppercase font-black">Min</span>
                        {[60, 68, 75, 85].map(v => (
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
                    <span className="text-[9px] font-black uppercase text-text-dim text-right">Range</span>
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
                <div className="shrink-0 px-3 py-1.5 border-t border-border flex items-center justify-between gap-2">
                    <span className="text-[9px] text-text-dim font-mono">
                        {filtered.length} mostrado{filtered.length !== 1 ? 's' : ''} / {scanner.signals.length} total
                    </span>
                    <div className="flex items-center gap-1.5">
                        {bounceCount > 0 && (
                            <span className="text-[9px] font-black px-1.5 py-0.5 rounded"
                                style={{ background: 'rgba(147,51,234,0.15)', color: '#c084fc', border: '1px solid rgba(147,51,234,0.35)' }}>
                                ◈ {bounceCount} bounce S/R
                            </span>
                        )}
                        <span className="text-[9px] text-text-dim">score ≥{minScore}</span>
                    </div>
                </div>
            )}
        </div>
    )
}
