/**
 * ProChart — Gráfico quantitativo com panes redimensionáveis.
 *
 * Arquitetura:
 *  • Uma única instância ECharts (canvas) ocupa 100% do container.
 *  • Grids ECharts são posicionados em % do container.
 *  • Handles de resize são <div> sobrepostos no mesmo container.
 *  • Quando o usuário arrasta um handle, apenas grid/xAxis/yAxis são
 *    atualizados via setOption com replaceMerge → zoom e pan são preservados.
 *  • Tamanhos são armazenados em % reais do container (não pesos),
 *    garantindo drag linear e previsível.
 */
import React, {
    useEffect, useRef, useState, useMemo, useCallback,
} from 'react';
import * as echarts from 'echarts';
import { fetchHistoricalData, connectMarketStream } from '../services/binanceService';
import { CandleData, VolumeData } from '../types';
import {
    calculateBollingerBands, calculateRSI, calculateADX,
    calculateDidiIndex, calculateVolumeSMA, calculateTRIX,
    calculateStochasticRSI, calculateOBV,
} from '../utils/indicators';
import { Signal, TradeResult } from '../utils/signals';
import { TrackedTrade } from '../hooks/useTrackedTrades';

// ─── Tipos ───────────────────────────────────────────────────────────────────

import { LiquidationEvent } from '../services/futuresService';

interface ChartProps {
    symbol: string;
    interval: string;
    visibleIndicators: Set<string>;
    onSignalsUpdate: (signals: Signal[]) => void;
    onPriceUpdate: (price: number) => void;
    backtestTrades?: TradeResult[];
    splitView?: boolean;
    liquidations?: LiquidationEvent[]; // overlay de liquidações
    openTrades?: TrackedTrade[];
    closedTrades?: TrackedTrade[];
}

/** Tamanhos em % real do container (não pesos normalizados). */
interface PaneSizes {
    /** Altura do pane principal de candles (%) — modo stacked. */
    mainH: number;
    /** Altura de cada indicador (%) — modo stacked. */
    indH: Record<string, number>;
    /** Largura do painel esquerdo (%) — modo split. */
    splitLeftW: number;
    /** Altura de cada indicador no painel direito (%) — modo split. */
    splitIndH: Record<string, number>;
}

const IND_ORDER = ['Didi', 'ADX', 'RSI', 'TRIX', 'STOCH', 'OBV'] as const;
type IndKey = typeof IND_ORDER[number];

const IND_LABEL: Record<IndKey, string> = {
    Didi: 'AGULHADA DIDI', ADX: 'ADX (14)', RSI: 'IFR (RSI 14)',
    TRIX: 'TRIX (9, 4)', STOCH: 'STOCH RSI', OBV: 'OBV',
};

const C = {
    UP: '#C6FF00', DOWN: '#a47bff', CYAN: '#4dd7e0',
    PURPLE: '#a47bff', WHITE: '#FFFFFF',
};

// Espaço fixo topo/fundo dentro do container ECharts (%)
const TOP    = 2;
const BOTTOM = 5;   // reserva para rótulos do eixo X no último pane
const GAP    = 1;   // gap entre panes (%)
const MIN_MAIN = 12;
const MIN_IND  = 6;

const DEFAULTS: PaneSizes = {
    mainH: 38,
    indH:     { Didi: 9, ADX: 9, RSI: 9, TRIX: 9, STOCH: 9, OBV: 9 },
    splitLeftW: 55,
    splitIndH: { Didi: 14, ADX: 14, RSI: 14, TRIX: 14, STOCH: 14, OBV: 14 },
};

function loadSizes(): PaneSizes {
    try {
        const s = localStorage.getItem('ziii_chart_panes_v4');
        if (s) return { ...DEFAULTS, ...JSON.parse(s) };
    } catch {}
    return DEFAULTS;
}
function saveSizes(s: PaneSizes) {
    try { localStorage.setItem('ziii_chart_panes_v4', JSON.stringify(s)); } catch {}
}

// ─── Handle de Resize ────────────────────────────────────────────────────────

