// MTFMiniChart — gráfico de candle leve para o layout Multi-Timeframe (3 TFs)
// Mostra candles + EMA21/50 + zonas S/R para um símbolo × TF específico

import { useEffect, useRef, useState, useCallback } from 'react'
import {
    createChart, ColorType, CrosshairMode,
    CandlestickSeries, LineSeries,
    type IChartApi, type ISeriesApi, type UTCTimestamp,
} from 'lightweight-charts'
import { fetchOHLCV } from '../services/binanceOHLCV'
import type { OHLCVPoint } from '../config/leadLagConfig'
import { calculateSRZones, calculateEMA } from '../utils/indicators'
import { SRZonePlugin } from './SRZonePlugin'

const TF_OPTIONS = ['1m', '5m', '15m', '1h', '4h', '1d', '1w'] as const
type TFOpt = typeof TF_OPTIONS[number]

const TF_LIMIT: Record<TFOpt, number> = {
    '1m': 200, '5m': 200, '15m': 150, '1h': 120, '4h': 100, '1d': 80, '1w': 60,
}

const COLORS = {
    BG:      'transparent',
    TEXT:    '#9598A1',
    GRID:    'rgba(255,255,255,0.04)',
    BORDER:  'rgba(255,255,255,0.06)',
    UP:      '#089981',
    DOWN:    '#F23645',
    EMA21:   '#2962FF',
    EMA50:   '#FF9800',
} as const

interface MTFMiniChartProps {
    symbol:      string
    tf:          string
    onChangeTF:  (tf: string) => void
    index:       number   // 0,1,2 — posição no stack
}

