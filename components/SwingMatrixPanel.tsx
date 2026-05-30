import React, { useState, useEffect } from 'react'
import { useSwingScanner, SWING_TFS } from '../hooks/useSwingScanner'
import type { SwingRow, SwingCell, SwingTF } from '../hooks/useSwingScanner'
import ScannerMarketFilter, { DEFAULT_SCANNER_MARKET } from './ScannerMarketFilter'
import type { ScannerMarket } from '../services/exchangeTypes'

// ── Paleta ────────────────────────────────────────────────────────────────────

const GREEN_WEAK   = 'rgba(38,166,154,0.20)'
const GREEN_MED    = 'rgba(38,166,154,0.40)'
const GREEN_STRONG = 'rgba(198,255,0,0.25)'
const RED_WEAK     = 'rgba(242,54,69,0.18)'
const RED_MED      = 'rgba(242,54,69,0.35)'
const RED_STRONG   = 'rgba(242,54,69,0.55)'

const GREEN_TEXT_WEAK   = '#26a69a'
const GREEN_TEXT_STRONG = '#C6FF00'
const RED_TEXT          = '#F23645'
const NEUTRAL_BG        = 'rgba(255,255,255,0.03)'

function cellBg(cell: SwingCell): string {
    if (cell.type === 'NEUTRAL') return NEUTRAL_BG
    if (cell.type === 'BOTTOM') {
        if (cell.score >= 75) return GREEN_STRONG
        if (cell.score >= 55) return GREEN_MED
        return GREEN_WEAK
    }
    if (cell.score >= 75) return RED_STRONG
    if (cell.score >= 55) return RED_MED
    return RED_WEAK
}

function cellText(cell: SwingCell): string {
    if (cell.type === 'NEUTRAL') return 'var(--text-dim)'
    if (cell.type === 'BOTTOM') return cell.score >= 75 ? GREEN_TEXT_STRONG : GREEN_TEXT_WEAK
    return RED_TEXT
}

// ── Touch badge ───────────────────────────────────────────────────────────────

function TouchBadge({ n, score }: { n: number; score: number }) {
    const color = score >= 75 ? '#C6FF00' : score >= 55 ? '#FF9800' : 'var(--text-dim)'
    if (n === 0) return null
    return (
        <span style={{ color, fontSize: 9, fontWeight: 900, lineHeight: 1 }}>
            {n}×
        </span>
    )
}

// ── Célula individual ─────────────────────────────────────────────────────────

interface CellProps {
    cell?: SwingCell
    onClick: () => void
    selected: boolean
}

const MatrixCell: React.FC<CellProps> = ({ cell, onClick, selected }) => {
    if (!cell || cell.type === 'NEUTRAL') {
        return (
            <td
                className="text-center cursor-default select-none"
                style={{ width: 52, minWidth: 52, height: 36 }}
            >
                <span style={{ color: 'var(--text-dim)', fontSize: 11 }}>─</span>
            </td>
        )
    }

    const arrow = cell.type === 'TOP' ? '▲' : '▼'

    return (
        <td
            onClick={onClick}
            className="cursor-pointer select-none transition-all"
            style={{
                width: 52, minWidth: 52, height: 36,
                background: cellBg(cell),
                outline: selected ? '1px solid rgba(255,255,255,0.3)' : undefined,
            }}
        >
            <div className="flex flex-col items-center justify-center gap-0.5 py-1">
                <span style={{ color: cellText(cell), fontSize: 11, fontWeight: 900, lineHeight: 1 }}>
                    {arrow} <TouchBadge n={cell.touches} score={cell.score} />
                </span>
                <div
                    className="rounded-full"
                    style={{
                        width: 28, height: 3,
                        background: `linear-gradient(90deg, transparent, ${cellText(cell)}${Math.round(cell.score / 100 * 255).toString(16).padStart(2, '0')}, transparent)`,
                    }}
                />
            </div>
        </td>
    )
}

// ── Painel de detalhe ─────────────────────────────────────────────────────────

interface DetailProps {
    symbol: string
    tf: SwingTF
    cell: SwingCell
    onClose: () => void
    onSelectSymbol?: (symbol: string, tf: string) => void
    onAddTrade?: (symbol: string, direction: 'BUY' | 'SELL', price: number, tf: string, score: number) => void
}

