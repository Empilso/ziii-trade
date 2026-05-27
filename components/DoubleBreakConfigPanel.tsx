import React, { useState, useRef } from 'react'
import type { DoubleBreakConfig } from '../config/doubleBreakConfig'
import { DEFAULT_DB_SYMBOLS } from '../config/doubleBreakConfig'

// ── Quick symbol sets (local, for convenience buttons) ────────────────────────
const DB_QUICK_SETS: Record<string, string[]> = {
    'Default':  DEFAULT_DB_SYMBOLS,
    'Top 10':   ['ETHUSDT','BNBUSDT','SOLUSDT','XRPUSDT','ADAUSDT','AVAXUSDT','DOTUSDT','LINKUSDT','MATICUSDT','LTCUSDT'],
    'Layer 1':  ['ETHUSDT','SOLUSDT','ADAUSDT','AVAXUSDT','DOTUSDT','NEARUSDT','APTUSDT','SUIUSDT','INJUSDT','SEIUSDT'],
    'DeFi':     ['UNIUSDT','AAVEUSDT','CRVUSDT','MKRUSDT','COMPUSDT','SNXUSDT','SUSHIUSDT'],
    'AI':       ['FETUSDT','AGIXUSDT','NEARUSDT','WLDUSDT','TAOUSDT','RENDERUSDT'],
    'Meme':     ['DOGEUSDT','SHIBUSDT','PEPEUSDT','WIFUSDT','FLOKIUSDT','BONKUSDT'],
}

// ── Primitives ────────────────────────────────────────────────────────────────

function Slider({
    label, value, min, max, step = 1, format, onChange,
}: {
    label: string
    value: number
    min: number
    max: number
    step?: number
    format?: (v: number) => string
    onChange: (v: number) => void
}) {
    return (
        <div>
            <div className="flex items-center justify-between mb-1">
                <span className="text-[12px] text-[#a0a4b0]">{label}</span>
                <span className="text-[12px] font-black text-accent">
                    {format ? format(value) : value}
                </span>
            </div>
            <input
                type="range" min={min} max={max} step={step} value={value}
                onChange={e => onChange(parseFloat(e.target.value))}
                className="w-full accent-[#C6FF00] h-1 cursor-pointer"
            />
        </div>
    )
}

function Toggle({
    value, onChange, label,
}: {
    value: boolean
    onChange: (v: boolean) => void
    label: string
}) {
    return (
        <label className="flex items-center justify-between cursor-pointer select-none">
            <span className="text-[12px] text-[#a0a4b0] font-medium">{label}</span>
            <button
                type="button"
                onClick={() => onChange(!value)}
                className={`relative w-9 h-5 rounded-full transition-all duration-200 ${value ? 'bg-[#C6FF00]' : 'bg-bg-active'}`}
            >
                <span className={`absolute top-0.5 w-4 h-4 rounded-full bg-white shadow transition-all duration-200 ${value ? 'left-4' : 'left-0.5'}`} />
            </button>
        </label>
    )
}

// ── Accordion Section ─────────────────────────────────────────────────────────

function Section({
    title, open, onToggle, children,
}: {
    title: string
    open: boolean
    onToggle: () => void
    children: React.ReactNode
}) {
    return (
        <div className="border border-border-strong rounded-lg overflow-hidden">
            <button
                type="button"
                onClick={onToggle}
                className="w-full flex items-center justify-between px-3 py-2.5 bg-bg-surface hover:bg-[#252932] transition-all"
            >
                <span className="text-[11px] font-black uppercase tracking-widest text-accent">{title}</span>
                <svg
                    width="10" height="10" viewBox="0 0 24 24" fill="none"
                    stroke="#787b86" strokeWidth="2.5"
                    className={`transition-transform duration-200 ${open ? 'rotate-180' : ''}`}
                >
                    <polyline points="6 9 12 15 18 9" />
                </svg>
            </button>
            {open && (
                <div className="px-3 py-3 space-y-3 bg-bg-panel">
                    {children}
                </div>
            )}
        </div>
    )
}

// ── Radio Group ───────────────────────────────────────────────────────────────

