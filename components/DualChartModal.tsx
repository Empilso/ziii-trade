import React, { useEffect, useRef, useState } from 'react';
import {
    createChart, CandlestickSeries, LineSeries, HistogramSeries,
    LineStyle, type IChartApi, type UTCTimestamp,
} from 'lightweight-charts';
import { fetchOHLCV } from '../services/binanceOHLCV';
import { CI_ACTION_COLOR, CI_ACTION_LABEL, CI_INTERVAL_MINUTES, type PairIntelligence } from '../config/corrIntelligenceConfig';
import type { OHLCVPoint } from '../config/leadLagConfig';

interface Props {
    pair: PairIntelligence;
    onClose: () => void;
}

const BG    = '#131722';
const PANEL = '#1e222d';
const GRID  = '#1a1f2e';

function makeChart(el: HTMLElement, height: number, opts?: object): IChartApi {
    return createChart(el, {
        width: el.clientWidth || 400,
        height,
        layout: { background: { color: BG }, textColor: '#787b86', fontSize: 10 },
        grid: { vertLines: { color: GRID }, horzLines: { color: GRID } },
        timeScale: { borderColor: '#2a2e39', timeVisible: true, secondsVisible: false },
        rightPriceScale: { borderColor: '#2a2e39' },
        crosshair: { mode: 1 },
        handleScroll: true, handleScale: true,
        ...opts,
    });
}

