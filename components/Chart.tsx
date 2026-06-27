import React, { useEffect, useRef, useState, useCallback, useMemo } from 'react';
import {
    createChart,
    ColorType,
    IChartApi,
    ISeriesApi,
    CrosshairMode,
    CandlestickData,
    HistogramData,
    UTCTimestamp,
    CandlestickSeries,
    HistogramSeries,
    LineSeries,
    LineData as ILineData,
    SeriesMarker,
    createSeriesMarkers,
    ISeriesMarkersPluginApi
} from 'lightweight-charts';
import { fetchHistoricalData, connectMarketStream } from '../services/binanceService';
import { CandleData, VolumeData } from '../types';
import {
    calculateBollingerBands,
    calculateRSI,
    calculateADX,
    calculateDidiIndex,
    calculateTRIX,
    calculateEMA,
    calculateStochasticRSI,
    calculateVolumeSMA,
    calculateOBV,
    calculateSRZones,
    SRZone,
} from '../utils/indicators';
import { SRZonePlugin, DEFAULT_ZONE_STYLE, type ZoneStyle } from './SRZonePlugin';
import MTFMiniChart from './MTFMiniChart';
import { TradeResult } from '../utils/signals';
import { TrackedTrade } from '../hooks/useTrackedTrades';
import { IPriceLine } from 'lightweight-charts';

export interface ChampionChartMarker {
    time: number;
    type: 'ENTRY_LONG' | 'ENTRY_SHORT' | 'EXIT_WIN' | 'EXIT_LOSS';
    price: number;
    pnl?: number;
    traderColor: string;
    label: string;
}

export interface SwingLevel {
    price: number;
    type: 'TOP' | 'BOTTOM';
    tf: string;
    touches: number;
    score: number;
}

interface ChartProps {
    symbol: string;
    interval: string;
    visibleIndicators: Set<string>;
    onSignalsUpdate: (signals: any[]) => void;
    onPriceUpdate: (price: number) => void;
    backtestTrades?: TradeResult[];
    drawingTool?: 'Cursor' | 'Fib' | 'Line' | 'Ruler' | 'NONE' | string;
    onDrawingComplete?: () => void;
    openTrades?: TrackedTrade[];
    closedTrades?: TrackedTrade[];
    onUpdateTrade?: (id: string, field: 'sl' | 'tp', newPrice: number) => void;
    splitView?: boolean;
    focusTrade?: TrackedTrade | null;
    focusTimestamp?: number | null;
    championMarkers?: ChampionChartMarker[];
    showTradeLines?: boolean;
    swingLevels?: SwingLevel[];
    // Multi-Timeframe mode: substitui o mainPanel esquerdo por 3 mini-charts empilhados
    mtfMode?: boolean;
    mtfTFs?: [string, string, string];
    onMtfTFChange?: (index: number, tf: string) => void;
}

// Cores das linhas de trade — mais visíveis
const TRADE_LINE_COLORS = {
    entry: { color: 'rgba(209, 212, 220, 0.9)', lineStyle: 2 as const, lineWidth: 2 as const },
    sl:    { color: 'rgba(242, 54, 69, 0.9)',   lineStyle: 2 as const, lineWidth: 2 as const },
    tp:    { color: 'rgba(8, 153, 129, 0.9)',   lineStyle: 2 as const, lineWidth: 2 as const },
};

const DEFAULT_PANE_HEIGHT = 100;

const COLORS = {
    BG: '#0a0b0d',
    GRID: 'rgba(31, 36, 44, 0.6)',
    TEXT: '#e8ecf2',
    UP: '#C6FF00',
    DOWN: '#a47bff',
    CYAN: '#4dd7e0',
    PURPLE: '#a47bff',
    GREEN: '#00c08a',
    WHITE: '#FFFFFF',
    ORANGE: '#ffa84a',
    PINK: '#ff4d6d'
};