export default function MTFMiniChart({ symbol, tf, onChangeTF, index }: MTFMiniChartProps) {
    const containerRef  = useRef<HTMLDivElement>(null)
    const chartRef      = useRef<IChartApi | null>(null)
    const candleRef     = useRef<ISeriesApi<'Candlestick'> | null>(null)
    const ema21Ref      = useRef<ISeriesApi<'Line'> | null>(null)
    const ema50Ref      = useRef<ISeriesApi<'Line'> | null>(null)
    const zonePluginRef = useRef<SRZonePlugin | null>(null)
    const [price, setPrice]     = useState<number | null>(null)
    const [loading, setLoading] = useState(true)
    const [showTFMenu, setShowTFMenu] = useState(false)

    // ── Criação do chart (uma vez) ──────────────────────────────────────────────
    useEffect(() => {
        const el = containerRef.current
        if (!el) return

        const chart = createChart(el, {
            layout: { background: { type: ColorType.Solid, color: 'transparent' }, textColor: COLORS.TEXT, fontFamily: 'Inter' },
            grid:   { vertLines: { color: COLORS.GRID }, horzLines: { color: COLORS.GRID } },
            crosshair: { mode: CrosshairMode.Normal },
            rightPriceScale: { borderColor: COLORS.BORDER, scaleMargins: { top: 0.08, bottom: 0.04 } },
            timeScale: { borderColor: COLORS.BORDER, timeVisible: true, secondsVisible: false },
            handleScroll: true, handleScale: true,
        })
        chartRef.current = chart

        const candle = chart.addSeries(CandlestickSeries, {
            upColor: COLORS.UP, downColor: COLORS.DOWN,
            borderUpColor: COLORS.UP, borderDownColor: COLORS.DOWN,
            wickUpColor: COLORS.UP, wickDownColor: COLORS.DOWN,
        })
        candleRef.current = candle

        const ema21 = chart.addSeries(LineSeries, { color: COLORS.EMA21, lineWidth: 1, priceLineVisible: false, lastValueVisible: false })
        ema21Ref.current = ema21
        const ema50 = chart.addSeries(LineSeries, { color: COLORS.EMA50, lineWidth: 1, priceLineVisible: false, lastValueVisible: false })
        ema50Ref.current = ema50

        const ro = new ResizeObserver(() => {
            if (el && chartRef.current) {
                chartRef.current.resize(el.clientWidth, el.clientHeight)
            }
        })
        ro.observe(el)

        return () => {
            ro.disconnect()
            try { chart.remove() } catch {}
            chartRef.current = null
        }
    }, [])

    // ── Fetch de dados ao mudar símbolo ou TF ──────────────────────────────────
    const loadData = useCallback(async () => {
        if (!candleRef.current || !chartRef.current) return
        setLoading(true)
        try {
            const data = await fetchOHLCV(symbol, tf, TF_LIMIT[tf as TFOpt] ?? 100, true)
            if (!candleRef.current || !chartRef.current) return

            const toTime = (t: number) => t as unknown as UTCTimestamp

            const candleData = data.map(d => ({
                time:  toTime(d.time),
                open:  d.open,
                high:  d.high,
                low:   d.low,
                close: d.close,
            }))
            candleRef.current.setData(candleData)

            // EMA21 e EMA50 como overlays de tendência
            const closes = data.map(d => d.close)
            const e21arr = calculateEMA(closes, 21)
            const e50arr = calculateEMA(closes, 50)
            ema21Ref.current?.setData(data.map((d, i) => ({ time: toTime(d.time), value: e21arr[i] })))
            ema50Ref.current?.setData(data.map((d, i) => ({ time: toTime(d.time), value: e50arr[i] })))

            // S/R zones
            const zones = calculateSRZones(
                data.map(d => ({ time: d.time, open: d.open, high: d.high, low: d.low, close: d.close })) as any,
                5,
            )
            if (!zonePluginRef.current) {
                zonePluginRef.current = new SRZonePlugin(zones)
                try { (candleRef.current as any).attachPrimitive(zonePluginRef.current) } catch {}
            } else {
                zonePluginRef.current.updateZones(zones)
            }

            setPrice(data[data.length - 1]?.close ?? null)
            chartRef.current.timeScale().fitContent()
        } catch {}
        setLoading(false)
    }, [symbol, tf])

    useEffect(() => { loadData() }, [loadData])

    const tfLabel = tf.toUpperCase()
    const borderColor = index === 0 ? 'rgba(41,98,255,0.35)' : index === 1 ? 'rgba(255,152,0,0.35)' : 'rgba(147,51,234,0.35)'
    const accentColor = index === 0 ? '#2962FF' : index === 1 ? '#FF9800' : '#c084fc'

    return (
        <div className="flex flex-col h-full rounded-lg overflow-hidden relative"
            style={{ border: `1px solid ${borderColor}`, background: 'var(--bg-surface)' }}>

            {/* Header */}
            <div className="flex items-center justify-between px-2.5 py-1 shrink-0"
                style={{ borderBottom: `1px solid ${borderColor}`, background: 'rgba(0,0,0,0.15)' }}>
                <div className="flex items-center gap-2">
                    <span className="text-[11px] font-black text-text-bright">{symbol.replace('USDT', '')}</span>
                    <span className="text-[9px] text-text-dim">/USDT</span>
                    {price !== null && (
                        <span className="text-[11px] font-black font-mono" style={{ color: accentColor }}>
                            {price > 100 ? price.toFixed(2) : price > 1 ? price.toFixed(4) : price.toPrecision(5)}
                        </span>
                    )}
                </div>

                {/* TF selector */}
                <div className="relative">
                    <button
                        onClick={() => setShowTFMenu(v => !v)}
                        className="flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-black uppercase transition-all"
                        style={{ background: `${accentColor}20`, color: accentColor, border: `1px solid ${accentColor}50` }}
                    >
                        {tfLabel}
                        <span style={{ fontSize: 7 }}>▼</span>
                    </button>
                    {showTFMenu && (
                        <div className="absolute right-0 top-6 z-50 flex flex-col rounded-lg overflow-hidden shadow-2xl"
                            style={{ background: 'var(--bg-card)', border: '1px solid var(--border-strong)', minWidth: 64 }}>
                            {TF_OPTIONS.map(t => (
                                <button key={t}
                                    onClick={() => { onChangeTF(t); setShowTFMenu(false) }}
                                    className="px-3 py-1.5 text-[10px] font-black uppercase text-left transition-colors hover:bg-bg-active"
                                    style={{ color: t === tf ? accentColor : 'var(--text-muted)' }}>
                                    {t.toUpperCase()}
                                </button>
                            ))}
                        </div>
                    )}
                </div>
            </div>

            {/* Chart canvas */}
            <div ref={containerRef} className="flex-1 min-h-0 w-full" />

            {/* Legenda EMA */}
            <div className="absolute bottom-2 left-2.5 flex items-center gap-3 pointer-events-none">
                <span className="text-[8px] font-bold" style={{ color: COLORS.EMA21 }}>EMA 21</span>
                <span className="text-[8px] font-bold" style={{ color: COLORS.EMA50 }}>EMA 50</span>
            </div>

            {/* Loading overlay */}
            {loading && (
                <div className="absolute inset-0 flex items-center justify-center bg-bg-surface/60 z-10">
                    <div className="w-5 h-5 border-2 border-text-dim border-t-transparent rounded-full animate-spin" />
                </div>
            )}
        </div>
    )
}
