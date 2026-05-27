import React, { useEffect, useRef, useState } from 'react';
import {
    createChart, CandlestickSeries, LineSeries, HistogramSeries,
    createSeriesMarkers, LineStyle,
    type IChartApi, type UTCTimestamp, type SeriesMarker, type Time,
} from 'lightweight-charts';
import type { DoubleBreakPattern, DoubleBreakConfig } from '../config/doubleBreakConfig';
import { DB_CONFIDENCE_COLOR, DB_PATTERN_LABEL } from '../config/doubleBreakConfig';
import { fetchOHLCV } from '../services/binanceOHLCV';

interface Props {
    pattern: DoubleBreakPattern;
    config: DoubleBreakConfig;
    onClose: () => void;
    onOpenInChart?: (symbol: string, interval: string) => void;
}

const CHART_BG  = '#131722';
const CHART_FG  = '#1e222d';
const BORDER    = '#2a2e39';

export default function DoubleBreakChart({ pattern, config, onClose, onOpenInChart }: Props) {
    const containerRef = useRef<HTMLDivElement>(null);
    const chartRef     = useRef<IChartApi | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError]     = useState<string | null>(null);

    const symA = pattern.symbol.replace('USDT', '');
    const isBull = pattern.patternType === 'BULL_TRAP';

    useEffect(() => {
        if (!containerRef.current) return;
        let cancelled = false;

        setLoading(true);
        setError(null);

        fetchOHLCV(pattern.symbol, pattern.interval, config.candleLimit, true)
            .then(ohlcv => {
                if (cancelled || !containerRef.current) return;

                // ── Create chart ──────────────────────────────────────────────
                const w = containerRef.current.clientWidth || 600;
                const chart = createChart(containerRef.current, {
                    width: w,
                    height: 340,
                    layout: { background: { color: CHART_BG }, textColor: '#787b86', fontSize: 10 },
                    grid: { vertLines: { color: BORDER }, horzLines: { color: BORDER } },
                    timeScale: { borderColor: BORDER, timeVisible: true },
                    rightPriceScale: { borderColor: BORDER },
                    crosshair: { mode: 1 },
                    handleScroll: true,
                    handleScale: true,
                });
                chartRef.current = chart;

                // ── Candle series ─────────────────────────────────────────────
                const candleSeries = chart.addSeries(CandlestickSeries, {
                    upColor: '#089981', downColor: '#F23645',
                    borderUpColor: '#089981', borderDownColor: '#F23645',
                    wickUpColor: '#089981', wickDownColor: '#F23645',
                    priceLineVisible: false,
                });

                const candleData = ohlcv.map(p => ({
                    time: p.time as UTCTimestamp,
                    open: p.open, high: p.high, low: p.low, close: p.close,
                }));
                candleSeries.setData(candleData);

                // ── Volume series ─────────────────────────────────────────────
                const volSeries = chart.addSeries(HistogramSeries, {
                    priceScaleId: 'vol', color: '#2a2e39', priceFormat: { type: 'volume' },
                    priceLineVisible: false, lastValueVisible: false,
                });
                chart.priceScale('vol').applyOptions({ scaleMargins: { top: 0.85, bottom: 0 } });
                volSeries.setData(ohlcv.map(p => ({
                    time: p.time as UTCTimestamp,
                    value: p.volume,
                    color: p.close >= p.open ? '#089981aa' : '#F23645aa',
                })));

                // ── Range zone: horizontal lines at rangeHigh / rangeLow ──────
                const rangeColor = config.colorRange;
                // Two LineSeries spanning the range period as flat lines
                const rangePts = ohlcv.filter(
                    p => p.time >= pattern.rangeStart && p.time <= pattern.rangeEnd + 300,
                );
                if (rangePts.length > 0) {
                    const rHigh = chart.addSeries(LineSeries, {
                        color: rangeColor.replace(/[\d.]+\)$/, '0.8)'),
                        lineWidth: 1, lineStyle: LineStyle.Dashed,
                        priceLineVisible: false, lastValueVisible: false,
                    });
                    const rLow = chart.addSeries(LineSeries, {
                        color: rangeColor.replace(/[\d.]+\)$/, '0.8)'),
                        lineWidth: 1, lineStyle: LineStyle.Dashed,
                        priceLineVisible: false, lastValueVisible: false,
                    });
                    rHigh.setData(rangePts.map(p => ({ time: p.time as UTCTimestamp, value: pattern.rangeHigh })));
                    rLow.setData(rangePts.map(p => ({ time: p.time as UTCTimestamp, value: pattern.rangeLow })));
                }

                // ── Trend line (higher highs / lower lows slope) ──────────────
                if (pattern.higherHighs.length >= 2) {
                    const trendPts = pattern.higherHighs.map((v, idx) => ({
                        time: (pattern.rangeStart + Math.floor((idx / (pattern.higherHighs.length - 1)) * (pattern.rangeEnd - pattern.rangeStart))) as UTCTimestamp,
                        value: v,
                    }));
                    const trendSeries = chart.addSeries(LineSeries, {
                        color: config.colorTrendLine,
                        lineWidth: 2, lineStyle: LineStyle.Dotted,
                        priceLineVisible: false, lastValueVisible: false,
                    });
                    trendSeries.setData(trendPts);
                }

                // ── Break 1 / Break 2 / Correction markers ────────────────────
                const breakShape = isBull ? 'arrowUp' : 'arrowDown';
                const corrShape  = isBull ? 'arrowDown' : 'arrowUp';

                const markers: SeriesMarker<Time>[] = [
                    {
                        time: pattern.break1Time as UTCTimestamp,
                        position: isBull ? 'belowBar' : 'aboveBar',
                        color: config.colorBreakMarker,
                        shape: breakShape,
                        text: 'B1',
                        size: 1.2,
                    },
                    {
                        time: pattern.break2Time as UTCTimestamp,
                        position: isBull ? 'belowBar' : 'aboveBar',
                        color: config.colorBreakMarker,
                        shape: breakShape,
                        text: 'B2',
                        size: 1.4,
                    },
                    {
                        time: pattern.detectedAt as UTCTimestamp,
                        position: isBull ? 'aboveBar' : 'belowBar',
                        color: config.colorCorrectionMarker,
                        shape: corrShape,
                        text: `${isBull ? '▼' : '▲'}${pattern.correctionPct.toFixed(1)}%`,
                        size: 1.6,
                    },
                ];
                createSeriesMarkers(candleSeries, markers);

                // ── Scroll to pattern area ─────────────────────────────────────
                const fromTime = (pattern.rangeStart - 3600 * 2) as UTCTimestamp;
                const toTime   = (pattern.detectedAt + 3600 * 6) as UTCTimestamp;
                try { chart.timeScale().setVisibleRange({ from: fromTime, to: toTime }); } catch { /* ok */ }

                // Responsive resize
                const ro = new ResizeObserver(() => {
                    if (containerRef.current && chartRef.current) {
                        chartRef.current.applyOptions({ width: containerRef.current.clientWidth });
                    }
                });
                ro.observe(containerRef.current);

                setLoading(false);
                return () => { ro.disconnect(); };
            })
            .catch(e => {
                if (!cancelled) { setError(String(e)); setLoading(false); }
            });

        return () => {
            cancelled = true;
            chartRef.current?.remove();
            chartRef.current = null;
        };
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [pattern.symbol, pattern.interval]);

    const confColor = DB_CONFIDENCE_COLOR[pattern.confidence];

    return (
        <div className="fixed inset-0 z-[300] flex items-center justify-center">
            <div className="fixed inset-0 bg-black/80 backdrop-blur-sm" onClick={onClose} />
            <div className="relative z-10 bg-bg-panel border border-border-strong rounded-2xl shadow-2xl w-full max-w-3xl mx-4 overflow-hidden flex flex-col" style={{ maxHeight: '90vh' }}>

                {/* Header */}
                <div className="flex items-center justify-between px-5 py-3 border-b border-border-strong bg-bg-surface shrink-0">
                    <div className="flex items-center gap-2">
                        <span className="text-xs font-black text-white">{symA}/USDT</span>
                        <span className="text-[11px] font-black px-2 py-0.5 rounded-full"
                            style={{ backgroundColor: confColor + '20', color: confColor }}>
                            {pattern.confidence}
                        </span>
                        <span className="text-[11px] font-black px-2 py-0.5 rounded-full"
                            style={{ backgroundColor: isBull ? '#F2364520' : '#00E5FF20', color: isBull ? '#F23645' : '#00E5FF' }}>
                            {DB_PATTERN_LABEL[pattern.patternType]}
                        </span>
                        <span className="text-[11px] text-text-muted">{pattern.interval}</span>
                        <span className="text-[11px] font-black text-accent">score {pattern.score.toFixed(0)}</span>
                    </div>
                    <div className="flex items-center gap-2">
                        {onOpenInChart && (
                            <button onClick={() => onOpenInChart(pattern.symbol, pattern.interval)}
                                className="px-3 py-1 text-[11px] font-black uppercase rounded-lg border border-border-strong text-text-muted hover:text-white hover:bg-bg-active transition-all">
                                Abrir no Gráfico
                            </button>
                        )}
                        <button onClick={onClose} className="p-1.5 rounded-lg text-text-muted hover:text-white hover:bg-bg-active transition-all">
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
                        </button>
                    </div>
                </div>

                {/* Chart */}
                <div className="relative shrink-0">
                    {loading && (
                        <div className="absolute inset-0 flex items-center justify-center bg-bg-panel z-10 rounded" style={{ height: 340 }}>
                            <div className="flex flex-col items-center gap-2">
                                <div className="w-6 h-6 border-2 border-[#C6FF00] border-t-transparent rounded-full animate-spin" />
                                <span className="text-[11px] text-text-muted">Carregando candles...</span>
                            </div>
                        </div>
                    )}
                    {error && (
                        <div className="flex items-center justify-center text-red text-xs" style={{ height: 340 }}>
                            {error}
                        </div>
                    )}
                    <div ref={containerRef} className="w-full" style={{ height: 340 }} />
                </div>

                {/* Pattern metrics */}
                <div className="p-4 grid grid-cols-2 gap-3 overflow-y-auto custom-scrollbar">
                    {/* Left column */}
                    <div className="space-y-2">
                        <div className="bg-bg-surface rounded-xl p-3">
                            <div className="text-[11px] text-text-muted font-black uppercase tracking-widest mb-1.5">Range</div>
                            <div className="text-[12px] text-white font-bold">
                                {pattern.rangeLow.toFixed(4)} – {pattern.rangeHigh.toFixed(4)}
                            </div>
                            <div className="text-[11px] text-text-dim">{pattern.rangeCandles} candles</div>
                        </div>
                        <div className="bg-bg-surface rounded-xl p-3">
                            <div className="text-[11px] text-text-muted font-black uppercase tracking-widest mb-1.5">Rompimentos</div>
                            <div className="text-[11px] space-y-0.5">
                                <div><span className="text-text-muted">B1:</span> <span className="text-white font-bold">{pattern.break1Price.toFixed(4)}</span> <span className="text-text-dim">vol {pattern.break1Volume.toFixed(0)}</span></div>
                                <div><span className="text-text-muted">B2:</span> <span className="text-white font-bold">{pattern.break2Price.toFixed(4)}</span> <span className="text-text-dim">vol {pattern.break2Volume.toFixed(0)}</span></div>
                                <div className="text-text-dim">{pattern.candlesBetweenBreaks}c entre breaks</div>
                            </div>
                        </div>
                    </div>
                    {/* Right column */}
                    <div className="space-y-2">
                        <div className="bg-bg-surface rounded-xl p-3">
                            <div className="text-[11px] text-text-muted font-black uppercase tracking-widest mb-1.5">Correção</div>
                            <div className="text-[12px] font-black" style={{ color: confColor }}>
                                {isBull ? '▼' : '▲'} {pattern.correctionPct.toFixed(2)}%
                            </div>
                            <div className="text-[11px] text-text-dim">{pattern.correctionCandles} candles · vol {pattern.volumeMultiplier.toFixed(1)}x</div>
                        </div>
                        <div className="bg-bg-surface rounded-xl p-3">
                            <div className="text-[11px] text-text-muted font-black uppercase tracking-widest mb-1.5">Qualidade</div>
                            <div className="flex items-center gap-2">
                                <div className="flex-1 h-2 bg-bg rounded-full overflow-hidden">
                                    <div className="h-full rounded-full" style={{ width: `${pattern.score}%`, backgroundColor: confColor }} />
                                </div>
                                <span className="text-[12px] font-black" style={{ color: confColor }}>{pattern.score.toFixed(0)}</span>
                            </div>
                            <div className="text-[11px] text-text-dim mt-1">
                                slope {pattern.slopeAngle.toFixed(4)} · {pattern.higherHighs.length} {isBull ? 'topos' : 'fundos'}
                            </div>
                        </div>
                    </div>
                </div>

                {/* Legend */}
                <div className="px-4 pb-3 shrink-0 flex flex-wrap gap-3 text-[11px] text-text-dim border-t border-border-strong pt-2">
                    <span className="flex items-center gap-1"><span className="w-3 h-0.5 border-t border-dashed inline-block" style={{ borderColor: config.colorRange.replace(/[\d.]+\)$/, '0.8)') }} />Range</span>
                    <span className="flex items-center gap-1"><span className="w-3 h-0.5 border-t border-dotted inline-block" style={{ borderColor: config.colorTrendLine }} />Slope</span>
                    <span className="flex items-center gap-1"><span className="font-black" style={{ color: config.colorBreakMarker }}>▲</span>Break 1/2</span>
                    <span className="flex items-center gap-1"><span className="font-black" style={{ color: config.colorCorrectionMarker }}>{isBull ? '▼' : '▲'}</span>Correção</span>
                </div>
            </div>
        </div>
    );
}