function DetailCard({ symbol, tf, cell, onClose, onSelectSymbol, onAddTrade }: DetailProps) {
    const isBottom = cell.type === 'BOTTOM'
    const accentColor = isBottom ? (cell.score >= 75 ? '#C6FF00' : '#26a69a') : '#F23645'
    const typeLabel = isBottom ? 'FUNDO' : 'TOPO'
    const direction: 'BUY' | 'SELL' = isBottom ? 'BUY' : 'SELL'

    return (
        <div
            className="shrink-0 border-t border-border-strong p-3 flex flex-col gap-2"
            style={{ background: 'var(--bg-panel)' }}
        >
            <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                    <span className="font-black text-[13px]" style={{ color: accentColor }}>
                        {symbol.replace('USDT', '')}
                    </span>
                    <span
                        className="text-[10px] font-black uppercase px-1.5 py-0.5 rounded"
                        style={{ background: `${accentColor}20`, color: accentColor }}
                    >
                        {typeLabel} • {tf}
                    </span>
                    {cell.rsiDiv && (
                        <span className="text-[10px] font-black uppercase px-1.5 py-0.5 rounded bg-[#FF9800]/15 text-[#FF9800]">
                            RSI DIV
                        </span>
                    )}
                </div>
                <button
                    onClick={onClose}
                    className="text-text-dim hover:text-text-bright text-[16px] leading-none px-1"
                >
                    ×
                </button>
            </div>

            <div className="grid grid-cols-4 gap-2">
                <Stat label="Score" value={`${cell.score}/100`} color={accentColor} />
                <Stat label="Toques" value={`${cell.touches}×`} color={accentColor} />
                <Stat label="Nível" value={cell.pivotPrice.toFixed(cell.pivotPrice > 100 ? 2 : 4)} />
                <Stat label="Dist." value={`${cell.proximity.toFixed(2)}%`} />
            </div>

            <div className="w-full rounded-full overflow-hidden" style={{ height: 4, background: 'rgba(255,255,255,0.06)' }}>
                <div
                    className="h-full rounded-full transition-all"
                    style={{ width: `${cell.score}%`, background: accentColor }}
                />
            </div>

            {/* Ações */}
            <div className="flex items-center gap-2 pt-1">
                {onSelectSymbol && (
                    <button
                        onClick={() => onSelectSymbol(symbol, tf)}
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
                {onAddTrade && (
                    <button
                        onClick={() => onAddTrade(symbol, direction, cell.pivotPrice, tf, cell.score)}
                        className="flex items-center gap-1 px-2.5 py-1 rounded text-[10px] font-black uppercase transition-all ml-auto"
                        style={{
                            background: isBottom ? 'rgba(198,255,0,0.12)' : 'rgba(242,54,69,0.15)',
                            color: isBottom ? '#C6FF00' : '#F23645',
                            border: `1px solid ${isBottom ? 'rgba(198,255,0,0.3)' : 'rgba(242,54,69,0.3)'}`,
                        }}
                    >
                        + Acompanhar
                    </button>
                )}
            </div>
        </div>
    )
}

function Stat({ label, value, color }: { label: string; value: string; color?: string }) {
    return (
        <div className="flex flex-col gap-0.5">
            <span className="text-[9px] font-bold uppercase tracking-wide text-text-dim">{label}</span>
            <span className="text-[12px] font-black" style={{ color: color ?? 'var(--text-bright)' }}>
                {value}
            </span>
        </div>
    )
}

// ── Linha de símbolo ──────────────────────────────────────────────────────────

function confluenceBadge(row: SwingRow) {
    const { topCount, bottomCount } = row
    if (topCount === 0 && bottomCount === 0) return null
    const dominates = bottomCount >= topCount ? 'FUNDO' : 'TOPO'
    const count = Math.max(topCount, bottomCount)
    const color = dominates === 'FUNDO'
        ? (count >= 3 ? '#C6FF00' : '#26a69a')
        : '#F23645'
    return (
        <span
            className="text-[9px] font-black uppercase px-1 py-0.5 rounded"
            style={{ background: `${color}15`, color }}
        >
            {dominates} {count}TF
        </span>
    )
}

// ── Painel principal ──────────────────────────────────────────────────────────

type TypeFilter = 'ALL' | 'TOP' | 'BOTTOM'
type TouchFilter = 0 | 2 | 3 | 5

interface SwingMatrixPanelProps {
    onlySymbols?: string[]
    onSelectSymbol?: (symbol: string, tf: string) => void
    onAddTrade?: (symbol: string, direction: 'BUY' | 'SELL', price: number, tf: string, score: number) => void
    onRowsChange?: (rows: SwingRow[]) => void
}

export default function SwingMatrixPanel({ onlySymbols, onSelectSymbol, onAddTrade, onRowsChange }: SwingMatrixPanelProps = {}) {
    const scanner = useSwingScanner()

    useEffect(() => {
        if (scanner.phase === 'DONE' && onRowsChange) onRowsChange(scanner.rows)
    }, [scanner.phase, scanner.rows, onRowsChange])
    const [market, setMarket] = useState<ScannerMarket>(DEFAULT_SCANNER_MARKET)
    const [typeFilter, setTypeFilter] = useState<TypeFilter>('ALL')
    const [minTouches, setMinTouches] = useState<TouchFilter>(0)
    const [selected, setSelected] = useState<{ symbol: string; tf: SwingTF } | null>(null)

    const isRunning = scanner.phase === 'FETCHING' || scanner.phase === 'ANALYZING'

    // ── TF toggles ────────────────────────────────────────────────────────────
    const toggleTF = (tf: SwingTF) => {
        const next = scanner.activeTFs.includes(tf)
            ? scanner.activeTFs.filter(t => t !== tf)
            : [...scanner.activeTFs, tf].sort((a, b) => SWING_TFS.indexOf(a) - SWING_TFS.indexOf(b))
        if (next.length > 0) scanner.updateActiveTFs(next)
    }

    // ── Filtro de linhas ──────────────────────────────────────────────────────
    const symbolSet = onlySymbols ? new Set(onlySymbols) : null
    const filteredRows = scanner.rows.filter(row => {
        if (symbolSet && !symbolSet.has(row.symbol)) return false
        const cells = Object.values(row.cells) as (SwingCell | undefined)[]
        const hasType = typeFilter === 'ALL'
            ? cells.some(c => c?.type !== 'NEUTRAL')
            : typeFilter === 'TOP'
                ? row.topCount > 0
                : row.bottomCount > 0
        const hasTouches = minTouches === 0
            ? true
            : cells.some(c => c && c.type !== 'NEUTRAL' && c.touches >= minTouches)
        return hasType && hasTouches
    })

    // ── Seleção ───────────────────────────────────────────────────────────────
    const selectedCell = selected
        ? scanner.rows.find(r => r.symbol === selected.symbol)?.cells[selected.tf]
        : null

    const handleCellClick = (symbol: string, tf: SwingTF, cell: SwingCell) => {
        if (cell.type === 'NEUTRAL') return
        setSelected(prev =>
            prev?.symbol === symbol && prev?.tf === tf ? null : { symbol, tf }
        )
    }

    // ── TFs ativos na coluna (apenas os que o usuário selecionou) ─────────────
    const visibleTFs: SwingTF[] = SWING_TFS.filter(tf => scanner.activeTFs.includes(tf))

    return (
        <div className="flex flex-col h-full min-h-0">

            {/* ── Header ── */}
            <div className="shrink-0 border-b border-border-strong px-3 py-2 flex flex-col gap-2">

                {/* Linha 1: título + mercado + botão */}
                <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                        <span className="text-[11px] font-black uppercase tracking-wide text-text-bright">
                            Swing Matrix
                        </span>
                        {scanner.lastScan && (
                            <span className="text-[9px] text-text-dim">
                                {scanner.lastScan.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
                            </span>
                        )}
                    </div>
                    <div className="flex items-center gap-2">
                        <ScannerMarketFilter
                            value={market}
                            onChange={setMarket}
                            disabled={isRunning}
                        />
                        <button
                            onClick={() => isRunning ? scanner.stop() : scanner.scan(market)}
                            className="flex items-center gap-1 px-2.5 py-1 rounded text-[10px] font-black uppercase transition-all"
                            style={{
                                background: isRunning ? 'rgba(242,54,69,0.15)' : 'rgba(198,255,0,0.12)',
                                color: isRunning ? '#F23645' : '#C6FF00',
                                border: `1px solid ${isRunning ? 'rgba(242,54,69,0.3)' : 'rgba(198,255,0,0.3)'}`,
                            }}
                        >
                            {isRunning ? '■ Stop' : '▶ Scan'}
                        </button>
                    </div>
                </div>

                {/* Linha 2: TF toggles + filtros */}
                <div className="flex items-center justify-between gap-2 flex-wrap">
                    {/* TF toggles */}
                    <div className="flex items-center gap-1">
                        {SWING_TFS.map(tf => {
                            const active = scanner.activeTFs.includes(tf)
                            return (
                                <button
                                    key={tf}
                                    onClick={() => toggleTF(tf)}
                                    disabled={isRunning}
                                    className="px-1.5 py-0.5 rounded text-[10px] font-black uppercase transition-all disabled:opacity-40"
                                    style={{
                                        background: active ? 'rgba(198,255,0,0.12)' : 'rgba(255,255,255,0.04)',
                                        color: active ? '#C6FF00' : 'var(--text-dim)',
                                        border: `1px solid ${active ? 'rgba(198,255,0,0.3)' : 'var(--border)'}`,
                                    }}
                                >
                                    {tf}
                                </button>
                            )
                        })}
                    </div>

                    {/* Filtro de tipo */}
                    <div className="flex items-center gap-1">
                        {(['ALL', 'BOTTOM', 'TOP'] as TypeFilter[]).map(t => (
                            <button
                                key={t}
                                onClick={() => setTypeFilter(t)}
                                className="px-1.5 py-0.5 rounded text-[10px] font-black uppercase transition-all"
                                style={{
                                    background: typeFilter === t
                                        ? t === 'BOTTOM' ? 'rgba(38,166,154,0.2)' : t === 'TOP' ? 'rgba(242,54,69,0.2)' : 'rgba(255,255,255,0.1)'
                                        : 'rgba(255,255,255,0.04)',
                                    color: typeFilter === t
                                        ? t === 'BOTTOM' ? '#26a69a' : t === 'TOP' ? '#F23645' : 'var(--text-bright)'
                                        : 'var(--text-dim)',
                                    border: '1px solid transparent',
                                }}
                            >
                                {t === 'ALL' ? 'Todos' : t === 'BOTTOM' ? 'Fundos' : 'Topos'}
                            </button>
                        ))}
                        <span className="text-text-dim text-[9px] mx-1">|</span>
                        {([0, 2, 3, 5] as TouchFilter[]).map(n => (
                            <button
                                key={n}
                                onClick={() => setMinTouches(n)}
                                className="px-1.5 py-0.5 rounded text-[10px] font-black uppercase transition-all"
                                style={{
                                    background: minTouches === n ? 'rgba(255,152,0,0.2)' : 'rgba(255,255,255,0.04)',
                                    color: minTouches === n ? '#FF9800' : 'var(--text-dim)',
                                    border: '1px solid transparent',
                                }}
                            >
                                {n === 0 ? '≥1×' : `≥${n}×`}
                            </button>
                        ))}
                    </div>
                </div>

                {/* Progresso */}
                {isRunning && (
                    <div className="flex flex-col gap-1">
                        <div className="flex justify-between text-[9px] text-text-dim">
                            <span>{scanner.progressLabel}</span>
                            <span>{scanner.progress}%</span>
                        </div>
                        <div className="w-full h-1 rounded-full bg-white/5 overflow-hidden">
                            <div
                                className="h-full rounded-full transition-all duration-300"
                                style={{ width: `${scanner.progress}%`, background: '#C6FF00' }}
                            />
                        </div>
                    </div>
                )}

                {scanner.error && (
                    <div className="text-[10px] text-[#F23645] font-bold">{scanner.error}</div>
                )}
            </div>

            {/* ── Matriz ── */}
            <div className="flex-1 min-h-0 overflow-auto">
                {filteredRows.length === 0 && !isRunning ? (
                    <div className="flex flex-col items-center justify-center h-full gap-2 text-center px-6">
                        <div className="text-[28px] opacity-20">⊞</div>
                        <p className="text-[11px] text-text-dim font-bold uppercase">
                            {scanner.phase === 'IDLE'
                                ? 'Pressione Scan para detectar topos & fundos'
                                : 'Nenhum sinal encontrado com os filtros atuais'}
                        </p>
                    </div>
                ) : (
                    <table className="w-full border-collapse" style={{ tableLayout: 'fixed' }}>
                        {/* Cabeçalho dos TFs */}
                        <thead>
                            <tr className="border-b border-border-strong" style={{ background: 'var(--bg)' }}>
                                <th
                                    className="text-left pl-3 text-[10px] font-black uppercase text-text-dim"
                                    style={{ width: 80, minWidth: 80, height: 28 }}
                                >
                                    Ativo
                                </th>
                                {visibleTFs.map(tf => (
                                    <th
                                        key={tf}
                                        className="text-center text-[10px] font-black uppercase text-text-dim"
                                        style={{ width: 52, minWidth: 52 }}
                                    >
                                        {tf}
                                    </th>
                                ))}
                                <th
                                    className="text-right pr-3 text-[10px] font-black uppercase text-text-dim"
                                    style={{ width: 52, minWidth: 52 }}
                                >
                                    Score
                                </th>
                            </tr>
                        </thead>

                        <tbody>
                            {filteredRows.map((row, ri) => (
                                <tr
                                    key={row.symbol}
                                    className="border-b transition-colors"
                                    style={{
                                        borderColor: 'rgba(255,255,255,0.04)',
                                        background: ri % 2 === 0 ? 'transparent' : 'rgba(255,255,255,0.015)',
                                    }}
                                >
                                    {/* Símbolo */}
                                    <td className="pl-3" style={{ width: 80, minWidth: 80, height: 36 }}>
                                        <div className="flex flex-col gap-0.5">
                                            <span className="text-[11px] font-black text-text-bright leading-none">
                                                {row.symbol.replace('USDT', '')}
                                            </span>
                                            {confluenceBadge(row)}
                                        </div>
                                    </td>

                                    {/* Células por TF */}
                                    {visibleTFs.map(tf => {
                                        // eslint-disable-next-line @typescript-eslint/no-explicit-any
                                        const cell = (row.cells as any)[tf] as SwingCell | undefined
                                        const isSelected = selected?.symbol === row.symbol && selected?.tf === tf
                                        return (
                                            <MatrixCell
                                                key={tf}
                                                cell={cell}
                                                selected={isSelected}
                                                onClick={() => cell && handleCellClick(row.symbol, tf, cell)}
                                            />
                                        )
                                    })}

                                    {/* Score total */}
                                    <td className="text-right pr-3" style={{ width: 52, minWidth: 52 }}>
                                        <span
                                            className="text-[11px] font-black"
                                            style={{
                                                color: row.confluenceScore >= 200
                                                    ? '#C6FF00'
                                                    : row.confluenceScore >= 100
                                                        ? '#FF9800'
                                                        : 'var(--text-dim)',
                                            }}
                                        >
                                            {row.confluenceScore}
                                        </span>
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                )}
            </div>

            {/* ── Detalhe da célula selecionada ── */}
            {selected && selectedCell && selectedCell.type !== 'NEUTRAL' && (
                <DetailCard
                    symbol={selected.symbol}
                    tf={selected.tf}
                    cell={selectedCell}
                    onClose={() => setSelected(null)}
                    onSelectSymbol={onSelectSymbol}
                    onAddTrade={onAddTrade}
                />
            )}

            {/* ── Rodapé com legenda ── */}
            <div className="shrink-0 border-t border-border-strong px-3 py-1.5 flex items-center gap-3">
                <span className="text-[9px] font-bold uppercase text-text-dim">Legenda:</span>
                <div className="flex items-center gap-1">
                    <span style={{ color: '#C6FF00', fontSize: 10 }}>▼ 5×</span>
                    <span className="text-[9px] text-text-dim">= fundo, 5 toques, score alto</span>
                </div>
                <div className="flex items-center gap-1">
                    <span style={{ color: '#F23645', fontSize: 10 }}>▲ 3×</span>
                    <span className="text-[9px] text-text-dim">= topo, 3 toques</span>
                </div>
                <span className="text-[9px] text-text-dim ml-auto">
                    {filteredRows.length} ativos
                </span>
            </div>
        </div>
    )
}