function RadioGroup<T extends string>({
    label, value, options, onChange,
}: {
    label: string
    value: T
    options: { value: T; label: string }[]
    onChange: (v: T) => void
}) {
    return (
        <div>
            {label && (
                <div className="text-[11px] font-black uppercase tracking-widest text-text-muted mb-1.5">{label}</div>
            )}
            <div className="flex gap-1">
                {options.map(opt => (
                    <button
                        key={opt.value}
                        type="button"
                        onClick={() => onChange(opt.value)}
                        className={`flex-1 py-1.5 text-[11px] font-black uppercase rounded-lg border transition-all ${
                            value === opt.value
                                ? 'bg-[#C6FF00]/10 border-[#C6FF00]/40 text-accent'
                                : 'border-border-strong text-text-dim hover:text-text-bright'
                        }`}
                    >
                        {opt.label}
                    </button>
                ))}
            </div>
        </div>
    )
}

// ── Color Input ───────────────────────────────────────────────────────────────

function ColorField({
    label, value, onChange,
}: {
    label: string
    value: string
    onChange: (v: string) => void
}) {
    return (
        <div className="flex items-center justify-between gap-2">
            <span className="text-[12px] text-[#a0a4b0] flex-1">{label}</span>
            <div className="flex items-center gap-1.5">
                <div
                    className="w-5 h-5 rounded border border-border-strong cursor-pointer shrink-0"
                    style={{ backgroundColor: value }}
                />
                <input
                    type="text"
                    value={value}
                    maxLength={7}
                    onChange={e => onChange(e.target.value)}
                    className="w-20 bg-bg border border-border-strong rounded px-2 py-0.5 text-[11px] font-black text-text-bright uppercase focus:outline-none focus:border-[#C6FF00]/50"
                />
                <input
                    type="color"
                    value={value}
                    onChange={e => onChange(e.target.value)}
                    className="w-6 h-5 cursor-pointer rounded border-0 bg-transparent"
                    title="Escolher cor"
                />
            </div>
        </div>
    )
}

// ── Props ─────────────────────────────────────────────────────────────────────

interface Props {
    config: DoubleBreakConfig
    onUpdate: (partial: Partial<DoubleBreakConfig>) => void
    onReset: () => void
}

// ── Section IDs ───────────────────────────────────────────────────────────────

type SectionId =
    | 'range'
    | 'direction'
    | 'tops'
    | 'breaks'
    | 'correction'
    | 'volume'
    | 'filters'
    | 'alerts'
    | 'scan'
    | 'colors'

const SECTION_IDS: SectionId[] = [
    'range', 'direction', 'tops', 'breaks', 'correction',
    'volume', 'filters', 'alerts', 'scan', 'colors',
]

// ── Main Component ────────────────────────────────────────────────────────────