const Chart: React.FC<ChartProps> = ({
    symbol, interval, visibleIndicators, onSignalsUpdate, onPriceUpdate,
    backtestTrades, drawingTool = 'NONE', onDrawingComplete = () => {},
    openTrades = [], closedTrades = [], onUpdateTrade, splitView = false,
    focusTimestamp, championMarkers = [], showTradeLines = true, swingLevels = [],
    mtfMode = false, mtfTFs = ['15m', '1h', '4h'], onMtfTFChange,
}) => {
    const [mainChartHeight, setMainChartHeight] = useState<number>(() => {
        try { const v = parseInt(localStorage.getItem('ziii_mainChartH') ?? ''); return isFinite(v) && v > 100 ? v : 380; } catch { return 380; }
    });
    const [showTradeMarkers, setShowTradeMarkers] = useState(true);
    const [paneHeights, setPaneHeights] = useState<Record<string, number>>(() => {
        const defaults = { 'Didi': DEFAULT_PANE_HEIGHT, 'ADX': DEFAULT_PANE_HEIGHT, 'RSI': DEFAULT_PANE_HEIGHT, 'TRIX': DEFAULT_PANE_HEIGHT, 'STOCH': DEFAULT_PANE_HEIGHT, 'OBV': DEFAULT_PANE_HEIGHT, 'BB': DEFAULT_PANE_HEIGHT, 'EMA20': DEFAULT_PANE_HEIGHT, 'EMA50': DEFAULT_PANE_HEIGHT };
        try { return { ...defaults, ...JSON.parse(localStorage.getItem('ziii_paneH') ?? '{}') }; } catch { return defaults; }
    });
    const [drawStart, setDrawStart] = useState<{ time: any, price: number, x: number, y: number } | null>(null);
    const [rulerResult, setRulerResult] = useState<{
        startPrice: number, endPrice: number, changePct: number,
        bars: number, diff: number, x: number, y: number
    } | null>(null);
    const [maximizedPane, setMaximizedPane] = useState<string | null>(null);
    const [seriesVersion, setSeriesVersion] = useState(0);
    type OverlayCoord = { entryY: number; slY: number; tpY: number; entryX: number };
    const [overlayCoords, setOverlayCoords] = useState<Record<string, OverlayCoord>>({});
    const [hoverLine, setHoverLine] = useState<'sl' | 'tp' | null>(null);
    const [isResizing, setIsResizing] = useState(false);
    const [data, setData] = useState<CandleData[]>([]);
    const [volData, setVolData] = useState<VolumeData[]>([]);
    const [isTransitioning, setIsTransitioning] = useState(false);
    const [candleCountdown, setCandleCountdown] = useState<string>('--:--');
    const [hoveredCandle, setHoveredCandle] = useState<{
        volume: number; volUsd: number; change: number; x: number; isUp: boolean;
    } | null>(null);

    const MaximizeIcon = () => <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3"><path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7" /></svg>;
    const MinimizeIcon = () => <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3"><path d="M4 14h6v6M20 10h-6V4M14 10l7-7M10 14l-7 7" /></svg>;

    const containerRef = useRef<HTMLDivElement>(null);
    const mainChartContainerRef = useRef<HTMLDivElement>(null);
    const didiChartContainerRef = useRef<HTMLDivElement>(null);
    const rsiChartContainerRef = useRef<HTMLDivElement>(null);
    const adxChartContainerRef = useRef<HTMLDivElement>(null);
    const trixChartContainerRef = useRef<HTMLDivElement>(null);
    const stochChartContainerRef = useRef<HTMLDivElement>(null);
    const obvChartContainerRef = useRef<HTMLDivElement>(null);

    const mainChartRef = useRef<IChartApi | null>(null);
    const rsiChartRef = useRef<IChartApi | null>(null);
    const adxChartRef = useRef<IChartApi | null>(null);
    const didiChartRef = useRef<IChartApi | null>(null);
    const trixChartRef = useRef<IChartApi | null>(null);
    const stochChartRef = useRef<IChartApi | null>(null);
    const obvChartRef = useRef<IChartApi | null>(null);

    const candleSeriesRef = useRef<ISeriesApi<"Candlestick"> | null>(null);
    const volumeSeriesRef = useRef<ISeriesApi<"Histogram"> | null>(null);
    const fibLinesRef = useRef<any[]>([]);
    const tradeLinesRef = useRef<Map<string, { entry: IPriceLine; sl: IPriceLine; tp: IPriceLine }>>(new Map());
    const swingLinesRef = useRef<IPriceLine[]>([]);
    const markersPluginRef = useRef<ISeriesMarkersPluginApi<UTCTimestamp> | null>(null);
    const dragRef = useRef<{ tradeId: string; field: 'sl' | 'tp'; line: IPriceLine } | null>(null);
    const bbUpperRef = useRef<ISeriesApi<"Line"> | null>(null);
    const bbLowerRef = useRef<ISeriesApi<"Line"> | null>(null);
    const ema20Ref = useRef<ISeriesApi<"Line"> | null>(null);
    const ema50Ref = useRef<ISeriesApi<"Line"> | null>(null);
    const rsiSeriesRef = useRef<ISeriesApi<"Line"> | null>(null);
    const adxSeriesRef = useRef<ISeriesApi<"Line"> | null>(null);
    const diPlusSeriesRef = useRef<ISeriesApi<"Line"> | null>(null);
    const diMinusSeriesRef = useRef<ISeriesApi<"Line"> | null>(null);
    const didiShortRef = useRef<ISeriesApi<"Line"> | null>(null);
    const didiLongRef = useRef<ISeriesApi<"Line"> | null>(null);
    const trixLineRef = useRef<ISeriesApi<"Line"> | null>(null);
    const trixSignalRef = useRef<ISeriesApi<"Line"> | null>(null);
    const stochKRef = useRef<ISeriesApi<"Line"> | null>(null);
    const stochDRef = useRef<ISeriesApi<"Line"> | null>(null);
    const obvSeriesRef = useRef<ISeriesApi<"Line"> | null>(null);

    // Rastreia se os dados atuais são de uma carga inicial (símbolo/intervalo mudou)
    const isInitialLoadRef = useRef(true);
    const prevSymbolIntervalRef = useRef(`${symbol}_${interval}`);
    // Rastreia se o usuário está na borda direita (para auto-scroll no WS live)
    const isAtRightEdgeRef = useRef(true);
    // Plugin de zonas S/R (lightweight-charts ISeriesPrimitive)
    const srZonePluginRef = useRef<SRZonePlugin | null>(null);
    const [activeZones, setActiveZones] = useState<SRZone[]>([]);
    const [insideZone, setInsideZone] = useState<SRZone | null>(null);
    const [zoneStyle, setZoneStyle] = useState<ZoneStyle>({ ...DEFAULT_ZONE_STYLE });
    const [showZoneSettings, setShowZoneSettings] = useState(false);

    // ── FIX #1: Refs para drawingTool/drawStart/data — lidos dentro dos handlers
    // sem precisar de deps no useEffect do chart, evitando recriação do chart
    const drawingToolRef = useRef(drawingTool);
    const drawStartRef = useRef(drawStart);
    const onDrawingCompleteRef = useRef(onDrawingComplete);
    const dataRef = useRef(data);
    const volDataRef = useRef(volData);
    useEffect(() => { drawingToolRef.current = drawingTool; }, [drawingTool]);
    useEffect(() => { drawStartRef.current = drawStart; }, [drawStart]);
    useEffect(() => { onDrawingCompleteRef.current = onDrawingComplete; }, [onDrawingComplete]);
    useEffect(() => { dataRef.current = data; }, [data]);
    useEffect(() => { volDataRef.current = volData; }, [volData]);

    const updateOverlayCoords = useCallback(() => {
        if (!mainChartRef.current || !candleSeriesRef.current) return;
        const chart = mainChartRef.current;
        const series = candleSeriesRef.current;

        const temp: Record<string, { entryY: number, slY: number, tpY: number, entryX: number }> = {};
        const symbolTrades = openTrades.filter(t => t.symbol === symbol && t.status === 'OPEN');

        symbolTrades.forEach(trade => {
            const entryY = series.priceToCoordinate(trade.entryPrice);
            const slY = series.priceToCoordinate(trade.sl);
            const tpY = series.priceToCoordinate(trade.tp);

            const entryTimeSec = Math.floor(trade.entryTime / 1000) as UTCTimestamp;
            let entryX = chart.timeScale().timeToCoordinate(entryTimeSec);

            if (entryX === null || entryX < 0) {
                entryX = 0;
            }

            if (entryY !== null && slY !== null && tpY !== null) {
                temp[trade.id] = { entryY, slY, tpY, entryX };
            }
        });

        setOverlayCoords(temp);
    }, [openTrades, symbol]);

    useEffect(() => {
        updateOverlayCoords();
    }, [data, updateOverlayCoords]);

    // ── FIX #2: Resize handlers estáveis — usam refs para evitar stale closure
    const resizingRef = useRef<{ id: string | null, startY: number, startHeight: number }>({ id: null, startY: 0, startHeight: 0 });
    const mainChartHeightRef = useRef(mainChartHeight);
    const paneHeightsRef = useRef(paneHeights);
    useEffect(() => {
        mainChartHeightRef.current = mainChartHeight;
        try { localStorage.setItem('ziii_mainChartH', String(mainChartHeight)); } catch {}
    }, [mainChartHeight]);
    useEffect(() => {
        paneHeightsRef.current = paneHeights;
        try { localStorage.setItem('ziii_paneH', JSON.stringify(paneHeights)); } catch {}
    }, [paneHeights]);

    const handleMouseMove = useCallback((e: MouseEvent) => {
        if (!resizingRef.current.id) return;
        const delta = resizingRef.current.id === 'MAIN'
            ? e.clientY - resizingRef.current.startY
            : resizingRef.current.startY - e.clientY;
        const minH = resizingRef.current.id === 'MAIN' ? 200 : 50;
        const maxH = resizingRef.current.id === 'MAIN' ? 800 : 400;
        const newH = Math.max(minH, Math.min(maxH, resizingRef.current.startHeight + delta));
        if (resizingRef.current.id === 'MAIN') {
            setMainChartHeight(newH);
        } else {
            const id = resizingRef.current.id!;
            setPaneHeights(prev => ({ ...prev, [id]: newH }));
        }
    }, []); // deps vazias — usa refs para ler valores atuais

    const handleMouseUp = useCallback(() => {
        resizingRef.current.id = null;
        setIsResizing(false);
        document.body.style.cursor = 'default';
        document.body.style.userSelect = 'auto';
        document.removeEventListener('mousemove', handleMouseMove);
        document.removeEventListener('mouseup', handleMouseUp);
        window.dispatchEvent(new Event('resize'));
    }, [handleMouseMove]);

    const handleMouseDown = useCallback((e: React.MouseEvent, id: string) => {
        e.preventDefault();
        const startHeight = id === 'MAIN' ? mainChartHeightRef.current : (paneHeightsRef.current[id] || DEFAULT_PANE_HEIGHT);
        resizingRef.current = { id, startY: e.clientY, startHeight };
        setIsResizing(true);
        document.body.style.cursor = 'row-resize';
        document.body.style.userSelect = 'none';
        document.addEventListener('mousemove', handleMouseMove);
        document.addEventListener('mouseup', handleMouseUp);
    }, [handleMouseMove, handleMouseUp]);

    useEffect(() => {
        setTimeout(() => window.dispatchEvent(new Event('resize')), 100);
    }, [maximizedPane]);

    const safeData = (data: any[]) => {
        return data.filter(d =>
            d !== null && d !== undefined &&
            typeof d.time === 'number' && !isNaN(d.time) &&
            d.value !== undefined && d.value !== null &&
            typeof d.value === 'number' && !isNaN(d.value) && isFinite(d.value)
        );
    };

    const indicatorsData = useMemo(() => {
        if (data.length === 0) return null;
        return {
            bb:     visibleIndicators.has('BB')    ? calculateBollingerBands(data, 20, 2) : null,
            ema20:  visibleIndicators.has('EMA20') ? calculateEMA(data.map(d => d.close), 20) : null,
            ema50:  visibleIndicators.has('EMA50') ? calculateEMA(data.map(d => d.close), 50) : null,
            rsi:    visibleIndicators.has('RSI')   ? calculateRSI(data, 14) : null,
            adx:    visibleIndicators.has('ADX')   ? calculateADX(data, 14) : null,
            didi:   visibleIndicators.has('Didi')  ? calculateDidiIndex(data) : null,
            trix:   visibleIndicators.has('TRIX')  ? calculateTRIX(data, 9, 4) : null,
            stoch:  visibleIndicators.has('STOCH') ? calculateStochasticRSI(data, 14, 14, 3, 3) : null,
            obv:    visibleIndicators.has('OBV')   ? calculateOBV(data) : null,
            volSMA: calculateVolumeSMA(volData, 20)
        };
    }, [data, volData, visibleIndicators]);

    // ── 1. FETCH + WEBSOCKET ───────────────────────────────────────────────────
    useEffect(() => {
        let connection: { close: () => void } | null = null;
        let cancelled = false;
        // Marca que o próximo setData é uma carga inicial (não update de WS)
        const key = `${symbol}_${interval}`;
        if (prevSymbolIntervalRef.current !== key) {
            isInitialLoadRef.current = true;
            prevSymbolIntervalRef.current = key;
            // Detach plugin ao trocar símbolo/TF para evitar zonas antigas
            if (srZonePluginRef.current && candleSeriesRef.current) {
                try { (candleSeriesRef.current as any).detachPrimitive(srZonePluginRef.current); } catch {}
                srZonePluginRef.current = null;
            }
            setActiveZones([]);
            setInsideZone(null);
        }
        // Não limpa os dados antigos — mantém o gráfico visível enquanto os novos carregam.
        // Isso elimina o flash de tela branca na troca de TF/símbolo.
        // Os dados antigos ficam visíveis com dim (opacity via CSS no container).
        setIsTransitioning(true);

        const loadData = async () => {
            try {
                const { candles, volume } = await fetchHistoricalData(symbol, interval);
                if (cancelled) return;
                const cleanCandles = candles.filter(d =>
                    typeof d.time === 'number' && !isNaN(d.time) &&
                    typeof d.open === 'number' && !isNaN(d.open) &&
                    typeof d.close === 'number' && !isNaN(d.close)
                );
                const cleanVolume = volume.filter(d =>
                    typeof d.time === 'number' && !isNaN(d.time) &&
                    typeof d.value === 'number' && !isNaN(d.value)
                );
                setData(cleanCandles);
                setVolData(cleanVolume);
                setIsTransitioning(false);
                if (cleanCandles.length > 0) onPriceUpdate(cleanCandles[cleanCandles.length - 1].close);

                connection = connectMarketStream(symbol, interval, (newCandle, newVolume) => {
                    if (cancelled) return;
                    if (!newCandle || isNaN(newCandle.close) || isNaN(newCandle.time)) return;
                    onPriceUpdate(newCandle.close);
                    setData(prev => {
                        if (prev.length === 0) return [newCandle];
                        const last = prev[prev.length - 1];
                        if (newCandle.time >= last.time) {
                            const isNew = Math.abs(newCandle.time - last.time) >= 1;
                            // Auto-scroll se o usuário está na borda direita (comportamento TradingView)
                            if (isNew && isAtRightEdgeRef.current && mainChartRef.current) {
                                requestAnimationFrame(() => {
                                    mainChartRef.current?.timeScale().scrollToRealTime();
                                });
                            }
                            if (!isNew) {
                                const copy = [...prev]; copy[prev.length - 1] = newCandle; return copy;
                            } else { return [...prev, newCandle]; }
                        }
                        return prev;
                    });
                    setVolData(prev => {
                        if (prev.length === 0) return [newVolume];
                        const last = prev[prev.length - 1];
                        if (newVolume.time >= last.time) {
                            if (Math.abs(newVolume.time - last.time) < 1) {
                                const copy = [...prev]; copy[prev.length - 1] = newVolume; return copy;
                            } else { return [...prev, newVolume]; }
                        }
                        return prev;
                    });
                });
            } catch (e) {
                if (!cancelled) console.error('Failed to load data', e);
            }
        };
        loadData();
        return () => { cancelled = true; if (connection) connection.close(); };
    }, [symbol, interval]);

    // ── CANDLE COUNTDOWN ─────────────────────────────────────────────────────────
    useEffect(() => {
        const INTERVAL_SECONDS: Record<string, number> = {
            '1m': 60, '3m': 180, '5m': 300, '15m': 900, '30m': 1800,
            '1h': 3600, '2h': 7200, '4h': 14400, '6h': 21600, '8h': 28800,
            '12h': 43200, '1d': 86400, '3d': 259200, '1w': 604800,
        };
        const intervalSec = INTERVAL_SECONDS[interval] ?? 3600;
        const tick = () => {
            const now = Math.floor(Date.now() / 1000);
            const candleStart = Math.floor(now / intervalSec) * intervalSec;
            const remaining = intervalSec - (now - candleStart);
            const h = Math.floor(remaining / 3600);
            const m = Math.floor((remaining % 3600) / 60);
            const s = remaining % 60;
            const str = h > 0
                ? `${h}h ${String(m).padStart(2, '0')}m`
                : `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
            setCandleCountdown(str);
        };
        tick();
        const id = setInterval(tick, 1000);
        return () => clearInterval(id);
    }, [interval]);

    // ── 2. CHART INIT — deps [] — só cria/destrói na montagem/desmontagem ──────
    // FIX #3: drawingTool e drawStart REMOVIDOS das deps.
    // Os valores são lidos via refs (drawingToolRef, drawStartRef) dentro do handler.
    useEffect(() => {
        if (!mainChartContainerRef.current) return;

        const chart = createChart(mainChartContainerRef.current, {
            layout: { background: { type: ColorType.Solid, color: 'transparent' }, textColor: COLORS.TEXT, fontFamily: 'Inter' },
            grid: { vertLines: { color: COLORS.GRID }, horzLines: { color: COLORS.GRID } },
            width: mainChartContainerRef.current.clientWidth,
            height: mainChartContainerRef.current.clientHeight,
            timeScale: { borderColor: COLORS.GRID, timeVisible: true, secondsVisible: false },
            rightPriceScale: { borderColor: COLORS.GRID, minimumWidth: 75, autoScale: true, scaleMargins: { top: 0.1, bottom: 0.1 } },
            crosshair: { mode: CrosshairMode.Normal },
            handleScroll: { mouseWheel: true, pressedMouseMove: true, horzTouchDrag: true, vertTouchDrag: true },
            handleScale: { mouseWheel: true, pinch: true, axisPressedMouseMove: { time: true, price: true } },
        });

        mainChartRef.current = chart;

        candleSeriesRef.current = chart.addSeries(CandlestickSeries, {
            upColor: COLORS.UP, downColor: COLORS.DOWN,
            borderVisible: false, wickUpColor: COLORS.UP, wickDownColor: COLORS.DOWN,
        });
        setSeriesVersion(v => v + 1);

        volumeSeriesRef.current = chart.addSeries(HistogramSeries, { priceFormat: { type: 'volume' }, priceScaleId: '' });
        volumeSeriesRef.current.priceScale().applyOptions({ scaleMargins: { top: 0.8, bottom: 0 } });

        bbUpperRef.current = chart.addSeries(LineSeries, { color: COLORS.CYAN, lineWidth: 1, visible: false, lineStyle: 0, priceLineVisible: false, lastValueVisible: false });
        bbLowerRef.current = chart.addSeries(LineSeries, { color: COLORS.CYAN, lineWidth: 1, visible: false, lineStyle: 0, priceLineVisible: false, lastValueVisible: false });
        ema20Ref.current = chart.addSeries(LineSeries, { color: COLORS.CYAN, lineWidth: 2, visible: false, priceLineVisible: false, lastValueVisible: false });
        ema50Ref.current = chart.addSeries(LineSeries, { color: COLORS.ORANGE, lineWidth: 2, visible: false, priceLineVisible: false, lastValueVisible: false });

        const resizeObserver = new ResizeObserver((entries) => {
            if (entries.length === 0 || !entries[0].target) return;
            window.requestAnimationFrame(() => {
                if (!mainChartRef.current || !mainChartContainerRef.current) return;
                const { width, height } = entries[0].contentRect;
                if (width > 0 && height > 0) {
                    mainChartRef.current.applyOptions({ width, height });
                    updateOverlayCoords();
                }
            });
        });
        resizeObserver.observe(mainChartContainerRef.current);

        const ts = chart.timeScale();
        ts.subscribeVisibleLogicalRangeChange(updateOverlayCoords);

        // Click handler lê drawingTool/drawStart via REFS — não fecha sobre state
        chart.subscribeClick((param) => {
            if (!param.point || !param.time || !candleSeriesRef.current) return;
            const tool = drawingToolRef.current;
            const start = drawStartRef.current;

            if (tool === 'Trash' || tool === 'TRASH') {
                fibLinesRef.current.forEach(l => candleSeriesRef.current?.removePriceLine(l));
                fibLinesRef.current = [];
                setRulerResult(null); setDrawStart(null);
                onDrawingCompleteRef.current();
                return;
            }
            if (tool === 'NONE' || tool === 'Cursor') { setRulerResult(null); return; }

            const price = candleSeriesRef.current.coordinateToPrice(param.point.y);
            if (!price) return;

            if (!start) {
                setDrawStart({ time: param.time, price, x: param.point.x, y: param.point.y });
                setRulerResult(null);
            } else {
                if (tool === 'Fib' || tool === 'FIB') {
                    const diff = price - start.price;
                    const levels = [0, 0.382, 0.5, 0.618, 1];
                    fibLinesRef.current.forEach(l => candleSeriesRef.current?.removePriceLine(l));
                    fibLinesRef.current = [];
                    levels.forEach(level => {
                        const lp = start.price + (diff * level);
                        const line = candleSeriesRef.current?.createPriceLine({
                            price: lp, color: level === 0.618 || level === 0.5 ? '#C6FF00' : '#00E5FF',
                            lineWidth: level === 0.5 ? 2 : 1, lineStyle: 0,
                            axisLabelVisible: true, title: `Fib ${(level * 100).toFixed(1)}%`,
                        });
                        if (line) fibLinesRef.current.push(line);
                    });
                } else if (tool === 'Ruler' || tool === 'RULER') {
                    const changePct = ((price - start.price) / start.price) * 100;
                    const d = dataRef.current;
                    const si = d.findIndex(c => c.time === start.time);
                    const ei = d.findIndex(c => c.time === param.time);
                    setRulerResult({
                        startPrice: start.price, endPrice: price, changePct,
                        bars: (ei !== -1 && si !== -1) ? Math.abs(ei - si) : 0,
                        diff: price - start.price, x: param.point.x, y: param.point.y
                    });
                }
                setDrawStart(null);
                onDrawingCompleteRef.current();
            }
        });

        // Hover: mostra volume em $ da candle sob o cursor
        chart.subscribeCrosshairMove((param) => {
            if (!param.point || !param.time) { setHoveredCandle(null); return; }
            const d = dataRef.current;
            const t = param.time as number;
            const candle = d.find(c => c.time === t);
            if (!candle) { setHoveredCandle(null); return; }
            const volume = candle.volume ?? 0;
            setHoveredCandle({
                volume,
                volUsd: volume * candle.close,
                change: candle.open !== 0 ? ((candle.close - candle.open) / candle.open) * 100 : 0,
                x: param.point.x,
                isUp: candle.close >= candle.open,
            });
        });

        return () => {
            setHoveredCandle(null);
            resizeObserver.disconnect();
            ts.unsubscribeVisibleLogicalRangeChange(updateOverlayCoords);
            tradeLinesRef.current.clear();
            dragRef.current = null;
            try { markersPluginRef.current?.detach(); } catch { /* já destruída */ }
            markersPluginRef.current = null;
            if (mainChartRef.current) { mainChartRef.current.remove(); mainChartRef.current = null; }
            candleSeriesRef.current = null;
        };
    }, []); // ← DEPS VAZIAS: chart só cria/destrói na montagem/desmontagem

    // ── TRADE MARKERS ─────────────────────────────────────────────────────────
    useEffect(() => {
        const series = candleSeriesRef.current;
        if (!series || data.length === 0) return;
        if (markersPluginRef.current) {
            try {
                if (markersPluginRef.current.getSeries() !== series) {
                    markersPluginRef.current.detach(); markersPluginRef.current = null;
                }
            } catch { markersPluginRef.current = null; }
        }
        if (!showTradeMarkers) { markersPluginRef.current?.setMarkers([]); return; }

        const markers: SeriesMarker<UTCTimestamp>[] = [];
        const symbolTrades = [...openTrades, ...closedTrades].filter(t => t.symbol === symbol);
        symbolTrades.forEach(t => {
            const entryTime = Math.floor(t.entryTime / 1000) as UTCTimestamp;
            markers.push({ time: entryTime, position: t.type === 'BUY' ? 'belowBar' : 'aboveBar', color: t.type === 'BUY' ? COLORS.UP : COLORS.DOWN, shape: t.type === 'BUY' ? 'arrowUp' : 'arrowDown', text: `${t.type} @ ${t.entryPrice.toFixed(2)}`, size: 1 });
            if ((t.status === 'WIN' || t.status === 'LOSS' || t.status === 'MANUAL_CLOSE') && t.exitTime && t.exitPrice) {
                const exitTime = Math.floor(t.exitTime / 1000) as UTCTimestamp;
                markers.push({ time: exitTime, position: t.type === 'BUY' ? 'aboveBar' : 'belowBar', color: t.pnlPercent > 0 ? '#089981' : '#F23645', shape: t.pnlPercent > 0 ? 'circle' : 'square', text: `${t.status} @ ${t.exitPrice.toFixed(2)} (${t.pnlPercent.toFixed(1)}%)`, size: 1 });
            }
        });
        // Champion trader markers
        championMarkers.forEach(cm => {
            const t = Math.floor(cm.time / 1000) as UTCTimestamp;
            const isEntry = cm.type === 'ENTRY_LONG' || cm.type === 'ENTRY_SHORT';
            const isLong = cm.type === 'ENTRY_LONG';
            const isWin = cm.type === 'EXIT_WIN';
            markers.push({
                time: t,
                position: (isEntry ? (isLong ? 'belowBar' : 'aboveBar') : (isWin ? 'aboveBar' : 'belowBar')),
                color: cm.traderColor,
                shape: isEntry ? (isLong ? 'arrowUp' : 'arrowDown') : 'circle',
                text: cm.label,
                size: 1,
            });
        });
        markers.sort((a, b) => (a.time as number) - (b.time as number));
        const uniqueMarkers: SeriesMarker<UTCTimestamp>[] = [];
        const seenTimes = new Set<number>();
        markers.forEach(m => { if (!seenTimes.has(m.time as number)) { uniqueMarkers.push(m); seenTimes.add(m.time as number); } });
        if (!markersPluginRef.current) {
            markersPluginRef.current = createSeriesMarkers(series, uniqueMarkers);
        } else {
            markersPluginRef.current.setMarkers(uniqueMarkers);
        }
    }, [openTrades, closedTrades, championMarkers, symbol, showTradeMarkers, data.length, seriesVersion]);

    // ── FOCUS TIMESTAMP — scroll chart to show a specific candle ────────────────
    useEffect(() => {
        if (!focusTimestamp || !mainChartRef.current || data.length === 0) return;
        const targetTime = Math.floor(focusTimestamp / 1000) as UTCTimestamp;
        const from = (targetTime - 60 * 50) as UTCTimestamp;
        const to = (targetTime + 60 * 100) as UTCTimestamp;
        try { mainChartRef.current.timeScale().setVisibleRange({ from, to }); } catch { }
    }, [focusTimestamp, data.length]);

    // ── TRADE PRICE LINES ─────────────────────────────────────────────────────
    useEffect(() => {
        const series = candleSeriesRef.current;
        if (!series) return;

        // Remove all lines when hidden
        if (!showTradeLines) {
            tradeLinesRef.current.forEach((lines) => {
                try { series.removePriceLine(lines.entry); } catch {}
                try { series.removePriceLine(lines.sl); } catch {}
                try { series.removePriceLine(lines.tp); } catch {}
            });
            tradeLinesRef.current.clear();
            return;
        }

        const symbolTrades = openTrades.filter(t => t.symbol === symbol && t.status === 'OPEN');
        const activeIds = new Set(symbolTrades.map(t => t.id));
        tradeLinesRef.current.forEach((lines, id) => {
            if (!activeIds.has(id)) {
                try { series.removePriceLine(lines.entry); } catch {}
                try { series.removePriceLine(lines.sl); } catch {}
                try { series.removePriceLine(lines.tp); } catch {}
                tradeLinesRef.current.delete(id);
            }
        });
        symbolTrades.forEach((trade, idx) => {
            const suffix = symbolTrades.length > 1 ? ` #${idx + 1}` : '';
            const dir = trade.type === 'BUY' ? '▲' : '▼';
            const existing = tradeLinesRef.current.get(trade.id);
            if (existing) {
                existing.entry.applyOptions({ price: trade.entryPrice });
                existing.sl.applyOptions({ price: trade.sl });
                existing.tp.applyOptions({ price: trade.tp });
            } else {
                const entry = series.createPriceLine({ price: trade.entryPrice, color: TRADE_LINE_COLORS.entry.color, lineWidth: TRADE_LINE_COLORS.entry.lineWidth, lineStyle: TRADE_LINE_COLORS.entry.lineStyle, axisLabelVisible: true, title: `${dir} ENTRADA${suffix}` });
                const sl    = series.createPriceLine({ price: trade.sl,         color: TRADE_LINE_COLORS.sl.color,    lineWidth: TRADE_LINE_COLORS.sl.lineWidth,    lineStyle: TRADE_LINE_COLORS.sl.lineStyle,    axisLabelVisible: true, title: `✋ SL${suffix}` });
                const tp    = series.createPriceLine({ price: trade.tp,         color: TRADE_LINE_COLORS.tp.color,    lineWidth: TRADE_LINE_COLORS.tp.lineWidth,    lineStyle: TRADE_LINE_COLORS.tp.lineStyle,    axisLabelVisible: true, title: `🎯 TP${suffix}` });
                tradeLinesRef.current.set(trade.id, { entry, sl, tp });
            }
        });
    }, [openTrades, symbol, seriesVersion, showTradeLines]);

    // ── SWING LEVELS ──────────────────────────────────────────────────────────
    useEffect(() => {
        const series = candleSeriesRef.current;
        if (!series) return;

        // Remove previous lines
        swingLinesRef.current.forEach(l => { try { series.removePriceLine(l); } catch {} });
        swingLinesRef.current = [];

        if (!swingLevels || swingLevels.length === 0) return;

        for (const lvl of swingLevels) {
            const isTop = lvl.type === 'TOP';
            const strong = lvl.score >= 75;
            const color = isTop
                ? (strong ? 'rgba(242,54,69,0.85)' : 'rgba(242,54,69,0.50)')
                : (strong ? 'rgba(198,255,0,0.85)'  : 'rgba(38,166,154,0.60)')
            const arrow = isTop ? '▲' : '▼'
            const title = `${arrow} ${lvl.tf} ${lvl.touches}×`
            const line = series.createPriceLine({
                price: lvl.price,
                color,
                lineWidth: strong ? 2 : 1,
                lineStyle: strong ? 3 : 2,
                axisLabelVisible: true,
                title,
            });
            swingLinesRef.current.push(line);
        }
    }, [swingLevels, seriesVersion]);

    // ── DRAG SL/TP ────────────────────────────────────────────────────────────
    useEffect(() => {
        const container = mainChartContainerRef.current;
        if (!container) return;
        const THRESHOLD = 7;
        const getLineY = (price: number): number | null => {
            const y = candleSeriesRef.current?.priceToCoordinate(price);
            return (y == null || isNaN(y as number)) ? null : y as number;
        };
        const findNearestDraggableLine = (mouseY: number) => {
            for (const [tradeId, lines] of tradeLinesRef.current) {
                const trade = openTrades.find(t => t.id === tradeId);
                if (!trade) continue;
                const slY = getLineY(trade.sl);
                const tpY = getLineY(trade.tp);
                if (slY !== null && Math.abs(mouseY - slY) < THRESHOLD) return { tradeId, field: 'sl' as const, line: lines.sl };
                if (tpY !== null && Math.abs(mouseY - tpY) < THRESHOLD) return { tradeId, field: 'tp' as const, line: lines.tp };
            }
            return null;
        };
        const onMouseMove = (e: MouseEvent) => {
            const rect = container.getBoundingClientRect();
            const mouseY = e.clientY - rect.top;
            if (dragRef.current) {
                const newPrice = candleSeriesRef.current?.coordinateToPrice(mouseY);
                if (newPrice != null) {
                    dragRef.current.line.applyOptions({ price: newPrice as number });
                    
                    const id = dragRef.current.tradeId;
                    const field = dragRef.current.field;
                    setOverlayCoords(prev => {
                        const existing = prev[id];
                        if (!existing) return prev;
                        return {
                            ...prev,
                            [id]: {
                                ...existing,
                                [field === 'sl' ? 'slY' : 'tpY']: mouseY
                            }
                        };
                    });
                }
                return;
            }
            const near = findNearestDraggableLine(mouseY);
            container.style.cursor = near ? 'ns-resize' : '';
            setHoverLine(near ? near.field : null);
        };
        const onMouseDown = (e: MouseEvent) => {
            if (drawingToolRef.current !== 'NONE' && drawingToolRef.current !== 'Cursor') return;
            const rect = container.getBoundingClientRect();
            const mouseY = e.clientY - rect.top;
            const near = findNearestDraggableLine(mouseY);
            if (near) { dragRef.current = near; container.style.cursor = 'ns-resize'; e.stopPropagation(); e.preventDefault(); }
        };
        const onMouseUp = (e: MouseEvent) => {
            if (!dragRef.current) return;
            const rect = container.getBoundingClientRect();
            const mouseY = e.clientY - rect.top;
            const newPrice = candleSeriesRef.current?.coordinateToPrice(mouseY);
            if (newPrice != null && onUpdateTrade) onUpdateTrade(dragRef.current.tradeId, dragRef.current.field, newPrice as number);
            dragRef.current = null; container.style.cursor = '';
        };
        const onMouseLeave = () => { if (dragRef.current) { dragRef.current = null; container.style.cursor = ''; } };
        container.addEventListener('mousemove', onMouseMove);
        container.addEventListener('mousedown', onMouseDown);
        container.addEventListener('mouseup', onMouseUp);
        container.addEventListener('mouseleave', onMouseLeave);
        return () => {
            container.removeEventListener('mousemove', onMouseMove);
            container.removeEventListener('mousedown', onMouseDown);
            container.removeEventListener('mouseup', onMouseUp);
            container.removeEventListener('mouseleave', onMouseLeave);
        };
    }, [openTrades, onUpdateTrade]);

    const manageSubChart = (
        id: string, containerRef: React.RefObject<HTMLDivElement | null>,
        chartRef: React.MutableRefObject<IChartApi | null>,
        initFn: (chart: IChartApi) => void, cleanupFn: () => void, height: number
    ) => {
        if (visibleIndicators.has(id) && containerRef.current) {
            if (!chartRef.current) {
                // clientWidth can be 0 when the div was just mounted — use fallback
                const w = containerRef.current.clientWidth
                    || containerRef.current.getBoundingClientRect().width
                    || 300;
                const chart = createChart(containerRef.current, {
                    layout: { background: { type: ColorType.Solid, color: 'transparent' }, textColor: COLORS.TEXT, fontFamily: 'Inter' },
                    grid: { vertLines: { color: COLORS.GRID }, horzLines: { color: COLORS.GRID } },
                    width: w, height,
                    timeScale: { visible: false },
                    rightPriceScale: { borderColor: COLORS.GRID, minimumWidth: 75, autoScale: true },
                    crosshair: { mode: CrosshairMode.Normal },
                });
                chartRef.current = chart; initFn(chart);
                // Fix width after browser layout is complete
                requestAnimationFrame(() => {
                    if (chartRef.current && containerRef.current) {
                        const realW = containerRef.current.clientWidth || containerRef.current.getBoundingClientRect().width;
                        if (realW > 0 && Math.abs(realW - w) > 2) chartRef.current.applyOptions({ width: realW });
                    }
                });
            } else {
                chartRef.current.applyOptions({ height, width: containerRef.current.clientWidth });
            }
        } else if (!visibleIndicators.has(id) && chartRef.current) {
            chartRef.current.remove(); chartRef.current = null; cleanupFn();
        }
    };

    useEffect(() => {
        manageSubChart('RSI', rsiChartContainerRef, rsiChartRef,
            (chart) => {
                rsiSeriesRef.current = chart.addSeries(LineSeries, { color: COLORS.PINK, lineWidth: 2, priceLineVisible: false, lastValueVisible: false });
                rsiSeriesRef.current.createPriceLine({ price: 70, color: '#666', lineWidth: 1, lineStyle: 2, axisLabelVisible: false, title: '' });
                rsiSeriesRef.current.createPriceLine({ price: 30, color: '#666', lineWidth: 1, lineStyle: 2, axisLabelVisible: false, title: '' });
            }, () => { rsiSeriesRef.current = null; }, paneHeights['RSI']);
        manageSubChart('ADX', adxChartContainerRef, adxChartRef,
            (chart) => {
                adxSeriesRef.current = chart.addSeries(LineSeries, { color: COLORS.WHITE, lineWidth: 2, priceLineVisible: false, lastValueVisible: false });
                diPlusSeriesRef.current = chart.addSeries(LineSeries, { color: COLORS.GREEN, lineWidth: 1, priceLineVisible: false, lastValueVisible: false });
                diMinusSeriesRef.current = chart.addSeries(LineSeries, { color: COLORS.PURPLE, lineWidth: 1, priceLineVisible: false, lastValueVisible: false });
                adxSeriesRef.current.createPriceLine({ price: 20, color: '#444', lineWidth: 1, lineStyle: 2, axisLabelVisible: false, title: '' });
                adxSeriesRef.current.createPriceLine({ price: 25, color: 'rgba(198, 255, 0, 0.2)', lineWidth: 1, lineStyle: 2, axisLabelVisible: true, title: 'STRONG' });
                adxSeriesRef.current.createPriceLine({ price: 50, color: '#F23645', lineWidth: 1, lineStyle: 2, axisLabelVisible: false, title: '' });
            }, () => { adxSeriesRef.current = null; diPlusSeriesRef.current = null; diMinusSeriesRef.current = null; }, paneHeights['ADX']);
        manageSubChart('Didi', didiChartContainerRef, didiChartRef,
            (chart) => {
                didiShortRef.current = chart.addSeries(LineSeries, { color: COLORS.CYAN, lineWidth: 2, priceLineVisible: false, lastValueVisible: false });
                didiLongRef.current = chart.addSeries(LineSeries, { color: COLORS.PURPLE, lineWidth: 2, priceLineVisible: false, lastValueVisible: false });
                didiShortRef.current.createPriceLine({ price: 0, color: '#666', lineWidth: 1, lineStyle: 2, axisLabelVisible: false, title: '' });
            }, () => { didiShortRef.current = null; didiLongRef.current = null; }, paneHeights['Didi']);
        manageSubChart('TRIX', trixChartContainerRef, trixChartRef,
            (chart) => {
                trixLineRef.current = chart.addSeries(LineSeries, { color: COLORS.CYAN, lineWidth: 2, priceLineVisible: false, lastValueVisible: false });
                trixSignalRef.current = chart.addSeries(LineSeries, { color: COLORS.PURPLE, lineWidth: 2, priceLineVisible: false, lastValueVisible: false });
                trixLineRef.current.createPriceLine({ price: 0, color: '#666', lineWidth: 1, lineStyle: 2, axisLabelVisible: false, title: '' });
            }, () => { trixLineRef.current = null; trixSignalRef.current = null; }, paneHeights['TRIX']);
        manageSubChart('STOCH', stochChartContainerRef, stochChartRef,
            (chart) => {
                stochKRef.current = chart.addSeries(LineSeries, { color: '#00E5FF', lineWidth: 2, title: '%K', priceLineVisible: false, lastValueVisible: false });
                stochDRef.current = chart.addSeries(LineSeries, { color: '#F23645', lineWidth: 2, title: '%D', priceLineVisible: false, lastValueVisible: false });
                stochKRef.current.createPriceLine({ price: 80, color: '#666', lineWidth: 1, lineStyle: 2, axisLabelVisible: false, title: '' });
                stochKRef.current.createPriceLine({ price: 20, color: '#666', lineWidth: 1, lineStyle: 2, axisLabelVisible: false, title: '' });
            }, () => { stochKRef.current = null; stochDRef.current = null; }, paneHeights['STOCH']);
        manageSubChart('OBV', obvChartContainerRef, obvChartRef,
            (chart) => {
                obvSeriesRef.current = chart.addSeries(LineSeries, { color: '#FFFF00', lineWidth: 2, title: 'OBV', priceLineVisible: false, lastValueVisible: false });
            }, () => { obvSeriesRef.current = null; }, paneHeights['OBV']);

        const handleResize = () => {
            if (mainChartRef.current && mainChartContainerRef.current) {
                mainChartRef.current.applyOptions({ width: mainChartContainerRef.current.clientWidth, height: mainChartContainerRef.current.clientHeight });
            }
            const charts = { RSI: rsiChartRef, ADX: adxChartRef, Didi: didiChartRef, TRIX: trixChartRef, STOCH: stochChartRef, OBV: obvChartRef };
            const containers = { RSI: rsiChartContainerRef, ADX: adxChartContainerRef, Didi: didiChartContainerRef, TRIX: trixChartContainerRef, STOCH: stochChartContainerRef, OBV: obvChartContainerRef };
            Object.keys(charts).forEach(id => {
                const c = (charts as any)[id]; const ct = (containers as any)[id];
                if (c.current && ct.current) c.current.applyOptions({ width: ct.current.clientWidth });
            });
        };
        requestAnimationFrame(handleResize);
        window.addEventListener('resize', handleResize);
        return () => window.removeEventListener('resize', handleResize);
    }, [visibleIndicators, paneHeights]);

    // ── SYNC CROSSHAIR + SCROLL ────────────────────────────────────────────────
    useEffect(() => {
        const timer = setTimeout(() => {
            if (!mainChartRef.current) return;
            const main = mainChartRef.current;
            const subMap: { chart: IChartApi; series: ISeriesApi<any> | null }[] = [
                { chart: rsiChartRef.current!,   series: rsiSeriesRef.current },
                { chart: adxChartRef.current!,   series: adxSeriesRef.current },
                { chart: didiChartRef.current!,  series: didiShortRef.current },
                { chart: trixChartRef.current!,  series: trixLineRef.current },
                { chart: stochChartRef.current!, series: stochKRef.current },
                { chart: obvChartRef.current!,   series: obvSeriesRef.current },
            ].filter(s => s.chart !== null) as { chart: IChartApi; series: ISeriesApi<any> | null }[];
            const activeSubs = subMap.map(s => s.chart);
            const allCharts = [main, ...activeSubs];
            // Sync UNIDIRECIONAL: main → subs apenas.
            // Subs NUNCA chamam setVisibleRange no main — isso quebraria o drag do usuário
            // porque os eventos dos subs disparam via RAF (depois do syncing já ser false).
            const handleMainScroll = (range: any) => {
                if (!range || !range.from || !range.to) return;
                activeSubs.forEach(sub => {
                    try { sub.timeScale().setVisibleRange(range); } catch {}
                });
            };
            // Array vazio — subs não têm handlers de scroll
            const subScrollHandlers: { sub: IChartApi; handler: (r: any) => void }[] = [];
            const crosshairHandlers = allCharts.map((sourceChart) => {
                const handler = (param: any) => {
                    allCharts.forEach(targetChart => {
                        if (targetChart === sourceChart) return;
                        if (!param.point || !param.time) { try { targetChart.clearCrosshairPosition(); } catch {} return; }
                        const targetSeries = targetChart === main ? candleSeriesRef.current : (subMap.find(s => s.chart === targetChart)?.series ?? null);
                        if (targetSeries) try { targetChart.setCrosshairPosition(param.point.x, param.time, targetSeries); } catch {}
                    });
                };
                return { chart: sourceChart, handler };
            });
            // Rastreia borda direita via logical range (ok usar índice aqui — só para auto-scroll)
            const edgeTracker = (range: any) => {
                if (!range) return;
                const n = dataRef.current.length;
                isAtRightEdgeRef.current = range.to >= n - 3;
            };
            main.timeScale().subscribeVisibleLogicalRangeChange(edgeTracker);
            // Sincroniza scroll via TIME range para alinhamento correto dos indicadores
            main.timeScale().subscribeVisibleTimeRangeChange(handleMainScroll);
            subScrollHandlers.forEach(({ sub, handler }) => sub.timeScale().subscribeVisibleTimeRangeChange(handler));
            crosshairHandlers.forEach(({ chart, handler }) => chart.subscribeCrosshairMove(handler));
            (window as any).__chartCleanup = () => {
                main.timeScale().unsubscribeVisibleLogicalRangeChange(edgeTracker);
                main.timeScale().unsubscribeVisibleTimeRangeChange(handleMainScroll);
                subScrollHandlers.forEach(({ sub, handler }) => sub.timeScale().unsubscribeVisibleTimeRangeChange(handler));
                crosshairHandlers.forEach(({ chart, handler }) => chart.unsubscribeCrosshairMove(handler));
            };
        }, 100);
        return () => {
            clearTimeout(timer);
            if ((window as any).__chartCleanup) { (window as any).__chartCleanup(); (window as any).__chartCleanup = undefined; }
        };
    }, [visibleIndicators, paneHeights]);

    // ── DATA PROCESSING ────────────────────────────────────────────────────────
    useEffect(() => {
        if (data.length === 0) return;
        if (candleSeriesRef.current) {
            const validData = data.filter(d => !isNaN(d.open) && !isNaN(d.close));
            if (validData.length > 0) {
                candleSeriesRef.current.setData(validData as unknown as CandlestickData<UTCTimestamp>[]);
                // Posiciona como TradingView: últimas 150 candles + margem direita
                if (isInitialLoadRef.current && mainChartRef.current) {
                    const n = validData.length;
                    const VISIBLE = 150;
                    if (n >= VISIBLE) {
                        // Histórico suficiente: mostra as últimas 150 candles
                        mainChartRef.current.timeScale().setVisibleLogicalRange({
                            from: n - VISIBLE,
                            to: n + 8,
                        });
                    } else {
                        // Poucas candles (moeda recente): encaixa tudo + margem à direita de ~15%
                        mainChartRef.current.timeScale().fitContent();
                        requestAnimationFrame(() => {
                            if (!mainChartRef.current) return;
                            const r = mainChartRef.current.timeScale().getVisibleLogicalRange();
                            if (r) {
                                const margin = Math.max((r.to - r.from) * 0.15, 5);
                                mainChartRef.current.timeScale().setVisibleLogicalRange({
                                    from: r.from,
                                    to: r.to + margin,
                                });
                            }
                        });
                    }
                    isAtRightEdgeRef.current = true;
                    isInitialLoadRef.current = false;
                }
            }
        }
        // ── ZONAS S/R ─────────────────────────────────────────────────────────────
        if (candleSeriesRef.current && data.length >= 20) {
            const zones = calculateSRZones(data, 6);
            if (!srZonePluginRef.current) {
                srZonePluginRef.current = new SRZonePlugin(zones, zoneStyle);
                try { (candleSeriesRef.current as any).attachPrimitive(srZonePluginRef.current); } catch {}
            } else {
                srZonePluginRef.current.updateZones(zones);
            }
            setActiveZones(zones);
            const cur = data[data.length - 1].close;
            setInsideZone(zones.find(z => cur >= z.bottom && cur <= z.top) ?? null);
        }
        if (volumeSeriesRef.current && indicatorsData) {
            const volSMA = indicatorsData.volSMA;
            const coloredVolData = volData.filter(v => !isNaN(v.value)).map((v, i) => {
                const avg = volSMA[i];
                const isClimax = avg && v.value > avg * 2.5;
                const isLow = avg && v.value < avg * 0.5;
                const isUp = (data[i] && data[i].close >= data[i].open);
                let color = isUp ? 'rgba(198, 255, 0, 0.4)' : 'rgba(156, 39, 176, 0.4)';
                if (isClimax) color = isUp ? '#ffffff' : '#FFEB3B';
                if (isLow) color = isUp ? 'rgba(198, 255, 0, 0.1)' : 'rgba(156, 39, 176, 0.1)';
                return { time: v.time, value: v.value, color };
            });
            if (coloredVolData.length > 0) volumeSeriesRef.current.setData(coloredVolData as unknown as HistogramData<UTCTimestamp>[]);
        }
        if (!indicatorsData) return;
        if (visibleIndicators.has('BB') && indicatorsData.bb) {
            bbUpperRef.current?.applyOptions({ visible: true }); bbLowerRef.current?.applyOptions({ visible: true });
            bbUpperRef.current?.setData(safeData(indicatorsData.bb.upper) as unknown as ILineData<UTCTimestamp>[]);
            bbLowerRef.current?.setData(safeData(indicatorsData.bb.lower) as unknown as ILineData<UTCTimestamp>[]);
        } else { bbUpperRef.current?.applyOptions({ visible: false }); bbLowerRef.current?.applyOptions({ visible: false }); }
        if (visibleIndicators.has('EMA20') && indicatorsData.ema20) {
            const emaData = indicatorsData.ema20.map((v: number, i: number) => ({ time: data[i].time, value: v }));
            ema20Ref.current?.applyOptions({ visible: true }); ema20Ref.current?.setData(safeData(emaData) as unknown as ILineData<UTCTimestamp>[]);
        } else { ema20Ref.current?.applyOptions({ visible: false }); }
        if (visibleIndicators.has('EMA50') && indicatorsData.ema50) {
            const emaData = indicatorsData.ema50.map((v: number, i: number) => ({ time: data[i].time, value: v }));
            ema50Ref.current?.applyOptions({ visible: true }); ema50Ref.current?.setData(safeData(emaData) as unknown as ILineData<UTCTimestamp>[]);
        } else { ema50Ref.current?.applyOptions({ visible: false }); }
        if (visibleIndicators.has('RSI')   && rsiSeriesRef.current    && indicatorsData.rsi)  rsiSeriesRef.current.setData(safeData(indicatorsData.rsi) as unknown as ILineData<UTCTimestamp>[]);
        if (visibleIndicators.has('ADX')   && adxSeriesRef.current    && indicatorsData.adx) {
            adxSeriesRef.current.setData(safeData(indicatorsData.adx.adx) as unknown as ILineData<UTCTimestamp>[]);
            diPlusSeriesRef.current?.setData(safeData(indicatorsData.adx.pdi) as unknown as ILineData<UTCTimestamp>[]);
            diMinusSeriesRef.current?.setData(safeData(indicatorsData.adx.ndi) as unknown as ILineData<UTCTimestamp>[]);
        }
        if (visibleIndicators.has('Didi')  && didiShortRef.current    && indicatorsData.didi) {
            didiShortRef.current.setData(safeData(indicatorsData.didi.pctShort) as unknown as ILineData<UTCTimestamp>[]);
            didiLongRef.current?.setData(safeData(indicatorsData.didi.pctLong) as unknown as ILineData<UTCTimestamp>[]);
        }
        if (visibleIndicators.has('TRIX')  && trixLineRef.current     && indicatorsData.trix) {
            trixLineRef.current.setData(safeData(indicatorsData.trix.trix) as unknown as ILineData<UTCTimestamp>[]);
            trixSignalRef.current?.setData(safeData(indicatorsData.trix.signal) as unknown as ILineData<UTCTimestamp>[]);
        }
        if (visibleIndicators.has('STOCH') && stochKRef.current       && indicatorsData.stoch) {
            stochKRef.current.setData(safeData(indicatorsData.stoch.k) as unknown as ILineData<UTCTimestamp>[]);
            stochDRef.current?.setData(safeData(indicatorsData.stoch.d) as unknown as ILineData<UTCTimestamp>[]);
        }
        if (visibleIndicators.has('OBV')   && obvSeriesRef.current    && indicatorsData.obv) {
            obvSeriesRef.current.setData(safeData(indicatorsData.obv) as unknown as ILineData<UTCTimestamp>[]);
        }
    }, [data, volData, visibleIndicators, indicatorsData]);

    // ── RENDER ─────────────────────────────────────────────────────────────────
    const renderPane = (id: string, title: string, ref: React.RefObject<HTMLDivElement | null>) => {
        if (!visibleIndicators.has(id)) return null;
        if (maximizedPane && maximizedPane !== id) return null;
        const isMaximized = maximizedPane === id;
        const visibleIds = ['Didi', 'ADX', 'STOCH', 'TRIX', 'RSI', 'OBV'].filter(id => visibleIndicators.has(id));
        const isLastVisible = visibleIds[visibleIds.length - 1] === id;
        return (
            <div className={`flex flex-col shrink-0 bg-bg-surface border border-border-strong rounded-lg overflow-hidden shadow-md transition-all duration-300 ${isMaximized ? 'h-full' : ''} ${isLastVisible ? 'mb-10' : ''}`}
                style={isMaximized ? {} : { height: paneHeights[id] || DEFAULT_PANE_HEIGHT }}>
                {!isMaximized && (
                    <div className="h-3 w-full bg-bg-panel hover:bg-[#C6FF00] cursor-row-resize flex items-center justify-center transition-colors opacity-80 hover:opacity-100 shrink-0"
                        onMouseDown={(e) => handleMouseDown(e, id)}>
                        <div className="w-10 h-0.5 bg-bg-active rounded-full transition-colors" />
                    </div>
                )}
                <div className="flex items-center px-2 py-0.5 bg-bg-surface h-5 border-b border-border-strong justify-between group">
                    <span className="text-[11px] font-bold tracking-wider uppercase text-text-muted">{title}</span>
                    <div className="flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                        <button onClick={() => setMaximizedPane(isMaximized ? null : id)} className="text-text-muted hover:text-white transition-colors" title={isMaximized ? 'Restaurar' : 'Maximizar'}>
                            {isMaximized ? <MinimizeIcon /> : <MaximizeIcon />}
                        </button>
                    </div>
                </div>
                <div ref={ref} className={`w-full ${isMaximized ? 'h-full flex-1' : 'flex-1'}`} />
                {isLastVisible && !isMaximized && (
                    <div className="h-2 w-full bg-transparent hover:bg-[#C6FF0020] cursor-row-resize flex items-center justify-center transition-colors shrink-0"
                        onMouseDown={(e) => handleMouseDown(e, id)}>
                        <div className="w-16 h-1 bg-bg-active rounded-full opacity-50" />
                    </div>
                )}
            </div>
        );
    };

    const isMainHidden   = maximizedPane !== null && maximizedPane !== 'MAIN';
    const isMainMaximized = maximizedPane === 'MAIN';

    const mainPanel = (
        <div className={`relative flex flex-col bg-bg-surface border border-border-strong rounded-lg overflow-hidden shadow-lg transition-all duration-300 ${splitView ? 'flex-1 h-full min-w-0' : isMainMaximized ? 'h-full' : 'shrink-0'}`}
            style={(!splitView && !isMainMaximized) ? { height: mainChartHeight } : {}}>
            <div className="absolute top-2 left-2 z-20 flex gap-1 opacity-0 hover:opacity-100 transition-opacity">
                <button onClick={() => setShowTradeMarkers(!showTradeMarkers)}
                    className={`p-1.5 rounded border transition-all flex items-center gap-1.5 ${showTradeMarkers ? 'bg-[#C6FF00]/10 border-[#C6FF00]/40 text-accent' : 'bg-bg-active/50 border-transparent text-text-muted'}`}
                    title={showTradeMarkers ? 'Ocultar Histórico de Trades' : 'Mostrar Histórico de Trades'}>
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0118 0z" /><circle cx="12" cy="10" r="3" /></svg>
                    <span className="text-[11px] font-black uppercase tracking-tighter">{showTradeMarkers ? 'ON' : 'OFF'}</span>
                </button>
            </div>
            {!splitView && (
                <button onClick={() => setMaximizedPane(isMainMaximized ? null : 'MAIN')}
                    className="absolute top-2 right-2 z-20 p-1.5 bg-bg-active bg-opacity-50 hover:bg-opacity-100 rounded text-text-muted hover:text-white transition-all opacity-0 hover:opacity-100"
                    title={isMainMaximized ? 'Restaurar' : 'Maximizar'}>
                    {isMainMaximized ? <MinimizeIcon /> : <MaximizeIcon />}
                </button>
            )}
            <div ref={mainChartContainerRef} className="flex-1 w-full h-full" />

            {/* Candle countdown — bottom-right near price scale */}
            <div className="absolute bottom-2 right-[82px] z-20 flex items-center gap-1 bg-bg-panel/80 border border-border-strong rounded px-2 py-0.5 pointer-events-none backdrop-blur-sm">
                <svg width="8" height="8" viewBox="0 0 24 24" fill="none" stroke="#787b86" strokeWidth="2.5"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
                <span className="text-[11px] font-black text-accent font-mono tracking-tight">{candleCountdown}</span>
                <span className="text-[11px] text-text-muted">{interval}</span>
            </div>

            {/* Badge: preço dentro de zona S/R */}
            {insideZone && !hoveredCandle && (
                <div className="absolute top-2 left-1/2 -translate-x-1/2 z-25 pointer-events-none">
                    <div
                        className="flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[10px] font-black uppercase tracking-wide shadow-lg backdrop-blur-sm"
                        style={{
                            background: insideZone.type === 'SUPPLY'
                                ? 'rgba(242,54,69,0.18)' : 'rgba(8,153,129,0.18)',
                            border: `1px solid ${insideZone.type === 'SUPPLY' ? 'rgba(242,54,69,0.55)' : 'rgba(8,153,129,0.55)'}`,
                            color:  insideZone.type === 'SUPPLY' ? '#F23645' : '#089981',
                        }}
                    >
                        <span style={{ fontSize: 9 }}>⚡</span>
                        {insideZone.type === 'SUPPLY' ? 'DENTRO DA OFERTA' : 'DENTRO DA DEMANDA'}
                        <span style={{ opacity: 0.7, fontSize: 9 }}>({insideZone.touches}× testada)</span>
                    </div>
                </div>
            )}

            {/* Botão configuração zonas S/R + painel */}
            {activeZones.length > 0 && (
                <div className="absolute top-2 right-2 z-30">
                    <button
                        onClick={() => setShowZoneSettings(v => !v)}
                        title="Configurar zonas S/R"
                        className="flex items-center gap-1 px-2 py-1 rounded text-[9px] font-black uppercase transition-all"
                        style={{
                            background: showZoneSettings ? 'rgba(255,255,255,0.12)' : 'rgba(255,255,255,0.05)',
                            border: '1px solid rgba(255,255,255,0.12)',
                            color: 'var(--text-dim)',
                        }}
                    >
                        ⚙ ZONAS
                    </button>

                    {showZoneSettings && (
                        <div
                            className="absolute right-0 top-7 rounded-lg shadow-2xl p-3 flex flex-col gap-3 min-w-[200px]"
                            style={{ background: 'var(--bg-card)', border: '1px solid var(--border-strong)', zIndex: 50 }}
                        >
                            <div className="text-[9px] font-black uppercase text-text-dim tracking-widest mb-1">Aparência das Zonas</div>

                            {/* Cor Oferta */}
                            <div className="flex items-center justify-between gap-2">
                                <span className="text-[10px] text-[#F23645] font-bold">OFERTA</span>
                                <input
                                    type="color"
                                    value={zoneStyle.supplyColor}
                                    onChange={e => {
                                        const newStyle = { ...zoneStyle, supplyColor: e.target.value };
                                        setZoneStyle(newStyle);
                                        srZonePluginRef.current?.updateStyle(newStyle);
                                    }}
                                    className="w-8 h-6 rounded cursor-pointer border-0"
                                    style={{ background: 'transparent' }}
                                />
                            </div>

                            {/* Cor Demanda */}
                            <div className="flex items-center justify-between gap-2">
                                <span className="text-[10px] text-[#089981] font-bold">DEMANDA</span>
                                <input
                                    type="color"
                                    value={zoneStyle.demandColor}
                                    onChange={e => {
                                        const newStyle = { ...zoneStyle, demandColor: e.target.value };
                                        setZoneStyle(newStyle);
                                        srZonePluginRef.current?.updateStyle(newStyle);
                                    }}
                                    className="w-8 h-6 rounded cursor-pointer border-0"
                                    style={{ background: 'transparent' }}
                                />
                            </div>

                            {/* Transparência fill */}
                            <div className="flex flex-col gap-1">
                                <div className="flex justify-between">
                                    <span className="text-[9px] text-text-dim">PREENCHIMENTO</span>
                                    <span className="text-[9px] text-text-muted font-mono">{Math.round(zoneStyle.fillOpacity * 100)}%</span>
                                </div>
                                <input
                                    type="range" min="1" max="30" step="1"
                                    value={Math.round(zoneStyle.fillOpacity * 100)}
                                    onChange={e => {
                                        const newStyle = { ...zoneStyle, fillOpacity: Number(e.target.value) / 100 };
                                        setZoneStyle(newStyle);
                                        srZonePluginRef.current?.updateStyle(newStyle);
                                    }}
                                    className="w-full accent-blue-500 h-1"
                                />
                            </div>

                            {/* Opacidade borda */}
                            <div className="flex flex-col gap-1">
                                <div className="flex justify-between">
                                    <span className="text-[9px] text-text-dim">BORDA / LABEL</span>
                                    <span className="text-[9px] text-text-muted font-mono">{Math.round(zoneStyle.borderOpacity * 100)}%</span>
                                </div>
                                <input
                                    type="range" min="20" max="100" step="5"
                                    value={Math.round(zoneStyle.borderOpacity * 100)}
                                    onChange={e => {
                                        const newStyle = { ...zoneStyle, borderOpacity: Number(e.target.value) / 100 };
                                        setZoneStyle(newStyle);
                                        srZonePluginRef.current?.updateStyle(newStyle);
                                    }}
                                    className="w-full accent-blue-500 h-1"
                                />
                            </div>

                            {/* Reset */}
                            <button
                                onClick={() => {
                                    setZoneStyle({ ...DEFAULT_ZONE_STYLE });
                                    srZonePluginRef.current?.updateStyle(DEFAULT_ZONE_STYLE);
                                }}
                                className="text-[9px] text-text-dim hover:text-white transition-colors text-center py-0.5 rounded"
                                style={{ border: '1px solid rgba(255,255,255,0.08)' }}
                            >
                                ↺ Resetar padrão
                            </button>
                        </div>
                    )}
                </div>
            )}

            {/* Volume tooltip on candle hover */}
            {hoveredCandle && (() => {
                const fmtUsd = (v: number) =>
                    v >= 1e9 ? `$${(v/1e9).toFixed(2)}B`
                    : v >= 1e6 ? `$${(v/1e6).toFixed(2)}M`
                    : v >= 1e3 ? `$${(v/1e3).toFixed(1)}K`
                    : `$${v.toFixed(0)}`;
                const fmtBase = (v: number) =>
                    v >= 1e6 ? `${(v/1e6).toFixed(2)}M`
                    : v >= 1e3 ? `${(v/1e3).toFixed(1)}K`
                    : v.toFixed(4);
                const cw = mainChartContainerRef.current?.clientWidth ?? 300;
                const left = Math.min(Math.max(hoveredCandle.x - 56, 4), cw - 120);
                const color = hoveredCandle.isUp ? '#C6FF00' : '#a47bff';
                return (
                    <div className="absolute top-2 z-25 pointer-events-none" style={{ left }}>
                        <div className="bg-bg-surface/95 backdrop-blur-sm border border-border-strong rounded-lg shadow-2xl px-2.5 py-1.5 flex flex-col gap-0.5 min-w-[108px]"
                            style={{ borderLeftColor: color, borderLeftWidth: 3 }}>
                            <div className="flex items-center justify-between gap-3">
                                <span className="text-[10px] text-text-muted font-bold uppercase tracking-wider">VOL $</span>
                                <span className="text-[12px] font-black font-mono" style={{ color }}>{fmtUsd(hoveredCandle.volUsd)}</span>
                            </div>
                            <div className="flex items-center justify-between gap-3">
                                <span className="text-[10px] text-text-muted font-bold uppercase tracking-wider">{symbol.replace('USDT','')}</span>
                                <span className="text-[10px] font-mono text-text-muted">{fmtBase(hoveredCandle.volume)}</span>
                            </div>
                            <div className="border-t border-border-strong pt-0.5 mt-0.5 text-center">
                                <span className="text-[11px] font-black font-mono" style={{ color: hoveredCandle.change >= 0 ? '#C6FF00' : '#f23645' }}>
                                    {hoveredCandle.change >= 0 ? '+' : ''}{hoveredCandle.change.toFixed(2)}%
                                </span>
                            </div>
                        </div>
                    </div>
                );
            })()}

            {/* HTML TradingView-style position overlays */}
            {(Object.entries(overlayCoords) as [string, OverlayCoord][]).map(([tradeId, coords]) => {
                const trade = openTrades.find(t => t.id === tradeId);
                if (!trade) return null;

                const { entryY, slY, tpY, entryX } = coords;
                const isBuy = trade.type === 'BUY';

                // TP/Target bounds
                const tpTop = isBuy ? tpY : entryY;
                const tpHeight = isBuy ? (entryY - tpY) : (tpY - entryY);

                // SL/Stop bounds
                const slTop = isBuy ? entryY : slY;
                const slHeight = isBuy ? (slY - entryY) : (entryY - slY);

                // Live PnL calculation
                const latestPrice = data[data.length - 1]?.close || trade.entryPrice;
                const diff = latestPrice - trade.entryPrice;
                const rawPct = (diff / trade.entryPrice) * 100;
                const pnlPct = isBuy ? rawPct : -rawPct;
                const leveragedPnl = pnlPct * trade.leverage;

                // Risk-Reward ratio
                const slDistance = Math.abs(trade.entryPrice - trade.sl);
                const tpDistance = Math.abs(trade.entryPrice - trade.tp);
                const rr = slDistance > 0 ? (tpDistance / slDistance).toFixed(2) : '1.00';

                const pnlColor = leveragedPnl >= 0 ? 'text-accent' : 'text-red';
                const borderClass = isBuy ? 'border-l-[#089981]' : 'border-l-[#f2364d]';

                return (
                    <div key={trade.id} className="absolute inset-0 pointer-events-none overflow-hidden" style={{ zIndex: 10 }}>
                        {/* Target/TP Shaded Zone */}
                        <div 
                            className="absolute left-0 right-0 bg-[#089981]/10 border-l-4 border-[#089981] transition-all duration-75 flex items-center justify-end pr-4"
                            style={{ top: `${tpTop}px`, height: `${tpHeight}px`, left: `${entryX}px` }}
                        >
                            <span className="text-[12px] font-bold text-green/60 uppercase tracking-widest font-mono select-none">TARGET ZONE</span>
                        </div>

                        {/* Stop/SL Shaded Zone */}
                        <div 
                            className="absolute left-0 right-0 bg-[#f2364d]/10 border-l-4 border-[#f2364d] transition-all duration-75 flex items-center justify-end pr-4"
                            style={{ top: `${slTop}px`, height: `${slHeight}px`, left: `${entryX}px` }}
                        >
                            <span className="text-[12px] font-bold text-[#f2364d]/60 uppercase tracking-widest font-mono select-none">STOP ZONE</span>
                        </div>

                        {/* Floating Position Info Card */}
                        <div 
                            className={`absolute bg-bg-surface/95 backdrop-blur-sm border border-border-strong rounded-lg p-2.5 shadow-2xl pointer-events-auto flex flex-col gap-1 min-w-[140px] transition-all duration-75 border-l-4 ${borderClass}`}
                            style={{ 
                                top: `${entryY}px`, 
                                left: `${entryX + 30}px`,
                                transform: 'translateY(-50%)',
                            }}
                        >
                            <div className="flex justify-between items-center gap-4">
                                <span className={`text-[12px] font-black uppercase tracking-wider ${isBuy ? 'text-green' : 'text-[#f2364d]'}`}>
                                    {isBuy ? 'LONG' : 'SHORT'} {trade.leverage}x
                                </span>
                                <span className="text-[11px] text-text-muted font-mono font-bold">R:R {rr}</span>
                            </div>
                            
                            <div className="flex items-baseline gap-1 mt-0.5">
                                <span className={`text-sm font-black font-mono ${pnlColor}`}>
                                    {leveragedPnl >= 0 ? '+' : ''}{leveragedPnl.toFixed(2)}%
                                </span>
                            </div>
                            
                            <div className="text-[11px] text-text-muted font-medium flex justify-between border-t border-border-strong pt-1 mt-0.5">
                                <span>ENTRADA:</span>
                                <span className="font-mono text-white">{trade.entryPrice.toFixed(4)}</span>
                            </div>
                        </div>
                    </div>
                );
            })}
            {rulerResult && (
                <div className="absolute z-40 bg-bg-surface border border-[#C6FF00] rounded p-2 shadow-2xl pointer-events-none animate-fade-in flex flex-col gap-1 min-w-[120px]"
                    style={{ left: Math.min(rulerResult.x + 15, (mainChartContainerRef.current?.clientWidth || 0) - 135), top: Math.min(rulerResult.y + 15, (mainChartContainerRef.current?.clientHeight || 0) - 100) }}>
                    <div className="flex justify-between items-center border-b border-border-strong pb-1 mb-1">
                        <span className="text-[12px] font-black text-accent uppercase tracking-wider">MEDIDOR %</span>
                        <button className="text-text-muted hover:text-white pointer-events-auto" onClick={() => setRulerResult(null)}>
                            <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3"><path d="M18 6L6 18M6 6l12 12" /></svg>
                        </button>
                    </div>
                    <div className="flex flex-col">
                        <span className={`text-sm font-black ${rulerResult.changePct >= 0 ? 'text-accent' : 'text-red'}`}>
                            {rulerResult.changePct > 0 ? '+' : ''}{rulerResult.changePct.toFixed(2)}%
                        </span>
                        <span className="text-[11px] text-text-muted font-mono">{rulerResult.diff.toFixed(2)} pts</span>
                    </div>
                    <div className="flex justify-between items-center mt-1 pt-1 border-t border-border-strong">
                        <span className="text-[11px] text-text-muted uppercase font-bold">Barras:</span>
                        <span className="text-[11px] text-white font-mono">{rulerResult.bars}</span>
                    </div>
                </div>
            )}
            {drawStart && (
                <div className="absolute z-40 w-3 h-3 border-2 border-[#C6FF00] rounded-full pointer-events-none transform -translate-x-1/2 -translate-y-1/2 animate-pulse"
                    style={{ left: drawStart.x, top: drawStart.y }} />
            )}
        </div>
    );

    const indicatorPanes = (
        <div className={`flex flex-col gap-2 overflow-y-auto custom-scrollbar pr-1 ${splitView ? 'h-full' : isMainMaximized ? 'hidden' : (maximizedPane ? 'h-full' : 'flex-1')}`}
            style={splitView ? { width: '40%', minWidth: 180 } : {}}>
            {renderPane('Didi',  'Agulhada Didi (%)',         didiChartContainerRef)}
            {renderPane('ADX',   'ADX (14)',                  adxChartContainerRef)}
            {renderPane('STOCH', 'STOCH RSI (14, 14, 3, 3)', stochChartContainerRef)}
            {renderPane('TRIX',  'TRIX (9, 4)',               trixChartContainerRef)}
            {renderPane('RSI',   'IFR (RSI 14)',              rsiChartContainerRef)}
            {renderPane('OBV',   'OBV (On-Balance Volume)',   obvChartContainerRef)}
        </div>
    );

    return (
        <div
            className={`h-full bg-bg-panel p-1 relative ${splitView ? 'flex flex-row gap-1' : 'flex flex-col gap-2'}`}
            ref={containerRef}
            style={{ opacity: isTransitioning ? 0.55 : 1, transition: 'opacity 180ms ease' }}
        >
            {/* Barra de carregamento fina — não cobre o gráfico, apenas sinaliza */}
            {isTransitioning && (
                <div className="absolute top-0 inset-x-0 z-40 h-[2px] overflow-hidden pointer-events-none rounded-t">
                    <div
                        className="h-full"
                        style={{
                            background: 'linear-gradient(90deg, transparent 0%, #2962FF 40%, #4dd7e0 60%, transparent 100%)',
                            animation: 'chartLoadBar 1.1s ease-in-out infinite',
                            width: '60%',
                        }}
                    />
                </div>
            )}
            {splitView ? (
                <>
                    {/* Lado esquerdo: MTF (3 TFs) ou gráfico principal normal */}
                    {mtfMode ? (
                        <div className="flex flex-col gap-1 flex-1 min-h-0 min-w-0 p-1">
                            {([0, 1, 2] as const).map(i => (
                                <div key={i} className="flex-1 min-h-0">
                                    <MTFMiniChart
                                        symbol={symbol}
                                        tf={mtfTFs[i]}
                                        onChangeTF={tf => onMtfTFChange?.(i, tf)}
                                        index={i}
                                    />
                                </div>
                            ))}
                        </div>
                    ) : mainPanel}
                    <div className="w-1.5 bg-bg-panel hover:bg-[#C6FF00] cursor-col-resize shrink-0 flex items-center justify-center transition-colors group z-20" title="Divisor">
                        <div className="h-10 w-0.5 bg-bg-active group-hover:bg-[#C6FF00] rounded-full transition-colors" />
                    </div>
                    {indicatorPanes}
                </>
            ) : (
                <>
                    {!isMainHidden && mainPanel}
                    {!isMainHidden && !isMainMaximized && (
                        <div className="h-3 w-full bg-bg-panel hover:bg-[#C6FF00] cursor-row-resize flex items-center justify-center transition-colors group z-20 shrink-0"
                            onMouseDown={(e) => handleMouseDown(e, 'MAIN')}>
                            <div className="w-12 h-1 bg-bg-active group-hover:bg-[#C6FF00] rounded-full transition-colors shadow-sm" />
                        </div>
                    )}
                    {indicatorPanes}
                </>
            )}
        </div>
    );
};

export default Chart;