export default function DualChartModal({ pair, onClose }: Props) {
    const refA    = useRef<HTMLDivElement>(null);
    const refB    = useRef<HTMLDivElement>(null);
    const refZ    = useRef<HTMLDivElement>(null);
    const refCorr = useRef<HTMLDivElement>(null);
    const chartsRef = useRef<IChartApi[]>([]);

    const [loading, setLoading] = useState(true);
    const [error,   setError]   = useState<string | null>(null);
    const [lag,     setLag]     = useState(pair.dynamicLag.currentLag);

    const rawARef = useRef<OHLCVPoint[]>([]);
    const rawBRef = useRef<OHLCVPoint[]>([]);

    const symA = pair.symbolA.replace('USDT', '');
    const symB = pair.symbolB.replace('USDT', '');
    const ac   = CI_ACTION_COLOR[pair.actionSignal];
    const intMin = CI_INTERVAL_MINUTES[pair.interval] ?? 60;
    const maxLag = 24;

    // ── Destroy helper ────────────────────────────────────────────────────────
    const destroyCharts = () => {
        chartsRef.current.forEach(c => { try { c.remove(); } catch { /* ok */ } });
        chartsRef.current = [];
    };

    // ── Build 4 charts ────────────────────────────────────────────────────────
    const buildCharts = (rawA: OHLCVPoint[], rawB: OHLCVPoint[], lagCandles: number) => {
        destroyCharts();
        if (!refA.current || !refB.current || !refZ.current || !refCorr.current) return;

        const W = refA.current.clientWidth || 300;
        const H_CANDLE = 200, H_BOTTOM = 110;

        // ── Chart 1: A candles ────────────────────────────────────────────────
        const c1 = makeChart(refA.current, H_CANDLE);
        const s1 = c1.addSeries(CandlestickSeries, {
            upColor: '#089981', downColor: '#F23645',
            borderUpColor: '#089981', borderDownColor: '#F23645',
            wickUpColor: '#089981', wickDownColor: '#F23645',
            priceLineVisible: false,
        });
        s1.setData(rawA.map(p => ({ time: p.time as UTCTimestamp, open: p.open, high: p.high, low: p.low, close: p.close })));

        // Vol A
        const v1 = c1.addSeries(HistogramSeries, { priceScaleId: 'vol', priceLineVisible: false, lastValueVisible: false, color: '#2a2e39', priceFormat: { type: 'volume' } });
        c1.priceScale('vol').applyOptions({ scaleMargins: { top: 0.85, bottom: 0 } });
        v1.setData(rawA.map(p => ({ time: p.time as UTCTimestamp, value: p.volume, color: p.close >= p.open ? '#089981aa' : '#F23645aa' })));

        // ── Chart 2: B candles (shifted by lag) ───────────────────────────────
        const c2 = makeChart(refB.current, H_CANDLE);
        const s2 = c2.addSeries(CandlestickSeries, {
            upColor: '#089981', downColor: '#F23645',
            borderUpColor: '#089981', borderDownColor: '#F23645',
            wickUpColor: '#089981', wickDownColor: '#F23645',
            priceLineVisible: false,
        });

        // shift: B timestamps += lag * intervalSeconds
        const shiftSec = lagCandles * intMin * 60;
        s2.setData(rawB.map(p => ({ time: (p.time + shiftSec) as UTCTimestamp, open: p.open, high: p.high, low: p.low, close: p.close })));

        const v2 = c2.addSeries(HistogramSeries, { priceScaleId: 'vol', priceLineVisible: false, lastValueVisible: false, color: '#2a2e39', priceFormat: { type: 'volume' } });
        c2.priceScale('vol').applyOptions({ scaleMargins: { top: 0.85, bottom: 0 } });
        v2.setData(rawB.map(p => ({ time: (p.time + shiftSec) as UTCTimestamp, value: p.volume, color: p.close >= p.open ? '#089981aa' : '#F23645aa' })));

        // ── Chart 3: Z-Spread ─────────────────────────────────────────────────
        const c3 = makeChart(refZ.current, H_BOTTOM, { rightPriceScale: { borderColor: '#2a2e39', autoScale: true } });

        const spreadData = pair.zSpread.spread;
        const timeBase   = rawA.map(p => p.time);
        const startIdx   = Math.max(0, timeBase.length - spreadData.length);

        const spreadSeries = c3.addSeries(LineSeries, {
            color: '#888888', lineWidth: 1, priceLineVisible: false, lastValueVisible: false,
        });
        const sPoints = spreadData.map((v, i) => ({
            time: (timeBase[startIdx + i] ?? 0) as UTCTimestamp,
            value: v,
        })).filter(p => p.time > 0);
        spreadSeries.setData(sPoints);

        // threshold lines
        const th = pair.zSpread.regime;
        const zHigh = 1.5, zLow = -1.5;
        for (const level of [zHigh, zLow, 0]) {
            const ls = c3.addSeries(LineSeries, {
                color: level === 0 ? '#ffffff30' : level > 0 ? '#FF444440' : '#00FF8840',
                lineWidth: 1, lineStyle: LineStyle.Dashed,
                priceLineVisible: false, lastValueVisible: false,
            });
            if (sPoints.length > 1) {
                ls.setData([
                    { time: sPoints[0].time, value: level },
                    { time: sPoints[sPoints.length - 1].time, value: level },
                ]);
            }
        }

        // spread MA
        const maData = pair.zSpread.spreadMA;
        const maSeries = c3.addSeries(LineSeries, {
            color: '#C6FF00', lineWidth: 1, priceLineVisible: false, lastValueVisible: false,
        });
        const maStartIdx = Math.max(0, timeBase.length - maData.length);
        maSeries.setData(maData.map((v, i) => ({
            time: (timeBase[maStartIdx + i] ?? 0) as UTCTimestamp,
            value: v,
        })).filter(p => p.time > 0));
        void th; // used for labeling only

        // ── Chart 4: Correlation MACD ─────────────────────────────────────────
        const c4 = makeChart(refCorr.current, H_BOTTOM);

        const cShort = pair.corrMACD.corrShort;
        const cLong  = pair.corrMACD.corrLong;
        const hist   = pair.corrMACD.histogram;
        const n = timeBase.length;

        const shortSeries = c4.addSeries(LineSeries, { color: '#ffffff', lineWidth: 1, priceLineVisible: false, lastValueVisible: false });
        shortSeries.setData(cShort.map((v, i) => ({ time: (timeBase[n - cShort.length + i] ?? 0) as UTCTimestamp, value: v })).filter(p => p.time > 0));

        const longSeries = c4.addSeries(LineSeries, { color: '#C6FF00', lineWidth: 1, priceLineVisible: false, lastValueVisible: false });
        longSeries.setData(cLong.map((v, i) => ({ time: (timeBase[n - cLong.length + i] ?? 0) as UTCTimestamp, value: v })).filter(p => p.time > 0));

        const histSeries = c4.addSeries(HistogramSeries, { priceScaleId: 'hist', priceLineVisible: false, lastValueVisible: false, priceFormat: { type: 'volume' } });
        c4.priceScale('hist').applyOptions({ scaleMargins: { top: 0.6, bottom: 0 } });
        histSeries.setData(hist.map((v, i) => ({
            time: (timeBase[n - hist.length + i] ?? 0) as UTCTimestamp,
            value: v,
            color: v >= 0 ? '#00FF8880' : '#FF444480',
        })).filter(p => p.time > 0));

        const charts = [c1, c2, c3, c4];
        chartsRef.current = charts;

        // ── Sync crosshair ────────────────────────────────────────────────────
        charts.forEach((src, si) => {
            src.subscribeCrosshairMove(param => {
                if (!param.point || isNaN(param.point.x)) {
                    charts.forEach((c, ci) => { if (ci !== si) try { c.clearCrosshairPosition(); } catch { /* ok */ } });
                    return;
                }
                const { x, y } = param.point;
                charts.forEach((c, ci) => {
                    if (ci === si) return;
                    try {
                        const anyS = [...c.getSeries()][0];
                        if (anyS) c.setCrosshairPosition(x, y, anyS);
                    } catch { /* ok */ }
                });
            });
        });

        // ── Sync time scale ───────────────────────────────────────────────────
        let syncing = false;
        charts.forEach((src, si) => {
            src.timeScale().subscribeVisibleLogicalRangeChange(range => {
                if (syncing || !range) return;
                syncing = true;
                charts.forEach((c, ci) => {
                    if (ci !== si) try { c.timeScale().setVisibleLogicalRange(range); } catch { /* ok */ }
                });
                syncing = false;
            });
        });

        // ── ResizeObserver ────────────────────────────────────────────────────
        const ro = new ResizeObserver(() => {
            const wA = refA.current?.clientWidth ?? W;
            const wB = refB.current?.clientWidth ?? W;
            try { c1.applyOptions({ width: wA }); } catch { /* ok */ }
            try { c2.applyOptions({ width: wB }); } catch { /* ok */ }
            try { c3.applyOptions({ width: refZ.current?.clientWidth ?? wA }); } catch { /* ok */ }
            try { c4.applyOptions({ width: refCorr.current?.clientWidth ?? wA }); } catch { /* ok */ }
        });
        [refA, refB, refZ, refCorr].forEach(r => { if (r.current) ro.observe(r.current); });

        // scroll to recent
        try {
            const from = (rawA[Math.max(0, rawA.length - 80)].time) as UTCTimestamp;
            const to   = (rawA[rawA.length - 1].time + intMin * 60 * 10) as UTCTimestamp;
            c1.timeScale().setVisibleRange({ from, to });
        } catch { /* ok */ }

        return () => { ro.disconnect(); };
    };

    // ── Fetch & init ──────────────────────────────────────────────────────────
    useEffect(() => {
        let cancelled = false;
        setLoading(true);
        setError(null);

        const limit = 500;
        Promise.all([
            fetchOHLCV(pair.symbolA, pair.interval, limit, true),
            fetchOHLCV(pair.symbolB, pair.interval, limit, true),
        ]).then(([a, b]) => {
            if (cancelled) return;
            rawARef.current = a;
            rawBRef.current = b;
            buildCharts(a, b, pair.dynamicLag.currentLag);
            setLag(pair.dynamicLag.currentLag);
            setLoading(false);
        }).catch(e => {
            if (!cancelled) { setError(String(e)); setLoading(false); }
        });

        return () => {
            cancelled = true;
            destroyCharts();
        };
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [pair.symbolA, pair.symbolB, pair.interval]);

    // ── Lag slider update ─────────────────────────────────────────────────────
    const applyLag = (l: number) => {
        if (rawARef.current.length && rawBRef.current.length) {
            buildCharts(rawARef.current, rawBRef.current, l);
        }
    };

    // ── Sidebar formatters ────────────────────────────────────────────────────
    const lagH = (Math.abs(lag) * intMin / 60).toFixed(1);
    const lagDir = lag > 0 ? `${symB} lidera ${symA}` : lag < 0 ? `${symA} lidera ${symB}` : 'Simultâneos';
    const zSign = pair.zSpread.currentSpread > 0 ? '+' : '';
    const grDir = pair.granger.direction === 'A_CAUSES_B' ? `${symA}→${symB}` :
                  pair.granger.direction === 'B_CAUSES_A' ? `${symB}→${symA}` :
                  pair.granger.direction === 'BIDIRECTIONAL' ? '⇄ Bidirecional' : '— Inconclusivo';

    return (
        <div className="fixed inset-0 z-[400] flex bg-bg">

            {/* Close */}
            <button onClick={onClose}
                className="absolute top-3 right-3 z-10 p-2 rounded-xl text-text-muted hover:text-white bg-bg-surface border border-border-strong hover:bg-bg-active transition-all">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
            </button>

            {/* Main area */}
            <div className="flex-1 flex flex-col min-w-0 overflow-hidden">

                {/* Header bar */}
                <div className="shrink-0 flex items-center gap-3 px-4 py-2.5 border-b border-border-strong bg-bg-panel">
                    <div className="flex items-center gap-2">
                        <span className="text-xs font-black text-white">{symA}</span>
                        <span className="text-text-dim">→</span>
                        <span className="text-xs font-black text-white">{symB}</span>
                        <span className="text-[11px] font-black px-2 py-0.5 rounded-full"
                            style={{ backgroundColor: ac + '20', color: ac }}>
                            {CI_ACTION_LABEL[pair.actionSignal]}
                        </span>
                        <span className="text-[11px] font-black text-accent">{pair.compositeScore.toFixed(0)}</span>
                        <span className="text-[11px] text-text-dim">{pair.interval}</span>
                    </div>
                    <div className="flex-1" />
                    {/* Lag slider */}
                    <div className="flex items-center gap-2">
                        <span className="text-[11px] text-text-dim">Lag {symB}:</span>
                        <span className="text-[11px] font-black" style={{ color: lag !== 0 ? '#C6FF00' : '#555e6e' }}>
                            {lag > 0 ? `+${lag}` : lag}c ({lagH}h)
                        </span>
                        <input type="range" min={-maxLag} max={maxLag} step={1} value={lag}
                            onChange={e => { const v = parseInt(e.target.value); setLag(v); applyLag(v); }}
                            className="w-28 accent-[#C6FF00] h-1 cursor-pointer" />
                        <button onClick={() => { setLag(0); applyLag(0); }}
                            className="text-[11px] text-text-dim hover:text-white transition-all">reset</button>
                    </div>
                </div>

                {/* Loading overlay */}
                {loading && (
                    <div className="absolute inset-0 z-20 flex items-center justify-center bg-bg/80">
                        <div className="flex flex-col items-center gap-2">
                            <div className="w-8 h-8 border-2 border-[#C6FF00] border-t-transparent rounded-full animate-spin" />
                            <span className="text-[11px] text-text-muted">Carregando gráficos...</span>
                        </div>
                    </div>
                )}
                {error && (
                    <div className="absolute inset-0 z-20 flex items-center justify-center">
                        <span className="text-red text-sm">{error}</span>
                    </div>
                )}

                {/* Charts grid */}
                <div className="flex-1 min-h-0 flex flex-col">

                    {/* Row 1: two candle charts */}
                    <div className="flex flex-1 min-h-0 border-b border-border-strong">
                        <div className="flex-1 min-w-0 flex flex-col border-r border-border-strong">
                            <div className="px-2 py-1 text-[11px] font-black text-text-muted uppercase shrink-0 bg-bg-panel">
                                {symA} — {pair.interval}
                            </div>
                            <div ref={refA} className="flex-1" />
                        </div>
                        <div className="flex-1 min-w-0 flex flex-col">
                            <div className="px-2 py-1 text-[11px] font-black text-text-muted uppercase shrink-0 bg-bg-panel">
                                {symB} — {pair.interval}
                                {lag !== 0 && <span className="ml-1 text-accent">(shift {lag > 0 ? '+' : ''}{lag}c)</span>}
                            </div>
                            <div ref={refB} className="flex-1" />
                        </div>
                    </div>

                    {/* Row 2: Z-Spread */}
                    <div className="shrink-0 border-b border-border-strong">
                        <div className="px-2 py-1 text-[11px] font-black text-text-muted uppercase bg-bg-panel flex items-center gap-2">
                            <span>Z-SPREAD</span>
                            <span className="text-accent">— MA</span>
                            <span className="ml-1" style={{ color: pair.zSpread.currentSpread > 0 ? '#FF4444' : '#00FF88' }}>
                                atual: {zSign}{pair.zSpread.currentSpread.toFixed(2)}σ · {pair.zSpread.regime.replace(/_/g,' ')}
                            </span>
                        </div>
                        <div ref={refZ} className="w-full" />
                    </div>

                    {/* Row 3: Corr MACD */}
                    <div className="shrink-0">
                        <div className="px-2 py-1 text-[11px] font-black text-text-muted uppercase bg-bg-panel flex items-center gap-2">
                            <span>CORR</span>
                            <span className="text-white">— curta</span>
                            <span className="text-accent">— longa</span>
                            <span className="ml-1 text-text-muted">{pair.corrMACD.currentSignal.replace('_', ' ')}</span>
                        </div>
                        <div ref={refCorr} className="w-full" />
                    </div>
                </div>
            </div>

            {/* Sidebar */}
            <div className="w-64 shrink-0 border-l border-border-strong bg-bg-panel flex flex-col overflow-y-auto custom-scrollbar">
                <div className="p-3 space-y-3">

                    {/* Score */}
                    <div>
                        <div className="text-[11px] text-text-muted font-black uppercase tracking-widest mb-1.5">Score & Sinal</div>
                        <div className="bg-bg-surface rounded-xl p-3">
                            <div className="flex items-center justify-between mb-2">
                                <span className="text-[12px] font-black px-2 py-0.5 rounded-full"
                                    style={{ backgroundColor: ac + '20', color: ac }}>
                                    {CI_ACTION_LABEL[pair.actionSignal]}
                                </span>
                                <span className="text-2xl font-black" style={{ color: ac }}>{pair.compositeScore.toFixed(0)}</span>
                            </div>
                            <div className="h-1.5 bg-bg rounded-full overflow-hidden">
                                <div className="h-full rounded-full" style={{ width: `${pair.compositeScore}%`, backgroundColor: ac }} />
                            </div>
                        </div>
                    </div>

                    {/* Lag */}
                    <div>
                        <div className="text-[11px] text-text-muted font-black uppercase tracking-widest mb-1.5">Lag Dinâmico</div>
                        <div className="bg-bg-surface rounded-xl p-3 space-y-1">
                            <div className="flex justify-between text-[11px]">
                                <span className="text-text-dim">Atual</span>
                                <span className="font-black text-white">{lagH}h ({lag > 0 ? `+${lag}` : lag}c)</span>
                            </div>
                            <div className="flex justify-between text-[11px]">
                                <span className="text-text-dim">Direção</span>
                                <span className="font-bold text-text-muted text-[11px]">{lagDir}</span>
                            </div>
                            <div className="flex justify-between text-[11px]">
                                <span className="text-text-dim">Tendência</span>
                                <span className="font-black text-[11px]" style={{
                                    color: pair.dynamicLag.lagTrend === 'DECREASING' ? '#C6FF00' :
                                           pair.dynamicLag.lagTrend === 'INCREASING' ? '#FF9800' : '#787b86'
                                }}>
                                    {pair.dynamicLag.lagTrend === 'DECREASING' ? '↓' :
                                     pair.dynamicLag.lagTrend === 'INCREASING' ? '↑' : '→'} {pair.dynamicLag.lagTrend}
                                </span>
                            </div>
                            <div className="flex justify-between text-[11px]">
                                <span className="text-text-dim">Força sinal</span>
                                <span className="font-black text-white">{pair.dynamicLag.lagSignalStrength.toFixed(0)}/100</span>
                            </div>
                        </div>
                    </div>

                    {/* Corr MACD */}
                    <div>
                        <div className="text-[11px] text-text-muted font-black uppercase tracking-widest mb-1.5">Corr MACD</div>
                        <div className="bg-bg-surface rounded-xl p-3 space-y-1">
                            {[
                                { label: 'Corr curta', val: pair.corrMACD.corrShort.length > 0 ? `${(pair.corrMACD.corrShort[pair.corrMACD.corrShort.length-1]*100).toFixed(1)}%` : '—' },
                                { label: 'Corr longa', val: pair.corrMACD.corrLong.length > 0  ? `${(pair.corrMACD.corrLong[pair.corrMACD.corrLong.length-1]*100).toFixed(1)}%`  : '—' },
                                { label: 'Sinal', val: pair.corrMACD.currentSignal.replace('_', ' ') },
                                { label: 'Momentum', val: `${pair.corrMACD.momentum > 0 ? '+' : ''}${(pair.corrMACD.momentum * 100).toFixed(2)}` },
                            ].map(({ label, val }) => (
                                <div key={label} className="flex justify-between text-[11px]">
                                    <span className="text-text-dim">{label}</span>
                                    <span className="font-bold text-white">{val}</span>
                                </div>
                            ))}
                        </div>
                    </div>

                    {/* Z-Spread */}
                    <div>
                        <div className="text-[11px] text-text-muted font-black uppercase tracking-widest mb-1.5">Z-Spread</div>
                        <div className="bg-bg-surface rounded-xl p-3 space-y-1">
                            {[
                                { label: 'Spread', val: `${zSign}${pair.zSpread.currentSpread.toFixed(3)}σ`, color: pair.zSpread.currentSpread > 0 ? '#FF4444' : '#00FF88' },
                                { label: 'Regime', val: pair.zSpread.regime.replace(/_/g, ' '), color: '#787b86' },
                                { label: 'Rev. Prob', val: `${pair.zSpread.meanReversionProb.toFixed(0)}%`, color: '#C6FF00' },
                                { label: 'Avg candles', val: `${pair.zSpread.historicalReversionAvgCandles}c`, color: '#787b86' },
                            ].map(({ label, val, color }) => (
                                <div key={label} className="flex justify-between text-[11px]">
                                    <span className="text-text-dim">{label}</span>
                                    <span className="font-black" style={{ color }}>{val}</span>
                                </div>
                            ))}
                        </div>
                    </div>

                    {/* Granger */}
                    <div>
                        <div className="text-[11px] text-text-muted font-black uppercase tracking-widest mb-1.5">Granger Causality</div>
                        <div className="bg-bg-surface rounded-xl p-3 space-y-1">
                            {[
                                { label: 'Score', val: `${pair.granger.grangerScore.toFixed(0)}/100` },
                                { label: 'Direção', val: grDir },
                                { label: 'Sig.', val: pair.granger.isStatisticallySignificant ? '✓ SIM' : '✗ NÃO' },
                                { label: 'Melhor lag', val: `${pair.granger.bestGrangerLag}c` },
                            ].map(({ label, val }) => (
                                <div key={label} className="flex justify-between text-[11px]">
                                    <span className="text-text-dim">{label}</span>
                                    <span className="font-bold text-white">{val}</span>
                                </div>
                            ))}
                        </div>
                    </div>

                    {/* Insight */}
                    <div>
                        <div className="text-[11px] text-text-muted font-black uppercase tracking-widest mb-1.5">Insight</div>
                        <div className="bg-bg-surface rounded-xl p-3">
                            <p className="text-[11px] text-[#a0a4b0] leading-relaxed">{pair.primaryInsight}</p>
                        </div>
                    </div>

                    {/* Pearson */}
                    <div className="bg-bg-surface rounded-xl p-3">
                        <div className="flex justify-between text-[11px]">
                            <span className="text-text-dim">Pearson</span>
                            <span className="font-black text-white">{(pair.pearsonCorr * 100).toFixed(1)}%</span>
                        </div>
                        <div className="flex justify-between text-[11px] mt-1">
                            <span className="text-text-dim">Analisado</span>
                            <span className="text-text-muted">{new Date(pair.analyzedAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</span>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
}
