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
    calculateOBV
} from '../utils/indicators';
import { TradeResult } from '../utils/signals';
import { TrackedTrade } from '../hooks/useTrackedTrades';
import { IPriceLine } from 'lightweight-charts';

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
}

// Cores das linhas de trade — sutis: tracejadas, opacidade reduzida
const TRADE_LINE_COLORS = {
    entry: { color: 'rgba(209, 212, 220, 0.55)', lineStyle: 2 as const, lineWidth: 1 as const },
    sl:    { color: 'rgba(242, 54, 69, 0.65)',   lineStyle: 2 as const, lineWidth: 1 as const },
    tp:    { color: 'rgba(8, 153, 129, 0.65)',   lineStyle: 2 as const, lineWidth: 1 as const },
};

// CONFIGURABLE DEFAULT HEIGHT FOR PANES
const DEFAULT_PANE_HEIGHT = 120; // Reduzido levemente para caber mais na tela inicial

const Chart: React.FC<ChartProps> = ({ symbol, interval, visibleIndicators, onSignalsUpdate, onPriceUpdate, backtestTrades, drawingTool = 'NONE', onDrawingComplete = () => {}, openTrades = [], closedTrades = [], onUpdateTrade, splitView = false }) => {
    // State for Pane Heights initialized with DEFAULT_PANE_HEIGHT
    const [mainChartHeight, setMainChartHeight] = useState<number>(450);
    const [showTradeMarkers, setShowTradeMarkers] = useState(true);
    const [paneHeights, setPaneHeights] = useState<Record<string, number>>({
        'Didi': DEFAULT_PANE_HEIGHT,
        'ADX': DEFAULT_PANE_HEIGHT,
        'RSI': DEFAULT_PANE_HEIGHT,
        'TRIX': DEFAULT_PANE_HEIGHT,
        'STOCH': DEFAULT_PANE_HEIGHT,
        'OBV': DEFAULT_PANE_HEIGHT
    });

    // DRAWING STATE
    const [drawStart, setDrawStart] = useState<{ time: any, price: number, x: number, y: number } | null>(null);
    const [rulerResult, setRulerResult] = useState<{
        startPrice: number,
        endPrice: number,
        changePct: number,
        bars: number,
        diff: number,
        x: number,
        y: number
    } | null>(null);
    const [maximizedPane, setMaximizedPane] = useState<string | null>(null);

    // ICONS
    const MaximizeIcon = () => <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3"><path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7" /></svg>;
    const MinimizeIcon = () => <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3"><path d="M4 14h6v6M20 10h-6V4M14 10l7-7M10 14l-7 7" /></svg>;

    // Main Container
    const containerRef = useRef<HTMLDivElement>(null);
    const mainChartContainerRef = useRef<HTMLDivElement>(null);

    // Panes Refs
    const didiChartContainerRef = useRef<HTMLDivElement>(null);
    const rsiChartContainerRef = useRef<HTMLDivElement>(null);
    const adxChartContainerRef = useRef<HTMLDivElement>(null);
    const trixChartContainerRef = useRef<HTMLDivElement>(null);
    const stochChartContainerRef = useRef<HTMLDivElement>(null);
    const obvChartContainerRef = useRef<HTMLDivElement>(null);

    // Chart instances
    const mainChartRef = useRef<IChartApi | null>(null);
    const rsiChartRef = useRef<IChartApi | null>(null);
    const adxChartRef = useRef<IChartApi | null>(null);
    const didiChartRef = useRef<IChartApi | null>(null);
    const trixChartRef = useRef<IChartApi | null>(null);
    const stochChartRef = useRef<IChartApi | null>(null);
    const obvChartRef = useRef<IChartApi | null>(null);

    // Series Refs
    const candleSeriesRef = useRef<ISeriesApi<"Candlestick"> | null>(null);
    const volumeSeriesRef = useRef<ISeriesApi<"Histogram"> | null>(null);

    // FIBONACCI SERIES REFS
    const fibLinesRef = useRef<any[]>([]);

    // TRADE PRICE LINES (entry / SL / TP por tradeId)
    const tradeLinesRef = useRef<Map<string, { entry: IPriceLine; sl: IPriceLine; tp: IPriceLine }>>(new Map());

    // Plugin de markers (v5: createSeriesMarkers em vez de series.setMarkers)
    const markersPluginRef = useRef<ISeriesMarkersPluginApi<UTCTimestamp> | null>(null);

    // DRAG STATE — qual linha está sendo arrastada
    const dragRef = useRef<{ tradeId: string; field: 'sl' | 'tp'; line: IPriceLine } | null>(null);

    // Cursor hover state para feedback visual
    const [hoverLine, setHoverLine] = useState<'sl' | 'tp' | null>(null);
    const [isResizing, setIsResizing] = useState(false);

    // Versão da série — incrementa toda vez que uma nova candleSeries é criada.
    // Garante que o effect de trade lines re-execute mesmo quando openTrades/symbol não mudaram.
    const [seriesVersion, setSeriesVersion] = useState(0);

    // Strategy Specific Overlays
    const bbUpperRef = useRef<ISeriesApi<"Line"> | null>(null);
    const bbLowerRef = useRef<ISeriesApi<"Line"> | null>(null);
    const ema20Ref = useRef<ISeriesApi<"Line"> | null>(null);
    const ema50Ref = useRef<ISeriesApi<"Line"> | null>(null);

    // Pane Series Refs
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

    const [data, setData] = useState<CandleData[]>([]);
    const [volData, setVolData] = useState<VolumeData[]>([]);
    const [isTransitioning, setIsTransitioning] = useState(false);

    // --- COLORS ---
    const COLORS = {
        BG: '#131722',
        GRID: 'rgba(42, 46, 57, 0.5)',
        TEXT: '#d1d4dc',
        UP: '#C6FF00',
        DOWN: '#9C27B0',
        CYAN: '#00E5FF',
        PURPLE: '#D500F9',
        GREEN: '#C6FF00',
        WHITE: '#FFFFFF',
        ORANGE: '#FF9800',
        PINK: '#FF4081'
    };

    // --- RESIZE LOGIC ---
    const resizingRef = useRef<{ id: string | null, startY: number, startHeight: number }>({ id: null, startY: 0, startHeight: 0 });

    const handleMouseDown = (e: React.MouseEvent, id: string) => {
        e.preventDefault();
        const startHeight = id === 'MAIN' ? mainChartHeight : (paneHeights[id] || DEFAULT_PANE_HEIGHT);
        resizingRef.current = { id, startY: e.clientY, startHeight };
        setIsResizing(true);
        document.body.style.cursor = 'row-resize';
        document.body.style.userSelect = 'none';
        document.addEventListener('mousemove', handleMouseMove);
        document.addEventListener('mouseup', handleMouseUp);
    };

    const handleMouseMove = useCallback((e: MouseEvent) => {
        if (!resizingRef.current.id) return;
        
        const delta = resizingRef.current.id === 'MAIN' 
            ? e.clientY - resizingRef.current.startY 
            : resizingRef.current.startY - e.clientY;
            
        const minHeight = resizingRef.current.id === 'MAIN' ? 200 : 50;
        const maxHeight = resizingRef.current.id === 'MAIN' ? 800 : 400;
        const newHeight = Math.max(minHeight, Math.min(maxHeight, resizingRef.current.startHeight + delta));

        if (resizingRef.current.id === 'MAIN') {
            setMainChartHeight(newHeight);
        } else {
            setPaneHeights(prev => ({
                ...prev,
                [resizingRef.current.id!]: newHeight
            }));
        }
    }, [mainChartHeight, paneHeights]);

    const handleMouseUp = () => {
        resizingRef.current.id = null;
        setIsResizing(false);
        document.body.style.cursor = 'default';
        document.body.style.userSelect = 'auto';
        document.removeEventListener('mousemove', handleMouseMove);
        document.removeEventListener('mouseup', handleMouseUp);
        // Trigger charts to refit to new container size
        window.dispatchEvent(new Event('resize'));
    };

    // Trigger Resize when Maximized Pane changes
    useEffect(() => {
        // Wait for layout transition
        setTimeout(() => window.dispatchEvent(new Event('resize')), 100);
    }, [maximizedPane]);

    const safeData = (data: any[]) => {
        return data.filter(d =>
            d !== null && d !== undefined &&
            typeof d.time === 'number' && !isNaN(d.time) &&
            d.value !== undefined &&
            d.value !== null &&
            typeof d.value === 'number' &&
            !isNaN(d.value) &&
            isFinite(d.value)
        );
    };

    // --- MEMOIZED INDICATORS ---
    const indicatorsData = useMemo(() => {
        if (data.length === 0) return null;

        return {
            bb: visibleIndicators.has('BB') ? calculateBollingerBands(data, 20, 2) : null,
            ema20: visibleIndicators.has('EMA20') ? calculateEMA(data.map(d => d.close), 20) : null,
            ema50: visibleIndicators.has('EMA50') ? calculateEMA(data.map(d => d.close), 50) : null,
            rsi: visibleIndicators.has('RSI') ? calculateRSI(data, 14) : null,
            adx: visibleIndicators.has('ADX') ? calculateADX(data, 14) : null,
            didi: visibleIndicators.has('Didi') ? calculateDidiIndex(data) : null,
            trix: visibleIndicators.has('TRIX') ? calculateTRIX(data, 9, 4) : null,
            stoch: visibleIndicators.has('STOCH') ? calculateStochasticRSI(data, 14, 14, 3, 3) : null,
            obv: visibleIndicators.has('OBV') ? calculateOBV(data) : null,
            volSMA: calculateVolumeSMA(volData, 20)
        };
    }, [data, volData, visibleIndicators]);

    // 1. Initial Data Fetch & WebSocket Setup
    useEffect(() => {
        let connection: { close: () => void } | null = null;
        let cancelled = false;   // guard: bloqueia callbacks do símbolo anterior
        setIsTransitioning(true);
        setData([]); setVolData([]);

        const loadData = async () => {
            try {
                const { candles, volume } = await fetchHistoricalData(symbol, interval);
                if (cancelled) return;          // fetch chegou tarde — descarta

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

                if (cleanCandles.length > 0) {
                    onPriceUpdate(cleanCandles[cleanCandles.length - 1].close);
                }

                connection = connectMarketStream(symbol, interval, (newCandle, newVolume) => {
                    if (cancelled) return;      // WS do símbolo anterior ainda disparando — ignora
                    if (!newCandle || isNaN(newCandle.close) || isNaN(newCandle.time)) return;

                    onPriceUpdate(newCandle.close);

                    setData(prev => {
                        if (prev.length === 0) return [newCandle];
                        const last = prev[prev.length - 1];
                        if (newCandle.time >= last.time) {
                            if (Math.abs(newCandle.time - last.time) < 1) {
                                const copy = [...prev];
                                copy[prev.length - 1] = newCandle;
                                return copy;
                            } else {
                                return [...prev, newCandle];
                            }
                        }
                        return prev;
                    });
                    setVolData(prev => {
                        if (prev.length === 0) return [newVolume];
                        const last = prev[prev.length - 1];
                        if (newVolume.time >= last.time) {
                            if (Math.abs(newVolume.time - last.time) < 1) {
                                const copy = [...prev];
                                copy[prev.length - 1] = newVolume;
                                return copy;
                            } else {
                                return [...prev, newVolume];
                            }
                        }
                        return prev;
                    });
                });
            } catch (e) {
                if (!cancelled) console.error("Failed to load data", e);
            }
        };

        loadData();
        return () => {
            cancelled = true;
            if (connection) connection.close();
        };
    }, [symbol, interval]);

    // 2. Chart Inits (Main & Subcharts)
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
        });

        mainChartRef.current = chart;

        candleSeriesRef.current = chart.addSeries(CandlestickSeries, {
            upColor: COLORS.UP,
            downColor: COLORS.DOWN,
            borderVisible: false,
            wickUpColor: COLORS.UP,
            wickDownColor: COLORS.DOWN,
        });
        // Sinaliza que uma nova série foi criada → força re-run do effect de trade lines
        setSeriesVersion(v => v + 1);

        volumeSeriesRef.current = chart.addSeries(HistogramSeries, { priceFormat: { type: 'volume' }, priceScaleId: '' });
        volumeSeriesRef.current.priceScale().applyOptions({ scaleMargins: { top: 0.8, bottom: 0 } });

        bbUpperRef.current = chart.addSeries(LineSeries, {
            color: COLORS.CYAN, lineWidth: 1, visible: false, lineStyle: 0,
            priceLineVisible: false, lastValueVisible: false
        });
        bbLowerRef.current = chart.addSeries(LineSeries, {
            color: COLORS.CYAN, lineWidth: 1, visible: false, lineStyle: 0,
            priceLineVisible: false, lastValueVisible: false
        });
        ema20Ref.current = chart.addSeries(LineSeries, {
            color: COLORS.CYAN, lineWidth: 2, visible: false,
            priceLineVisible: false, lastValueVisible: false
        });
        ema50Ref.current = chart.addSeries(LineSeries, {
            color: COLORS.ORANGE, lineWidth: 2, visible: false,
            priceLineVisible: false, lastValueVisible: false
        });

        const resizeObserver = new ResizeObserver((entries) => {
            if (entries.length === 0 || !entries[0].target) return;
            window.requestAnimationFrame(() => {
                if (!mainChartRef.current || !mainChartContainerRef.current) return;
                const { width, height } = entries[0].contentRect;
                if (width > 0 && height > 0) {
                    mainChartRef.current.applyOptions({ width, height });
                }
            });
        });
        resizeObserver.observe(mainChartContainerRef.current);

        // CLICK HANDLER FOR DRAWING
        chart.subscribeClick((param) => {
            if (!param.point || !param.time || !candleSeriesRef.current) return;
            
            if (drawingTool === 'Trash' || drawingTool === 'TRASH') {
                fibLinesRef.current.forEach(l => candleSeriesRef.current?.removePriceLine(l));
                fibLinesRef.current = [];
                setRulerResult(null);
                setDrawStart(null);
                onDrawingComplete();
                return;
            }

            if (drawingTool === 'NONE' || drawingTool === 'Cursor') {
                setRulerResult(null);
                return;
            }

            const price = candleSeriesRef.current.coordinateToPrice(param.point.y);
            if (!price) return;

            if (!drawStart) {
                setDrawStart({ time: param.time, price, x: param.point.x, y: param.point.y });
                setRulerResult(null);
            } else {
                if (drawingTool === 'Fib' || drawingTool === 'FIB') {
                    const startPrice = drawStart.price;
                    const endPrice = price;
                    const diff = endPrice - startPrice;
                    const levels = [0, 0.382, 0.5, 0.618, 1];

                    fibLinesRef.current.forEach(l => candleSeriesRef.current?.removePriceLine(l));
                    fibLinesRef.current = [];

                    levels.forEach(level => {
                        const levelPrice = startPrice + (diff * level);
                        const line = candleSeriesRef.current?.createPriceLine({
                            price: levelPrice,
                            color: level === 0.618 || level === 0.5 ? '#C6FF00' : '#00E5FF',
                            lineWidth: level === 0.5 ? 2 : 1,
                            lineStyle: 0,
                            axisLabelVisible: true,
                            title: `Fib ${(level * 100).toFixed(1)}%`,
                        });
                        if (line) fibLinesRef.current.push(line);
                    });
                } else if (drawingTool === 'Ruler' || drawingTool === 'RULER') {
                    const startPrice = drawStart.price;
                    const endPrice = price;
                    const changePct = ((endPrice - startPrice) / startPrice) * 100;
                    
                    // Calculate bars (approximate)
                    const startIndex = data.findIndex(d => d.time === drawStart.time);
                    const endIndex = data.findIndex(d => d.time === param.time);
                    const bars = endIndex !== -1 && startIndex !== -1 ? Math.abs(endIndex - startIndex) : 0;

                    setRulerResult({
                        startPrice,
                        endPrice,
                        changePct,
                        bars,
                        diff: endPrice - startPrice,
                        x: param.point.x,
                        y: param.point.y
                    });
                }

                setDrawStart(null);
                onDrawingComplete();
            }
        });

        return () => {
            resizeObserver.disconnect();
            tradeLinesRef.current.clear();
            dragRef.current = null;
            try { markersPluginRef.current?.detach(); } catch { /* série já destruída */ }
            markersPluginRef.current = null;
            if (mainChartRef.current) {
                mainChartRef.current.remove();
                mainChartRef.current = null;
            }
            candleSeriesRef.current = null;
        };
    }, [drawingTool, drawStart]);

    // ── TRADE MARKERS (History) — v5: usa createSeriesMarkers ─────────────────
    useEffect(() => {
        const series = candleSeriesRef.current;
        if (!series || data.length === 0) return;

        // Se a série mudou, desvincula o plugin antigo
        if (markersPluginRef.current) {
            try {
                if (markersPluginRef.current.getSeries() !== series) {
                    markersPluginRef.current.detach();
                    markersPluginRef.current = null;
                }
            } catch { markersPluginRef.current = null; }
        }

        if (!showTradeMarkers) {
            markersPluginRef.current?.setMarkers([]);
            return;
        }

        const markers: SeriesMarker<UTCTimestamp>[] = [];
        const symbolTrades = [...openTrades, ...closedTrades].filter(t => t.symbol === symbol);

        symbolTrades.forEach(t => {
            const entryTime = Math.floor(t.entryTime / 1000) as UTCTimestamp;
            markers.push({
                time: entryTime,
                position: t.type === 'BUY' ? 'belowBar' : 'aboveBar',
                color: t.type === 'BUY' ? COLORS.UP : COLORS.DOWN,
                shape: t.type === 'BUY' ? 'arrowUp' : 'arrowDown',
                text: `${t.type} @ ${t.entryPrice.toFixed(2)}`,
                size: 1,
            });

            if ((t.status === 'WIN' || t.status === 'LOSS' || t.status === 'MANUAL_CLOSE') && t.exitTime && t.exitPrice) {
                const exitTime = Math.floor(t.exitTime / 1000) as UTCTimestamp;
                const isProfit = t.pnlPercent > 0;
                markers.push({
                    time: exitTime,
                    position: t.type === 'BUY' ? 'aboveBar' : 'belowBar',
                    color: isProfit ? '#089981' : '#F23645',
                    shape: isProfit ? 'circle' : 'square',
                    text: `${t.status} @ ${t.exitPrice.toFixed(2)} (${t.pnlPercent.toFixed(1)}%)`,
                    size: 1,
                });
            }
        });

        markers.sort((a, b) => (a.time as number) - (b.time as number));

        // Remove duplicatas de timestamp (lightweight-charts exige timestamps únicos)
        const uniqueMarkers: SeriesMarker<UTCTimestamp>[] = [];
        const seenTimes = new Set<number>();
        markers.forEach(m => {
            if (!seenTimes.has(m.time as number)) {
                uniqueMarkers.push(m);
                seenTimes.add(m.time as number);
            }
        });

        if (!markersPluginRef.current) {
            markersPluginRef.current = createSeriesMarkers(series, uniqueMarkers);
        } else {
            markersPluginRef.current.setMarkers(uniqueMarkers);
        }
    }, [openTrades, closedTrades, symbol, showTradeMarkers, data.length, COLORS.UP, COLORS.DOWN, seriesVersion]);

    // ── TRADE PRICE LINES — sincroniza com openTrades para o símbolo ativo ──────
    useEffect(() => {
        const series = candleSeriesRef.current;
        if (!series) return;

        const symbolTrades = openTrades.filter(t => t.symbol === symbol && t.status === 'OPEN');
        const activeIds = new Set(symbolTrades.map(t => t.id));

        // Remove linhas de trades que já não existem
        tradeLinesRef.current.forEach((lines, id) => {
            if (!activeIds.has(id)) {
                series.removePriceLine(lines.entry);
                series.removePriceLine(lines.sl);
                series.removePriceLine(lines.tp);
                tradeLinesRef.current.delete(id);
            }
        });

        // Cria ou atualiza linhas para cada trade ativo
        symbolTrades.forEach((trade, idx) => {
            const suffix = symbolTrades.length > 1 ? ` #${idx + 1}` : '';
            const dir = trade.type === 'BUY' ? '▲' : '▼';

            const existing = tradeLinesRef.current.get(trade.id);
            if (existing) {
                // Atualiza preços (pode ter mudado por drag ou por updateSLTP)
                existing.entry.applyOptions({ price: trade.entryPrice });
                existing.sl.applyOptions({ price: trade.sl });
                existing.tp.applyOptions({ price: trade.tp });
            } else {
                // Cria as 3 linhas pela primeira vez
                const entry = series.createPriceLine({
                    price: trade.entryPrice,
                    color: TRADE_LINE_COLORS.entry.color,
                    lineWidth: TRADE_LINE_COLORS.entry.lineWidth,
                    lineStyle: TRADE_LINE_COLORS.entry.lineStyle,
                    axisLabelVisible: true,
                    title: `${dir} ENTRADA${suffix}`,
                });
                const sl = series.createPriceLine({
                    price: trade.sl,
                    color: TRADE_LINE_COLORS.sl.color,
                    lineWidth: TRADE_LINE_COLORS.sl.lineWidth,
                    lineStyle: TRADE_LINE_COLORS.sl.lineStyle,
                    axisLabelVisible: true,
                    title: `✋ SL${suffix}`,
                });
                const tp = series.createPriceLine({
                    price: trade.tp,
                    color: TRADE_LINE_COLORS.tp.color,
                    lineWidth: TRADE_LINE_COLORS.tp.lineWidth,
                    lineStyle: TRADE_LINE_COLORS.tp.lineStyle,
                    axisLabelVisible: true,
                    title: `🎯 TP${suffix}`,
                });
                tradeLinesRef.current.set(trade.id, { entry, sl, tp });
            }
        });
    }, [openTrades, symbol, seriesVersion]);

    // ── DRAG SL/TP — mouse events no container principal ────────────────────────
    useEffect(() => {
        const container = mainChartContainerRef.current;
        if (!container) return;

        const THRESHOLD = 7; // pixels de tolerância para "pegar" a linha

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

                if (slY !== null && Math.abs(mouseY - slY) < THRESHOLD) {
                    return { tradeId, field: 'sl' as const, line: lines.sl };
                }
                if (tpY !== null && Math.abs(mouseY - tpY) < THRESHOLD) {
                    return { tradeId, field: 'tp' as const, line: lines.tp };
                }
            }
            return null;
        };

        const onMouseMove = (e: MouseEvent) => {
            const rect = container.getBoundingClientRect();
            const mouseY = e.clientY - rect.top;

            // Se está arrastando, atualiza a linha em tempo real
            if (dragRef.current) {
                const newPrice = candleSeriesRef.current?.coordinateToPrice(mouseY);
                if (newPrice != null) {
                    dragRef.current.line.applyOptions({ price: newPrice as number });
                }
                return;
            }

            // Hover feedback: muda cursor se perto de uma linha arrastável
            const near = findNearestDraggableLine(mouseY);
            container.style.cursor = near ? 'ns-resize' : '';
            setHoverLine(near ? near.field : null);
        };

        const onMouseDown = (e: MouseEvent) => {
            if (drawingTool !== 'NONE') return; // não interfere com ferramentas de desenho
            const rect = container.getBoundingClientRect();
            const mouseY = e.clientY - rect.top;
            const near = findNearestDraggableLine(mouseY);
            if (near) {
                dragRef.current = near;
                container.style.cursor = 'ns-resize';
                e.stopPropagation(); // evita que o chart mova/scroll
                e.preventDefault();
            }
        };

        const onMouseUp = (e: MouseEvent) => {
            if (!dragRef.current) return;
            const rect = container.getBoundingClientRect();
            const mouseY = e.clientY - rect.top;
            const newPrice = candleSeriesRef.current?.coordinateToPrice(mouseY);
            if (newPrice != null && onUpdateTrade) {
                onUpdateTrade(dragRef.current.tradeId, dragRef.current.field, newPrice as number);
            }
            dragRef.current = null;
            container.style.cursor = '';
        };

        const onMouseLeave = () => {
            if (dragRef.current) {
                // Cancela drag se sair do container
                dragRef.current = null;
                container.style.cursor = '';
            }
        };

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
    }, [openTrades, drawingTool, onUpdateTrade]);

    const manageSubChart = (
        id: string,
        containerRef: React.RefObject<HTMLDivElement | null>,
        chartRef: React.MutableRefObject<IChartApi | null>,
        initFn: (chart: IChartApi) => void,
        cleanupFn: () => void,
        height: number
    ) => {
        if (visibleIndicators.has(id) && containerRef.current) {
            if (!chartRef.current) {
                const chart = createChart(containerRef.current, {
                    layout: { background: { type: ColorType.Solid, color: 'transparent' }, textColor: COLORS.TEXT, fontFamily: 'Inter' },
                    grid: { vertLines: { color: COLORS.GRID }, horzLines: { color: COLORS.GRID } },
                    width: containerRef.current.clientWidth,
                    height: height,
                    timeScale: { visible: false },
                    rightPriceScale: { borderColor: COLORS.GRID, minimumWidth: 75, autoScale: true },
                    crosshair: { mode: CrosshairMode.Normal },
                });
                chartRef.current = chart;
                initFn(chart);
            } else {
                chartRef.current.applyOptions({ height, width: containerRef.current.clientWidth });
            }
        } else if (!visibleIndicators.has(id) && chartRef.current) {
            chartRef.current.remove();
            chartRef.current = null;
            cleanupFn();
        }
    };

    useEffect(() => {
        manageSubChart('RSI', rsiChartContainerRef, rsiChartRef,
            (chart) => {
                rsiSeriesRef.current = chart.addSeries(LineSeries, {
                    color: COLORS.PINK, lineWidth: 2,
                    priceLineVisible: false, lastValueVisible: false
                });
                rsiSeriesRef.current.createPriceLine({ price: 70, color: '#666', lineWidth: 1, lineStyle: 2, axisLabelVisible: false, title: '' });
                rsiSeriesRef.current.createPriceLine({ price: 30, color: '#666', lineWidth: 1, lineStyle: 2, axisLabelVisible: false, title: '' });
            },
            () => { rsiSeriesRef.current = null; },
            paneHeights['RSI']
        );
        manageSubChart('ADX', adxChartContainerRef, adxChartRef,
            (chart) => {
                adxSeriesRef.current = chart.addSeries(LineSeries, {
                    color: COLORS.WHITE, lineWidth: 2,
                    priceLineVisible: false, lastValueVisible: false
                });
                diPlusSeriesRef.current = chart.addSeries(LineSeries, {
                    color: COLORS.GREEN, lineWidth: 1,
                    priceLineVisible: false, lastValueVisible: false
                });
                diMinusSeriesRef.current = chart.addSeries(LineSeries, {
                    color: COLORS.PURPLE, lineWidth: 1,
                    priceLineVisible: false, lastValueVisible: false
                });
                adxSeriesRef.current.createPriceLine({ price: 20, color: '#444', lineWidth: 1, lineStyle: 2, axisLabelVisible: false, title: '' });
                adxSeriesRef.current.createPriceLine({ price: 25, color: 'rgba(198, 255, 0, 0.2)', lineWidth: 1, lineStyle: 2, axisLabelVisible: true, title: 'STRONG' });
                adxSeriesRef.current.createPriceLine({ price: 50, color: '#F23645', lineWidth: 1, lineStyle: 2, axisLabelVisible: false, title: '' });
            },
            () => { adxSeriesRef.current = null; diPlusSeriesRef.current = null; diMinusSeriesRef.current = null; },
            paneHeights['ADX']
        );
        manageSubChart('Didi', didiChartContainerRef, didiChartRef,
            (chart) => {
                didiShortRef.current = chart.addSeries(LineSeries, {
                    color: COLORS.CYAN, lineWidth: 2,
                    priceLineVisible: false, lastValueVisible: false
                });
                didiLongRef.current = chart.addSeries(LineSeries, {
                    color: COLORS.PURPLE, lineWidth: 2,
                    priceLineVisible: false, lastValueVisible: false
                });
                didiShortRef.current.createPriceLine({
                    price: 0, color: '#666', lineWidth: 1, lineStyle: 2, axisLabelVisible: false, title: ''
                });
            },
            () => { didiShortRef.current = null; didiLongRef.current = null; },
            paneHeights['Didi']
        );
        manageSubChart('TRIX', trixChartContainerRef, trixChartRef,
            (chart) => {
                trixLineRef.current = chart.addSeries(LineSeries, {
                    color: COLORS.CYAN, lineWidth: 2,
                    priceLineVisible: false, lastValueVisible: false
                });
                trixSignalRef.current = chart.addSeries(LineSeries, {
                    color: COLORS.PURPLE, lineWidth: 2,
                    priceLineVisible: false, lastValueVisible: false
                });
                trixLineRef.current.createPriceLine({
                    price: 0, color: '#666', lineWidth: 1, lineStyle: 2, axisLabelVisible: false, title: ''
                });
            },
            () => { trixLineRef.current = null; trixSignalRef.current = null; },
            paneHeights['TRIX']
        );
        manageSubChart('STOCH', stochChartContainerRef, stochChartRef,
            (chart) => {
                stochKRef.current = chart.addSeries(LineSeries, {
                    color: '#00E5FF', lineWidth: 2, title: '%K',
                    priceLineVisible: false, lastValueVisible: false
                });
                stochDRef.current = chart.addSeries(LineSeries, {
                    color: '#F23645', lineWidth: 2, title: '%D',
                    priceLineVisible: false, lastValueVisible: false
                });
                stochKRef.current.createPriceLine({ price: 80, color: '#666', lineWidth: 1, lineStyle: 2, axisLabelVisible: false, title: '' });
                stochKRef.current.createPriceLine({ price: 20, color: '#666', lineWidth: 1, lineStyle: 2, axisLabelVisible: false, title: '' });
            },
            () => { stochKRef.current = null; stochDRef.current = null; },
            paneHeights['STOCH']
        );
        manageSubChart('OBV', obvChartContainerRef, obvChartRef,
            (chart) => {
                obvSeriesRef.current = chart.addSeries(LineSeries, {
                    color: '#FFFF00', lineWidth: 2, title: 'OBV',
                    priceLineVisible: false, lastValueVisible: false
                });
            },
            () => { obvSeriesRef.current = null; },
            paneHeights['OBV']
        );

        const handleResize = () => {
            if (mainChartRef.current && mainChartContainerRef.current) {
                mainChartRef.current.applyOptions({ width: mainChartContainerRef.current.clientWidth, height: mainChartContainerRef.current.clientHeight });
            }
            ['RSI', 'ADX', 'Didi', 'TRIX', 'STOCH', 'OBV'].forEach(id => {
                // @ts-ignore
                const chart = { RSI: rsiChartRef, ADX: adxChartRef, Didi: didiChartRef, TRIX: trixChartRef, STOCH: stochChartRef, OBV: obvChartRef }[id];
                // @ts-ignore
                const container = { RSI: rsiChartContainerRef, ADX: adxChartContainerRef, Didi: didiChartContainerRef, TRIX: trixChartContainerRef, STOCH: stochChartContainerRef, OBV: obvChartContainerRef }[id];
                if (chart.current && container.current) {
                    chart.current.applyOptions({ width: container.current.clientWidth });
                }
            });
        };
        window.addEventListener('resize', handleResize);
        return () => window.removeEventListener('resize', handleResize);

    }, [visibleIndicators, paneHeights]);

    // 3. Centralized Chart Synchronization
    useEffect(() => {
        const timer = setTimeout(() => {
            if (!mainChartRef.current) return;
            const main = mainChartRef.current;

            const subMap: { chart: IChartApi; series: ISeriesApi<any> | null }[] = [
                { chart: rsiChartRef.current!, series: rsiSeriesRef.current },
                { chart: adxChartRef.current!, series: adxSeriesRef.current },
                { chart: didiChartRef.current!, series: didiShortRef.current },
                { chart: trixChartRef.current!, series: trixLineRef.current },
                { chart: stochChartRef.current!, series: stochKRef.current },
                { chart: obvChartRef.current!, series: obvSeriesRef.current },
            ].filter(s => s.chart !== null) as { chart: IChartApi; series: ISeriesApi<any> | null }[];

            const activeSubs = subMap.map(s => s.chart);
            const allCharts = [main, ...activeSubs];

            // Scroll sync — bidirecional entre todos
            const handleMainScroll = (range: any) => {
                if (!range) return;
                activeSubs.forEach(sub => {
                    const cur = sub.timeScale().getVisibleLogicalRange();
                    if (!cur || cur.from !== range.from || cur.to !== range.to)
                        sub.timeScale().setVisibleLogicalRange(range);
                });
            };

            const subScrollHandlers = subMap.map(({ chart: sub }) => {
                const handler = (range: any) => {
                    if (!range) return;
                    const mainRange = main.timeScale().getVisibleLogicalRange();
                    if (!mainRange || mainRange.from !== range.from || mainRange.to !== range.to) {
                        main.timeScale().setVisibleLogicalRange(range);
                        activeSubs.forEach(other => {
                            if (other === sub) return;
                            const cur = other.timeScale().getVisibleLogicalRange();
                            if (!cur || cur.from !== range.from || cur.to !== range.to)
                                other.timeScale().setVisibleLogicalRange(range);
                        });
                    }
                };
                return { sub, handler };
            });

            // Crosshair sync — passa a série correta de cada subchart
            const crosshairHandlers = allCharts.map((sourceChart) => {
                const handler = (param: any) => {
                    allCharts.forEach(targetChart => {
                        if (targetChart === sourceChart) return;
                        if (!param.point || !param.time) {
                            targetChart.clearCrosshairPosition();
                            return;
                        }
                        const targetSeries = targetChart === main
                            ? candleSeriesRef.current
                            : (subMap.find(s => s.chart === targetChart)?.series ?? null);
                        if (targetSeries) {
                            targetChart.setCrosshairPosition(param.point.x, param.time, targetSeries);
                        }
                    });
                };
                return { chart: sourceChart, handler };
            });

            main.timeScale().subscribeVisibleLogicalRangeChange(handleMainScroll);
            subScrollHandlers.forEach(({ sub, handler }) => sub.timeScale().subscribeVisibleLogicalRangeChange(handler));
            crosshairHandlers.forEach(({ chart, handler }) => chart.subscribeCrosshairMove(handler));

            (window as any).__chartCleanup = () => {
                main.timeScale().unsubscribeVisibleLogicalRangeChange(handleMainScroll);
                subScrollHandlers.forEach(({ sub, handler }) => sub.timeScale().unsubscribeVisibleLogicalRangeChange(handler));
                crosshairHandlers.forEach(({ chart, handler }) => chart.unsubscribeCrosshairMove(handler));
            };

        }, 100);

        return () => {
            clearTimeout(timer);
            if ((window as any).__chartCleanup) {
                (window as any).__chartCleanup();
                (window as any).__chartCleanup = undefined;
            }
        };
    }, [visibleIndicators, paneHeights]);


    // 4. Data Processing
    useEffect(() => {
        if (data.length === 0) return;

        if (candleSeriesRef.current) {
            const validData = data.filter(d => !isNaN(d.open) && !isNaN(d.close));
            if (validData.length > 0) {
                candleSeriesRef.current.setData(validData as unknown as CandlestickData<UTCTimestamp>[]);
            }
        }

        if (volumeSeriesRef.current && indicatorsData) {
            const volSMA = indicatorsData.volSMA;
            const coloredVolData = volData
                .filter(v => !isNaN(v.value))
                .map((v, i) => {
                    const avg = volSMA[i];
                    const isClimax = avg && v.value > avg * 2.5;
                    const isLow = avg && v.value < avg * 0.5;
                    const isUp = (data[i] && data[i].close >= data[i].open);

                    let color = isUp ? 'rgba(198, 255, 0, 0.4)' : 'rgba(156, 39, 176, 0.4)';
                    if (isClimax) color = isUp ? '#ffffff' : '#FFEB3B';
                    if (isLow) color = isUp ? 'rgba(198, 255, 0, 0.1)' : 'rgba(156, 39, 176, 0.1)';

                    return {
                        time: v.time,
                        value: v.value,
                        color: color
                    };
                });

            if (coloredVolData.length > 0) {
                volumeSeriesRef.current.setData(coloredVolData as unknown as HistogramData<UTCTimestamp>[]);
            }
        }

        if (!indicatorsData) return;

        if (visibleIndicators.has('BB') && indicatorsData.bb) {
            bbUpperRef.current?.applyOptions({ visible: true }); bbLowerRef.current?.applyOptions({ visible: true });
            bbUpperRef.current?.setData(safeData(indicatorsData.bb.upper) as unknown as ILineData<UTCTimestamp>[]);
            bbLowerRef.current?.setData(safeData(indicatorsData.bb.lower) as unknown as ILineData<UTCTimestamp>[]);
        } else {
            bbUpperRef.current?.applyOptions({ visible: false }); bbLowerRef.current?.applyOptions({ visible: false });
        }

        if (visibleIndicators.has('EMA20') && indicatorsData.ema20) {
            const emaData = indicatorsData.ema20.map((v: number, i: number) => ({ time: data[i].time, value: v }));
            ema20Ref.current?.applyOptions({ visible: true });
            ema20Ref.current?.setData(safeData(emaData) as unknown as ILineData<UTCTimestamp>[]);
        } else { ema20Ref.current?.applyOptions({ visible: false }); }

        if (visibleIndicators.has('EMA50') && indicatorsData.ema50) {
            const emaData = indicatorsData.ema50.map((v: number, i: number) => ({ time: data[i].time, value: v }));
            ema50Ref.current?.applyOptions({ visible: true });
            ema50Ref.current?.setData(safeData(emaData) as unknown as ILineData<UTCTimestamp>[]);
        } else { ema50Ref.current?.applyOptions({ visible: false }); }

        if (visibleIndicators.has('RSI') && rsiSeriesRef.current && indicatorsData.rsi) {
            rsiSeriesRef.current.setData(safeData(indicatorsData.rsi) as unknown as ILineData<UTCTimestamp>[]);
        }
        if (visibleIndicators.has('ADX') && adxSeriesRef.current && indicatorsData.adx) {
            adxSeriesRef.current.setData(safeData(indicatorsData.adx.adx) as unknown as ILineData<UTCTimestamp>[]);
            diPlusSeriesRef.current?.setData(safeData(indicatorsData.adx.pdi) as unknown as ILineData<UTCTimestamp>[]);
            diMinusSeriesRef.current?.setData(safeData(indicatorsData.adx.ndi) as unknown as ILineData<UTCTimestamp>[]);
        }
        if (visibleIndicators.has('Didi') && didiShortRef.current && indicatorsData.didi) {
            didiShortRef.current.setData(safeData(indicatorsData.didi.short) as unknown as ILineData<UTCTimestamp>[]);
            didiLongRef.current?.setData(safeData(indicatorsData.didi.long) as unknown as ILineData<UTCTimestamp>[]);
        }
        if (visibleIndicators.has('TRIX') && trixLineRef.current && indicatorsData.trix) {
            trixLineRef.current.setData(safeData(indicatorsData.trix.trix) as unknown as ILineData<UTCTimestamp>[]);
            trixSignalRef.current?.setData(safeData(indicatorsData.trix.signal) as unknown as ILineData<UTCTimestamp>[]);
        }
        if (visibleIndicators.has('STOCH') && stochKRef.current && indicatorsData.stoch) {
            stochKRef.current.setData(safeData(indicatorsData.stoch.k) as unknown as ILineData<UTCTimestamp>[]);
            stochDRef.current?.setData(safeData(indicatorsData.stoch.d) as unknown as ILineData<UTCTimestamp>[]);
        }
        if (visibleIndicators.has('OBV') && obvSeriesRef.current && indicatorsData.obv) {
            obvSeriesRef.current.setData(safeData(indicatorsData.obv) as unknown as ILineData<UTCTimestamp>[]);
        }

    }, [data, volData, visibleIndicators, indicatorsData]);

    const renderPane = (id: string, title: string, ref: React.RefObject<HTMLDivElement | null>) => {
        if (!visibleIndicators.has(id)) return null;

        if (maximizedPane && maximizedPane !== id) return null;

        const isMaximized = maximizedPane === id;

        const showResizer = !isMaximized;

        // Verificar se é o último indicador visível para permitir expansão total
        const visibleIds = ['Didi', 'ADX', 'STOCH', 'TRIX', 'RSI', 'OBV'].filter(id => visibleIndicators.has(id));
        const isLastVisible = visibleIds[visibleIds.length - 1] === id;

        return (
            <div 
                className={`flex flex-col shrink-0 bg-[#1e222d] border border-[#2a2e39] rounded-lg overflow-hidden shadow-md transition-all duration-300 ${isMaximized ? 'h-full' : ''} ${isLastVisible ? 'mb-10' : ''}`} 
                style={isMaximized ? {} : { height: paneHeights[id] || DEFAULT_PANE_HEIGHT }}
            >
                {showResizer && (
                    <div
                        className="h-3 w-full bg-[#131722] hover:bg-[#C6FF00] cursor-row-resize flex items-center justify-center transition-colors opacity-80 hover:opacity-100 shrink-0"
                        onMouseDown={(e) => handleMouseDown(e, id)}
                    >
                        <div className="w-10 h-0.5 bg-[#2a2e39] group-hover:bg-[#C6FF00] rounded-full transition-colors"></div>
                    </div>
                )}
                <div className="flex items-center px-2 py-0.5 bg-[#1e222d] h-5 border-b border-[#2a2e39] justify-between group">
                    <span className="text-[9px] font-bold tracking-wider uppercase text-[#787b86]">{title}</span>
                    <div className="flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                        <button onClick={() => setMaximizedPane(isMaximized ? null : id)} className="text-[#787b86] hover:text-white transition-colors" title={isMaximized ? "Restaurar" : "Maximizar"}>
                            {isMaximized ? <MinimizeIcon /> : <MaximizeIcon />}
                        </button>
                    </div>
                </div>
                <div ref={ref} className={`w-full ${isMaximized ? 'h-full flex-1' : 'flex-1'}`} />
                
                {/* Drag handle extra apenas para o último indicador, permitindo puxar para baixo */}
                {isLastVisible && !isMaximized && (
                    <div
                        className="h-2 w-full bg-transparent hover:bg-[#C6FF0020] cursor-row-resize flex items-center justify-center transition-colors shrink-0"
                        onMouseDown={(e) => handleMouseDown(e, id)}
                    >
                        <div className="w-16 h-1 bg-[#2a2e39] group-hover:bg-[#C6FF00] rounded-full opacity-50"></div>
                    </div>
                )}
            </div>
        );
    };

    const isMainHidden = maximizedPane !== null && maximizedPane !== 'MAIN';
    const isMainMaximized = maximizedPane === 'MAIN';

    // JSX reutilizável: painel do candle principal
    const mainPanel = (
        <div
            className={`relative flex flex-col bg-[#1e222d] border border-[#2a2e39] rounded-lg overflow-hidden shadow-lg transition-all duration-300 ${
                splitView
                    ? 'flex-1 h-full min-w-0'
                    : isMainMaximized ? 'h-full' : 'shrink-0'
            }`}
            style={(!splitView && !isMainMaximized) ? { height: mainChartHeight } : {}}
        >
            <div className="absolute top-2 left-2 z-20 flex gap-1 opacity-0 hover:opacity-100 transition-opacity">
                <button
                    onClick={() => setShowTradeMarkers(!showTradeMarkers)}
                    className={`p-1.5 rounded border transition-all flex items-center gap-1.5 ${showTradeMarkers ? 'bg-[#C6FF00]/10 border-[#C6FF00]/40 text-[#C6FF00]' : 'bg-[#2a2e39]/50 border-transparent text-[#787b86]'}`}
                    title={showTradeMarkers ? "Ocultar Histórico de Trades" : "Mostrar Histórico de Trades"}
                >
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                        <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0118 0z" />
                        <circle cx="12" cy="10" r="3" />
                    </svg>
                    <span className="text-[9px] font-black uppercase tracking-tighter">{showTradeMarkers ? 'ON' : 'OFF'}</span>
                </button>
            </div>

            {!splitView && (
                <button
                    onClick={() => setMaximizedPane(isMainMaximized ? null : 'MAIN')}
                    className="absolute top-2 right-2 z-20 p-1.5 bg-[#2a2e39] bg-opacity-50 hover:bg-opacity-100 rounded text-[#787b86] hover:text-white transition-all opacity-0 hover:opacity-100"
                    title={isMainMaximized ? "Restaurar" : "Maximizar"}
                >
                    {isMainMaximized ? <MinimizeIcon /> : <MaximizeIcon />}
                </button>
            )}

            <div ref={mainChartContainerRef} className="flex-1 w-full h-full" />

            {rulerResult && (
                <div
                    className="absolute z-40 bg-[#1e222d] border border-[#C6FF00] rounded p-2 shadow-2xl pointer-events-none animate-fade-in flex flex-col gap-1 min-w-[120px]"
                    style={{
                        left: Math.min(rulerResult.x + 15, (mainChartContainerRef.current?.clientWidth || 0) - 135),
                        top:  Math.min(rulerResult.y + 15, (mainChartContainerRef.current?.clientHeight || 0) - 100),
                    }}
                >
                    <div className="flex justify-between items-center border-b border-[#2a2e39] pb-1 mb-1">
                        <span className="text-[10px] font-black text-[#C6FF00] uppercase tracking-wider">MEDIDOR %</span>
                        <button className="text-tvTextMuted hover:text-white pointer-events-auto" onClick={() => setRulerResult(null)}>
                            <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3"><path d="M18 6L6 18M6 6l12 12" /></svg>
                        </button>
                    </div>
                    <div className="flex flex-col">
                        <span className={`text-sm font-black ${rulerResult.changePct >= 0 ? 'text-[#C6FF00]' : 'text-[#F23645]'}`}>
                            {rulerResult.changePct > 0 ? '+' : ''}{rulerResult.changePct.toFixed(2)}%
                        </span>
                        <span className="text-[9px] text-tvTextMuted font-mono">{rulerResult.diff.toFixed(2)} pts</span>
                    </div>
                    <div className="flex justify-between items-center mt-1 pt-1 border-t border-[#2a2e39]">
                        <span className="text-[8px] text-tvTextMuted uppercase font-bold">Barras:</span>
                        <span className="text-[9px] text-white font-mono">{rulerResult.bars}</span>
                    </div>
                </div>
            )}

            {drawStart && (
                <div
                    className="absolute z-40 w-3 h-3 border-2 border-[#C6FF00] rounded-full pointer-events-none transform -translate-x-1/2 -translate-y-1/2 animate-pulse"
                    style={{ left: drawStart.x, top: drawStart.y }}
                />
            )}
        </div>
    );

    // JSX reutilizável: coluna de indicadores
    const indicatorPanes = (
        <div className={`flex flex-col gap-2 overflow-y-auto custom-scrollbar pr-1 ${
            splitView
                ? 'h-full'
                : isMainMaximized ? 'hidden' : (maximizedPane ? 'h-full' : 'flex-1')
        }`} style={splitView ? { width: '40%', minWidth: 180 } : {}}>
            {renderPane('Didi',  'Agulhada Didi',           didiChartContainerRef)}
            {renderPane('ADX',   'ADX (14)',                 adxChartContainerRef)}
            {renderPane('STOCH', 'STOCH RSI (14, 14, 3, 3)', stochChartContainerRef)}
            {renderPane('TRIX',  'TRIX (9, 4)',              trixChartContainerRef)}
            {renderPane('RSI',   'IFR (RSI 14)',             rsiChartContainerRef)}
            {renderPane('OBV',   'OBV (On-Balance Volume)',  obvChartContainerRef)}
        </div>
    );

    return (
        <div
            className={`h-full bg-[#131722] p-1 relative ${splitView ? 'flex flex-row gap-1' : 'flex flex-col gap-2'}`}
            ref={containerRef}
        >
            {isTransitioning && (
                <div className="absolute inset-0 bg-[#131722] z-30 flex items-center justify-center pointer-events-none">
                    <div className="w-5 h-5 border-2 border-[#2a2e39] border-t-tvBlue rounded-full animate-spin opacity-60" />
                </div>
            )}

            {splitView ? (
                // ── SPLIT MODE: candles à esquerda, indicadores à direita ──
                <>
                    {mainPanel}
                    {/* Divisor vertical */}
                    <div
                        className="w-1.5 bg-[#131722] hover:bg-[#C6FF00] cursor-col-resize shrink-0 flex items-center justify-center transition-colors group z-20"
                        title="Divisor"
                    >
                        <div className="h-10 w-0.5 bg-[#2a2e39] group-hover:bg-[#C6FF00] rounded-full transition-colors" />
                    </div>
                    {indicatorPanes}
                </>
            ) : (
                // ── MODO NORMAL: candles em cima, indicadores em baixo ──
                <>
                    {!isMainHidden && mainPanel}

                    {!isMainHidden && !isMainMaximized && (
                        <div
                            className="h-3 w-full bg-[#131722] hover:bg-[#C6FF00] cursor-row-resize flex items-center justify-center transition-colors group z-20 shrink-0"
                            onMouseDown={(e) => handleMouseDown(e, 'MAIN')}
                        >
                            <div className="w-12 h-1 bg-[#2a2e39] group-hover:bg-[#C6FF00] rounded-full transition-colors shadow-sm" />
                        </div>
                    )}

                    {indicatorPanes}
                </>
            )}
        </div>
    );
};

export default Chart;