interface HandleDef {
    id: string;
    /** 'h' = linha horizontal (redimensiona altura), 'v' = linha vertical */
    dir: 'h' | 'v';
    /** Posição em % do container (top% para 'h', left% para 'v'). */
    posPct: number;
    /** Para 'h' em split mode: restringe o handle à metade direita. */
    leftClipPct?: number;
}

const ResizeHandle: React.FC<{
    def: HandleDef;
    containerRef: React.RefObject<HTMLDivElement>;
    onDelta: (pct: number) => void;
}> = ({ def, containerRef, onDelta }) => {
    const active = useRef(false);
    const lastPx = useRef(0);
    const [hover, setHover] = useState(false);

    const onMouseDown = useCallback((e: React.MouseEvent) => {
        e.preventDefault();
        active.current = true;
        lastPx.current = def.dir === 'h' ? e.clientY : e.clientX;

        const onMove = (ev: MouseEvent) => {
            if (!active.current || !containerRef.current) return;
            const rect = containerRef.current.getBoundingClientRect();
            const cur  = def.dir === 'h' ? ev.clientY : ev.clientX;
            const dim  = def.dir === 'h' ? rect.height : rect.width;
            const dPct = ((cur - lastPx.current) / dim) * 100;
            lastPx.current = cur;
            if (Math.abs(dPct) > 0.02) onDelta(dPct);
        };
        const onUp = () => {
            active.current = false;
            document.removeEventListener('mousemove', onMove);
            document.removeEventListener('mouseup',   onUp);
        };
        document.addEventListener('mousemove', onMove);
        document.addEventListener('mouseup',   onUp);
    }, [def, containerRef, onDelta]);

    const isH = def.dir === 'h';
    return (
        <div
            onMouseDown={onMouseDown}
            onMouseEnter={() => setHover(true)}
            onMouseLeave={() => setHover(false)}
            style={{
                position: 'absolute',
                zIndex: 9999,
                cursor: isH ? 'row-resize' : 'col-resize',
                // Área de hit maior que a linha visível
                ...(isH ? {
                    top:    `${def.posPct}%`,
                    left:   def.leftClipPct != null ? `${def.leftClipPct}%` : 0,
                    right:  0,
                    height: 10,
                    transform: 'translateY(-50%)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                } : {
                    left:   `${def.posPct}%`,
                    top:    0,
                    bottom: 0,
                    width:  10,
                    transform: 'translateX(-50%)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                }),
            }}
        >
            {/* Linha visível */}
            <div style={{
                background: hover ? '#C6FF00' : '#3d4150',
                transition: 'background 0.12s, box-shadow 0.12s',
                boxShadow:  hover ? '0 0 6px #C6FF0060' : 'none',
                borderRadius: 3,
                ...(isH
                    ? { width: '100%', height: 2 }
                    : { height: '100%', width: 2 }),
            }} />
            {/* Indicador central (grip dots) */}
            <div style={{
                position: 'absolute',
                display: 'flex',
                gap: 3,
                flexDirection: isH ? 'row' : 'column',
                opacity: hover ? 1 : 0.4,
                transition: 'opacity 0.12s',
            }}>
                {[0,1,2].map(i => (
                    <div key={i} style={{
                        width: isH ? 6 : 3,
                        height: isH ? 3 : 6,
                        background: hover ? '#C6FF00' : '#787b86',
                        borderRadius: 2,
                    }} />
                ))}
            </div>
        </div>
    );
};

// ─── Componente Principal ─────────────────────────────────────────────────────

const ProChart: React.FC<ChartProps> = ({
    symbol, interval, visibleIndicators,
    onSignalsUpdate, onPriceUpdate,
    backtestTrades, splitView = false,
    liquidations = [],
    openTrades = [], closedTrades = [],
}) => {
    const containerRef = useRef<HTMLDivElement>(null);
    const canvasRef    = useRef<HTMLDivElement>(null);
    const chart        = useRef<echarts.ECharts | null>(null);

    const [data,    setData]    = useState<CandleData[]>([]);
    const [volData, setVolData] = useState<VolumeData[]>([]);
    const [loading, setLoading] = useState(false);
    const [sizes,   setSizes]   = useState<PaneSizes>(loadSizes);

    // ── Separar se a última atualização foi só layout (resize) ──────────────
    // Se sim, usamos replaceMerge (sem resetar zoom).
    // Se não, usamos notMerge=true (dados novos = reset completo).
    const layoutOnlyUpdate = useRef(false);

    // ── 1. Fetch + WebSocket ─────────────────────────────────────────────────
    useEffect(() => {
        let ws: { close(): void } | null = null;
        let dead = false;
        setLoading(true);
        setData([]); setVolData([]);

        (async () => {
            try {
                const { candles, volume } = await fetchHistoricalData(symbol, interval);
                if (dead) return;
                setData(candles); setVolData(volume); setLoading(false);

                ws = connectMarketStream(symbol, interval, (nc, nv) => {
                    if (dead) return;
                    onPriceUpdate(nc.close);
                    setData(prev => {
                        if (!prev.length) return [nc];
                        const last = prev[prev.length - 1];
                        if (nc.time >= last.time) {
                            if (Math.abs(nc.time - last.time) < 1) {
                                const c = [...prev]; c[c.length - 1] = nc; return c;
                            }
                            return [...prev, nc];
                        }
                        return prev;
                    });
                    setVolData(prev => {
                        if (!prev.length) return [nv];
                        const last = prev[prev.length - 1];
                        if (nv.time >= last.time) {
                            if (Math.abs(nv.time - last.time) < 1) {
                                const c = [...prev]; c[c.length - 1] = nv; return c;
                            }
                            return [...prev, nv];
                        }
                        return prev;
                    });
                });
            } catch { if (!dead) setLoading(false); }
        })();

        return () => { dead = true; ws?.close(); };
    }, [symbol, interval]);

    // ── 2. Init ECharts ──────────────────────────────────────────────────────
    useEffect(() => {
        if (!canvasRef.current) return;
        // Evita double-init em React Strict Mode
        if (chart.current && !chart.current.isDisposed()) return;

        const inst = echarts.init(canvasRef.current, 'dark', { renderer: 'canvas' });
        chart.current = inst;
        const ro = new ResizeObserver(() => {
            if (!inst.isDisposed()) requestAnimationFrame(() => inst.resize());
        });
        ro.observe(canvasRef.current);
        return () => {
            ro.disconnect();
            if (!inst.isDisposed()) {
                try { inst.dispatchAction({ type: 'hideTip' }); } catch { /* ok */ }
                inst.dispose();
            }
            chart.current = null;
        };
    }, []);

    // ── 3. Indicadores (memoized) ────────────────────────────────────────────
    const ind = useMemo(() => {
        if (!data.length) return null;
        return {
            bb:    calculateBollingerBands(data, 20, 2),
            didi:  calculateDidiIndex(data),
            adx:   calculateADX(data, 14),
            rsi:   visibleIndicators.has('RSI')   ? calculateRSI(data, 14)                       : null,
            trix:  visibleIndicators.has('TRIX')  ? calculateTRIX(data, 9, 4)                    : null,
            stoch: visibleIndicators.has('STOCH') ? calculateStochasticRSI(data, 14, 14, 3, 3)   : null,
            obv:   visibleIndicators.has('OBV')   ? calculateOBV(data)                            : null,
        };
    }, [data, visibleIndicators]);

    const activeInds = useMemo(() =>
        IND_ORDER.filter(k => visibleIndicators.has(k)), [visibleIndicators]);

    // ── 4. Calcular Layout (grids, handles) ──────────────────────────────────
    interface Layout {
        grids:   any[];
        xAxes:   any[];
        yAxes:   any[];
        series:  any[];
        handles: HandleDef[];
        labels:  { text: string; topPct: number; leftPct: number }[];
    }

    const layout = useMemo((): Layout => {
        if (!ind || !data.length) return { grids:[], xAxes:[], yAxes:[], series:[], handles:[], labels:[] };

        const dates   = data.map(d => new Date(d.time * 1000).toLocaleString());
        const timeMap = new Map<number, number>(data.map((d, i) => [d.time, i]));
        const kline   = data.map(d => [d.open, d.close, d.low, d.high]);

        const grids:   any[] = [];
        const xAxes:   any[] = [];
        const yAxes:   any[] = [];
        const series:  any[] = [];
        const handles: HandleDef[] = [];
        const labels:  { text: string; topPct: number; leftPct: number }[] = [];

        let ai = 0; // axisIndex

        const addGrid = (l: string, r: string, top: number, h: number) => {
            grids.push({ left: l, right: r, top: `${top}%`, height: `${Math.max(h, 1)}%` });
        };
        const addXAxis = (showLabel: boolean) => {
            xAxes.push({
                type: 'category', data: dates, gridIndex: ai,
                boundaryGap: false,
                axisLine: { lineStyle: { color: '#333' } },
                axisLabel: { show: showLabel, color: '#666', fontSize: 9 },
                axisTick: { show: false },
                splitLine: { show: false },
            });
        };
        const addYAxis = (scale = true) => {
            yAxes.push({
                gridIndex: ai, scale,
                splitLine: { show: ai === 0, lineStyle: { color: 'rgba(255,255,255,0.04)' } },
                axisLabel: { fontSize: 8, color: '#555' },
                axisLine: { show: false },
            });
        };

        const pushMainSeries = () => {
            const marks: any[] = [];
            backtestTrades?.forEach(t => {
                const ci = dates.findIndex(d => new Date(d).getTime() === t.entryTime * 1000);
                if (ci >= 0) marks.push({
                    coord: [ci, t.entryPrice],
                    symbol: t.type === 'BUY' ? 'path://M12 2L2 22h20L12 2z' : 'path://M12 22L22 2H2L12 22z',
                    symbolSize: 14,
                    itemStyle: { color: t.type === 'BUY' ? C.UP : C.DOWN },
                    label: { show: false },
                });
            });
            // Overlay de liquidações — triângulo vermelho (long liq) ou verde (short liq)
            liquidations.forEach(liq => {
                const ci = dates.findIndex(d => {
                    const t = new Date(d).getTime();
                    return Math.abs(t - liq.time) < 60000; // dentro de 1 minuto
                });
                if (ci < 0) return;
                const isLongLiq = liq.side === 'SELL'; // SELL = long liquidado
                marks.push({
                    coord: [ci, liq.price],
                    symbol: isLongLiq ? 'path://M12 22L22 2H2L12 22z' : 'path://M12 2L2 22h20L12 2z',
                    symbolSize: Math.min(8 + Math.log10(liq.usdValue + 1) * 3, 20),
                    itemStyle: { color: isLongLiq ? '#F23645' : '#089981', opacity: 0.75 },
                    label: {
                        show: liq.usdValue > 100000,
                        formatter: `$${(liq.usdValue / 1000).toFixed(0)}K`,
                        fontSize: 8,
                        color: isLongLiq ? '#F23645' : '#089981',
                        position: isLongLiq ? 'bottom' : 'top',
                    },
                });
            });
            
            // Markers para openTrades e closedTrades
            const symbolTrades = [...openTrades, ...closedTrades].filter(t => t.symbol === symbol);
            symbolTrades.forEach(t => {
                const ci = dates.findIndex(d => new Date(d).getTime() === t.entryTime);
                if (ci >= 0) {
                    marks.push({
                        coord: [ci, t.entryPrice],
                        symbol: t.type === 'BUY' ? 'arrow' : 'arrow',
                        symbolRotate: t.type === 'BUY' ? 0 : 180,
                        symbolSize: 16,
                        itemStyle: { color: t.type === 'BUY' ? C.UP : C.DOWN },
                        label: { show: false },
                    });
                }
                if ((t.status === 'WIN' || t.status === 'LOSS' || t.status === 'MANUAL_CLOSE') && t.exitTime && t.exitPrice) {
                    const exitCi = dates.findIndex(d => new Date(d).getTime() === t.exitTime);
                    if (exitCi >= 0) {
                        const isProfit = t.pnlPercent > 0;
                        marks.push({
                            coord: [exitCi, t.exitPrice],
                            symbol: isProfit ? 'circle' : 'rect',
                            symbolSize: 12,
                            itemStyle: { color: isProfit ? '#089981' : '#F23645' },
                            label: { show: false },
                        });
                    }
                }
            });

            // MarkLines para Entry, SL, TP (openTrades)
            const markLines: any[] = [];
            const activeTrades = openTrades.filter(t => t.symbol === symbol && t.status === 'OPEN');
            activeTrades.forEach(t => {
                markLines.push({
                    yAxis: t.entryPrice,
                    lineStyle: { type: 'dashed', color: 'rgba(209, 212, 220, 0.9)', width: 2 },
                    label: { formatter: `${t.type} ENTRY`, position: 'insideEndTop', color: '#FFF' }
                });
                if (t.sl) {
                    markLines.push({
                        yAxis: t.sl,
                        lineStyle: { type: 'dashed', color: 'rgba(242, 54, 69, 0.9)', width: 2 },
                        label: { formatter: 'SL', position: 'insideEndTop', color: '#F23645' }
                    });
                }
                if (t.tp) {
                    markLines.push({
                        yAxis: t.tp,
                        lineStyle: { type: 'dashed', color: 'rgba(8, 153, 129, 0.9)', width: 2 },
                        label: { formatter: 'TP', position: 'insideEndTop', color: '#089981' }
                    });
                }
            });

            series.push({
                name: 'Candle', type: 'candlestick',
                data: kline, xAxisIndex: ai, yAxisIndex: ai,
                itemStyle: { color: C.UP, color0: C.DOWN, borderColor: C.UP, borderColor0: C.DOWN },
                markPoint: { data: marks },
                markLine: { data: markLines, symbol: ['none', 'none'], animation: false },
            });
            if (visibleIndicators.has('BB') && ind.bb) {
                [
                    { n: 'BBU', d: ind.bb.rawUpper,  c: C.CYAN, op: 0.5 },
                    { n: 'BBL', d: ind.bb.rawLower,  c: C.CYAN, op: 0.5 },
                    { n: 'BBM', d: ind.bb.rawMiddle, c: 'orange', op: 1 },
                ].forEach(b => series.push({
                    name: b.n, type: 'line', data: b.d, smooth: true, symbol: 'none',
                    xAxisIndex: ai, yAxisIndex: ai,
                    lineStyle: { color: b.c, opacity: b.op, width: 1 },
                }));
            }
        };

        const pushIndSeries = (key: IndKey) => {
            const add = (opts: any) => series.push({
                ...opts, xAxisIndex: ai, yAxisIndex: ai, symbol: 'none',
            });
            if (key === 'Didi' && ind.didi) {
                // Use percentage-normalized values so the scale is readable (e.g. ±0.5% instead of ±1200 USDT)
                const pctS = new Array(data.length).fill(null);
                const pctL = new Array(data.length).fill(null);
                (ind.didi.pctShort as any[]).forEach((pt: any) => { const i = timeMap.get(pt.time); if (i !== undefined) pctS[i] = pt.value; });
                (ind.didi.pctLong  as any[]).forEach((pt: any) => { const i = timeMap.get(pt.time); if (i !== undefined) pctL[i] = pt.value; });
                add({ name: 'Short', type: 'line', data: pctS, lineStyle: { color: C.CYAN,   width: 2 }, connectNulls: false });
                add({ name: 'Long',  type: 'line', data: pctL, lineStyle: { color: C.PURPLE, width: 2 }, connectNulls: false });
                add({ name: 'Zero',  type: 'line', data: new Array(data.length).fill(0), lineStyle: { type: 'dashed', color: '#555' } });
            } else if (key === 'RSI' && ind.rsi) {
                const rAlign = new Array(data.length).fill(null);
                (ind.rsi as any[]).forEach((pt: any) => { const i = timeMap.get(pt.time); if (i !== undefined) rAlign[i] = pt.value; });
                add({ name: 'RSI', type: 'line', data: rAlign, lineStyle: { color: '#ff4d6d', width: 2 }, connectNulls: false });
                add({ name: '70', type: 'line', data: new Array(data.length).fill(70), lineStyle: { type: 'dashed', color: '#555' } });
                add({ name: '30', type: 'line', data: new Array(data.length).fill(30), lineStyle: { type: 'dashed', color: '#555' } });
            } else if (key === 'ADX' && ind.adx) {
                add({ name: 'ADX', type: 'line', data: ind.adx.rawAdx, lineStyle: { color: C.WHITE } });
                add({ name: 'DI+', type: 'line', data: ind.adx.rawPdi, lineStyle: { color: C.UP,     width: 1 } });
                add({ name: 'DI-', type: 'line', data: ind.adx.rawNdi, lineStyle: { color: C.PURPLE, width: 1 } });
                add({ name: 'L25', type: 'line', data: new Array(data.length).fill(25), lineStyle: { type: 'dashed', color: '#555' } });
            } else if (key === 'TRIX' && ind.trix) {
                const tAlign = new Array(data.length).fill(null);
                const sAlign = new Array(data.length).fill(null);
                (ind.trix.trix as any[]).forEach((pt: any) => {
                    const i = timeMap.get(pt.time);
                    if (i !== undefined) tAlign[i] = pt.value;
                });
                (ind.trix.signal as any[]).forEach((pt: any) => {
                    const i = timeMap.get(pt.time);
                    if (i !== undefined) sAlign[i] = pt.value;
                });
                add({ name: 'TRIX',   type: 'line', data: tAlign, lineStyle: { color: C.CYAN,   width: 2 }, connectNulls: false });
                add({ name: 'Signal', type: 'line', data: sAlign, lineStyle: { color: C.PURPLE, width: 1 }, connectNulls: false });
                add({ name: 'Zero',   type: 'line', data: new Array(data.length).fill(0), lineStyle: { type: 'dashed', color: '#555' } });
            } else if (key === 'STOCH' && ind.stoch) {
                const kAlign = new Array(data.length).fill(null);
                const dAlign = new Array(data.length).fill(null);
                (ind.stoch.k as any[]).forEach((pt: any) => {
                    const i = timeMap.get(pt.time);
                    if (i !== undefined) kAlign[i] = pt.value;
                });
                (ind.stoch.d as any[]).forEach((pt: any) => {
                    const i = timeMap.get(pt.time);
                    if (i !== undefined) dAlign[i] = pt.value;
                });
                add({ name: '%K', type: 'line', data: kAlign, lineStyle: { color: '#00E5FF', width: 2 }, connectNulls: false });
                add({ name: '%D', type: 'line', data: dAlign, lineStyle: { color: '#F23645', width: 2 }, connectNulls: false });
                add({ name: '80', type: 'line', data: new Array(data.length).fill(80), lineStyle: { type: 'dashed', color: '#555' } });
                add({ name: '20', type: 'line', data: new Array(data.length).fill(20), lineStyle: { type: 'dashed', color: '#555' } });
            } else if (key === 'OBV' && ind.obv) {
                const oAlign = new Array(data.length).fill(null);
                (ind.obv as any[]).forEach((pt: any) => {
                    const i = timeMap.get(pt.time);
                    if (i !== undefined) oAlign[i] = pt.value;
                });
                add({ name: 'OBV', type: 'line', data: oAlign,
                    lineStyle: { color: '#FFFF00', width: 2 },
                    areaStyle: { opacity: 0.08, color: '#FFFF00' },
                    connectNulls: false,
                });
            }
        };

        if (splitView && activeInds.length > 0) {
            // ── SPLIT: esquerda = candles │ direita = indicadores ─────────────
            const LW = sizes.splitLeftW;
            const RW = 100 - LW;

            // Painel esquerdo — candles (ocupa toda a altura disponível)
            addGrid(`1%`, `${RW + 1}%`, TOP, 100 - TOP - BOTTOM);
            addXAxis(true);
            addYAxis();
            pushMainSeries();
            labels.push({ text: symbol.replace('USDT', ''), topPct: TOP + 0.5, leftPct: 1 });
            ai++;

            handles.push({ id: 'vsplit', dir: 'v', posPct: LW });

            // Normaliza alturas do painel direito para caber em [TOP, 100-BOTTOM]
            const rAvail = 100 - TOP - BOTTOM;
            const rGaps  = Math.max(0, activeInds.length - 1) * GAP;
            const rForPanes = Math.max(rAvail - rGaps, activeInds.length * MIN_IND);
            const rRaw   = activeInds.map(k => Math.max(MIN_IND, sizes.splitIndH[k] ?? 14));
            const rRawTot = rRaw.reduce((a, b) => a + b, 0);
            const rScale  = rRawTot > 0 ? rForPanes / rRawTot : 1;
            const rNorm   = rRaw.map(h => h * rScale);

            let rTop = TOP;
            activeInds.forEach((key, i) => {
                const h      = rNorm[i];
                const isLast = i === activeInds.length - 1;
                addGrid(`${LW + 1}%`, `1%`, rTop, h);
                addXAxis(isLast);
                addYAxis(false);
                pushIndSeries(key);
                labels.push({ text: IND_LABEL[key], topPct: rTop + 0.5, leftPct: LW + 1 });
                ai++;
                if (!isLast) {
                    handles.push({ id: `ind-${key}`, dir: 'h', posPct: rTop + h + GAP / 2, leftClipPct: LW });
                }
                rTop += h + GAP;
            });

        } else {
            // ── STACKED: candles no topo, indicadores abaixo ─────────────────
            // Normaliza todas as alturas para caber exatamente em [TOP, 100-BOTTOM]
            const available  = 100 - TOP - BOTTOM;
            const nGaps      = activeInds.length; // 1 gap após o main + 1 entre cada par de inds
            const forPanes   = Math.max(available - nGaps * GAP, (1 + activeInds.length) * MIN_IND);
            const rawMain    = Math.max(MIN_MAIN, sizes.mainH);
            const rawIndsArr = activeInds.map(k => Math.max(MIN_IND, sizes.indH[k] ?? 9));
            const rawTotal   = rawMain + rawIndsArr.reduce((a, b) => a + b, 0);
            const scale      = rawTotal > 0 ? forPanes / rawTotal : 1;
            const normMain   = rawMain * scale;
            const normInds   = rawIndsArr.map(h => h * scale);

            addGrid(`2%`, `2%`, TOP, normMain);
            addXAxis(activeInds.length === 0);
            addYAxis();
            pushMainSeries();
            labels.push({ text: symbol.replace('USDT', ''), topPct: TOP + 0.5, leftPct: 1.5 });
            ai++;

            let top = TOP + normMain + GAP;

            if (activeInds.length > 0) {
                handles.push({ id: 'main-ind', dir: 'h', posPct: TOP + normMain + GAP / 2 });
            }

            activeInds.forEach((key, i) => {
                const h      = normInds[i];
                const isLast = i === activeInds.length - 1;

                addGrid(`2%`, `2%`, top, h);
                addXAxis(isLast);
                addYAxis(false);
                pushIndSeries(key);
                labels.push({ text: IND_LABEL[key], topPct: top + 0.5, leftPct: 1.5 });
                ai++;

                if (!isLast) {
                    handles.push({ id: `ind-${key}`, dir: 'h', posPct: top + h + GAP / 2 });
                }
                top += h + GAP;
            });
        }

        return { grids, xAxes, yAxes, series, handles, labels };
    }, [data, ind, visibleIndicators, activeInds, sizes, splitView, backtestTrades, symbol, openTrades, closedTrades, liquidations]);

    // ── 5. Renderizar ECharts ────────────────────────────────────────────────
    // IMPORTANTE: separar atualização de dados vs layout para preservar zoom.
    const prevDataLen = useRef(0);

    useEffect(() => {
        const inst = chart.current;
        if (!inst || inst.isDisposed() || !data.length || !ind || !layout.grids.length) return;

        const isLayoutOnly = layoutOnlyUpdate.current;
        layoutOnlyUpdate.current = false;

        const option: any = {
            backgroundColor: 'transparent',
            animation: false,
            tooltip: {
                trigger: 'axis',
                axisPointer: { type: 'cross' },
                backgroundColor: 'rgba(10,10,14,0.92)',
                borderColor: '#2a2e39',
                textStyle: { color: '#eee', fontSize: 11 },
                appendToBody: true,
                confine: false,
            },
            axisPointer: { link: { xAxisIndex: 'all' } },
            grid:   layout.grids,
            xAxis:  layout.xAxes,
            yAxis:  layout.yAxes,
            series: layout.series,
        };

        if (!isLayoutOnly || prevDataLen.current !== data.length) {
            // Novos dados → reset completo + restaurar dataZoom
            option.dataZoom = [{
                type: 'inside',
                xAxisIndex: layout.xAxes.map((_, i) => i),
                start: 80, end: 100,
            }];
            inst.setOption(option, true);
            prevDataLen.current = data.length;
        } else {
            // Apenas layout mudou (resize) → preservar zoom
            inst.setOption(option, {
                replaceMerge: ['grid', 'xAxis', 'yAxis', 'series'],
                lazyUpdate: false,
            } as any);
        }
    }, [data, ind, layout]);

    // ── 6. Lógica de Resize ──────────────────────────────────────────────────
    const handleDelta = useCallback((id: string, dPct: number) => {
        layoutOnlyUpdate.current = true;

        setSizes(prev => {
            const next: PaneSizes = {
                ...prev,
                indH:      { ...prev.indH },
                splitIndH: { ...prev.splitIndH },
            };

            if (id === 'vsplit') {
                // Move divisor vertical esquerda/direita
                next.splitLeftW = Math.max(20, Math.min(80, prev.splitLeftW + dPct));

            } else if (id === 'main-ind') {
                // Move divisor principal/primeiro indicador
                const first = activeInds[0];
                const newMain = Math.max(MIN_MAIN, prev.mainH + dPct);
                if (first) {
                    const stolen = newMain - prev.mainH; // quanto o main cresceu
                    next.indH[first] = Math.max(MIN_IND, (prev.indH[first] ?? 12) - stolen);
                }
                next.mainH = newMain;

            } else if (id.startsWith('ind-')) {
                // Move divisor entre indicador[i] e indicador[i+1]
                const key  = id.replace('ind-', '') as IndKey;
                const idx  = activeInds.indexOf(key);
                const next1 = activeInds[idx + 1];
                const store = splitView ? 'splitIndH' : 'indH';

                if (next1) {
                    next[store][key]  = Math.max(MIN_IND, (prev[store][key]  ?? 12) + dPct);
                    next[store][next1] = Math.max(MIN_IND, (prev[store][next1] ?? 12) - dPct);
                }
            }

            saveSizes(next);
            return next;
        });
    }, [activeInds, splitView]);

    // Duplo clique num handle → reset ao tamanho padrão
    const handleDoubleClick = useCallback((id: string) => {
        layoutOnlyUpdate.current = true;
        setSizes(prev => {
            const next: PaneSizes = { ...DEFAULTS, indH: { ...DEFAULTS.indH }, splitIndH: { ...DEFAULTS.splitIndH } };
            // Preserva splitLeftW e splitIndH/indH não relacionados
            if (id !== 'vsplit')   next.splitLeftW = prev.splitLeftW;
            saveSizes(next);
            return next;
        });
    }, []);

    // ── Render ───────────────────────────────────────────────────────────────
    return (
        <div
            ref={containerRef}
            className="w-full h-full relative"
            style={{ userSelect: 'none', WebkitUserSelect: 'none' } as React.CSSProperties}
        >
            {/* Canvas ECharts */}
            <div ref={canvasRef} className="w-full h-full" />

            {/* Labels dos panes */}
            {layout.labels.map((l, i) => (
                <div
                    key={i}
                    style={{
                        position: 'absolute',
                        top: `${l.topPct}%`,
                        left: `calc(${l.leftPct}% + 6px)`,
                        pointerEvents: 'none',
                        zIndex: 10,
                        fontSize: 9,
                        fontWeight: 800,
                        color: '#3d4150',
                        textTransform: 'uppercase',
                        letterSpacing: '0.06em',
                        fontFamily: 'monospace',
                        lineHeight: 1,
                    }}
                >
                    {l.text}
                </div>
            ))}

            {/* Handles de resize */}
            {layout.handles.map(h => (
                <div key={h.id} onDoubleClick={() => handleDoubleClick(h.id)}>
                    <ResizeHandle
                        def={h}
                        containerRef={containerRef}
                        onDelta={pct => handleDelta(h.id, pct)}
                    />
                </div>
            ))}

            {/* Overlay de carregamento */}
            {loading && (
                <div className="absolute inset-0 bg-bg-panel z-40 flex items-center justify-center pointer-events-none">
                    <div className="w-5 h-5 border-2 border-border-strong border-t-[#C6FF00] rounded-full animate-spin opacity-70" />
                </div>
            )}
        </div>
    );
};

export default ProChart;