export default function DoubleBreakConfigPanel({ config, onUpdate, onReset }: Props) {
    const [openSections, setOpenSections] = useState<Set<SectionId>>(
        new Set(['scan']),
    )
    const [newSymbol, setNewSymbol] = useState('')
    const importRef = useRef<HTMLInputElement>(null)

    const toggle = (id: SectionId) =>
        setOpenSections(prev => {
            const next = new Set(prev)
            next.has(id) ? next.delete(id) : next.add(id)
            return next
        })

    const isOpen = (id: SectionId) => openSections.has(id)

    const addSymbol = () => {
        const s = newSymbol.trim().toUpperCase()
        if (!s) return
        const sym = s.endsWith('USDT') ? s : `${s}USDT`
        if (!config.symbols.includes(sym)) {
            onUpdate({ symbols: [...config.symbols, sym] })
        }
        setNewSymbol('')
    }

    const removeSymbol = (sym: string) =>
        onUpdate({ symbols: config.symbols.filter(x => x !== sym) })

    const handleExportJSON = () => {
        const blob = new Blob([JSON.stringify(config, null, 2)], { type: 'application/json' })
        const url = URL.createObjectURL(blob)
        const a = document.createElement('a')
        a.href = url
        a.download = 'doublebreak_config.json'
        a.click()
        URL.revokeObjectURL(url)
    }

    const handleImportJSON = (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0]
        if (!file) return
        const reader = new FileReader()
        reader.onload = ev => {
            try {
                const parsed = JSON.parse(ev.target?.result as string)
                onUpdate(parsed)
            } catch {
                alert('Arquivo JSON inválido.')
            }
        }
        reader.readAsText(file)
        e.target.value = ''
    }

    return (
        <div className="space-y-2">

            {/* ── 1. DETECÇÃO DO RANGE ── */}
            <Section title="Detecção do Range" open={isOpen('range')} onToggle={() => toggle('range')}>
                <Slider
                    label="Range lookback (candles)"
                    value={config.rangeLookback}
                    min={5} max={100}
                    format={v => `${v}c`}
                    onChange={v => onUpdate({ rangeLookback: v })}
                />
                <Slider
                    label="Range multiplier (ATR)"
                    value={config.rangeMultiplier}
                    min={1.5} max={8.0} step={0.5}
                    format={v => `${v.toFixed(1)}×`}
                    onChange={v => onUpdate({ rangeMultiplier: v })}
                />
                <Slider
                    label="Mín. candles no range"
                    value={config.minRangeCandles}
                    min={3} max={30}
                    format={v => `${v}c`}
                    onChange={v => onUpdate({ minRangeCandles: v })}
                />
            </Section>

            {/* ── 2. DIREÇÃO ── */}
            <Section title="Direção" open={isOpen('direction')} onToggle={() => toggle('direction')}>
                <RadioGroup
                    label=""
                    value={config.direction}
                    options={[
                        { value: 'BULL_TRAP', label: 'Bull Trap' },
                        { value: 'BEAR_TRAP', label: 'Bear Trap' },
                        { value: 'BOTH', label: 'Ambos' },
                    ]}
                    onChange={v => onUpdate({ direction: v as DoubleBreakConfig['direction'] })}
                />
            </Section>

            {/* ── 3. TOPOS/FUNDOS ── */}
            <Section title="Topos / Fundos" open={isOpen('tops')} onToggle={() => toggle('tops')}>
                <Slider
                    label="Mín. higher highs / lower lows"
                    value={config.minHigherHighs}
                    min={2} max={5}
                    onChange={v => onUpdate({ minHigherHighs: v })}
                />
                <div>
                    <div className="flex items-center justify-between mb-1">
                        <span className="text-[12px] text-[#a0a4b0]">Slope mínimo</span>
                        <span className="text-[12px] font-black text-accent">
                            {config.minSlope.toExponential(2)}
                        </span>
                    </div>
                    <input
                        type="number"
                        value={config.minSlope}
                        step={0.0001}
                        min={0}
                        onChange={e => onUpdate({ minSlope: parseFloat(e.target.value) || 0 })}
                        className="w-full bg-bg border border-border-strong rounded-lg px-3 py-1.5 text-xs text-text-bright focus:outline-none focus:border-[#C6FF00]/50"
                    />
                </div>
            </Section>

            {/* ── 4. ROMPIMENTOS ── */}
            <Section title="Rompimentos" open={isOpen('breaks')} onToggle={() => toggle('breaks')}>
                <Slider
                    label="Threshold de rompimento"
                    value={config.breakThreshold}
                    min={0.05} max={2.0} step={0.05}
                    format={v => `${v.toFixed(2)}%`}
                    onChange={v => onUpdate({ breakThreshold: v })}
                />
                <Slider
                    label="Máx. candles entre rompimentos"
                    value={config.maxCandlesBetweenBreaks}
                    min={1} max={20}
                    format={v => `${v}c`}
                    onChange={v => onUpdate({ maxCandlesBetweenBreaks: v })}
                />
                <Toggle
                    label="Break deve fechar acima/abaixo"
                    value={config.breakMustCloseAbove}
                    onChange={v => onUpdate({ breakMustCloseAbove: v })}
                />
            </Section>

            {/* ── 5. CORREÇÃO ── */}
            <Section title="Correção" open={isOpen('correction')} onToggle={() => toggle('correction')}>
                <Slider
                    label="Threshold de correção"
                    value={config.correctionThreshold}
                    min={0.3} max={10.0} step={0.1}
                    format={v => `${v.toFixed(1)}%`}
                    onChange={v => onUpdate({ correctionThreshold: v })}
                />
                <Slider
                    label="Máx. candles para queda"
                    value={config.maxCandlesForDrop}
                    min={1} max={10}
                    format={v => `${v}c`}
                    onChange={v => onUpdate({ maxCandlesForDrop: v })}
                />
                <Toggle
                    label="Correção a partir da máxima"
                    value={config.correctionFromHigh}
                    onChange={v => onUpdate({ correctionFromHigh: v })}
                />
            </Section>

            {/* ── 6. VOLUME ── */}
            <Section title="Volume" open={isOpen('volume')} onToggle={() => toggle('volume')}>
                <Toggle
                    label="Exigir confirmação de volume"
                    value={config.requireVolumeConfirm}
                    onChange={v => onUpdate({ requireVolumeConfirm: v })}
                />
                <Slider
                    label="Multiplicador mínimo de volume"
                    value={config.minVolumeMultiplier}
                    min={1.0} max={5.0} step={0.1}
                    format={v => `${v.toFixed(1)}×`}
                    onChange={v => onUpdate({ minVolumeMultiplier: v })}
                />
                <Slider
                    label="Volume lookback (candles)"
                    value={config.volumeLookback}
                    min={5} max={50}
                    format={v => `${v}c`}
                    onChange={v => onUpdate({ volumeLookback: v })}
                />
            </Section>

            {/* ── 7. FILTROS ── */}
            <Section title="Filtros" open={isOpen('filters')} onToggle={() => toggle('filters')}>
                <Slider
                    label="Tamanho mínimo do corpo"
                    value={config.minBodySize}
                    min={0.01} max={1.0} step={0.01}
                    format={v => `${v.toFixed(2)}%`}
                    onChange={v => onUpdate({ minBodySize: v })}
                />
                <Toggle
                    label="Excluir rompimentos por sombra"
                    value={config.excludeWickBreaks}
                    onChange={v => onUpdate({ excludeWickBreaks: v })}
                />
            </Section>

            {/* ── 8. ALERTAS ── */}
            <Section title="Alertas" open={isOpen('alerts')} onToggle={() => toggle('alerts')}>
                <Toggle
                    label="Alertar ao detectar padrão"
                    value={config.alertOnDetection}
                    onChange={v => onUpdate({ alertOnDetection: v })}
                />
                <Toggle
                    label="Som de alerta"
                    value={config.alertSound}
                    onChange={v => onUpdate({ alertSound: v })}
                />
                <RadioGroup
                    label="Confiança mínima para alerta"
                    value={config.alertMinConfidence}
                    options={[
                        { value: 'HIGH', label: 'Alta' },
                        { value: 'MEDIUM', label: 'Média' },
                        { value: 'LOW', label: 'Baixa' },
                    ]}
                    onChange={v => onUpdate({ alertMinConfidence: v as DoubleBreakConfig['alertMinConfidence'] })}
                />
                <div>
                    <div className="flex items-center justify-between mb-1">
                        <span className="text-[12px] text-[#a0a4b0]">Cooldown (min)</span>
                        <span className="text-[12px] font-black text-accent">{config.cooldownMinutes}min</span>
                    </div>
                    <input
                        type="number"
                        value={config.cooldownMinutes}
                        min={0} max={1440}
                        onChange={e => onUpdate({ cooldownMinutes: parseInt(e.target.value) || 0 })}
                        className="w-full bg-bg border border-border-strong rounded-lg px-3 py-1.5 text-xs text-text-bright focus:outline-none focus:border-[#C6FF00]/50"
                    />
                </div>
            </Section>

            {/* ── 9. SCAN ── */}
            <Section title="Scan" open={isOpen('scan')} onToggle={() => toggle('scan')}>
                {/* Quick sets */}
                <div>
                    <div className="text-[11px] font-black uppercase tracking-widest text-text-muted mb-1.5">Sets rápidos</div>
                    <div className="flex flex-wrap gap-1">
                        {Object.entries(DB_QUICK_SETS).map(([name, syms]) => (
                            <button
                                key={name}
                                type="button"
                                onClick={() => onUpdate({ symbols: syms })}
                                className="px-2.5 py-1 text-[11px] font-black uppercase rounded-lg bg-bg-surface border border-border-strong text-text-muted hover:text-text-bright hover:border-[#C6FF00]/30 transition-all"
                            >
                                {name}
                            </button>
                        ))}
                    </div>
                </div>

                {/* Add symbol */}
                <div>
                    <div className="text-[11px] font-black uppercase tracking-widest text-text-muted mb-1.5">Adicionar símbolo</div>
                    <div className="flex gap-2">
                        <input
                            value={newSymbol}
                            onChange={e => setNewSymbol(e.target.value)}
                            onKeyDown={e => e.key === 'Enter' && addSymbol()}
                            placeholder="SOLUSDT ou SOL"
                            className="flex-1 bg-bg border border-border-strong rounded-lg px-3 py-1.5 text-xs text-text-bright uppercase placeholder:text-text-dim focus:outline-none focus:border-[#C6FF00]/50"
                        />
                        <button
                            type="button"
                            onClick={addSymbol}
                            className="px-3 py-1.5 bg-[#C6FF00] text-black text-[11px] font-black uppercase rounded-lg hover:bg-[#d4ff33] transition-all"
                        >
                            + ADD
                        </button>
                    </div>
                </div>

                {/* Symbol chips */}
                <div>
                    <div className="flex items-center justify-between mb-1.5">
                        <div className="text-[11px] font-black uppercase tracking-widest text-text-muted">
                            Símbolos ({config.symbols.length})
                        </div>
                        <button
                            type="button"
                            onClick={() => onUpdate({ symbols: [] })}
                            className="text-[11px] text-red hover:text-[#FF6B6B]"
                        >
                            Limpar
                        </button>
                    </div>
                    <div className="flex flex-wrap gap-1 max-h-32 overflow-y-auto custom-scrollbar">
                        {config.symbols.map(sym => (
                            <span
                                key={sym}
                                className="flex items-center gap-1 px-2 py-0.5 bg-bg-surface border border-border-strong rounded-full text-[11px] font-bold text-text-bright"
                            >
                                {sym.replace('USDT', '')}
                                <button
                                    type="button"
                                    onClick={() => removeSymbol(sym)}
                                    className="text-text-dim hover:text-red ml-0.5 leading-none"
                                >
                                    ×
                                </button>
                            </span>
                        ))}
                    </div>
                </div>

                {/* Interval */}
                <div>
                    <div className="text-[11px] font-black uppercase tracking-widest text-text-muted mb-1.5">Timeframe</div>
                    <div className="flex gap-1">
                        {(['5m', '15m', '1h', '4h', '1d'] as const).map(iv => (
                            <button
                                key={iv}
                                type="button"
                                onClick={() => onUpdate({ interval: iv })}
                                className={`flex-1 py-1.5 text-[11px] font-black uppercase rounded-lg border transition-all ${
                                    config.interval === iv
                                        ? 'bg-[#C6FF00]/10 border-[#C6FF00]/40 text-accent'
                                        : 'border-border-strong text-text-dim hover:text-text-bright'
                                }`}
                            >
                                {iv}
                            </button>
                        ))}
                    </div>
                </div>

                <Slider
                    label="Candles históricos"
                    value={config.candleLimit}
                    min={50} max={500} step={50}
                    format={v => `${v}c`}
                    onChange={v => onUpdate({ candleLimit: v })}
                />

                <Slider
                    label="Auto-scan intervalo"
                    value={config.autoScanInterval}
                    min={0} max={3600} step={60}
                    format={v => v === 0 ? '0 = desativado' : `${v}s (${Math.round(v / 60)}min)`}
                    onChange={v => onUpdate({ autoScanInterval: v })}
                />
            </Section>

            {/* ── 10. VISUAL COLORS ── */}
            <Section title="Cores visuais" open={isOpen('colors')} onToggle={() => toggle('colors')}>
                <ColorField
                    label="Alta confiança"
                    value={config.colorHigh}
                    onChange={v => onUpdate({ colorHigh: v })}
                />
                <ColorField
                    label="Média confiança"
                    value={config.colorMedium}
                    onChange={v => onUpdate({ colorMedium: v })}
                />
                <ColorField
                    label="Baixa confiança"
                    value={config.colorLow}
                    onChange={v => onUpdate({ colorLow: v })}
                />
                <ColorField
                    label="Range"
                    value={config.colorRange}
                    onChange={v => onUpdate({ colorRange: v })}
                />
                <ColorField
                    label="Linha de tendência"
                    value={config.colorTrendLine}
                    onChange={v => onUpdate({ colorTrendLine: v })}
                />
                <ColorField
                    label="Marcador de break"
                    value={config.colorBreakMarker}
                    onChange={v => onUpdate({ colorBreakMarker: v })}
                />
                <ColorField
                    label="Marcador de correção"
                    value={config.colorCorrectionMarker}
                    onChange={v => onUpdate({ colorCorrectionMarker: v })}
                />
            </Section>

            {/* ── Footer buttons ── */}
            <div className="flex items-center gap-2 pt-1">
                <button
                    type="button"
                    onClick={onReset}
                    className="px-3 py-1.5 text-[11px] font-black uppercase rounded-lg border border-border-strong text-text-muted hover:text-text-bright hover:bg-bg-active transition-all"
                >
                    Resetar
                </button>
                <button
                    type="button"
                    onClick={handleExportJSON}
                    className="px-3 py-1.5 text-[11px] font-black uppercase rounded-lg border border-border-strong text-text-muted hover:text-text-bright hover:bg-bg-active transition-all"
                >
                    Exportar JSON
                </button>
                <button
                    type="button"
                    onClick={() => importRef.current?.click()}
                    className="px-3 py-1.5 text-[11px] font-black uppercase rounded-lg border border-border-strong text-text-muted hover:text-text-bright hover:bg-bg-active transition-all"
                >
                    Importar JSON
                </button>
                <input
                    ref={importRef}
                    type="file"
                    accept=".json"
                    className="hidden"
                    onChange={handleImportJSON}
                />
            </div>
        </div>
    )
}
