import React, { useState, useEffect, useRef, useCallback } from 'react';
import Chart from './components/Chart';
import ProChart from './components/ProChart';
import ExchangeSelector, { ExchangeBadge } from './components/ExchangeSelector';
import CandleTimer from './components/CandleTimer';
import { InfoIcon } from './components/Tooltip';
import MobileNav, { MobileHeader, MobileSidebar, QuickActionButton } from './components/MobileNav';
import MobileMarketList from './components/MobileMarketList';
import MobileScannerList from './components/MobileScannerList';
import SignalExplanationModal from './components/SignalExplanationModal';
import { Ticker24h, fetchHistoricalData, fetchMultiFrameData, FearGreedData, OrderBookPressure } from './services/binanceService';
import { ExchangeType, fetchPairsFromExchange, AVAILABLE_EXCHANGES } from './services/exchangeManager';
import { calculateDidiIndex, calculateBollingerBands, calculateTRIX, calculateVolumeSMA, calculateEMA, calculateRVOL } from './utils/indicators';
import { STRATEGY_LIST } from './utils/strategies';
import { Signal, checkAgulhadaSignal, IndicatorStatus } from './utils/signals';
import { useWatchlist } from './hooks/useWatchlist';
import { useAlerts } from './hooks/useAlerts';
import { useScanner } from './hooks/useScanner';
import { useMarketData } from './hooks/useMarketData';
import type { ScannerConfig, ScanResult, MatrixResult, ScannerMode } from './hooks/useScanner';
import type { VolumeAnalysisResult } from './hooks/useMarketData';
import { useLocalStorage } from './hooks/useLocalStorage';
import { useTrackedTrades } from './hooks/useTrackedTrades';
import { useCoinDNA } from './hooks/useCoinDNA';
import { useSignalDatabase } from './hooks/useSignalDatabase';
import { usePullbackScanner } from './hooks/usePullbackScanner';
import type { PullbackSignal } from './hooks/usePullbackScanner';
import { useMasterScanner } from './hooks/useMasterScanner';
import type { MasterSignal, MasterBadge, TFResult, TFIndicatorDetail } from './hooks/useMasterScanner';
import { fetchMarketCaps, symbolToBase } from './utils/coinGecko';
import { useLiquidations } from './hooks/useLiquidations';
import TradeMonitor from './components/TradeMonitor';
import BacktestPanel from './components/BacktestPanel';
import CoinIntelPanel from './components/CoinIntelPanel';

type MarketType = 'CRYPTO' | 'B3';
type WatchlistFilter = 'ALL' | 'GAINERS' | 'LOSERS' | 'VOL' | 'AI' | 'DEFI' | 'L1' | 'GAMING' | 'MEME';
type ChartType = 'TV' | 'QUANT';
type SidebarTab = 'MARKET' | 'SCANNER' | 'VOLUME' | 'TRADES' | 'BACKTEST' | 'INTEL' | 'PULLBACK' | 'MASTER';
type ScannerView = 'CONFIG' | 'RESULTS';

interface ChartTab {
    id: string;
    symbol: string;
    interval: string;
}

interface ContextMenuState {
    visible: boolean;
    x: number;
    y: number;
    symbol: string;
}

// --- ICONS FOR TOOLBAR ---
const Icons = {
    Cursor: () => <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M3 3l7.07 16.97 2.51-7.39 7.39-2.51L3 3z" /><path d="M13 13l6 6" /></svg>,
    Line: () => <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><line x1="5" y1="19" x2="19" y2="5" /></svg>,
    Fib: () => <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M4 4h16M4 8h16M4 12h16M4 16h16M4 20h16" /></svg>,
    Brush: () => <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" /><path d="M15 3a3 3 0 0 1 4.24 2.83l-7.07 7.07L9 14l1.1-3.17 7.07-7.07z" /></svg>,
    Text: () => <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M4 7V4h16v3M9 20h6M12 4v16" /></svg>,
    Pattern: () => <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M3 21l4-12 4 8 4-10 6 14" /></svg>,
    Ruler: () => <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M2 12h20M4 12v3M8 12v3M12 12v5M16 12v3M20 12v3" /></svg>,
    Trash: () => <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polyline points="3 6 5 6 21 6" /><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" /></svg>
};

// Play a subtle beep
const playAlertSound = () => {
    try {
        const AudioContext = window.AudioContext || (window as any).webkitAudioContext;
        if (!AudioContext) return;
        const ctx = new AudioContext();
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.type = 'sine';
        osc.frequency.setValueAtTime(880, ctx.currentTime); // High pitch A5
        osc.frequency.exponentialRampToValueAtTime(440, ctx.currentTime + 0.1); // Drop to A4
        gain.gain.setValueAtTime(0.1, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.1);
        osc.start();
        osc.stop(ctx.currentTime + 0.1);
    } catch (e) { console.error("Audio error", e); }
};

// --- CMC STYLE GAUGE COMPONENT ---
const SentimentGauge = ({ value }: { value: number }) => {
    const getColor = (v: number) => {
        if (v < 25) return '#F23645'; // Extreme Fear
        if (v < 47) return '#FF9800'; // Fear
        if (v < 53) return '#E0E0E0'; // Neutral
        if (v < 75) return '#C6FF00'; // Greed
        return '#089981'; // Extreme Greed
    };

    const color = getColor(value);

    return (
        <div className="relative flex flex-col items-center justify-end -mb-1">
            <svg width="64" height="36" viewBox="0 0 64 36" className="overflow-visible">
                {/* Background Track (Gray) */}
                <path d="M 4 32 A 28 28 0 0 1 60 32" fill="none" stroke="#2a2e39" strokeWidth="6" strokeLinecap="round" />

                {/* Value Track (Colored) */}
                {/* Circumference of semi-circle r=28 is PI*28 ≈ 88 */}
                <path
                    d="M 4 32 A 28 28 0 0 1 60 32"
                    fill="none"
                    stroke={color}
                    strokeWidth="6"
                    strokeLinecap="round"
                    strokeDasharray="88"
                    strokeDashoffset={88 - (value / 100) * 88}
                    className="transition-all duration-1000 ease-out shadow-[0_0_10px_currentColor]"
                />
            </svg>
            <div className="absolute bottom-0 flex flex-col items-center">
                <span className="text-[14px] font-black leading-none text-white drop-shadow-md">{value}</span>
            </div>
        </div>
    );
};

const App: React.FC = () => {
    const [tabs, setTabs] = useLocalStorage<ChartTab[]>('ziii_tabs', [{ id: '1', symbol: 'BTCUSDT', interval: '1h' }]);
    const [activeTabId, setActiveTabId] = useLocalStorage<string>('ziii_activeTab', '1');

    const [marketType, setMarketType] = useLocalStorage<MarketType>('ziii_marketType', 'CRYPTO');
    const [selectedExchange, setSelectedExchange] = useLocalStorage<ExchangeType>('ziii_exchange', 'BINANCE');
    const [isLoadingExchange, setIsLoadingExchange] = useState(false);
    const [currentPrice, setCurrentPrice] = useState<number | null>(null);

    const [isMobile, setIsMobile] = useState(window.innerWidth < 768);
    const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
    const [mobileTab, setMobileTab] = useState<'CHART' | 'LIST' | 'SCANNER' | 'SETTINGS'>('CHART');
    const [chartType, setChartType] = useLocalStorage<ChartType>('ziii_chartType', 'TV');
    const [chartSplitView, setChartSplitView] = useState(false);
    const [visibleIndicatorsArr, setVisibleIndicatorsArr] = useLocalStorage<string[]>('ziii_indicators', ['Didi', 'ADX', 'BB', 'EMA20']);
    const visibleIndicators = new Set(visibleIndicatorsArr);
    const setVisibleIndicators = (s: Set<string>) => setVisibleIndicatorsArr(Array.from(s));
    const [sidebarTab, setSidebarTab] = useLocalStorage<SidebarTab>('ziii_sidebarTab', 'MARKET');
    const [showRightPanel, setShowRightPanel] = useState(!window.matchMedia('(max-width: 768px)').matches);

    const [liveSignals, setLiveSignals] = useState<Signal[]>([]);
    const [scannerView, setScannerView] = useState<ScannerView>('CONFIG');

    // Volume Scanner (local — não tem hook próprio ainda)
    const [volumeResults, setVolumeResults] = useState<VolumeAnalysisResult[]>([]);
    const [isVolumeScanning, setIsVolumeScanning] = useState(false);
    const isVolScanningRef = useRef(false);
    const [volumeScanInterval, setVolumeScanInterval] = useLocalStorage<string>('ziii_volInterval', '1h');
    const [volumeSortMode, setVolumeSortMode] = useState<'RVOL' | 'LIQ'>('RVOL');
    const [volumeViewMode, setVolumeViewMode] = useLocalStorage<'SIMPLE' | 'MATRIX'>('ziii_volMode', 'SIMPLE');
    const [volumeMultiResults, setVolumeMultiResults] = useState<{ symbol: string; price: number; change: number; tfs: Record<string, number>; maxRvol: number }[]>([]);
    const [volScanProgress, setVolScanProgress] = useState(0);

    const [contextMenu, setContextMenu] = useState<ContextMenuState>({ visible: false, x: 0, y: 0, symbol: '' });
    const [activeMatrixCards, setActiveMatrixCards] = useState<Record<string, MatrixResult>>({});
    const [activeVolumeCards, setActiveVolumeCards] = useState<Record<string, VolumeAnalysisResult>>({});

    const [activeTool, setActiveTool] = useState<string>('Cursor');
    const [quickSearchVisible, setQuickSearchVisible] = useState(false);
    const [quickSearchTerm, setQuickSearchTerm] = useState('');
    const quickSearchInputRef = useRef<HTMLInputElement>(null);

    // State for Signal Explanation Modal
    const [explanationModalVisible, setExplanationModalVisible] = useState(false);
    const [selectedSignalResult, setSelectedSignalResult] = useState<ScanResult | null>(null);

    // --- SIDEBAR RESIZING LOGIC ---
    const [sidebarWidth, setSidebarWidth] = useState(320); // Default 80 (320px)
    const isResizingSidebar = useRef(false);

    const handleSidebarMouseDown = (e: React.MouseEvent) => {
        e.preventDefault();
        isResizingSidebar.current = true;
        document.addEventListener('mousemove', handleSidebarMouseMove);
        document.addEventListener('mouseup', handleSidebarMouseUp);
        document.body.style.cursor = 'col-resize';
        document.body.style.userSelect = 'none';
    };

    const handleSidebarMouseMove = useCallback((e: MouseEvent) => {
        if (!isResizingSidebar.current) return;
        const newWidth = window.innerWidth - e.clientX;
        // Limit width between 250px and 600px
        if (newWidth >= 250 && newWidth <= 600) {
            setSidebarWidth(newWidth);
        }
    }, []);

    const handleSidebarMouseUp = () => {
        isResizingSidebar.current = false;
        document.removeEventListener('mousemove', handleSidebarMouseMove);
        document.removeEventListener('mouseup', handleSidebarMouseUp);
        document.body.style.cursor = 'default';
        document.body.style.userSelect = 'auto';
        window.dispatchEvent(new Event('resize'));
    };

    const handleOpenExplanation = (result: ScanResult) => {
        setSelectedSignalResult(result);
        setExplanationModalVisible(true);
    };

    const intervals = ['1m', '5m', '15m', '1h', '4h', '1d', '1w'];
    const activeTab = tabs.find(t => t.id === activeTabId) || tabs[0];

    // --- HOOKS ---
    const {
        watchlist, filteredWatchlist, watchlistFilter, setWatchlistFilter,
        trendInfo, searchTerm, setSearchTerm, isLoading: isLoadingWatchlist,
        loadWatchlist
    } = useWatchlist();

    const {
        alerts, showToast, soundEnabled,
        triggerAlert, dismissToast, toggleSound, setShowToast
    } = useAlerts();

    const {
        isScanning, scanProgress, scanLog, scannerResults, matrixResults,
        scannerMode, setScannerMode, scanInterval, setScanInterval,
        scanConfig, setScanConfig, startScan, stopScan,
        scanStrategies, setScanStrategies, scanComboMode, setScanComboMode,
    } = useScanner(triggerAlert);

    const {
        globalSentiment, coinSentiment, indicatorStates, headerMatrix, activeSymbolVol,
        analyzeActiveSymbol
    } = useMarketData();

    const [defaultLeverage, setDefaultLeverage] = useLocalStorage<number>('ziii_leverage', 10);
    const [defaultCapital, setDefaultCapital] = useLocalStorage<number>('ziii_capital', 100);

    const { openTrades, closedTrades, tfStats, addTrade, closeTrade, clearHistory, portfolioHeat, updateSLTP } = useTrackedTrades(
        (trade) => triggerAlert(trade.symbol, `Trade ${trade.status}: ${trade.pnlPercent.toFixed(1)}%`, trade.score, trade.timeframe, trade.type)
    );

    const { profiles: dnaProfiles, loading: dnaLoading, progress: dnaProgress, getDNA, buildDNA } = useCoinDNA();
    const { logSignal, updatePrice: updateSignalPrice, getSignalQuality } = useSignalDatabase();
    const { signals: pullbackSignals, isRunning: isPullbackRunning, progress: pullbackProgress, log: pullbackLog, run: runPullback } = usePullbackScanner();
    const [pullbackTF, setPullbackTF] = useLocalStorage<string>('ziii_pullbackTF', '1h');
    const { signals: masterSignals, isRunning: isMasterRunning, progress: masterProgress, log: masterLog, run: runMaster } = useMasterScanner();
    const [masterMinConvergence, setMasterMinConvergence] = useLocalStorage<2 | 3 | 4>('ziii_masterConv', 2);
    const [masterCombineVolume, setMasterCombineVolume] = useLocalStorage<boolean>('ziii_masterVol', true);
    const [masterViewMode, setMasterViewMode] = useLocalStorage<'LIST' | 'MATRIX'>('ziii_masterView', 'LIST');
    const [masterExpanded, setMasterExpanded] = useState<Set<string>>(new Set());
    const [masterMarketCaps, setMasterMarketCaps] = useState<Record<string, number>>({});
    const [showLiquidations, setShowLiquidations] = useLocalStorage<boolean>('ziii_showLiq', false);
    const { getEventsForSymbol } = useLiquidations(
        watchlist.slice(0, 20).map(t => t.symbol),
        showLiquidations
    );

    // Fetch market caps com cache (utils/coinGecko.ts — TTL 10min)
    useEffect(() => {
        if (masterSignals.length === 0) return;
        const symbols = [...new Set(masterSignals.map(s => s.symbol))] as string[];
        fetchMarketCaps(symbols).then(caps => {
            if (Object.keys(caps).length > 0)
                setMasterMarketCaps(prev => ({ ...prev, ...caps }));
        });
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [masterSignals.map(s => s.symbol).sort().join(',')]);

    // Auto-track scanner signals com score >= 80
    useEffect(() => {
        scannerResults
            .filter(r => r.score >= 80)
            .forEach(r => {
                addTrade(r.symbol, r.type, r.price, r.interval, r.score, r.price * 0.015, defaultLeverage, defaultCapital, {
                    type: 'SCANNER',
                    indicator: r.indicator,
                    confluence: r.confluence,
                    score: r.score,
                    regime: r.regime,
                    regimeConfidence: r.regimeConfidence,
                    slPct: r.slPct,
                    tpPct: r.tpPct,
                    atrPct: r.atrPct,
                    kellySuggestionUSDT: r.kellySuggestionUSDT,
                    indicatorSnapshot: r.indicatorSnapshot,
                });
            });
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [scannerResults]);

    // Log ALL scanner signals >= 60 into the Lapidação database
    const loggedSignalIds = React.useRef<Set<string>>(new Set());
    useEffect(() => {
        scannerResults
            .filter(r => r.score >= 60)
            .forEach(r => {
                // Dedup por preço arredondado (4 sig figs) — evita logar o mesmo sinal com preços ligeiramente diferentes
                const priceKey = r.price.toPrecision(4);
                const dedupKey = `${r.symbol}_${r.interval}_${r.type}_${priceKey}`;
                if (loggedSignalIds.current.has(dedupKey)) return;
                loggedSignalIds.current.add(dedupKey);
                // Usa SL/TP adaptativo do scanner quando disponível; fallback conservador
                const atrFallback = r.price * 0.015;
                const sl = r.slPct != null
                    ? (r.type === 'BUY' ? r.price * (1 - r.slPct / 100) : r.price * (1 + r.slPct / 100))
                    : (r.type === 'BUY' ? r.price - atrFallback * 2 : r.price + atrFallback * 2);
                const tp = r.tpPct != null
                    ? (r.type === 'BUY' ? r.price * (1 + r.tpPct / 100) : r.price * (1 - r.tpPct / 100))
                    : (r.type === 'BUY' ? r.price + atrFallback * 3 : r.price - atrFallback * 3);
                logSignal(r.symbol, r.interval, r.indicator ?? 'AGULHADA', r.type, r.price, sl, tp, r.score, {}, r.regime);
            });
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [scannerResults]);

    useEffect(() => {
        const handleResize = () => setIsMobile(window.innerWidth < 768);
        window.addEventListener('resize', handleResize);

        const handleClickOutside = () => {
            setContextMenu(prev => ({ ...prev, visible: false }));
        };

        window.addEventListener('click', handleClickOutside);

        // ROBUST GLOBAL KEYDOWN LISTENER
        const handleGlobalKeyDown = (e: KeyboardEvent) => {
            // Ignore if typing in an input or content editable
            const target = e.target as HTMLElement;
            if (['INPUT', 'TEXTAREA'].includes(target.tagName) || target.isContentEditable) {
                return;
            }

            // Only single alphanumeric chars, no modifiers
            if (e.key.length === 1 && /[a-zA-Z0-9]/.test(e.key) && !e.ctrlKey && !e.altKey && !e.metaKey) {
                setQuickSearchVisible(true);
                setQuickSearchTerm(prev => {
                    // If it was already visible, append? No, TradingView style replaces usually or starts new
                    // If closed, start with key. If open, React input handles subsequent keys.
                    return e.key;
                });
                // We don't prevent default here to allow the character to flow to the input once focused, 
                // but since we are showing the modal, we manually set the term.
            }

            if (e.key === 'Escape') {
                setQuickSearchVisible(false);
                setQuickSearchTerm('');
            }
        };

        document.addEventListener('keydown', handleGlobalKeyDown);

        return () => {
            window.removeEventListener('resize', handleResize);
            window.removeEventListener('click', handleClickOutside);
            document.removeEventListener('keydown', handleGlobalKeyDown);
        };
    }, []);

    useEffect(() => {
        if (quickSearchVisible && quickSearchInputRef.current) {
            quickSearchInputRef.current.focus();
        }
    }, [quickSearchVisible]);

    useEffect(() => {
        loadWatchlistForExchange(marketType, selectedExchange);
    }, [marketType, selectedExchange]);

    // Disparar análise do símbolo ativo ao trocar de aba
    useEffect(() => {
        analyzeActiveSymbol(activeTab.symbol, activeTab.interval);
    }, [activeTab.symbol, activeTab.interval]);

    // Se o tab INTEL está aberto, carrega DNA quando símbolo muda
    useEffect(() => {
        if (sidebarTab === 'INTEL') getDNA(activeTab.symbol);
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [activeTab.symbol, sidebarTab]);


    const loadWatchlistForExchange = async (type: MarketType, exchange: ExchangeType = selectedExchange) => {
        setIsLoadingExchange(true);
        try {
            await loadWatchlist(type);
        } finally {
            setIsLoadingExchange(false);
        }
    };

    const handleOpenSymbol = (symbol: string, interval: string = '1h') => {
        const existing = tabs.find(t => t.symbol === symbol);
        if (existing) {
            setActiveTabId(existing.id);
            if (existing.interval !== interval) {
                setTabs(prev => prev.map(t => t.id === existing.id ? { ...t, interval } : t));
            }
        } else {
            const newTab: ChartTab = { id: Date.now().toString(), symbol, interval };
            setTabs(prev => [...prev, newTab]);
            setActiveTabId(newTab.id);
        }
        if (window.innerWidth < 768) setShowRightPanel(false);
        setQuickSearchVisible(false);
    };

    const handleCloseTab = (e: React.MouseEvent, id: string) => {
        e.stopPropagation();
        const newTabs = tabs.filter(t => t.id !== id);
        if (newTabs.length === 0) {
            setTabs([{ id: Date.now().toString(), symbol: 'BTCUSDT', interval: '1h' }]);
            setActiveTabId(newTabs[0]?.id || Date.now().toString());
        } else {
            setTabs(newTabs);
            if (activeTabId === id) {
                setActiveTabId(newTabs[newTabs.length - 1].id);
            }
        }
    };

    const updateActiveTabInterval = (newInt: string) => {
        setTabs(prev => prev.map(t => t.id === activeTabId ? { ...t, interval: newInt } : t));
    };

    const toggleIndicator = (key: string) => {
        const newSet = new Set(visibleIndicators);
        if (newSet.has(key)) newSet.delete(key);
        else newSet.add(key);
        setVisibleIndicators(newSet);
    };

    // --- CONTEXT MENU LOGIC ---
    const handleContextMenu = (e: React.MouseEvent, symbol: string) => {
        e.preventDefault();
        setContextMenu({
            visible: true,
            x: e.clientX,
            y: e.clientY,
            symbol
        });
    };

    const toggleMatrixAnalysis = async (symbol: string) => {
        if (activeMatrixCards[symbol]) {
            const newCards = { ...activeMatrixCards };
            delete newCards[symbol];
            setActiveMatrixCards(newCards);
            return;
        }
        setActiveMatrixCards(prev => ({ ...prev, [symbol]: { symbol, price: 0, score: 0, timeframes: {} as any, loading: true } }));
        try {
            const multiData = await fetchMultiFrameData(symbol, ['15m', '1h', '4h', '1d']);
            const result: any = { symbol: symbol, price: 0, timeframes: {}, loading: false };
            let totalScore = 0;
            for (const tf of ['15m', '1h', '4h', '1d']) {
                const candles = multiData[tf];
                if (!candles || candles.length < 50) { result.timeframes[tf] = 'NEUTRAL'; continue; }
                const idx = candles.length - 1;
                const close = candles[idx].close;
                let cellStatus = 'NEUTRAL';
                let cellScore = 0;
                const didi = calculateDidiIndex(candles);
                const bb = scanConfig.bb ? calculateBollingerBands(candles, 8, 2) : { rawUpper: [], rawLower: [] };
                const trix = scanConfig.trix ? calculateTRIX(candles, 9, 4) : null;
                if (scanConfig.didi) {
                    const agulhada = checkAgulhadaSignal(idx, didi, null, [], [], close, bb as any);
                    if (agulhada) { cellStatus = agulhada.type === 'BUY' ? 'AGULHADA_BUY' : 'AGULHADA_SELL'; cellScore += 40; }
                    else {
                        const mc = didi.rawShort[idx]; const ml = didi.rawLong[idx];
                        if (mc > ml && mc > 0) { cellStatus = 'BUY'; cellScore += 5; } else if (mc < ml && mc < 0) { cellStatus = 'SELL'; cellScore += 5; }
                    }
                }
                if (scanConfig.trix && trix) {
                    const currTrix = trix.trix[idx]?.value; const currSig = trix.signal[idx]?.value;
                    const prevTrix = trix.trix[idx - 1]?.value; const prevSig = trix.signal[idx - 1]?.value;
                    if (prevTrix <= prevSig && currTrix > currSig) { if (cellStatus !== 'AGULHADA_BUY') cellStatus = 'BUY'; cellScore += 15; }
                    else if (prevTrix >= prevSig && currTrix < currSig) { if (cellStatus !== 'AGULHADA_SELL') cellStatus = 'SELL'; cellScore += 15; }
                }
                result.timeframes[tf] = cellStatus; totalScore += cellScore;
            }
            result.score = totalScore;
            setActiveMatrixCards(prev => ({ ...prev, [symbol]: result }));
        } catch (e) {
            const newCards = { ...activeMatrixCards }; delete newCards[symbol]; setActiveMatrixCards(newCards);
        }
    };

    // --- VOLUME ANALYSIS LOGIC ---
    const toggleVolumeAnalysis = async (symbol: string) => {
        // Toggle OFF
        if (activeVolumeCards[symbol]) {
            const newCards = { ...activeVolumeCards };
            delete newCards[symbol];
            setActiveVolumeCards(newCards);
            return;
        }

        // Initialize
        setActiveVolumeCards(prev => ({ ...prev, [symbol]: { symbol, rvol: 0, currentVol: 0, avgVol: 0, price: 0, change: 0, status: 'NORMAL', loading: true } }));

        try {
            // Use 1h timeframe for volume check
            const { candles, volume } = await fetchHistoricalData(symbol, '1h', 50);

            if (volume.length < 21) {
                throw new Error("Not enough volume data");
            }

            const rvolData = calculateRVOL(volume, 20);
            const volSMA = calculateVolumeSMA(volume, 20);

            const idx = volume.length - 1;
            const currentRvol = rvolData[idx] || 0;
            const currentVol = volume[idx].value;
            const avgVol = volSMA[idx];
            const lastCandle = candles[idx];

            let status: VolumeAnalysisResult['status'] = 'NORMAL';
            if (currentRvol > 2.5) status = 'EXPLOSION';
            else if (currentRvol > 1.3) status = 'HIGH';
            else if (currentRvol < 0.5) status = 'LOW';

            setActiveVolumeCards(prev => ({
                ...prev,
                [symbol]: {
                    symbol,
                    rvol: currentRvol,
                    currentVol,
                    avgVol,
                    price: lastCandle.close,
                    change: ((lastCandle.close - candles[idx - 1].close) / candles[idx - 1].close) * 100,
                    status,
                    loading: false
                }
            }));

        } catch (e) {
            console.error("Volume analysis error", e);
            const newCards = { ...activeVolumeCards };
            delete newCards[symbol];
            setActiveVolumeCards(newCards);
        }
    };

    // --- VOLUME SCANNER (BATCH) ---
    const runVolumeScanner = async () => {
        if (isVolumeScanning) { isVolScanningRef.current = false; setIsVolumeScanning(false); return; }
        isVolScanningRef.current = true;
        setIsVolumeScanning(true);
        setVolumeResults([]);
        setVolScanProgress(0);

        const BATCH_SIZE = 5;
        const targets = watchlist;

        for (let i = 0; i < targets.length; i += BATCH_SIZE) {
            if (!isVolScanningRef.current) break;
            const batch = targets.slice(i, i + BATCH_SIZE);
            const batchResults: VolumeAnalysisResult[] = [];

            await Promise.all(batch.map(async (t) => {
                try {
                    const { candles, volume } = await fetchHistoricalData(t.symbol, volumeScanInterval, 30);
                    if (volume.length < 22) return;
                    const idx = volume.length - 1;
                    const volSMA = calculateVolumeSMA(volume, 20);
                    const avg = volSMA[idx];
                    const current = volume[idx].value;
                    const rvol = avg > 0 ? current / avg : 0;
                    const qVol = parseFloat(t.quoteVolume);
                    if (rvol > 1.2 || qVol > 50000000) {
                        let status: VolumeAnalysisResult['status'] = 'NORMAL';
                        if (rvol > 2.5) status = 'EXPLOSION';
                        else if (rvol > 1.5) status = 'HIGH';
                        if (rvol < 0.5) status = 'LOW';
                        batchResults.push({ symbol: t.symbol, rvol, currentVol: current, avgVol: avg, quoteVolume: qVol, price: candles[idx].close, change: parseFloat(t.priceChangePercent), status, loading: false });
                    }
                } catch (e) { /* ignore */ }
            }));

            if (batchResults.length > 0) {
                setVolumeResults(prev => [...prev, ...batchResults].sort((a, b) => b.rvol - a.rvol));
            }
            setVolScanProgress(Math.round(((i + batch.length) / targets.length) * 100));
            await new Promise(r => setTimeout(r, 100));
        }
        isVolScanningRef.current = false;
        setIsVolumeScanning(false);
    };

    // --- VOLUME MATRIX SCANNER (multi-TF) ---
    const runVolumeMultiScanner = async () => {
        if (isVolumeScanning) { isVolScanningRef.current = false; setIsVolumeScanning(false); return; }
        isVolScanningRef.current = true;
        setIsVolumeScanning(true);
        setVolumeMultiResults([]);
        setVolScanProgress(0);

        const BATCH_SIZE = 3;
        const TFS = ['15m', '1h', '4h', '1d'];
        const targets = watchlist;

        for (let i = 0; i < targets.length; i += BATCH_SIZE) {
            if (!isVolScanningRef.current) break;
            const batch = targets.slice(i, i + BATCH_SIZE);
            const batchRows: { symbol: string; price: number; change: number; tfs: Record<string, number>; maxRvol: number }[] = [];

            await Promise.all(batch.map(async (t) => {
                try {
                    const multiData = await fetchMultiFrameData(t.symbol, TFS);
                    const tfs: Record<string, number> = {};
                    for (const tf of TFS) {
                        const candles = multiData[tf] ?? [];
                        if (candles.length < 22) { tfs[tf] = 0; continue; }
                        const volArr = candles.map((c: { volume?: number; time: number }) => ({ value: c.volume ?? 0, time: c.time, color: '' }));
                        const sma = calculateVolumeSMA(volArr, 20);
                        const idx = candles.length - 1;
                        const avg = sma[idx] ?? 0;
                        tfs[tf] = avg > 0 ? (candles[idx].volume ?? 0) / avg : 0;
                    }
                    const maxRvol = Math.max(...Object.values(tfs).filter(v => v > 0), 0);
                    if (maxRvol > 1.2) {
                        const last1h = multiData['1h'];
                        batchRows.push({
                            symbol: t.symbol,
                            price: last1h?.[last1h.length - 1]?.close ?? 0,
                            change: parseFloat(t.priceChangePercent),
                            tfs,
                            maxRvol,
                        });
                    }
                } catch { /* ignore */ }
            }));

            if (batchRows.length > 0) {
                setVolumeMultiResults(prev => [...prev, ...batchRows].sort((a, b) => b.maxRvol - a.maxRvol));
            }
            setVolScanProgress(Math.round(((i + batch.length) / targets.length) * 100));
            await new Promise(r => setTimeout(r, 150));
        }
        isVolScanningRef.current = false;
        setIsVolumeScanning(false);
    };

    const getVolumeRvolDot = (rvol: number) => {
        if (rvol > 2.5) return 'w-3 h-3 rounded-full bg-[#C6FF00] animate-pulse shadow-[0_0_6px_#C6FF00]';
        if (rvol > 1.5) return 'w-2.5 h-2.5 rounded-full bg-[#C6FF00] opacity-60';
        if (rvol > 0.7) return 'w-2 h-2 rounded-full bg-gray-500';
        return 'w-1.5 h-1.5 rounded-full bg-[#9C27B0] opacity-40';
    };

    const handleStartScan = () => {
        setScannerView('RESULTS');
        startScan(watchlist);
    };

    const formatLargeNumber = (val: string | number) => {
        const v = Number(val);
        if (v >= 1e9) return (v / 1e9).toFixed(2) + 'B';
        if (v >= 1e6) return (v / 1e6).toFixed(2) + 'M';
        if (v >= 1e3) return (v / 1e3).toFixed(2) + 'K';
        return v.toFixed(2);
    };

    const formatMarketCap = (v: number) => {
        if (v >= 1e12) return '$' + (v / 1e12).toFixed(2) + 'T';
        if (v >= 1e9)  return '$' + (v / 1e9).toFixed(1) + 'B';
        if (v >= 1e6)  return '$' + (v / 1e6).toFixed(0) + 'M';
        return '$' + formatLargeNumber(v);
    };

    const getQuickSearchResults = () => {
        if (!quickSearchTerm) return [];
        return watchlist.filter(item => item.symbol.toLowerCase().includes(quickSearchTerm.toLowerCase())).slice(0, 10);
    };

    const getMatrixIcon = (status: string, size: 'small' | 'large' = 'small') => {
        const s = size === 'small' ? 'w-2.5 h-2.5' : 'w-6 h-6';
        const sNeutral = size === 'small' ? 'w-1.5 h-1.5' : 'w-4 h-4';
        switch (status) {
            case 'AGULHADA_BUY': return <span className={`${s} rounded-full bg-[#C6FF00] animate-pulse shadow-[0_0_15px_#C6FF00]`} title="Agulhada Compra"></span>;
            case 'AGULHADA_SELL': return <span className={`${s} rounded-full bg-[#9C27B0] animate-pulse shadow-[0_0_15px_#9C27B0]`} title="Agulhada Venda"></span>;
            case 'BUY': return <span className={`${s} rounded-full bg-[#C6FF00] opacity-80`} title="Tendência Alta"></span>;
            case 'SELL': return <span className={`${s} rounded-full bg-[#9C27B0] opacity-80`} title="Tendência Baixa"></span>;
            default: return <span className={`${sNeutral} rounded-full bg-[#2a2e39]`} title="Neutro"></span>;
        }
    };



    // ... (existing imports)

    return (
        <div className="flex flex-col h-screen font-sans bg-tvBg text-tvText overflow-hidden">

            {/* MOBILE HEADER (only visible on mobile) */}
            <MobileHeader
                symbol={activeTab.symbol}
                interval={activeTab.interval}
                price={currentPrice || undefined}
                change={watchlist.find(w => w.symbol === activeTab.symbol) ? parseFloat(watchlist.find(w => w.symbol === activeTab.symbol)!.priceChangePercent) : undefined}
                onSymbolClick={() => setQuickSearchVisible(true)}
                onMenuClick={() => setMobileMenuOpen(true)}
            />

            {/* WRAPPER FOR MAIN CONTENT & SIDEBAR */}
            <div className="flex-1 flex flex-col md:flex-row overflow-hidden min-h-0 main-content-mobile">

                {/* --- MOBILE MARKET LIST VIEW --- */}
                {isMobile && mobileTab === 'LIST' ? (
                    <MobileMarketList
                        markets={watchlist}
                        activeSymbol={activeTab.symbol}
                        onSelect={(symbol) => {
                            handleOpenSymbol(symbol);
                            setMobileTab('CHART'); // Go back to chart on select
                        }}
                    />
                ) : isMobile && mobileTab === 'SCANNER' ? (
                    <MobileScannerList
                        scannerMode={scannerMode}
                        setScannerMode={setScannerMode}
                        scannerView={scannerView}
                        setScannerView={setScannerView}
                        scanConfig={scanConfig}
                        setScanConfig={setScanConfig}
                        isScanning={isScanning}
                        startScan={startScan}
                        stopScan={() => { /* Implement stop logic if available */ }}
                        scanProgress={scanProgress}
                        results={scannerResults}
                        matrixResults={matrixResults}
                        onResultClick={(symbol, interval) => {
                            handleOpenSymbol(symbol, interval);
                            setMobileTab('CHART');
                        }}
                        scanInterval={scanInterval}
                        setScanInterval={setScanInterval}
                        selectedExchange={selectedExchange}
                        setSelectedExchange={setSelectedExchange}
                        activeMatrixCards={activeMatrixCards}
                    />
                ) : (
                    <>
                        {/* --- LEFT DRAWING TOOLBAR (Hidden on mobile) --- */}
                        <aside className="hidden md:flex w-12 bg-[#1e222d] border-r border-tvBorder flex-col items-center py-2 gap-4 shrink-0 z-20 left-toolbar">
                            {Object.keys(Icons).map(tool => (
                                <button
                                    key={tool}
                                    onClick={() => setActiveTool(tool)}
                                    className={`p-2 rounded transition-colors ${activeTool === tool ? 'text-[#C6FF00] bg-[#2a2e39]' : 'text-tvTextMuted hover:text-white hover:bg-[#2a2e39]'}`}
                                    title={tool}
                                >
                                    {/* @ts-ignore */}
                                    {Icons[tool]()}
                                </button>
                            ))}
                        </aside>

                        {/* --- MAIN CHART AREA --- */}
                        <main className="flex-1 flex flex-col relative h-full min-w-0">

                            {/* ALERT TOAST NOTIFICATION */}
                            {showToast && alerts.length > 0 && (
                                <div className="absolute bottom-4 right-4 z-50 bg-[#1e222d] border border-l-4 border-[#C6FF00] rounded-lg shadow-2xl p-4 w-72 animate-fade-in flex flex-col gap-1 cursor-pointer hover:bg-[#2a2e39]" onClick={() => handleOpenSymbol(alerts[0].symbol, alerts[0].timeframe !== 'MULTI' ? alerts[0].timeframe : '1h')}>
                                    <div className="flex justify-between items-start">
                                        <div className="flex items-center gap-2">
                                            <div className={`p-1.5 rounded-full ${alerts[0].type === 'BUY' ? 'bg-[#C6FF0020] text-[#C6FF00]' : 'bg-[#9C27B020] text-[#9C27B0]'}`}>
                                                {alerts[0].type === 'BUY' ? <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 7h8m0 0v8m0-8l-8 8-4-4-6 6" /></svg> : <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 17h8m0 0V9m0 8l-8-8-4 4-6-6" /></svg>}
                                            </div>
                                            <div>
                                                <h4 className="font-black text-white text-sm">{alerts[0].symbol}</h4>
                                                <span className="text-[10px] text-tvTextMuted font-mono">{alerts[0].timeframe} • SCORE: {alerts[0].score}</span>
                                            </div>
                                        </div>
                                        <button onClick={(e) => { e.stopPropagation(); setShowToast(false); }} className="text-tvTextMuted hover:text-white"><svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" /></svg></button>
                                    </div>
                                    <p className="text-xs text-gray-300 mt-1">{alerts[0].message}</p>
                                </div>
                            )}

                            {/* QUICK TRADE FLOATING PANEL (ABSOLUTE) */}


                            {/* TABS HEADER */}
                            <div className="flex bg-[#131722] border-b border-tvBorder overflow-x-auto custom-scrollbar pt-1 shrink-0 items-end pr-2">
                                {tabs.map(tab => (
                                    <div
                                        key={tab.id}
                                        onClick={() => setActiveTabId(tab.id)}
                                        className={`
                            group flex items-center gap-2 px-3 py-1.5 text-xs border-r border-tvBorder cursor-pointer transition-colors min-w-[120px] justify-between rounded-t-lg mx-0.5
                            ${activeTabId === tab.id ? 'bg-[#1e222d] text-tvBlue border-t-2 border-t-[#C6FF00]' : 'text-tvTextMuted hover:bg-[#1e222d] border-t-2 border-t-transparent'}
                        `}
                                    >
                                        <div className="flex flex-col">
                                            <span className={`font-bold text-xs ${activeTabId === tab.id ? 'text-[#C6FF00]' : 'text-white'}`}>{tab.symbol}</span>
                                            <span className="text-[9px] opacity-70">{tab.interval}</span>
                                        </div>
                                        <button
                                            onClick={(e) => handleCloseTab(e, tab.id)}
                                            className="opacity-0 group-hover:opacity-100 p-1 hover:bg-[#2a2e39] rounded-full text-tvText transition-all"
                                        >
                                            <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" /></svg>
                                        </button>
                                    </div>
                                ))}

                                {/* HEADER MATRIX DISPLAY (FOR ACTIVE SYMBOL) */}
                                {headerMatrix && activeTabId && tabs.find(t => t.id === activeTabId)?.symbol === headerMatrix.symbol && (
                                    <div className="ml-4 pb-1.5 flex items-center gap-4 animate-fade-in border-l border-tvBorder pl-4">
                                        {headerMatrix.loading ? (
                                            <div className="flex items-center gap-2"><span className="w-2 h-2 rounded-full bg-[#00E5FF] animate-spin"></span><span className="text-[9px] text-tvTextMuted">Analísando...</span></div>
                                        ) : (
                                            <>
                                                {['15m', '1h', '4h', '1d'].map((tf) => (
                                                    <div key={tf} className="flex flex-col items-center gap-0.5">
                                                        {/* @ts-ignore */}
                                                        {getMatrixIcon(headerMatrix.timeframes[tf], 'small')}
                                                        <span className="text-[8px] font-bold text-tvTextMuted">{tf}</span>
                                                    </div>
                                                ))}
                                                <div className="flex flex-col items-end border-l border-tvBorder pl-2 ml-1">
                                                    <span className={`text-[10px] font-black leading-none ${headerMatrix.score >= 50 ? 'text-[#C6FF00]' : 'text-tvTextMuted'}`}>
                                                        {headerMatrix.score}
                                                    </span>
                                                    <span className="text-[7px] text-tvTextMuted uppercase tracking-wider">SCORE</span>
                                                </div>
                                            </>
                                        )}
                                    </div>
                                )}

                                {/* --- VOLUME FLOW (RVOL) DISPLAY (DYNAMIC BASED ON TIMEFRAME) --- */}
                                {activeSymbolVol && activeSymbolVol.symbol === activeTab.symbol && !activeSymbolVol.loading && (
                                    <div className="ml-4 pb-1.5 flex items-center gap-3 animate-fade-in border-l border-tvBorder pl-4 hidden md:flex">
                                        <div className="flex flex-col">
                                            <div className="flex items-center gap-1">
                                                <span className="text-[9px] font-black uppercase text-tvTextMuted tracking-wider">VOLUME ANALYSIS</span>
                                                <span className="text-[8px] bg-[#2a2e39] text-white px-1 rounded">{activeTab.interval}</span>
                                            </div>
                                            <div className="flex items-center gap-1">
                                                <span className={`text-[10px] font-bold ${activeSymbolVol.status === 'EXPLOSION' ? 'text-[#C6FF00] animate-pulse' : activeSymbolVol.status === 'HIGH' ? 'text-white' : 'text-tvTextMuted'}`}>
                                                    {activeSymbolVol.status}
                                                </span>
                                                {/* OBV/CMF Hint could go here later */}
                                                <span className="text-[10px] font-mono text-[#00E5FF]">
                                                    {activeSymbolVol.rvol.toFixed(1)}x Avg
                                                </span>
                                            </div>
                                        </div>
                                        {/* Mini Bar Graph like Scanner */}
                                        <div className="flex flex-col justify-center gap-0.5">
                                            <div className="w-16 h-1.5 bg-[#1e222d] rounded-full overflow-hidden relative">
                                                <div className="absolute left-[20%] top-0 bottom-0 w-0.5 bg-white opacity-30 z-10"></div> {/* Avg Marker */}
                                                <div
                                                    className={`h-full ${activeSymbolVol.status === 'EXPLOSION' ? 'bg-[#C6FF00] shadow-[0_0_8px_#C6FF00]' : 'bg-[#00E5FF]'}`}
                                                    style={{ width: `${Math.min(activeSymbolVol.rvol * 20, 100)}%` }} // Scale: 5x = 100%
                                                ></div>
                                            </div>
                                        </div>
                                    </div>
                                )}

                                {/* --- TIMEFRAME PRESSURE (BUY/SELL PRESSURE FOR ACTIVE TF) --- */}
                                {coinSentiment && coinSentiment.symbol === activeTab.symbol && (
                                    <div className="ml-4 pb-1.5 flex items-center gap-3 animate-fade-in border-l border-tvBorder pl-4 hidden md:flex">
                                        <div className="flex flex-col">
                                            <div className="flex items-center gap-1">
                                                <span className="text-[9px] font-black uppercase text-tvTextMuted tracking-wider">PRESSURE</span>
                                                <span className="text-[8px] bg-[#2a2e39] text-white px-1 rounded">{activeTab.interval}</span>
                                            </div>
                                            <div className="w-24 h-1.5 bg-[#1e222d] rounded-full overflow-hidden flex mt-0.5">
                                                <div className="h-full bg-[#089981]" style={{ width: `${coinSentiment.buyPercentage}%` }}></div>
                                                <div className="h-full bg-[#F23645]" style={{ width: `${100 - coinSentiment.buyPercentage}%` }}></div>
                                            </div>
                                        </div>
                                        <span className={`text-[10px] font-bold ${coinSentiment.buyPercentage > 50 ? 'text-[#089981]' : 'text-[#F23645]'}`}>
                                            {coinSentiment.buyPercentage > 50 ? 'BULLS' : 'BEARS'}
                                        </span>
                                    </div>
                                )}

                                {/* --- LIQUIDITY BADGE (24H QUOTE VOL) --- */}
                                {(() => {
                                    const activeItem = watchlist.find(w => w.symbol === activeTab.symbol);
                                    if (activeItem) {
                                        const searchVol = parseFloat(activeItem.quoteVolume);
                                        let liqStatus = 'LOW';
                                        let liqColor = 'text-tvTextMuted';
                                        if (searchVol > 200000000) { liqStatus = 'WHALE ZONE'; liqColor = 'text-[#C6FF00]'; } // > 200M
                                        else if (searchVol > 50000000) { liqStatus = 'HIGH'; liqColor = 'text-white'; } // > 50M
                                        else if (searchVol > 10000000) { liqStatus = 'MEDIUM'; liqColor = 'text-tvTextMuted'; } // > 10M

                                        return (
                                            <div className="ml-4 pb-1.5 flex items-center gap-2 animate-fade-in border-l border-tvBorder pl-4 hidden md:flex">
                                                <div className="flex flex-col items-end">
                                                    <span className="text-[9px] font-black uppercase text-tvTextMuted tracking-wider">LIQUIDITY</span>
                                                    <div className="flex items-center gap-1">
                                                        <span className={`text-[10px] font-black uppercase ${liqColor}`}>{liqStatus}</span>
                                                        <span className="text-[9px] font-mono text-tvTextMuted">({formatLargeNumber(searchVol)})</span>
                                                    </div>
                                                </div>
                                            </div>
                                        );
                                    }
                                    return null;
                                })()}

                                {/* ALERT SOUND TOGGLE */}
                                <div className="flex items-center px-2 ml-auto gap-2">
                                    <div
                                        className={`p-1.5 rounded cursor-pointer transition-colors ${soundEnabled ? 'text-[#C6FF00] bg-[#2a2e39]' : 'text-tvTextMuted hover:text-white'}`}
                                        onClick={() => toggleSound()}
                                        title="Alertas Sonoros"
                                    >
                                        {soundEnabled ? (
                                            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9" /></svg>
                                        ) : (
                                            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5.586 15H4a1 1 0 01-1-1v-4a1 1 0 011-1h1.586l4.707-4.707C10.923 3.663 12 4.109 12 5v14c0 .891-1.077 1.337-1.707.707L5.586 15z" /><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 14l2-2m0 0l2-2m-2 2l-2-2m2 2l2 2" /></svg>
                                        )}
                                    </div>

                                    <div className="p-1.5 hover:bg-[#1e222d] rounded cursor-pointer transition-colors" onClick={() => setShowRightPanel(true)}>
                                        <svg className="w-4 h-4 text-tvTextMuted hover:text-[#C6FF00]" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" /></svg>
                                    </div>
                                </div>
                            </div>

                            {/* CONTROLS BAR */}
                            <header className="bg-[#1e222d] border-b border-tvBorder flex items-center justify-between px-2 shrink-0 shadow-md z-10 py-1">
                                <div className="flex items-center gap-3 overflow-x-auto custom-scrollbar w-full pb-0.5">
                                    <div className="flex bg-[#131722] rounded p-0.5 border border-tvBorder">
                                        {intervals.map(int => (
                                            <button key={int} onClick={() => updateActiveTabInterval(int)} className={`px-2 py-0.5 text-[10px] font-bold rounded transition-colors ${activeTab.interval === int ? 'bg-tvBlue text-white shadow' : 'text-tvTextMuted hover:text-white'}`}>
                                                {int}
                                            </button>
                                        ))}
                                    </div>
                                    <div className="h-4 w-px bg-tvBorder"></div>
                                    <div className="flex items-center gap-1.5 flex-1">
                                        <span className="text-[9px] font-black tracking-widest text-[#C6FF00] uppercase hidden md:block">SETUP DIDI:</span>
                                        {[
                                            { id: 'Didi', label: 'AGULHADA', color: '#00E5FF' },
                                            { id: 'ADX', label: 'ADX + DI', color: '#FFFFFF' },
                                            { id: 'TRIX', label: 'TRIX', color: '#D500F9' },
                                            { id: 'STOCH', label: 'STOCH RSI', color: '#C6FF00' },
                                            { id: 'RSI', label: 'IFR (RSI)', color: '#FF4081' },
                                            { id: 'OBV', label: 'OBV', color: '#FFFF00' },
                                            { id: 'BB', label: 'BANDAS', color: '#2962ff' },
                                            { id: 'EMA20', label: 'MÉDIAS', color: '#FF9800' }
                                        ].map(ind => (
                                            <button
                                                key={ind.id}
                                                onClick={() => toggleIndicator(ind.id)}
                                                className={`
                                    relative px-2 py-1 text-[10px] font-bold rounded border transition-all uppercase tracking-wide group
                                    ${visibleIndicators.has(ind.id)
                                                        ? `bg-[#2a2e39] text-white border-b-2`
                                                        : 'bg-transparent border-transparent text-tvTextMuted hover:bg-[#2a2e39]'}
                                `}
                                                style={{ borderBottomColor: visibleIndicators.has(ind.id) ? ind.color : 'transparent' }}
                                            >
                                                {ind.label}

                                                {/* DISCREET STATUS LED (TOP RIGHT OF BUTTON) */}
                                                {indicatorStates[ind.id] && indicatorStates[ind.id] !== 'NEUTRAL' && (
                                                    <div className={`absolute top-0 right-0 w-2 h-2 rounded-full transform translate-x-1/3 -translate-y-1/3 shadow-sm border border-[#131722] ${indicatorStates[ind.id] === 'BUY' ? 'bg-[#C6FF00] shadow-[0_0_5px_#C6FF00]' : 'bg-[#9C27B0] shadow-[0_0_5px_#9C27B0]'}`}></div>
                                                )}
                                            </button>
                                        ))}

                                        {/* RELÓGIO E TIMER DE CANDLE */}
                                        <div className="ml-2 pl-2 border-l border-tvBorder">
                                            <CandleTimer interval={activeTab.interval} />
                                        </div>
                                    </div>
                                </div>

                                <div className="flex items-center gap-2 pl-2 border-l border-tvBorder">
                                    <div className="text-sm font-mono mr-2 hidden md:block">
                                        <span className={!currentPrice ? "text-tvText" : "text-[#C6FF00] font-bold"}>
                                            {currentPrice ? currentPrice.toFixed(2) : '---'}
                                        </span>
                                    </div>
                                    {/* Acompanhar BUY / SELL */}
                                    {currentPrice > 0 && (
                                        <>
                                            <button
                                                onClick={() => { addTrade(activeTab.symbol, 'BUY', currentPrice, activeTab.interval, 50, currentPrice * 0.015, defaultLeverage, defaultCapital); }}
                                                title="Simular compra e acompanhar"
                                                className="text-[9px] font-bold px-2 py-1 rounded bg-[#089981]/15 text-[#089981] border border-[#089981]/40 hover:bg-[#089981]/30 transition-colors whitespace-nowrap"
                                            >▲ BUY</button>
                                            <button
                                                onClick={() => { addTrade(activeTab.symbol, 'SELL', currentPrice, activeTab.interval, 50, currentPrice * 0.015, defaultLeverage, defaultCapital); }}
                                                title="Simular venda e acompanhar"
                                                className="text-[9px] font-bold px-2 py-1 rounded bg-[#F23645]/15 text-[#F23645] border border-[#F23645]/40 hover:bg-[#F23645]/30 transition-colors whitespace-nowrap"
                                            >▼ SELL</button>
                                        </>
                                    )}
                                    <button
                                        onClick={() => setChartSplitView(v => !v)}
                                        title={chartSplitView ? 'Split ativo — clique para voltar ao modo normal' : 'Split view: candles | indicadores lado a lado'}
                                        className={`p-1.5 rounded transition-colors border ${chartSplitView ? 'bg-[#C6FF00]/15 text-[#C6FF00] border-[#C6FF00]/30' : 'text-tvTextMuted border-transparent hover:bg-tvPanel'}`}
                                    >
                                        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 3H5a2 2 0 00-2 2v14a2 2 0 002 2h4M15 3h4a2 2 0 012 2v14a2 2 0 01-2 2h-4M12 3v18" />
                                        </svg>
                                    </button>
                                    <button onClick={() => setShowRightPanel(!showRightPanel)} className={`p-1.5 rounded hover:bg-tvPanel ${showRightPanel ? 'text-tvBlue' : 'text-tvTextMuted'}`}>
                                        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h16" /></svg>
                                    </button>
                                    <button
                                        onClick={() => setShowLiquidations(v => !v)}
                                        title={showLiquidations ? 'Ocultar liquidações no gráfico' : 'Mostrar liquidações em tempo real no gráfico'}
                                        className={`p-1.5 rounded transition-colors border text-[9px] font-bold ${showLiquidations ? 'bg-[#F23645]/15 text-[#F23645] border-[#F23645]/30' : 'text-tvTextMuted border-transparent hover:bg-tvPanel'}`}
                                    >LIQ</button>
                                </div>
                            </header>

                            {/* CHART */}
                            <div className="flex-1 relative bg-tvBg overflow-hidden">
                                {chartType === 'TV' ? (
                                        <Chart
                                            symbol={activeTab.symbol}
                                            interval={activeTab.interval}
                                            visibleIndicators={visibleIndicators}
                                            onSignalsUpdate={setLiveSignals}
                                            onPriceUpdate={(p) => { setCurrentPrice(p); updateSignalPrice(activeTab.symbol, p); }}
                                            openTrades={openTrades}
                                            closedTrades={closedTrades}
                                            onUpdateTrade={updateSLTP}
                                            splitView={chartSplitView}
                                        />
                                ) : (
                                    <ProChart
                                        symbol={activeTab.symbol}
                                        interval={activeTab.interval}
                                        visibleIndicators={visibleIndicators}
                                        onSignalsUpdate={setLiveSignals}
                                        onPriceUpdate={(p) => { setCurrentPrice(p); updateSignalPrice(activeTab.symbol, p); }}
                                        splitView={chartSplitView}
                                        liquidations={showLiquidations ? getEventsForSymbol(activeTab.symbol) : []}
                                        openTrades={openTrades}
                                        closedTrades={closedTrades}
                                    />
                                )}
                            </div>
                        </main>

                        {/* --- RIGHT SIDEBAR --- */}
                        <aside 
                            className={`bg-tvBg border-l border-tvBorder flex flex-col transition-all duration-300 absolute md:relative right-0 h-full z-20 shadow-2xl md:shadow-none ${showRightPanel ? 'translate-x-0' : 'translate-x-full md:hidden'}`}
                            style={{ width: isMobile ? '100%' : `${sidebarWidth}px` }}
                        >
                            {/* RESIZER HANDLE FOR SIDEBAR */}
                            {!isMobile && showRightPanel && (
                                <div 
                                    className="absolute left-0 top-0 bottom-0 w-1.5 bg-transparent hover:bg-[#C6FF0040] cursor-col-resize z-30 transition-colors group"
                                    onMouseDown={handleSidebarMouseDown}
                                >
                                    <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-0.5 h-10 bg-[#2a2e39] group-hover:bg-[#C6FF00] rounded-full transition-colors"></div>
                                </div>
                            )}

                            {/* --- GLOBAL MARKET SENTIMENT (FEAR & GREED) - SIDEBAR TOP --- */}
                            <div className="flex items-center justify-between px-4 py-3 bg-[#131722] border-b border-tvBorder shrink-0 group relative">
                                {globalSentiment && (
                                    <div className="flex flex-col">
                                        <div className="flex items-center gap-2">
                                            <span className="text-[10px] font-black uppercase text-tvTextMuted tracking-wider">MARKET MOOD</span>
                                            {/* Info Icon with Tooltip */}
                                            <div className="group/info relative">
                                                <svg className="w-3 h-3 text-tvTextMuted hover:text-white cursor-help" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" /></svg>
                                                <div className="absolute left-0 top-full mt-2 w-48 p-2 bg-[#1e222d] border border-tvBorder rounded shadow-xl z-50 text-[9px] text-gray-300 hidden group-hover/info:block animate-fade-in">
                                                    Fonte: <strong>Alternative.me</strong>.
                                                    <br />
                                                    Dados agregados de todas as corretoras globais baseados em Volatilidade, Momento, Redes Sociais, Dominância e Trends.
                                                </div>
                                            </div>
                                        </div>
                                        <span className={`text-xs font-black uppercase mt-0.5 ${parseInt(globalSentiment.value) > 50 ? 'text-[#089981]' : parseInt(globalSentiment.value) < 25 ? 'text-[#F23645]' : 'text-[#FF9800]'}`}>
                                            {globalSentiment.value_classification}
                                        </span>
                                    </div>
                                )}
                                {/* HOT SECTOR BADGE (ENTERPRISE FEATURE) */}
                                {trendInfo && (
                                    <div className="flex flex-col items-end">
                                        <span className="text-[9px] font-black uppercase text-[#00E5FF] tracking-wider animate-pulse">HOT SECTOR</span>
                                        <div className="flex items-center gap-1 mt-0.5">
                                            <span className="text-[10px] font-black text-white">{trendInfo.hotSector}</span>
                                            <span className={`text-[9px] px-1 rounded ${trendInfo.hotSectorChange >= 0 ? 'bg-[#089981] text-white' : 'bg-[#F23645] text-white'}`}>
                                                {trendInfo.hotSectorChange > 0 ? '+' : ''}{trendInfo.hotSectorChange.toFixed(1)}%
                                            </span>
                                        </div>
                                    </div>
                                )}
                            </div>

                            {/* ... (Sidebar Tabs and Content - no changes to scanner here, just preserving structure) ... */}
                            <div className="flex border-b border-tvBorder bg-[#131722] shrink-0 overflow-x-auto no-scrollbar">
                                <button onClick={() => setSidebarTab('MARKET')} className={`flex-1 min-w-[50px] py-3 text-[9px] font-black uppercase tracking-widest border-b-2 transition-all duration-200 ${sidebarTab === 'MARKET' ? 'border-tvBlue text-tvBlue bg-tvBlue/5' : 'border-transparent text-tvTextMuted hover:text-tvText hover:bg-white/5'}`}>Lista</button>
                                <button onClick={() => setSidebarTab('SCANNER')} className={`flex-1 min-w-[50px] py-3 text-[9px] font-black uppercase tracking-widest border-b-2 transition-all duration-200 ${sidebarTab === 'SCANNER' ? 'border-[#C6FF00] text-[#C6FF00] bg-[#C6FF00]/5' : 'border-transparent text-tvTextMuted hover:text-tvText hover:bg-white/5'}`}>Scan</button>
                                <button onClick={() => setSidebarTab('PULLBACK')} className={`flex-1 min-w-[50px] py-3 text-[9px] font-black uppercase tracking-widest border-b-2 transition-all duration-200 ${sidebarTab === 'PULLBACK' ? 'border-[#FF9800] text-[#FF9800] bg-[#FF9800]/5' : 'border-transparent text-tvTextMuted hover:text-tvText hover:bg-white/5'}`}>Setup</button>
                                <button onClick={() => setSidebarTab('MASTER')} className={`flex-1 min-w-[50px] py-3 text-[9px] font-black uppercase tracking-widest border-b-2 transition-all duration-200 ${sidebarTab === 'MASTER' ? 'border-[#E040FB] text-[#E040FB] bg-[#E040FB]/5' : 'border-transparent text-tvTextMuted hover:text-tvText hover:bg-white/5'}`}>Mestre</button>
                                <button onClick={() => setSidebarTab('TRADES')} className={`flex-1 min-w-[50px] py-3 text-[9px] font-black uppercase tracking-widest border-b-2 transition-all duration-200 relative ${sidebarTab === 'TRADES' ? 'border-[#089981] text-[#089981] bg-[#089981]/5' : 'border-transparent text-tvTextMuted hover:text-tvText hover:bg-white/5'}`}>
                                    Trades
                                    {openTrades.length > 0 && <span className="absolute top-1.5 right-1 w-3.5 h-3.5 text-[7px] bg-[#089981] text-black rounded-full flex items-center justify-center font-black shadow-lg shadow-[#089981]/40">{openTrades.length > 9 ? '9+' : openTrades.length}</span>}
                                </button>
                                <button onClick={() => setSidebarTab('VOLUME')} className={`flex-1 min-w-[50px] py-3 text-[9px] font-black uppercase tracking-widest border-b-2 transition-all duration-200 ${sidebarTab === 'VOLUME' ? 'border-tvTextMuted text-white bg-white/5' : 'border-transparent text-tvTextMuted hover:text-tvText hover:bg-white/5'}`}>Vol</button>
                                <button onClick={() => setSidebarTab('BACKTEST')} className={`flex-1 min-w-[50px] py-3 text-[9px] font-black uppercase tracking-widest border-b-2 transition-all duration-200 ${sidebarTab === 'BACKTEST' ? 'border-[#C6FF00] text-[#C6FF00] bg-[#C6FF00]/5' : 'border-transparent text-tvTextMuted hover:text-tvText hover:bg-white/5'}`}>Lab</button>
                                <button onClick={() => { setSidebarTab('INTEL'); getDNA(activeTab.symbol); }} className={`flex-1 min-w-[50px] py-3 text-[9px] font-black uppercase tracking-widest border-b-2 transition-all duration-200 ${sidebarTab === 'INTEL' ? 'border-[#00E5FF] text-[#00E5FF] bg-[#00E5FF]/5' : 'border-transparent text-tvTextMuted hover:text-tvText hover:bg-white/5'}`}>Intel</button>
                            </div>

                            <div className="flex-1 overflow-hidden flex flex-col bg-tvBg">

                                {/* WATCHLIST WITH SECTOR TABS */}
                                {sidebarTab === 'MARKET' && (
                                    <div className="flex flex-col h-full animate-fade-in">
                                        {/* HEADER INFO */}
                                        <div className="px-4 py-3 bg-[#1e222d] border-b border-tvBorder">
                                            <div className="flex items-center gap-2 mb-1">
                                                <span className="w-1.5 h-3 bg-tvBlue rounded-full"></span>
                                                <h3 className="text-[10px] text-white font-black uppercase tracking-widest">Monitor Global</h3>
                                            </div>
                                            <p className="text-[8px] text-tvTextMuted leading-relaxed uppercase font-bold opacity-60">Acompanhamento em tempo real de ativos e setores estratégicos.</p>
                                        </div>

                                        {/* EXCHANGE SELECTOR */}
                                        <div className="p-2 border-b border-[#1e222d] bg-[#131722]/50 shrink-0">
                                            <ExchangeSelector
                                                selectedExchange={selectedExchange}
                                                onExchangeChange={setSelectedExchange}
                                                isLoading={isLoadingExchange}
                                            />
                                        </div>

                                        {/* SECTOR TABS */}
                                        <div className="flex overflow-x-auto no-scrollbar p-2 gap-2 border-b border-[#1e222d] shrink-0 bg-[#0d1117]">
                                            {['ALL', 'AI', 'DEFI', 'L1', 'GAMING', 'MEME'].map(f => (
                                                <button
                                                    key={f}
                                                    onClick={() => setWatchlistFilter(f as WatchlistFilter)}
                                                    className={`px-3 py-1 rounded text-[9px] font-black whitespace-nowrap transition-all border uppercase tracking-tighter ${watchlistFilter === f ? 'bg-tvBlue text-white border-tvBlue shadow-lg shadow-tvBlue/20' : 'bg-[#1e222d] text-tvTextMuted border-[#2a2e39] hover:text-white hover:border-tvBlue/40'}`}
                                                >
                                                    {f}
                                                </button>
                                            ))}
                                        </div>

                                        <div className="p-2 border-b border-tvBorder shrink-0 bg-[#1e222d]">
                                            <div className="relative group">
                                                <input type="text" placeholder="BUSCAR ATIVO..." value={searchTerm} onChange={e => setSearchTerm(e.target.value)}
                                                    className="w-full bg-[#131722] border border-tvBorder rounded px-3 py-2 text-[10px] font-bold text-white focus:border-tvBlue focus:outline-none transition-all pl-8 placeholder:text-tvTextMuted"
                                                />
                                                <svg className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-tvTextMuted group-focus-within:text-tvBlue transition-colors" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" /></svg>
                                            </div>
                                        </div>
                                        <div className="flex-1 overflow-y-auto custom-scrollbar">
                                            <div className="px-3 py-2 text-[8px] font-black text-tvTextMuted uppercase tracking-widest bg-[#131722]/50 border-b border-[#1e222d]">
                                                Ativos Monitorados ({filteredWatchlist.length})
                                            </div>
                                            {filteredWatchlist.map(item => {
                                                const change = parseFloat(item.priceChangePercent);
                                                const matrixData = activeMatrixCards[item.symbol];
                                                const volumeData = activeVolumeCards[item.symbol];

                                                const openTrade = openTrades.find(t => t.symbol === item.symbol && t.status === 'OPEN');
                                                return (
                                                    <React.Fragment key={item.symbol}>
                                                        <div
                                                            onClick={() => handleOpenSymbol(item.symbol)}
                                                            onContextMenu={(e) => handleContextMenu(e, item.symbol)}
                                                            className={`flex justify-between items-center px-4 py-3 cursor-pointer hover:bg-white/5 border-b border-[#1e222d] transition-all duration-200 group relative ${activeTab.symbol === item.symbol ? 'bg-tvBlue/10' : ''}`}
                                                        >
                                                            {/* ACTIVE INDICATOR */}
                                                            {activeTab.symbol === item.symbol && (
                                                                <div className="absolute left-0 top-0 bottom-0 w-0.5 bg-tvBlue shadow-[0_0_8px_rgba(41,98,255,0.8)]"></div>
                                                            )}
                                                            
                                                            <div className="flex flex-col gap-0.5">
                                                                <div className="flex items-center gap-2">
                                                                    <div className="text-[11px] font-black text-white group-hover:text-tvBlue transition-colors tracking-tight uppercase">{item.symbol.replace('USDT', '')}</div>
                                                                    {/* Sector Badge */}
                                                                    {item.sector && item.sector !== 'OTHER' && (
                                                                        <span className="text-[7px] bg-[#2a2e39] text-tvTextMuted px-1.5 py-0.5 rounded font-bold border border-[#3a3e49] group-hover:border-tvBlue/30 transition-colors uppercase tracking-tighter">{item.sector}</span>
                                                                    )}
                                                                </div>
                                                                <div className="flex items-center gap-1.5">
                                                                    <span className="text-[8px] font-bold text-tvTextMuted uppercase tracking-widest">USDT</span>
                                                                    {/* Open trade P&L badge */}
                                                                    {openTrade && (
                                                                        <span className={`text-[7px] font-black px-1.5 py-0.5 rounded shadow-sm ${openTrade.pnlPercent >= 0 ? 'bg-[#089981]/20 text-[#089981] border border-[#089981]/40' : 'bg-[#F23645]/20 text-[#F23645] border border-[#F23645]/40'}`}>
                                                                            {openTrade.type === 'BUY' ? '▲' : '▼'} {openTrade.pnlPercent >= 0 ? '+' : ''}{openTrade.pnlPercent.toFixed(1)}%
                                                                        </span>
                                                                    )}
                                                                </div>
                                                            </div>
                                                            <div className="flex flex-col items-end gap-0.5">
                                                                <div className="text-[11px] font-mono font-black text-white tracking-tighter">${parseFloat(item.lastPrice).toLocaleString(undefined, { minimumFractionDigits: parseFloat(item.lastPrice) < 1 ? 4 : 2 })}</div>
                                                                <div className={`text-[9px] font-black px-1 rounded flex items-center gap-0.5 ${change >= 0 ? 'text-[#C6FF00]' : 'text-[#F23645]'}`}>
                                                                    {change > 0 ? '↗' : change < 0 ? '↘' : '→'} {change > 0 ? '+' : ''}{change.toFixed(2)}%
                                                                </div>
                                                            </div>
                                                        </div>

                                                        {/* --- INLINE MATRIX EXPANSION --- */}
                                                        {matrixData && (
                                                            <div className="bg-[#0a0b10] border-b border-tvBorder p-3 animate-fade-in relative overflow-hidden group shadow-inner">
                                                                <div className={`absolute left-0 top-0 bottom-0 w-1 ${matrixData.score > 80 ? 'bg-[#C6FF00]' : matrixData.score > 50 ? 'bg-[#C6FF00] opacity-50' : 'bg-transparent'}`}></div>
                                                                {matrixData.loading ? (
                                                                    <div className="flex justify-center items-center py-2 gap-2"><span className="w-4 h-4 border-2 border-[#00E5FF] border-t-transparent rounded-full animate-spin"></span><span className="text-[9px] text-tvTextMuted uppercase">Carregando Matrix...</span></div>
                                                                ) : (
                                                                    <div className="flex justify-between items-center pl-2">
                                                                        {['15m', '1h', '4h', '1d'].map((tf) => (
                                                                            <div key={tf} className="flex flex-col items-center gap-1">{/* @ts-ignore */}{getMatrixIcon(matrixData.timeframes[tf])}<span className="text-[8px] font-bold text-tvTextMuted">{tf}</span></div>
                                                                        ))}
                                                                        <div className="flex flex-col items-end"><span className={`text-xs font-black ${matrixData.score >= 50 ? 'text-[#C6FF00]' : 'text-tvTextMuted'}`}>{matrixData.score}</span><span className="text-[8px] text-tvTextMuted uppercase">Score</span></div>
                                                                    </div>
                                                                )}
                                                            </div>
                                                        )}

                                                        {/* --- INLINE VOLUME EXPANSION --- */}
                                                        {volumeData && (
                                                            <div className="bg-[#0a0b10] border-b border-tvBorder p-3 animate-fade-in relative overflow-hidden group shadow-inner">
                                                                <div className="absolute left-0 top-0 bottom-0 w-1 bg-white opacity-50"></div>
                                                                {volumeData.loading ? (
                                                                    <div className="flex justify-center items-center py-2 gap-2"><span className="w-4 h-4 border-2 border-tvTextMuted border-t-transparent rounded-full animate-spin"></span><span className="text-[9px] text-tvTextMuted uppercase">Analisando Fluxo...</span></div>
                                                                ) : (
                                                                    <div className="flex flex-col gap-2 pl-2">
                                                                        <div className="flex justify-between items-center">
                                                                            <div className="flex flex-col">
                                                                                <span className="text-[9px] text-tvTextMuted uppercase tracking-wider">Status Fluxo</span>
                                                                                <span className={`text-xs font-black ${volumeData.status === 'EXPLOSION' ? 'text-[#C6FF00] animate-pulse' : volumeData.status === 'HIGH' ? 'text-white' : 'text-tvTextMuted'}`}>
                                                                                    {volumeData.status}
                                                                                </span>
                                                                            </div>
                                                                            <div className="flex flex-col items-end">
                                                                                <span className="text-[9px] text-tvTextMuted uppercase tracking-wider">RVOL (1H)</span>
                                                                                <span className="text-xs font-mono font-bold text-white">{volumeData.rvol.toFixed(2)}x</span>
                                                                            </div>
                                                                        </div>
                                                                        {/* Visual Bar for Volume vs Average */}
                                                                        <div className="w-full h-1.5 bg-[#1e222d] rounded-full overflow-hidden flex">
                                                                            <div className="h-full bg-white opacity-30" style={{ width: '50%' }}></div>
                                                                            <div className={`h-full ${volumeData.rvol > 1 ? 'bg-[#C6FF00]' : 'bg-[#9C27B0]'}`} style={{ width: `${Math.min(volumeData.rvol * 25, 50)}%` }}></div>
                                                                        </div>
                                                                        <div className="flex justify-between text-[8px] text-tvTextMuted">
                                                                            <span>Avg: {formatLargeNumber(volumeData.avgVol)}</span>
                                                                            <span>Curr: {formatLargeNumber(volumeData.currentVol)}</span>
                                                                        </div>
                                                                    </div>
                                                                )}
                                                            </div>
                                                        )}
                                                    </React.Fragment>
                                                )
                                            })}
                                        </div>
                                    </div>
                                )}

                                {/* SCANNER */}
                                {sidebarTab === 'SCANNER' && (
                                    <div className="flex flex-col h-full animate-fade-in relative">
                                        {/* ... (Scanner Config & Results same as before) ... */}
                                        {/* CONFIG */}
                                        {/* Duplicate Block Removed */}

                                        {sidebarTab === 'SCANNER' && (
                                            <div className="flex flex-col h-full animate-fade-in bg-[#131722]">
                                                {/* Scanner Sub-Nav */}
                                                <div className="flex px-3 py-2 bg-[#1e222d] border-b border-tvBorder gap-2 shrink-0">
                                                    <button
                                                        onClick={() => setScannerView('CONFIG')}
                                                        className={`flex-1 py-1 rounded text-[9px] font-black uppercase tracking-wider border transition-colors ${scannerView !== 'ANALYSIS' ? 'bg-[#2a2e39] border-[#00E5FF] text-[#00E5FF]' : 'border-tvBorder text-tvTextMuted hover:bg-[#2a2e39]'}`}
                                                    >
                                                        BUSCA
                                                    </button>
                                                    <button
                                                        onClick={() => setScannerView('ANALYSIS' as any)}
                                                        className={`flex-1 py-1 rounded text-[9px] font-black uppercase tracking-wider border transition-colors ${scannerView === 'ANALYSIS' ? 'bg-[#2a2e39] border-[#D500F9] text-[#D500F9]' : 'border-tvBorder text-tvTextMuted hover:bg-[#2a2e39]'}`}
                                                    >
                                                        PLANILHA
                                                    </button>
                                                </div>

                                                {/* ANALYSIS TABLE VIEW */}
                                                {scannerView === 'ANALYSIS' ? (
                                                    <div className="flex-1 flex flex-col h-full overflow-hidden">
                                                        {/* @ts-ignore */}
                                                        <AnalysisTable symbol={activeTab.symbol} interval={activeTab.interval} />
                                                    </div>
                                                ) : (
                                                    /* CONFIG OR RESULTS VIEW */
                                                    <>
                                                        {scannerView === 'CONFIG' && (
                                                            <div className="p-4 flex flex-col gap-5 animate-fade-in flex-1 overflow-y-auto custom-scrollbar bg-[#131722]/30">
                                                                {/* EXCHANGE SELECTOR */}
                                                                <div className="bg-[#1e222d] p-4 rounded-xl border border-tvBorder shadow-lg">
                                                                    <div className="flex items-center gap-2 mb-3">
                                                                        <span className="w-1.5 h-3 bg-tvBlue rounded-full"></span>
                                                                        <label className="text-[10px] text-white font-black uppercase tracking-widest">Fonte de Dados</label>
                                                                    </div>
                                                                    <ExchangeSelector
                                                                        selectedExchange={selectedExchange}
                                                                        onExchangeChange={setSelectedExchange}
                                                                        isLoading={isLoadingExchange}
                                                                    />
                                                                    <p className="text-[8px] text-tvTextMuted mt-2 leading-relaxed">Selecione a corretora para obter os dados em tempo real e profundidade de mercado.</p>
                                                                </div>

                                                                <div className="bg-[#1e222d] p-4 rounded-xl border border-tvBorder shadow-lg">
                                                                    <div className="flex items-center gap-2 mb-3">
                                                                        <span className="w-1.5 h-3 bg-[#00E5FF] rounded-full"></span>
                                                                        <label className="text-[10px] text-white font-black uppercase tracking-widest">Motor de Rastreio</label>
                                                                    </div>
                                                                    <div className="flex bg-[#131722] p-1 rounded-lg border border-tvBorder gap-1">
                                                                        <button onClick={() => setScannerMode('SINGLE')} className={`flex-1 py-2 rounded-md text-[8px] font-black uppercase transition-all duration-300 ${scannerMode === 'SINGLE' ? 'bg-[#00E5FF] text-black shadow-lg shadow-[#00E5FF40]' : 'text-tvTextMuted hover:text-white bg-[#1e222d] border border-transparent'}`}>Simples</button>
                                                                        <button onClick={() => setScannerMode('MATRIX')} className={`flex-1 py-2 rounded-md text-[8px] font-black uppercase transition-all duration-300 ${scannerMode === 'MATRIX' ? 'bg-[#C6FF00] text-black shadow-lg shadow-[#C6FF0040]' : 'text-tvTextMuted hover:text-white bg-[#1e222d] border border-transparent'}`}>Matrix</button>
                                                                        <button onClick={() => setScannerMode('PATTERNS')} className={`flex-1 py-2 rounded-md text-[8px] font-black uppercase transition-all duration-300 ${scannerMode === 'PATTERNS' ? 'bg-[#D500F9] text-white shadow-lg shadow-[#D500F940]' : 'text-tvTextMuted hover:text-white bg-[#1e222d] border border-transparent'}`}>Padrões</button>
                                                                    </div>
                                                                    <div className="mt-3 p-2 bg-[#131722] rounded-lg border border-tvBorder/30">
                                                                        <p className="text-[8px] text-tvTextMuted leading-relaxed italic">
                                                                            {scannerMode === 'SINGLE' ? '• Rastreio rápido de 1 timeframe para sinais imediatos.' : 
                                                                             scannerMode === 'MATRIX' ? '• Convergência de múltiplos timeframes (15m a 1D).' : 
                                                                             '• Detecção de padrões de velas e volume institucional.'}
                                                                        </p>
                                                                    </div>
                                                                </div>

                                                                {/* --- FILTERS FOR SINGLE/MATRIX --- */}
                                                                {scannerMode !== 'PATTERNS' && (
                                                                    <div className="bg-[#1e222d] p-4 rounded-xl border border-tvBorder shadow-lg">
                                                                        <div className="flex items-center gap-2 mb-4 pb-2 border-b border-[#2a2e39]">
                                                                            <span className="w-1.5 h-3 bg-[#C6FF00] rounded-full"></span>
                                                                            <label className="text-[10px] text-white font-black uppercase tracking-widest">GATILHOS TÉCNICOS</label>
                                                                        </div>
                                                                        <div className="grid grid-cols-2 gap-3">
                                                                            <button onClick={() => setScanConfig(p => ({ ...p, didi: !p.didi }))} className={`p-3 rounded-xl border flex flex-col items-center justify-center gap-1.5 transition-all duration-300 group ${scanConfig.didi ? 'bg-[#C6FF0020] border-[#C6FF00] text-white' : 'bg-[#131722] border-tvBorder text-tvTextMuted hover:border-white/20'}`}>
                                                                                <span className="text-[9px] font-black group-hover:text-white transition-colors">AGULHADA DIDI</span>
                                                                                <span className="text-[7px] text-tvTextMuted text-center">Explosão de Tendência iminente</span>
                                                                            </button>
                                                                            <button onClick={() => setScanConfig(p => ({ ...p, trix: !p.trix }))} className={`p-3 rounded-xl border flex flex-col items-center justify-center gap-1.5 transition-all duration-300 group ${scanConfig.trix ? 'bg-[#9C27B020] border-[#9C27B0] text-white' : 'bg-[#131722] border-tvBorder text-tvTextMuted hover:border-white/20'}`}>
                                                                                <span className="text-[9px] font-black group-hover:text-white transition-colors">TRIX CROSS</span>
                                                                                <span className="text-[7px] text-tvTextMuted text-center">Início de Reversão de Momento</span>
                                                                            </button>
                                                                        </div>
                                                                        <button onClick={() => setScanConfig(p => ({ ...p, rsi: !p.rsi }))} className={`w-full mt-3 p-3 rounded-xl border flex flex-col items-center justify-center gap-1.5 transition-all duration-300 group ${scanConfig.rsi ? 'bg-[#FF910020] border-[#FF9100] text-white' : 'bg-[#131722] border-tvBorder text-tvTextMuted hover:border-white/20'}`}>
                                                                            <span className="text-[9px] font-black group-hover:text-white transition-colors">RSI EXTREMO (EXAUSTÃO)</span>
                                                                            <span className="text-[7px] text-tvTextMuted">Identifica regiões de sobrecompra e sobrevenda severa</span>
                                                                        </button>
                                                                    </div>
                                                                )}

                                                                {/* --- FILTERS FOR PATTERNS MODE --- */}
                                                                {/* --- ENTERPRISE FILTERS FOR PATTERNS MODE --- */}
                                                                {scannerMode === 'PATTERNS' && (
                                                                    <div className="flex flex-col gap-3 animate-fade-in bg-[#1e222d] p-3 rounded border border-tvBorder shadow-sm">

                                                                        {/* HEADER */}
                                                                        <div className="flex items-center justify-between pb-2 border-b border-[#2a2e39]">
                                                                            <div className="flex items-center gap-2">
                                                                                <span className="w-1 h-3 bg-[#D500F9] rounded-sm"></span>
                                                                                <label className="text-[9px] text-[#D500F9] font-black uppercase tracking-widest">FILTROS INSTITUCIONAIS</label>
                                                                            </div>
                                                                            <button onClick={() => setScanConfig(prev => ({ ...prev, hammer: false, engulf: false, fibo: false, vol3x: false, trendUp: false, trendDown: false, volAboveAvg: false, setup: false }))} className="text-[8px] text-tvTextMuted hover:text-[#D500F9] uppercase font-bold tracking-wider">Limpar</button>
                                                                        </div>

                                                                        {/* SECTION 1: ESTRUTURA & TENDÊNCIA */}
                                                                        <div className="flex flex-col gap-1.5">
                                                                            <div className="flex items-center">
                                                                                <label className="text-[8px] text-tvTextMuted font-bold uppercase tracking-wide opacity-70">1. ESTRUTURA DE MERCADO</label>
                                                                                <InfoIcon tooltip="Identifica a direção predominante do mercado baseado em topos e fundos ascendentes ou descendentes." />
                                                                            </div>
                                                                            <div className="grid grid-cols-2 gap-2">
                                                                                <button onClick={() => setScanConfig(p => ({ ...p, trendUp: !p.trendUp }))} className={`py-1.5 px-2 rounded border flex items-center justify-between transition-all ${scanConfig.trendUp ? 'bg-[#C6FF0010] border-[#C6FF00] text-[#C6FF00]' : 'bg-[#131722] border-tvBorder text-tvTextMuted'}`}>
                                                                                    <div className="flex items-center gap-1">
                                                                                        <span className="text-[8px] font-bold">TENDÊNCIA ALTA</span>
                                                                                        <InfoIcon tooltip="Busca ativos com topos e fundos ascendentes. EMA curta acima da EMA longa." />
                                                                                    </div>
                                                                                    <span className="text-[10px]">🔼</span>
                                                                                </button>
                                                                                <button onClick={() => setScanConfig(p => ({ ...p, trendDown: !p.trendDown }))} className={`py-1.5 px-2 rounded border flex items-center justify-between transition-all ${scanConfig.trendDown ? 'bg-[#FF174410] border-[#FF1744] text-[#FF1744]' : 'bg-[#131722] border-tvBorder text-tvTextMuted'}`}>
                                                                                    <div className="flex items-center gap-1">
                                                                                        <span className="text-[8px] font-bold">TENDÊNCIA BAIXA</span>
                                                                                        <InfoIcon tooltip="Busca ativos com topos e fundos descendentes. EMA curta abaixo da EMA longa." />
                                                                                    </div>
                                                                                    <span className="text-[10px]">🔽</span>
                                                                                </button>
                                                                            </div>
                                                                        </div>

                                                                        {/* SECTION 2: VOLUME & FLUXO */}
                                                                        <div className="flex flex-col gap-1.5 pt-1 border-t border-[#2a2e39] border-dashed">
                                                                            <div className="flex items-center">
                                                                                <label className="text-[8px] text-tvTextMuted font-bold uppercase tracking-wide opacity-70">2. VOLUME PRO</label>
                                                                                <InfoIcon tooltip="Analisa o fluxo de volume para identificar interesse institucional no ativo." />
                                                                            </div>
                                                                            <div className="grid grid-cols-2 gap-2">
                                                                                <button onClick={() => setScanConfig(p => ({ ...p, volAboveAvg: !p.volAboveAvg }))} className={`py-1.5 px-2 rounded border flex flex-col items-center justify-center gap-0.5 transition-all ${scanConfig.volAboveAvg ? 'bg-white/10 border-tvTextMuted text-white' : 'bg-[#131722] border-tvBorder text-tvTextMuted'}`}>
                                                                                    <div className="flex items-center gap-1">
                                                                                        <span className="text-[8px] font-bold">ACIMA MÉDIA (20)</span>
                                                                                        <InfoIcon tooltip="Volume atual maior que a média móvel de 20 períodos. Indica interesse acima do normal." />
                                                                                    </div>
                                                                                </button>
                                                                                <button onClick={() => setScanConfig(p => ({ ...p, vol3x: !p.vol3x }))} className={`py-1.5 px-2 rounded border flex flex-col items-center justify-center gap-0.5 transition-all ${scanConfig.vol3x ? 'bg-[#C6FF0010] border-[#C6FF00] text-[#C6FF00]' : 'bg-[#131722] border-tvBorder text-tvTextMuted'}`}>
                                                                                    <div className="flex items-center gap-1">
                                                                                        <span className="text-[8px] font-bold">EXPLOSÃO (3D+)</span>
                                                                                        <InfoIcon tooltip="3 ou mais dias consecutivos com volume crescente. Sinaliza acumulação/distribuição forte." />
                                                                                    </div>
                                                                                </button>
                                                                            </div>
                                                                        </div>

                                                                        {/* SECTION 3: PADRÕES & FIBO */}
                                                                        <div className="flex flex-col gap-1.5 pt-1 border-t border-[#2a2e39] border-dashed">
                                                                            <div className="flex items-center">
                                                                                <label className="text-[8px] text-tvTextMuted font-bold uppercase tracking-wide opacity-70">3. PADRÕES TÉCNICOS</label>
                                                                                <InfoIcon tooltip="Padrões de candlestick clássicos usados por traders profissionais." />
                                                                            </div>
                                                                            <div className="grid grid-cols-3 gap-1">
                                                                                <button onClick={() => setScanConfig(p => ({ ...p, hammer: !p.hammer }))} className={`py-1 rounded border flex flex-col items-center justify-center gap-1 transition-all ${scanConfig.hammer ? 'bg-[#FFD70010] border-[#FFD700] text-[#FFD700]' : 'bg-[#131722] border-tvBorder text-tvTextMuted'}`}>
                                                                                    <div className="flex items-center gap-0.5">
                                                                                        <span className="text-sm">🔨</span>
                                                                                        <InfoIcon tooltip="Martelo: Candle com pavio inferior longo (2x o corpo). Sinaliza reversão de baixa para alta após queda." />
                                                                                    </div>
                                                                                    <span className="text-[7px] font-bold">MARTELO</span>
                                                                                </button>
                                                                                <button onClick={() => setScanConfig(p => ({ ...p, engulf: !p.engulf }))} className={`py-1 rounded border flex flex-col items-center justify-center gap-1 transition-all ${scanConfig.engulf ? 'bg-[#F2364510] border-[#F23645] text-[#F23645]' : 'bg-[#131722] border-tvBorder text-tvTextMuted'}`}>
                                                                                    <div className="flex items-center gap-0.5">
                                                                                        <span className="text-sm">🐻</span>
                                                                                        <InfoIcon tooltip="Engolfo Bearish: Candle vermelho que engole completamente o candle verde anterior. Sinaliza reversão de alta para baixa." />
                                                                                    </div>
                                                                                    <span className="text-[7px] font-bold">ENGOLFO</span>
                                                                                </button>
                                                                                <button onClick={() => setScanConfig(p => ({ ...p, fibo: !p.fibo }))} className={`py-1 rounded border flex flex-col items-center justify-center gap-1 transition-all ${scanConfig.fibo ? 'bg-[#00E5FF10] border-[#00E5FF] text-[#00E5FF]' : 'bg-[#131722] border-tvBorder text-tvTextMuted'}`}>
                                                                                    <div className="flex items-center gap-0.5">
                                                                                        <span className="text-sm">📐</span>
                                                                                        <InfoIcon tooltip="Zona Fibo: Preço está entre os níveis 38.2% e 61.8% de Fibonacci. Região de alta probabilidade de reversão." />
                                                                                    </div>
                                                                                    <span className="text-[7px] font-bold">FIBO ZONE</span>
                                                                                </button>
                                                                            </div>
                                                                        </div>

                                                                        {/* SECTION 4: SETUP MASTER */}
                                                                        <div className="relative">
                                                                            <button onClick={() => setScanConfig(p => ({ ...p, setup: !p.setup }))} className={`w-full mt-1 py-3 rounded border text-[10px] font-black uppercase tracking-widest flex items-center justify-center gap-2 transition-all shadow-lg ${scanConfig.setup ? 'bg-[#D500F9] border-[#D500F9] text-white shadow-[#D500F940]' : 'bg-[#131722] border-tvBorder text-tvTextMuted hover:border-[#D500F9] hover:text-[#D500F9]'}`}>
                                                                                <span className="text-lg">⚡</span> SETUP INSTITUCIONAL
                                                                            </button>
                                                                            <div className="absolute top-1 right-2">
                                                                                <InfoIcon tooltip="Combina: Martelo/Engolfo + Zona Fibo + Volume 3x crescente + Tendência definida. O setup mais poderoso do scanner." />
                                                                            </div>
                                                                        </div>

                                                                    </div>
                                                                )}

                                                                <div className="bg-[#1e222d] p-3 rounded border border-tvBorder shadow-sm">
                                                                    <label className="text-[9px] text-[#C6FF00] font-black uppercase tracking-widest block mb-2">FILTROS (CONFIRMAÇÃO)</label>
                                                                    <div className="flex gap-2 mb-2">
                                                                        <button onClick={() => setScanConfig(p => ({ ...p, adx: !p.adx }))} className={`flex-1 py-1 rounded border text-[9px] font-bold flex items-center justify-center gap-2 ${scanConfig.adx ? 'bg-[#C6FF0020] border-[#C6FF00] text-[#C6FF00]' : 'bg-[#131722] border-tvBorder text-tvTextMuted'}`}>
                                                                            <span className={`w-1.5 h-1.5 rounded-full ${scanConfig.adx ? 'bg-[#C6FF00]' : 'bg-gray-600'}`}></span> ADX {'>'} 25
                                                                        </button>
                                                                        <button onClick={() => setScanConfig(p => ({ ...p, bb: !p.bb }))} className={`flex-1 py-1 rounded border text-[9px] font-bold flex items-center justify-center gap-2 ${scanConfig.bb ? 'bg-[#C6FF0020] border-[#C6FF00] text-[#C6FF00]' : 'bg-[#131722] border-tvBorder text-tvTextMuted'}`}>
                                                                            <span className={`w-1.5 h-1.5 rounded-full ${scanConfig.bb ? 'bg-[#C6FF00]' : 'bg-gray-600'}`}></span> Boca de Jacaré
                                                                        </button>
                                                                    </div>
                                                                    <button onClick={() => setScanConfig(p => ({ ...p, vol: !p.vol }))} className={`w-full py-2 rounded border text-[9px] font-bold flex items-center justify-center gap-2 ${scanConfig.vol ? 'bg-white/10 border-tvTextMuted text-white' : 'bg-[#131722] border-tvBorder text-tvTextMuted'}`}>
                                                                        <span className={`w-1.5 h-1.5 rounded-full ${scanConfig.vol ? 'bg-white' : 'bg-gray-600'}`}></span> FLUXO (VOLUME FLOW)
                                                                    </button>
                                                                </div>

                                                                <div className="flex gap-2 items-end mt-auto pt-4">
                                                                    <div className="flex-1">
                                                                        <label className="text-[9px] text-tvTextMuted block mb-1 font-bold">
                                                                            {scannerMode === 'SINGLE' ? 'TIMEFRAME ALVO' : 'TIMEFRAMES FRACTAIS (AUTO)'}
                                                                        </label>
                                                                        <select
                                                                            value={scanInterval}
                                                                            onChange={(e) => setScanInterval(e.target.value)}
                                                                            disabled={isScanning || scannerMode === 'MATRIX'}
                                                                            className="w-full bg-[#131722] border border-tvBorder text-xs rounded p-2 focus:border-[#C6FF00] outline-none text-white disabled:opacity-50"
                                                                        >
                                                                            {intervals.map(i => <option key={i} value={i}>{i}</option>)}
                                                                        </select>
                                                                    </div>
                                                                </div>

                                                                <button onClick={isScanning ? stopScan : handleStartScan} className={`w-full py-3 rounded text-xs font-black uppercase transition-all shadow-lg flex items-center justify-center gap-2 ${isScanning ? 'bg-tvRed hover:bg-red-700 text-white' : 'bg-[#C6FF00] hover:bg-[#b2e600] text-black'}`}>
                                                                    {isScanning ? <><span className="w-2 h-2 rounded-full bg-white animate-pulse"></span> CANCELAR</> : <>{scannerMode === 'MATRIX' ? 'INICIAR MATRIX' : scannerMode === 'PATTERNS' ? 'BUSCAR PADRÕES' : 'BUSCA SIMPLES'}</>}
                                                                </button>
                                                            </div>
                                                        )}

                                                        {scannerView === 'RESULTS' && (
                                                            <div className="flex flex-col h-full bg-[#131722]">
                                                                <div className="px-3 py-2 bg-[#1e222d] border-b border-tvBorder flex justify-between items-center shrink-0">
                                                                    <div className="flex items-center gap-2 overflow-hidden">
                                                                        {!isScanning && (
                                                                            <button onClick={() => setScannerView('CONFIG')} className="flex items-center gap-1 p-1 pr-2 hover:bg-[#2a2e39] rounded text-[#C6FF00] transition-colors group border border-transparent hover:border-[#2a2e39]" title="Voltar">
                                                                                <svg className="w-3 h-3 group-hover:-translate-x-0.5 transition-transform" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10 19l-7-7m0 0l7-7m-7 7h18" /></svg>
                                                                                <span className="text-[9px] font-bold uppercase tracking-wider">Voltar</span>
                                                                            </button>
                                                                        )}
                                                                        <span className="text-[9px] font-mono uppercase tracking-wider text-tvTextMuted truncate border-l border-[#2a2e39] pl-2">{scanLog}</span>
                                                                    </div>
                                                                    <span className={`text-[9px] font-mono font-bold ${isScanning ? 'text-[#C6FF00]' : 'text-tvTextMuted'}`}>{scanProgress}%</span>
                                                                </div>
                                                                {isScanning && (
                                                                    <div className="h-0.5 w-full bg-tvPanel shrink-0">
                                                                        <div className="h-full bg-[#C6FF00] transition-all duration-300 shadow-[0_0_10px_#C6FF00]" style={{ width: `${scanProgress}%` }}></div>
                                                                    </div>
                                                                )}

                                                                <div className="flex-1 overflow-y-auto custom-scrollbar p-2 space-y-2">
                                                                    {/* SINGLE & PATTERNS RESULTS Logic (Shared List View) */}
                                                                    {(scannerMode === 'SINGLE' || scannerMode === 'PATTERNS') && (
                                                                        /* If scannerRes is empty... else map... */
                                                                        scannerResults.length === 0 ? (
                                                                            <div className="flex flex-col items-center justify-center h-full opacity-30 text-center p-4">
                                                                                {isScanning ? (
                                                                                    <div className="flex flex-col items-center gap-2"><span className="w-8 h-8 border-2 border-[#C6FF00] border-t-transparent rounded-full animate-spin"></span><p className="text-[10px] uppercase tracking-wide">Analísando ativos...</p></div>
                                                                                ) : (
                                                                                    <><p className="text-[10px] uppercase tracking-wide">Nenhum resultado</p><button onClick={() => setScannerView('CONFIG')} className="mt-2 text-[#C6FF00] text-[10px] underline">Voltar</button></>
                                                                                )}
                                                                            </div>
                                                                        ) : (
                                                                            scannerResults.map((res, i) => {
                                                                                const matrixData = activeMatrixCards[res.symbol];
                                                                                return (
                                                                                    <div key={i} className="animate-fade-in">
                                                                                        {/* Result Card */}
                                                                                        <div
                                                                                            onClick={() => toggleMatrixAnalysis(res.symbol)}
                                                                                            onContextMenu={(e) => handleContextMenu(e, res.symbol)}
                                                                                            className="bg-[#1e222d] border border-tvBorder rounded p-3 cursor-pointer hover:border-[#C6FF00] transition-colors group relative overflow-hidden shadow-sm"
                                                                                        >
                                                                                            <div className="absolute top-0 right-0 p-1 flex gap-1">
                                                                                                {res.regime && res.regime !== 'UNKNOWN' && (() => {
                                                                                                    const regimeCfg: Record<string, { label: string; cls: string }> = {
                                                                                                        STRONG_TREND: { label: '↗ TREND', cls: 'bg-[#089981]/20 text-[#089981] border-[#089981]/40' },
                                                                                                        WEAK_TREND:   { label: '→ FRACO', cls: 'bg-[#FFD700]/20 text-[#FFD700] border-[#FFD700]/40' },
                                                                                                        RANGING:      { label: '↔ LATERAL', cls: 'bg-[#787b86]/20 text-[#787b86] border-[#787b86]/40' },
                                                                                                        HIGH_VOL:     { label: '⚡ ALTA VOL', cls: 'bg-[#FF9800]/20 text-[#FF9800] border-[#FF9800]/40' },
                                                                                                    };
                                                                                                    const cfg = regimeCfg[res.regime];
                                                                                                    const conf = res.regimeConfidence != null ? ` ${Math.round(res.regimeConfidence * 100)}%` : '';
                                                                                                    const regimeTip: Record<string, string> = {
                                                                                                        STRONG_TREND: '↗ TENDÊNCIA FORTE\n\nO ADX (força de tendência) está alto. O mercado está se movendo com força numa direção.\n\nIdeal para: sinais de momentum como Didi e Trix.\nO % mostra a certeza do sistema.',
                                                                                                        WEAK_TREND:   '→ TENDÊNCIA FRACA\n\nExiste uma direção, mas com pouca força. O movimento pode reverter.\n\nUse com cautela: confirme com volume.',
                                                                                                        RANGING:      '↔ MERCADO LATERAL\n\nO preço está oscilando sem direção definida. Sinais de momentum (Didi, Trix) funcionam mal aqui.\n\nO sistema penaliza o score de sinais de momentum quando lateral.',
                                                                                                        HIGH_VOL:     '⚡ ALTA VOLATILIDADE\n\nMovimento forte + volatilidade acima da média histórica. Pode ser breakout ou notícia.\n\nOportunidade e risco elevados. SL/TP adaptativo amplia margens automaticamente.',
                                                                                                    };
                                                                                                    return cfg ? (
                                                                                                        <div className={`text-[7px] font-black px-1.5 py-0.5 rounded border ${cfg.cls}`} title={regimeTip[res.regime] || ''}>
                                                                                                            {cfg.label}{conf}
                                                                                                        </div>
                                                                                                    ) : null;
                                                                                                })()}
                                                                                                <div
                                                                                                    className={`text-[8px] font-black px-1.5 rounded ${res.score >= 80 ? 'bg-[#C6FF00] text-black' : 'bg-gray-700 text-white'}`}
                                                                                                    title={`Score ${res.score}/100\n\nPontuação do sinal combinando:\n• Força do indicador principal (Didi=50pts, Trix=20pts, RSI=15pts)\n• Confirmação ADX (tendência forte = +20pts)\n• Volume elevado (+10 a +25pts)\n• Regime favorável (bônus ou penalidade)\n\nAcima de 80 = sinal forte (entrada automática sugerida)`}
                                                                                                >
                                                                                                    SCORE: {res.score}
                                                                                                </div>
                                                                                            </div>
                                                                                            <div className="flex justify-between items-start mb-1">
                                                                                                <div className="flex items-center gap-2">
                                                                                                    <span className="text-sm font-black text-white tracking-tight">{res.symbol}</span>
                                                                                                    <span className="text-[9px] bg-[#131722] px-1.5 py-0.5 rounded text-tvTextMuted border border-tvBorder font-mono">{res.interval}</span>
                                                                                                </div>
                                                                                                <span className={`text-[9px] px-2 py-0.5 rounded font-black uppercase tracking-wider mr-24 ${res.type === 'BUY' ? 'bg-[#C6FF0020] text-[#C6FF00] border border-[#C6FF0050]' : 'bg-[#9C27B020] text-[#9C27B0] border border-[#9C27B050]'}`}>{res.type}</span>
                                                                                            </div>
                                                                                            <div className="flex flex-wrap gap-1 mt-2">
                                                                                                {res.confluence.map((c, idx) => (
                                                                                                    <span key={idx} className="text-[8px] text-gray-300 bg-[#131722] px-1.5 py-0.5 rounded border border-[#2a2e39] uppercase tracking-wide">{c}</span>
                                                                                                ))}
                                                                                            </div>
                                                                                            {(res.slPct != null || res.tpPct != null || res.kellySuggestionUSDT != null) && (
                                                                                                <div
                                                                                                    className="flex items-center gap-2 mt-1.5 text-[8px] font-mono"
                                                                                                    title={`SL/TP Adaptativo por ATR (${res.volTier ?? ''}) — ${res.atrPct != null ? `ATR ${res.atrPct.toFixed(2)}%` : ''}\n\nSL: Stop Loss adaptativo ao regime de volatilidade\nTP: Take Profit alvo\nPosição: tamanho para arriscar 1% do capital`}
                                                                                                >
                                                                                                    {res.slPct != null && (
                                                                                                        <span className="text-red-400 bg-red-900/20 px-1.5 py-0.5 rounded border border-red-900/30">SL -{res.slPct.toFixed(1)}%</span>
                                                                                                    )}
                                                                                                    {res.tpPct != null && (
                                                                                                        <span className="text-[#089981] bg-[#089981]/10 px-1.5 py-0.5 rounded border border-[#089981]/30">TP +{res.tpPct.toFixed(1)}%</span>
                                                                                                    )}
                                                                                                    {res.kellySuggestionUSDT != null && res.kellySuggestionUSDT > 0 && (
                                                                                                        <span className="text-yellow-400 bg-yellow-900/10 px-1.5 py-0.5 rounded border border-yellow-900/30">~${res.kellySuggestionUSDT} pos.</span>
                                                                                                    )}
                                                                                                </div>
                                                                                            )}
                                                                                            <div className="flex justify-end mt-1.5 gap-2">
                                                                                                <button
                                                                                                    onClick={(e) => {
                                                                                                        e.stopPropagation();
                                                                                                        handleOpenExplanation(res);
                                                                                                    }}
                                                                                                    className="text-[8px] bg-blue-500/10 border border-blue-500/40 text-blue-400 px-2 py-0.5 rounded hover:bg-blue-500/20 transition-colors font-bold"
                                                                                                >
                                                                                                    Explicação
                                                                                                </button>
                                                                                                <button
                                                                                                    onClick={(e) => {
                                                                                                        e.stopPropagation();
                                                                                                        handleOpenSymbol(res.symbol, res.interval);
                                                                                                    }}
                                                                                                    className="text-[8px] bg-[#2a2e39] border border-[#3a3e49] text-tvTextMuted px-2 py-0.5 rounded hover:text-white transition-colors font-bold"
                                                                                                >
                                                                                                    Gráfico
                                                                                                </button>
                                                                                                <button
                                                                                                    onClick={(e) => {
                                                                                                        e.stopPropagation();
                                                                                                        addTrade(res.symbol, res.type, res.price, res.interval, res.score, res.price * 0.015, defaultLeverage, defaultCapital, {
                                                                                                            type: 'SCANNER',
                                                                                                            indicator: res.indicator,
                                                                                                            confluence: res.confluence,
                                                                                                            score: res.score,
                                                                                                            regime: res.regime,
                                                                                                            regimeConfidence: res.regimeConfidence,
                                                                                                            slPct: res.slPct,
                                                                                                            tpPct: res.tpPct,
                                                                                                            atrPct: res.atrPct,
                                                                                                            kellySuggestionUSDT: res.kellySuggestionUSDT,
                                                                                                            indicatorSnapshot: res.indicatorSnapshot,
                                                                                                        });
                                                                                                    }}
                                                                                                    className="text-[8px] bg-[#089981]/10 border border-[#089981]/40 text-[#089981] px-2 py-0.5 rounded hover:bg-[#089981]/20 transition-colors font-bold"
                                                                                                >
                                                                                                    + Acompanhar
                                                                                                </button>
                                                                                            </div>
                                                                                        </div>
                                                                                        {/* Matrix Extension */}
                                                                                        {matrixData && (
                                                                                            <div className="bg-[#0a0b10] border-l-2 border-[#C6FF00] mx-1 mt-1 p-2 animate-fade-in relative rounded">
                                                                                                {matrixData.loading ? (
                                                                                                    <div className="flex justify-center items-center py-1 gap-2">
                                                                                                        <span className="w-3 h-3 border-2 border-[#00E5FF] border-t-transparent rounded-full animate-spin"></span>
                                                                                                        <span className="text-[8px] text-tvTextMuted uppercase">Carregando Matrix...</span>
                                                                                                    </div>
                                                                                                ) : (
                                                                                                    <div className="flex justify-between items-center">
                                                                                                        {['15m', '1h', '4h', '1d'].map((tf) => (
                                                                                                            <div key={tf} className="flex flex-col items-center gap-1">
                                                                                                                {/* @ts-ignore */}
                                                                                                                {getMatrixIcon(matrixData.timeframes[tf])}
                                                                                                                <span className="text-[8px] font-bold text-tvTextMuted">{tf}</span>
                                                                                                            </div>
                                                                                                        ))}
                                                                                                        <div className="flex flex-col items-end">
                                                                                                            <span className={`text-[10px] font-black ${matrixData.score >= 50 ? 'text-[#C6FF00]' : 'text-tvTextMuted'}`}>{matrixData.score}</span>
                                                                                                            <span className="text-[7px] text-tvTextMuted uppercase">Score</span>
                                                                                                        </div>
                                                                                                    </div>
                                                                                                )}
                                                                                            </div>
                                                                                        )}
                                                                                    </div>
                                                                                )
                                                                            })
                                                                        )
                                                                    )}
                                                                    {/* MATRIX RESULTS Logic */}
                                                                    {scannerMode === 'MATRIX' && (
                                                                        matrixResults.length === 0 ? (
                                                                            <div className="flex flex-col items-center justify-center h-full opacity-30 text-center p-4">
                                                                                {isScanning ? (
                                                                                    <div className="flex flex-col items-center gap-2"><span className="w-8 h-8 border-2 border-[#00E5FF] border-t-transparent rounded-full animate-spin"></span><p className="text-[10px] uppercase tracking-wide">Construindo Matrix...</p></div>
                                                                                ) : (
                                                                                    <><p className="text-[10px] uppercase tracking-wide">Nenhum resultado</p><button onClick={() => setScannerView('CONFIG')} className="mt-2 text-[#00E5FF] text-[10px] underline">Voltar</button></>
                                                                                )}
                                                                            </div>
                                                                        ) : (
                                                                                <div className="flex flex-col gap-1">
                                                                                    <div className="flex justify-between items-center px-2 py-1 text-[8px] uppercase font-bold text-tvTextMuted border-b border-[#2a2e39]">
                                                                                        <span className="w-16">Ativo</span>
                                                                                        <span className="w-8 text-center">15m</span>
                                                                                        <span className="w-8 text-center">1H</span>
                                                                                        <span className="w-8 text-center">4H</span>
                                                                                        <span className="w-8 text-center">1D</span>
                                                                                    </div>
                                                                                    {matrixResults.map((row, i) => (
                                                                                        <div key={i} className="flex flex-col border-b border-[#1e222d] hover:bg-[#2a2e39] transition-colors animate-fade-in group relative">
                                                                                            <div 
                                                                                                onClick={() => handleOpenSymbol(row.symbol, '15m')}
                                                                                                className="flex justify-between items-center px-2 py-3 cursor-pointer"
                                                                                            >
                                                                                                <div className="absolute left-0 bottom-0 h-[2px] bg-[#C6FF00] opacity-50 transition-all" style={{ width: `${((row.score as number) / 200) * 100}%` }}></div>
                                                                                                <div className="w-16 flex flex-col">
                                                                                                    <span className="text-[10px] font-bold text-white group-hover:text-[#C6FF00] transition-colors">{row.symbol.replace('USDT', '')}</span>
                                                                                                    <button 
                                                                                                        onClick={(e) => {
                                                                                                            e.stopPropagation();
                                                                                                            handleOpenExplanation({
                                                                                                                    symbol: row.symbol,
                                                                                                                    type: (row.score as number) > 0 ? 'BUY' : 'SELL',
                                                                                                                    strength: Math.abs(row.score as number) > 100 ? 'STRONG' : 'MEDIUM',
                                                                                                                    indicator: 'MATRIX CONVERGENCE',
                                                                                                                    price: row.price || 0,
                                                                                                                    time: Date.now(),
                                                                                                                    interval: 'MATRIX',
                                                                                                                    confluence: Object.entries(row.timeframes)
                                                                                                                        .filter(([_, v]) => v !== 0)
                                                                                                                        .map(([tf, v]) => `${tf}: ${(v as number) > 0 ? 'COMPRA' : 'VENDA'}`),
                                                                                                                    score: Math.min(Math.abs(row.score as number), 100),
                                                                                                                    regime: row.regime
                                                                                                                });
                                                                                                        }}
                                                                                                        className="text-[6px] text-blue-400 hover:text-white underline text-left mt-0.5"
                                                                                                    >
                                                                                                        DETALHES
                                                                                                    </button>
                                                                                                </div>
                                                                                                <div className="w-8 flex justify-center">{getMatrixIcon(row.timeframes['15m'])}</div>
                                                                                                <div className="w-8 flex justify-center">{getMatrixIcon(row.timeframes['1h'])}</div>
                                                                                                <div className="w-8 flex justify-center">{getMatrixIcon(row.timeframes['4h'])}</div>
                                                                                                <div className="w-8 flex justify-center">{getMatrixIcon(row.timeframes['1d'])}</div>
                                                                                            </div>
                                                                                        </div>
                                                                                    ))}
                                                                                </div>
                                                                        )
                                                                    )}
                                                                </div>
                                                            </div>
                                                        )}
                                                    </>
                                                )}
                                            </div>
                                        )}
                                    </div>
                                )}

                                {/* ─── AGULHADA BB PULLBACK TAB ─────────────────────────────── */}
                                {sidebarTab === 'PULLBACK' && (
                                    <div className="flex flex-col h-full animate-fade-in bg-[#131722]">

                                {/* Header */}
                                        <div className="shrink-0 px-4 py-3 border-b border-tvBorder bg-[#1e222d]">
                                            <div className="flex items-center justify-between mb-2">
                                                <div>
                                                    <div className="flex items-center gap-2 mb-1">
                                                        <span className="w-1.5 h-3 bg-[#FF9800] rounded-full"></span>
                                                        <h3 className="text-[10px] text-white font-black uppercase tracking-widest">Rastreador de Pullback</h3>
                                                    </div>
                                                    <p className="text-[8px] text-tvTextMuted leading-relaxed font-bold uppercase opacity-60">Detecta agulhadas de Didi com retorno tático à Banda de Bollinger.</p>
                                                </div>
                                                <div className="flex items-center gap-2">
                                                    <select
                                                        value={pullbackTF}
                                                        onChange={e => setPullbackTF(e.target.value)}
                                                        disabled={isPullbackRunning}
                                                        className="bg-[#131722] border border-tvBorder text-[8px] rounded px-1 py-1 text-white focus:border-[#FF9800] outline-none disabled:opacity-50 font-bold"
                                                    >
                                                        {['5m','15m','1h','4h'].map(tf => <option key={tf} value={tf}>{tf}</option>)}
                                                    </select>
                                                    <button
                                                        onClick={() => runPullback(watchlist, pullbackTF, defaultCapital)}
                                                        className={`text-[8px] font-black uppercase px-3 py-1.5 rounded transition-all shadow-lg ${isPullbackRunning ? 'bg-[#F23645] text-white animate-pulse shadow-tvRed/20' : 'bg-[#FF9800] text-black hover:bg-[#ffb74d] shadow-[#FF9800]/20'}`}
                                                    >
                                                        {isPullbackRunning ? 'CANCELAR' : 'VARRER AGORA'}
                                                    </button>
                                                </div>
                                            </div>

                                            {/* Como funciona */}
                                            <div className="grid grid-cols-3 gap-2 mt-3">
                                                <div className="bg-[#131722]/50 rounded-lg px-2 py-2 border border-[#2a2e39] text-center flex flex-col items-center">
                                                    <div className="text-[#FF9800] text-[10px] font-black mb-0.5">01</div>
                                                    <div className="text-[7px] text-tvTextMuted uppercase font-black leading-tight">Agulhada Didi<br/>Recente</div>
                                                </div>
                                                <div className="bg-[#131722]/50 rounded-lg px-2 py-2 border border-[#2a2e39] text-center flex flex-col items-center">
                                                    <div className="text-[#FF9800] text-[10px] font-black mb-0.5">02</div>
                                                    <div className="text-[7px] text-tvTextMuted uppercase font-black leading-tight">Toque na<br/>Banda BB</div>
                                                </div>
                                                <div className="bg-[#131722]/50 rounded-lg px-2 py-2 border border-[#2a2e39] text-center flex flex-col items-center">
                                                    <div className="text-[#FF9800] text-[10px] font-black mb-0.5">03</div>
                                                    <div className="text-[7px] text-tvTextMuted uppercase font-black leading-tight">Tendência 4H<br/>Confirmada</div>
                                                </div>
                                            </div>
                                        </div>

                                        {/* Barra de progresso */}
                                        {isPullbackRunning && (
                                            <div className="h-0.5 w-full bg-tvPanel shrink-0">
                                                <div className="h-full bg-[#FF9800] transition-all duration-300 shadow-[0_0_10px_#FF9800]" style={{ width: `${pullbackProgress}%` }}></div>
                                            </div>
                                        )}

                                        {/* Status log */}
                                        {(isPullbackRunning || pullbackLog) && (
                                            <div className="px-3 py-1 border-b border-tvBorder bg-[#0d1117]">
                                                <span className="text-[8px] text-tvTextMuted font-mono">{isPullbackRunning ? `${pullbackProgress}% · ${pullbackLog}` : pullbackLog}</span>
                                            </div>
                                        )}

                                        {/* Resultados */}
                                        <div className="flex-1 overflow-y-auto custom-scrollbar">
                                            {pullbackSignals.length === 0 ? (
                                                <div className="flex flex-col items-center justify-center h-full opacity-30 text-center p-4 gap-3">
                                                    {isPullbackRunning ? (
                                                        <><span className="w-6 h-6 border-2 border-[#FF9800] border-t-transparent rounded-full animate-spin"></span><p className="text-[9px] uppercase">Buscando setups...</p></>
                                                    ) : (
                                                        <>
                                                            <div className="text-3xl">⚡</div>
                                                            <div>
                                                                <p className="text-[10px] uppercase font-bold text-white">Nenhum setup ainda</p>
                                                                <p className="text-[8px] mt-1">Clique em Varrer para encontrar<br/>Agulhadas com pullback à BB.</p>
                                                            </div>
                                                        </>
                                                    )}
                                                </div>
                                            ) : (
                                                <div className="flex flex-col divide-y divide-[#1e222d]">
                                                    {pullbackSignals.map((sig: PullbackSignal) => (
                                                        <div
                                                            key={`${sig.symbol}-${sig.foundAt}`}
                                                            onClick={() => handleOpenSymbol(sig.symbol, sig.timeframe)}
                                                            className="px-3 py-3 cursor-pointer hover:bg-[#1e222d] transition-colors group"
                                                        >
                                                            {/* Linha 1: Symbol + badges */}
                                                            <div className="flex items-center justify-between mb-1.5">
                                                                <div className="flex items-center gap-2">
                                                                    <span className={`text-[9px] font-black px-1.5 py-0.5 rounded ${sig.direction === 'BUY' ? 'bg-[#089981]/20 text-[#089981] border border-[#089981]/40' : 'bg-[#F23645]/20 text-[#F23645] border border-[#F23645]/40'}`}>
                                                                        {sig.direction === 'BUY' ? '▲ BUY' : '▼ SELL'}
                                                                    </span>
                                                                    <span className="text-[11px] font-black text-white group-hover:text-[#FF9800] transition-colors">{sig.symbol.replace('USDT', '')}</span>
                                                                    <span className="text-[8px] bg-[#131722] border border-[#2a2e39] px-1 rounded font-mono text-tvTextMuted">{sig.timeframe}</span>
                                                                </div>
                                                                <div className="flex items-center gap-1">
                                                                    <span className={`text-[8px] font-bold ${sig.htfTrend === 'UP' ? 'text-[#089981]' : 'text-[#F23645]'}`}>
                                                                        4h {sig.htfTrend === 'UP' ? '↑' : '↓'}
                                                                    </span>
                                                                </div>
                                                            </div>

                                                            {/* Linha 2: Preço + setup info */}
                                                            <div className="flex items-center justify-between mb-1">
                                                                <span className="text-[9px] font-mono text-white">${sig.price < 1 ? sig.price.toFixed(4) : sig.price < 100 ? sig.price.toFixed(2) : sig.price.toFixed(1)}</span>
                                                                <span className="text-[8px] text-[#FF9800]">⚡ Agulhada {sig.agulhadaBarsAgo}c atrás</span>
                                                            </div>

                                                            {/* Linha 3: Banda tocada */}
                                                            <div className="flex items-center gap-1 mb-1.5">
                                                                <span className="text-[8px] text-tvTextMuted">BB{sig.direction === 'BUY' ? ' inferior' : ' superior'}:</span>
                                                                <span className="text-[8px] font-mono text-[#FF9800]">
                                                                    ${sig.direction === 'BUY'
                                                                        ? (sig.lowerBB < 1 ? sig.lowerBB.toFixed(4) : sig.lowerBB.toFixed(2))
                                                                        : (sig.upperBB < 1 ? sig.upperBB.toFixed(4) : sig.upperBB.toFixed(2))}
                                                                </span>
                                                                <span className="text-[8px] text-tvTextMuted ml-1">ATR {sig.atrPct.toFixed(1)}%</span>
                                                            </div>

                                                            {/* Linha 4: SL / TP / Kelly */}
                                                            <div className="flex items-center gap-2 text-[8px] font-mono">
                                                                <span className="text-[#F23645] bg-[#F23645]/10 px-1.5 py-0.5 rounded border border-[#F23645]/30">SL -{sig.slPct.toFixed(1)}%</span>
                                                                <span className="text-[#089981] bg-[#089981]/10 px-1.5 py-0.5 rounded border border-[#089981]/30">TP +{sig.tpPct.toFixed(1)}%</span>
                                                                {sig.kellySuggestion != null && sig.kellySuggestion > 0 && (
                                                                    <span className="text-[#FFD700] bg-[#FFD700]/10 px-1.5 py-0.5 rounded border border-[#FFD700]/30">~${sig.kellySuggestion}</span>
                                                                )}
                                                                <button
                                                                    onClick={(e) => {
                                                                        e.stopPropagation();
                                                                        handleOpenExplanation({
                                                                            symbol: sig.symbol,
                                                                            type: sig.direction,
                                                                            strength: 'MEDIUM',
                                                                            indicator: 'BB PULLBACK',
                                                                            price: sig.price,
                                                                            time: sig.foundAt,
                                                                            interval: sig.timeframe,
                                                                            confluence: [
                                                                                `Agulhada ${sig.agulhadaBarsAgo}c atrás`,
                                                                                `Toque BB ${sig.direction === 'BUY' ? 'Inf' : 'Sup'}`,
                                                                                `Trend 4h ${sig.htfTrend}`
                                                                            ],
                                                                            score: 75,
                                                                            slPct: sig.slPct,
                                                                            tpPct: sig.tpPct,
                                                                            atrPct: sig.atrPct,
                                                                            kellySuggestionUSDT: sig.kellySuggestion
                                                                        });
                                                                    }}
                                                                    className="ml-auto text-[7px] font-bold uppercase px-2 py-0.5 rounded bg-blue-500/10 text-blue-400 border border-blue-500/40 hover:bg-blue-500/20 transition-colors whitespace-nowrap"
                                                                >
                                                                    Explicação
                                                                </button>
                                                            </div>
                                                        </div>
                                                    ))}
                                                </div>
                                            )}
                                        </div>
                                    </div>
                                )}

                                {/* SINAL MESTRE — Kim Paloschi multi-TF */}
                                {sidebarTab === 'MASTER' && (
                                    <div className="flex flex-col h-full animate-fade-in bg-[#131722]">

                                {/* Header */}
                                        <div className="shrink-0 px-4 py-3 border-b border-tvBorder bg-[#1e222d]">
                                            <div className="flex items-center justify-between mb-3">
                                                <div>
                                                    <div className="flex items-center gap-2 mb-1">
                                                        <span className="w-1.5 h-3 bg-[#E040FB] rounded-full shadow-[0_0_8px_#E040FB]"></span>
                                                        <h3 className="text-[10px] text-white font-black uppercase tracking-widest text-[#E040FB]">Sinal Mestre Kim (Multi-TF)</h3>
                                                    </div>
                                                    <p className="text-[8px] text-tvTextMuted leading-relaxed font-bold uppercase opacity-60">Confluência algorítmica em 15m, 1h, 4h e 1d para alta precisão.</p>
                                                </div>
                                                <div className="flex items-center gap-2">
                                                    <select
                                                        value={masterMinConvergence}
                                                        onChange={e => setMasterMinConvergence(Number(e.target.value) as 2 | 3 | 4)}
                                                        disabled={isMasterRunning}
                                                        className="bg-[#131722] border border-tvBorder text-[8px] rounded px-1.5 py-1 text-white focus:border-[#E040FB] outline-none disabled:opacity-50 font-bold"
                                                    >
                                                        <option value={2}>≥ 2 TFs</option>
                                                        <option value={3}>≥ 3 TFs</option>
                                                        <option value={4}>4 TFs</option>
                                                    </select>
                                                    <button
                                                        onClick={() => runMaster(watchlist, defaultCapital, masterMinConvergence, masterCombineVolume)}
                                                        className={`text-[8px] font-black uppercase px-3 py-1.5 rounded-lg transition-all duration-300 shadow-lg ${isMasterRunning ? 'bg-[#F23645] text-white animate-pulse shadow-tvRed/20' : 'bg-[#E040FB] text-white hover:bg-[#f062ff] shadow-[#E040FB]/20'}`}
                                                    >
                                                        {isMasterRunning ? 'CANCELAR' : 'INICIAR SCAN'}
                                                    </button>
                                                </div>
                                            </div>

                                            {/* LIST / MATRIX toggle + VOLUME toggle */}
                                            <div className="flex flex-col gap-2 mb-3">
                                                <div className="flex rounded-lg overflow-hidden border border-[#2a2e39] bg-[#131722] p-0.5">
                                                    <button onClick={() => setMasterViewMode('LIST')} className={`flex-1 py-1.5 text-[8px] font-black uppercase transition-all duration-300 rounded-md ${masterViewMode === 'LIST' ? 'bg-[#E040FB] text-black shadow-lg shadow-[#E040FB40]' : 'text-tvTextMuted hover:text-white hover:bg-white/5'}`}>
                                                        LISTA
                                                    </button>
                                                    <button onClick={() => setMasterViewMode('MATRIX')} className={`flex-1 py-1.5 text-[8px] font-black uppercase transition-all duration-300 rounded-md flex items-center justify-center gap-1 ${masterViewMode === 'MATRIX' ? 'bg-[#C6FF00] text-black shadow-lg shadow-[#C6FF0040]' : 'text-tvTextMuted hover:text-white hover:bg-white/5'}`}>
                                                        ●●● MATRIX
                                                    </button>
                                                </div>

                                                <button 
                                                    onClick={() => setMasterCombineVolume(!masterCombineVolume)}
                                                    className={`w-full py-1.5 px-3 rounded-lg border text-[8px] font-black uppercase tracking-widest flex items-center justify-between transition-all duration-300 ${masterCombineVolume ? 'bg-[#00E5FF]/10 border-[#00E5FF]/40 text-[#00E5FF] shadow-[0_0_10px_#00E5FF15]' : 'bg-[#131722] border-[#2a2e39] text-tvTextMuted'}`}
                                                >
                                                    <div className="flex items-center gap-2">
                                                        <div className={`w-1.5 h-1.5 rounded-full ${masterCombineVolume ? 'bg-[#00E5FF] animate-pulse shadow-[0_0_5px_#00E5FF]' : 'bg-gray-600'}`}></div>
                                                        <span>Análise de Volume Matrix</span>
                                                    </div>
                                                    <span className={masterCombineVolume ? 'text-[#00E5FF]' : 'text-tvTextMuted'}>{masterCombineVolume ? 'ATIVO' : 'DESATIVADO'}</span>
                                                </button>
                                            </div>

                                            {/* Legenda badges */}
                                            <div className="grid grid-cols-3 gap-2 mt-3">
                                                <div className="bg-[#131722]/50 rounded-lg px-2 py-1.5 border border-[#2a2e39] text-center flex flex-col items-center">
                                                    <div className="text-[#FFD700] font-black text-[9px] mb-0.5 tracking-widest">★★★★</div>
                                                    <div className="text-[7px] text-tvTextMuted uppercase font-black opacity-60">Grand Master</div>
                                                </div>
                                                <div className="bg-[#131722]/50 rounded-lg px-2 py-1.5 border border-[#2a2e39] text-center flex flex-col items-center">
                                                    <div className="text-[#E040FB] font-black text-[9px] mb-0.5 tracking-widest">★★★</div>
                                                    <div className="text-[7px] text-tvTextMuted uppercase font-black opacity-60">Master</div>
                                                </div>
                                                <div className="bg-[#131722]/50 rounded-lg px-2 py-1.5 border border-[#2a2e39] text-center flex flex-col items-center">
                                                    <div className="text-[#B39DDB] font-black text-[9px] mb-0.5 tracking-widest">★★</div>
                                                    <div className="text-[7px] text-tvTextMuted uppercase font-black opacity-60">Setup</div>
                                                </div>
                                            </div>
                                        </div>

                                        {/* Barra de progresso */}
                                        {isMasterRunning && (
                                            <div className="h-0.5 w-full bg-[#131722] shrink-0">
                                                <div className="h-full bg-[#E040FB] transition-all duration-500 shadow-[0_0_12px_#E040FB]" style={{ width: `${masterProgress}%` }}></div>
                                            </div>
                                        )}

                                        {/* Status log */}
                                        {(isMasterRunning || masterLog) && (
                                            <div className="px-3 py-1.5 border-b border-tvBorder bg-[#0d1117] flex items-center gap-2">
                                                <span className="w-1 h-1 bg-tvBlue rounded-full animate-ping"></span>
                                                <span className="text-[8px] text-tvTextMuted font-mono font-bold uppercase tracking-tight overflow-hidden text-ellipsis whitespace-nowrap">
                                                    {isMasterRunning ? `${masterProgress}% · ${masterLog}` : masterLog}
                                                </span>
                                            </div>
                                        )}

                                        {/* Resultados */}
                                        <div className="flex-1 overflow-y-auto custom-scrollbar">
                                            {masterSignals.length === 0 ? (
                                                <div className="flex flex-col items-center justify-center h-full opacity-30 text-center p-8 gap-4 bg-[#131722]">
                                                    {isMasterRunning ? (
                                                        <div className="flex flex-col items-center gap-3">
                                                            <div className="w-8 h-8 border-2 border-[#E040FB] border-t-transparent rounded-full animate-spin"></div>
                                                            <p className="text-[9px] font-black uppercase tracking-widest">Infiltrando mercado...</p>
                                                        </div>
                                                    ) : (
                                                        <>
                                                            <div className="text-4xl filter grayscale opacity-50">★</div>
                                                            <div>
                                                                <p className="text-[10px] uppercase font-black text-white tracking-widest">Varredura Necessária</p>
                                                                <p className="text-[8px] mt-2 leading-relaxed font-bold text-tvTextMuted uppercase">Inicie o scanner para detectar<br/>convergências institucionais.</p>
                                                            </div>
                                                        </>
                                                    )}
                                                </div>
                                            ) : (
                                                <>
                                                    {masterViewMode === 'MATRIX' ? (
                                                        <div className="flex flex-col animate-fade-in">
                                                            <div className="grid grid-cols-[1fr_auto_auto_auto_auto_auto] gap-x-3 px-4 py-2 bg-[#0d1117] border-b border-[#2a2e39] sticky top-0 z-10">
                                                                <span className="text-[8px] text-tvTextMuted font-black uppercase tracking-widest">Moeda</span>
                                                                {['15m', '1h', '4h', '1d'].map(tf => (
                                                                    <span key={tf} className="text-[8px] text-tvTextMuted font-black uppercase text-center w-8">{tf}</span>
                                                                ))}
                                                                <span className="text-[8px] text-tvTextMuted font-black uppercase text-right w-8">MAX</span>
                                                            </div>
                                                            {masterSignals.map((sig: MasterSignal) => (
                                                                <div 
                                                                    key={sig.symbol} 
                                                                    onClick={() => handleOpenSymbol(sig.symbol, '1h')}
                                                                    className="grid grid-cols-[1fr_auto_auto_auto_auto_auto] gap-x-3 px-4 py-3 cursor-pointer hover:bg-white/5 border-b border-[#1e222d] items-center transition-colors group relative"
                                                                >
                                                                    <div className="flex flex-col min-w-0">
                                                                        <div className="flex items-center gap-2">
                                                                            <span className="text-[10px] font-black text-white group-hover:text-[#E040FB] transition-colors">{sig.symbol.replace('USDT', '')}</span>
                                                                            <span className="text-[7px] font-black px-1 rounded" style={{ 
                                                                                color: sig.badge === 'GRAND_MASTER' ? '#FFD700' : sig.badge === 'MASTER' ? '#E040FB' : '#B39DDB',
                                                                                backgroundColor: `${sig.badge === 'GRAND_MASTER' ? '#FFD700' : sig.badge === 'MASTER' ? '#E040FB' : '#B39DDB'}15`
                                                                            }}>
                                                                                {sig.convergenceCount}TF
                                                                            </span>
                                                                        </div>
                                                                        <div className="flex items-center gap-1.5">
                                                                            <span className={`text-[8px] font-bold ${sig.direction === 'BUY' ? 'text-[#089981]' : 'text-[#F23645]'}`}>
                                                                                {sig.direction === 'BUY' ? '▲ LONG' : '▼ SHORT'}
                                                                            </span>
                                                                            <span className="text-[7px] text-tvTextMuted font-mono">${sig.price < 1 ? sig.price.toFixed(4) : sig.price.toFixed(2)}</span>
                                                                        </div>
                                                                    </div>
                                                                    {['15m', '1h', '4h', '1d'].map(tf => {
                                                                        const res = sig.tfResults.find(r => r.tf === tf);
                                                                        const rv = res?.detail?.rvolNow ?? 0;
                                                                        const isFired = res?.fired && res.direction === sig.direction;
                                                                        
                                                                        return (
                                                                            <div key={tf} className="flex flex-col items-center justify-center w-8 gap-1">
                                                                                <div 
                                                                                    className={`w-2 h-2 rounded-full transition-all duration-300 ${!isFired ? 'bg-[#2a2e39]' : ''}`}
                                                                                    style={isFired ? { 
                                                                                        backgroundColor: sig.direction === 'BUY' ? '#089981' : '#F23645',
                                                                                        boxShadow: `0 0 8px ${sig.direction === 'BUY' ? '#089981' : '#F23645'}80`
                                                                                    } : {}}
                                                                                ></div>
                                                                                {rv > 0 && (
                                                                                    <div className={getVolumeRvolDot(rv).replace('w-3 h-3', 'w-1 h-1').replace('w-2.5 h-2.5', 'w-1 h-1').replace('w-2 h-2', 'w-1 h-1').replace('w-1.5 h-1.5', 'w-1 h-1')} />
                                                                                )}
                                                                            </div>
                                                                        );
                                                                    })}
                                                                    <div className="flex flex-col items-end w-8">
                                                                        <span className="text-[9px] font-black font-mono" style={{ color: sig.maxRvol > 2.5 ? '#C6FF00' : sig.maxRvol > 1.5 ? '#00E5FF' : '#787b86' }}>
                                                                            {sig.maxRvol.toFixed(1)}x
                                                                        </span>
                                                                        <span className="text-[7px] text-tvTextMuted font-bold">RVOL</span>
                                                                    </div>
                                                                </div>
                                                            ))}
                                                        </div>
                                                    ) : (
                                                        <div className="flex flex-col divide-y divide-[#1e222d] animate-fade-in">
                                                            {masterSignals.filter((sig: MasterSignal) => sig.maxRvol !== undefined).map((sig: MasterSignal) => {
                                                                const cardKey = `${sig.symbol}-${sig.foundAt}`;
                                                                const isExpanded = masterExpanded.has(cardKey);
                                                                const badgeColor = sig.badge === 'GRAND_MASTER' ? '#FFD700' : sig.badge === 'MASTER' ? '#E040FB' : '#B39DDB';
                                                                const badgeStars = sig.badge === 'GRAND_MASTER' ? '★★★★' : sig.badge === 'MASTER' ? '★★★' : '★★';
                                                                const badgeLabel = sig.badge === 'GRAND_MASTER' ? 'GRAND MASTER' : sig.badge === 'MASTER' ? 'MASTER' : 'SETUP';
                                                                const mkCap = masterMarketCaps[sig.symbol];
                                                                const toggleExpand = () => setMasterExpanded(prev => {
                                                                    const n = new Set(prev);
                                                                    n.has(cardKey) ? n.delete(cardKey) : n.add(cardKey);
                                                                    return n;
                                                                });
                                                                return (
                                                                    <div key={cardKey} className="border-b border-[#1e222d]">
                                                                        <div
                                                                            onClick={toggleExpand}
                                                                            className="px-3 py-2 cursor-pointer hover:bg-[#1e222d] transition-colors flex items-center gap-2"
                                                                        >
                                                                            <span className="text-[8px] font-black shrink-0" style={{ color: badgeColor }}>{badgeStars}</span>
                                                                            <span className="text-[11px] font-black text-white shrink-0">{sig.symbol.replace('USDT', '')}</span>
                                                                            <span className={`text-[8px] font-black px-1 py-0.5 rounded shrink-0 ${sig.direction === 'BUY' ? 'bg-[#089981]/20 text-[#089981] border border-[#089981]/40' : 'bg-[#F23645]/20 text-[#F23645] border border-[#F23645]/40'}`}>
                                                                                {sig.direction === 'BUY' ? '▲' : '▼'}
                                                                            </span>
                                                                            <span className={getVolumeRvolDot(sig.maxRvol ?? 0)} title={`RVOL ${(sig.maxRvol ?? 0).toFixed(1)}x`} />
                                                                            <span className="text-[7px] font-mono shrink-0" style={{ color: (sig.maxRvol ?? 0) > 2.5 ? '#C6FF00' : (sig.maxRvol ?? 0) > 1.5 ? '#00E5FF' : '#787b86' }}>{(sig.maxRvol ?? 0).toFixed(1)}x</span>
                                                                            <span className="text-[7px] font-bold px-1 py-0.5 rounded shrink-0" style={{ color: badgeColor, backgroundColor: `${badgeColor}15`, border: `1px solid ${badgeColor}40` }}>{sig.convergenceCount}TF</span>
                                                                            <span className="flex-1" />
                                                                            {/* Volume absoluto do TF 1h */}
                                                                            {(() => {
                                                                                const ref = sig.tfResults.find((r: TFResult) => r.tf === '1h') ?? sig.tfResults[0];
                                                                                const vol = ref?.detail?.volCurrentUSDT ?? 0;
                                                                                return vol > 0 ? (
                                                                                    <span className="text-[7px] font-mono shrink-0 text-tvTextMuted" title="Volume atual (1h) em USDT">
                                                                                        <span className="text-[#787b86]">Vol </span>
                                                                                        <span className="text-white font-bold">{formatLargeNumber(vol)}</span>
                                                                                    </span>
                                                                                ) : null;
                                                                            })()}
                                                                            <span className="text-[8px] font-mono text-white shrink-0">${sig.price < 1 ? sig.price.toFixed(4) : sig.price < 100 ? sig.price.toFixed(2) : sig.price.toFixed(1)}</span>
                                                                            {mkCap != null && (
                                                                                <span className="text-[7px] font-bold shrink-0 text-[#00E5FF]" title="Market Cap">
                                                                                    <span className="text-tvTextMuted">MCap </span>{formatMarketCap(mkCap)}
                                                                                </span>
                                                                            )}
                                                                            <span className="text-[7px] font-bold shrink-0" style={{ color: badgeColor }}>{badgeLabel}</span>
                                                                            <span className="text-[8px] text-tvTextMuted shrink-0 transition-transform" style={{ transform: isExpanded ? 'rotate(180deg)' : 'none' }}>▼</span>
                                                                        </div>
                                                                        {isExpanded && (
                                                                            <div className="px-3 pb-3 pt-1 bg-[#0d0f16]">
                                                                                <div className="flex flex-col gap-1.5 mb-2">
                                                                                    {sig.tfResults.map((tf: TFResult) => {
                                                                                        const agreed = tf.fired && tf.direction === sig.direction;
                                                                                        const dotColor = !tf.fired ? '#3d4150' : agreed ? (sig.direction === 'BUY' ? '#089981' : '#F23645') : '#4a4a4a';
                                                                                        const d: TFIndicatorDetail = tf.detail;
                                                                                        const adxArrow = d.adxTrend === 'rising' ? '↑' : d.adxTrend === 'falling' ? '↓' : '→';
                                                                                        return (
                                                                                            <div key={tf.tf} className="rounded px-2 py-1.5 border" style={{ borderColor: `${dotColor}33`, backgroundColor: `${dotColor}08` }}>
                                                                                                <div className="flex items-center gap-1.5 mb-1">
                                                                                                    <span className="text-[8px] font-black" style={{ color: dotColor }}>{tf.tf}</span>
                                                                                                    <span className="text-[7px] px-1 rounded font-bold" style={{ color: dotColor, backgroundColor: `${dotColor}20` }}>
                                                                                                        {tf.kick ? '⚡ KICK' : tf.regime === 'TREND' ? 'TENDÊNCIA' : 'LATERAL'}
                                                                                                    </span>
                                                                                                    {!tf.fired && <span className="text-[7px] text-[#3d4150] ml-auto">não disparou</span>}
                                                                                                    {tf.fired && !agreed && <span className="text-[7px] text-[#666] ml-auto">direção oposta</span>}
                                                                                                </div>
                                                                                                {(tf.fired || d.adxNow > 0) && (
                                                                                                    <div className="flex flex-wrap gap-1">
                                                                                                        <span className="text-[7px] px-1 py-0.5 rounded bg-[#1e222d] border border-[#2a2e39]"><span className="text-tvTextMuted">ADX </span><span className={d.adxTrend === 'rising' ? 'text-[#C6FF00]' : 'text-[#F23645]'}>{d.adxNow.toFixed(0)}{adxArrow}</span></span>
                                                                                                        <span className="text-[7px] px-1 py-0.5 rounded bg-[#1e222d] border border-[#2a2e39]"><span className="text-[#089981]">+{d.pdiNow.toFixed(0)}</span><span className="text-tvTextMuted"> / </span><span className="text-[#F23645]">-{d.ndiNow.toFixed(0)}</span></span>
                                                                                                        {tf.regime === 'TREND' && (
                                                                                                            <span className="text-[7px] px-1 py-0.5 rounded bg-[#1e222d] border border-[#2a2e39]"><span className="text-tvTextMuted">Didi </span>{d.didiCrossedBarsAgo > 0 ? <span className="text-[#FF9800]">cruzou {d.didiCrossedBarsAgo}c · {d.didiAligned ? 'alinhado' : 'fraco'}</span> : <span className="text-[#3d4150]">sem cruz</span>}</span>
                                                                                                        )}
                                                                                                        {tf.regime === 'TREND' && (
                                                                                                            <span className="text-[7px] px-1 py-0.5 rounded bg-[#1e222d] border border-[#2a2e39]"><span className="text-tvTextMuted">BB </span><span className={d.bbIsOpening ? 'text-[#C6FF00]' : 'text-[#3d4150]'}>{d.bbIsOpening ? `abrindo ${d.bbWidthPct.toFixed(1)}%` : `fechando ${d.bbWidthPct.toFixed(1)}%`}</span></span>
                                                                                                        )}
                                                                                                        <span className="text-[7px] px-1 py-0.5 rounded bg-[#1e222d] border border-[#2a2e39]"><span className="text-tvTextMuted">TRIX </span><span className={d.trixAboveSignal ? 'text-[#089981]' : 'text-[#F23645]'}>{d.trixAboveSignal ? '↑ acima sig' : '↓ abaixo sig'}</span></span>
                                                                                                        <span className="text-[7px] px-1 py-0.5 rounded bg-[#1e222d] border border-[#2a2e39]"><span className="text-tvTextMuted">Stoch </span><span className={d.stochK <= 20 ? 'text-[#089981]' : d.stochK >= 80 ? 'text-[#F23645]' : 'text-tvText'}>{d.stochK.toFixed(0)}</span><span className="text-tvTextMuted"> / {d.stochD.toFixed(0)}</span></span>
                                                                                                        <span className="text-[7px] px-1 py-0.5 rounded bg-[#1e222d] border border-[#2a2e39]"><span className="text-tvTextMuted">RSI </span><span className={d.rsiNow < 30 ? 'text-[#089981]' : d.rsiNow > 70 ? 'text-[#F23645]' : 'text-tvText'}>{d.rsiNow.toFixed(0)}</span></span>
                                                                                                        <span className="text-[7px] px-1.5 py-0.5 rounded bg-[#1e222d] border border-[#2a2e39] flex items-center gap-1">
                                                                                                            <span className={getVolumeRvolDot(d.rvolNow ?? 1)} />
                                                                                                            <span className="text-tvTextMuted">Vol </span>
                                                                                                            <span className="text-white font-bold">{formatLargeNumber(d.volCurrentUSDT ?? 0)}</span>
                                                                                                            <span className="text-tvTextMuted opacity-50 mx-0.5">|</span>
                                                                                                            <span className="text-tvTextMuted">RVOL </span>
                                                                                                            <span style={{ color: (d.rvolNow ?? 1) > 2.5 ? '#C6FF00' : (d.rvolNow ?? 1) > 1.5 ? '#00E5FF' : '#787b86' }}>{(d.rvolNow ?? 1).toFixed(1)}x</span>
                                                                                                            {(d.volSMA20USDT ?? 0) > 0 && <span className="text-tvTextMuted opacity-50 text-[6px]"> avg {formatLargeNumber(d.volSMA20USDT)}</span>}
                                                                                                        </span>
                                                                                                    </div>
                                                                                                )}
                                                                                            </div>
                                                                                        );
                                                                                    })}
                                                                                </div>
                                                                                <div className="flex items-center gap-2 text-[8px] font-mono">
                                                                                    <span className="text-[#F23645] bg-[#F23645]/10 px-1.5 py-0.5 rounded border border-[#F23645]/30">SL -{sig.slPct.toFixed(1)}%</span>
                                                                                    <span className="text-[#089981] bg-[#089981]/10 px-1.5 py-0.5 rounded border border-[#089981]/30">TP +{sig.tpPct.toFixed(1)}%</span>
                                                                                    {sig.kellySuggestion != null && sig.kellySuggestion > 0 && <span className="text-[#FFD700] bg-[#FFD700]/10 px-1.5 py-0.5 rounded border border-[#FFD700]/30">~${sig.kellySuggestion}</span>}
                                                                                    <button onClick={(e) => { e.stopPropagation(); handleOpenExplanation({ symbol: sig.symbol, type: sig.direction, strength: sig.badge === 'GRAND_MASTER' ? 'STRONG' : sig.badge === 'MASTER' ? 'MEDIUM' : 'WEAK', indicator: 'SINAL MESTRE', price: sig.price, time: sig.foundAt, interval: 'MULTI-TF', confluence: sig.tfResults.filter(tf => tf.fired).map(tf => `${tf.tf}: ${tf.kick ? 'KICK' : 'ALINHADO'}`), score: sig.badge === 'GRAND_MASTER' ? 95 : sig.badge === 'MASTER' ? 85 : 70, slPct: sig.slPct, tpPct: sig.tpPct, atrPct: sig.atrPct, kellySuggestionUSDT: sig.kellySuggestion }); }} className="text-[7px] font-bold uppercase px-2 py-0.5 rounded bg-blue-500/10 text-blue-400 border border-blue-500/40 hover:bg-blue-500/20 transition-colors whitespace-nowrap">Explicação</button>
                                                                                    <button onClick={() => handleOpenSymbol(sig.symbol, '1h')} className="text-[7px] font-bold uppercase px-2 py-0.5 rounded bg-[#2a2e39] text-tvTextMuted border border-[#3a3e49] hover:text-white transition-colors whitespace-nowrap">Ver Gráfico</button>
                                                                                    <button onClick={() => { const score = sig.badge === 'GRAND_MASTER' ? 95 : sig.badge === 'MASTER' ? 85 : 70; addTrade(sig.symbol, sig.direction, sig.price, '1h', score, sig.price * 0.01, defaultLeverage, defaultCapital, sig.tfResults); }} className="ml-auto text-[7px] font-bold uppercase px-2 py-0.5 rounded bg-[#E040FB]/15 text-[#E040FB] border border-[#E040FB]/40 hover:bg-[#E040FB]/30 transition-colors whitespace-nowrap">+ Acompanhar</button>
                                                                                </div>
                                                                            </div>
                                                                        )}
                                                                    </div>
                                                                );
                                                            })}
                                                        </div>
                                                    )}
                                                </>
                                            )}
                                        </div>
                                    </div>
                                )}

                                {/* VOLUME FLOW SCANNER TAB */}
                                {sidebarTab === 'VOLUME' && (
                                    <div className="flex flex-col h-full animate-fade-in bg-[#131722]">
                                        {/* Header */}
                                        <div className="px-3 py-2 border-b border-tvBorder bg-[#1e222d] flex flex-col gap-2">
                                            <div className="flex justify-between items-center">
                                                <span className="text-[9px] font-black uppercase tracking-widest text-[#00E5FF]">Fluxo de Volume (RVOL)</span>
                                                <div className="flex items-center gap-2">
                                                    {volumeViewMode === 'SIMPLE' && (
                                                        <select
                                                            value={volumeScanInterval}
                                                            onChange={(e) => setVolumeScanInterval(e.target.value)}
                                                            disabled={isVolumeScanning}
                                                            className="bg-[#131722] border border-tvBorder text-[8px] rounded px-1 py-0.5 text-white focus:border-[#C6FF00] outline-none disabled:opacity-50"
                                                        >
                                                            {intervals.map(i => <option key={i} value={i}>{i}</option>)}
                                                        </select>
                                                    )}
                                                    <button
                                                        onClick={volumeViewMode === 'SIMPLE' ? runVolumeScanner : runVolumeMultiScanner}
                                                        className={`text-[8px] font-bold uppercase px-2 py-1 rounded transition-colors ${isVolumeScanning ? 'bg-tvRed text-white animate-pulse' : 'bg-[#2a2e39] text-[#C6FF00] hover:bg-[#363a45]'}`}
                                                    >
                                                        {isVolumeScanning ? 'Parar' : 'Rastrear'}
                                                    </button>
                                                </div>
                                            </div>
                                            {/* SIMPLE / MATRIX toggle */}
                                            <div className="flex rounded overflow-hidden border border-[#2a2e39]">
                                                <button onClick={() => setVolumeViewMode('SIMPLE')} className={`flex-1 py-1 text-[8px] font-bold uppercase transition-colors ${volumeViewMode === 'SIMPLE' ? 'bg-[#00E5FF] text-black' : 'bg-[#131722] text-tvTextMuted hover:text-white'}`}>
                                                    SIMPLES
                                                </button>
                                                <button onClick={() => setVolumeViewMode('MATRIX')} className={`flex-1 py-1 text-[8px] font-bold uppercase transition-colors flex items-center justify-center gap-1 ${volumeViewMode === 'MATRIX' ? 'bg-[#C6FF00] text-black' : 'bg-[#131722] text-tvTextMuted hover:text-white'}`}>
                                                    ●●●● MATRIX
                                                </button>
                                            </div>
                                        </div>

                                        {/* Progress Bar */}
                                        {isVolumeScanning && (
                                            <div className="h-0.5 w-full bg-tvPanel shrink-0">
                                                <div className="h-full bg-[#00E5FF] transition-all duration-300 shadow-[0_0_10px_#00E5FF]" style={{ width: `${volScanProgress}%` }}></div>
                                            </div>
                                        )}

                                        {/* SIMPLE MODE */}
                                        {volumeViewMode === 'SIMPLE' && (
                                            <div className="flex-1 overflow-y-auto custom-scrollbar">
                                                {volumeResults.length === 0 ? (
                                                    <div className="flex flex-col items-center justify-center h-full opacity-30 text-center p-4 gap-2">
                                                        {isVolumeScanning ? (
                                                            <><span className="w-6 h-6 border-2 border-tvTextMuted border-t-transparent rounded-full animate-spin"></span><p className="text-[9px] uppercase">Buscando anomalias...</p></>
                                                        ) : (
                                                            <><p className="text-[10px] uppercase tracking-wide">Sem dados de fluxo</p><p className="text-[8px]">Clique em Rastrear para buscar moedas com entrada de volume.</p></>
                                                        )}
                                                    </div>
                                                ) : (
                                                    volumeResults.map((item) => {
                                                        const percentage = Math.min((item.rvol / 5) * 100, 100);
                                                        return (
                                                            <div key={item.symbol} onClick={() => handleOpenSymbol(item.symbol, volumeScanInterval)} className="relative flex flex-col px-3 py-2.5 cursor-pointer hover:bg-[#2a2e39] border-b border-[#1e222d] group overflow-hidden gap-1">
                                                                <div className="flex justify-between items-center z-10">
                                                                    <div className="flex items-center gap-2">
                                                                        <span className={`w-1.5 h-1.5 rounded-full ${item.status === 'EXPLOSION' ? 'bg-[#C6FF00] animate-pulse' : 'bg-[#00E5FF]'}`}></span>
                                                                        <span className="text-xs font-bold text-white group-hover:text-[#00E5FF] transition-colors">{item.symbol.replace('USDT', '')}</span>
                                                                    </div>
                                                                    <div className="flex items-center gap-2">
                                                                        <span className={`text-[9px] font-black uppercase ${item.status === 'EXPLOSION' ? 'text-[#C6FF00]' : 'text-white'}`}>{item.status}</span>
                                                                        <span className="text-[10px] bg-[#1e222d] px-1.5 rounded text-[#00E5FF] border border-[#2a2e39] font-mono font-bold">{item.rvol.toFixed(2)}x</span>
                                                                    </div>
                                                                </div>
                                                                <div className="w-full h-1 bg-[#1e222d] rounded-full overflow-hidden flex relative z-10 mt-1">
                                                                    <div className="h-full bg-white opacity-20" style={{ width: '20%' }}></div>
                                                                    <div className={`h-full ${item.rvol > 2 ? 'bg-[#C6FF00] shadow-[0_0_10px_#C6FF00]' : 'bg-[#00E5FF]'}`} style={{ width: `${percentage}%` }}></div>
                                                                </div>
                                                                <div className="flex justify-between items-center z-10 mt-0.5">
                                                                    <span className="text-[9px] text-tvTextMuted">Vol {volumeScanInterval}: {formatLargeNumber(item.currentVol)}</span>
                                                                    <span className={`text-[9px] ${item.change >= 0 ? 'text-[#C6FF00]' : 'text-[#9C27B0]'}`}>{item.change > 0 ? '+' : ''}{item.change.toFixed(2)}%</span>
                                                                </div>
                                                            </div>
                                                        );
                                                    })
                                                )}
                                            </div>
                                        )}

                                        {/* MATRIX MODE */}
                                        {volumeViewMode === 'MATRIX' && (
                                            <div className="flex-1 overflow-y-auto custom-scrollbar">
                                                {/* Column headers */}
                                                {volumeMultiResults.length > 0 && (
                                                    <div className="grid grid-cols-[1fr_auto_auto_auto_auto_auto] gap-x-3 px-3 py-1.5 bg-[#0d1117] border-b border-[#2a2e39] sticky top-0">
                                                        <span className="text-[8px] text-tvTextMuted font-bold uppercase">Moeda</span>
                                                        {['15m','1h','4h','1d'].map(tf => (
                                                            <span key={tf} className="text-[8px] text-tvTextMuted font-bold uppercase text-center w-8">{tf}</span>
                                                        ))}
                                                        <span className="text-[8px] text-tvTextMuted font-bold uppercase text-right">Max</span>
                                                    </div>
                                                )}
                                                {volumeMultiResults.length === 0 ? (
                                                    <div className="flex flex-col items-center justify-center h-full opacity-30 text-center p-4 gap-2">
                                                        {isVolumeScanning ? (
                                                            <><span className="w-6 h-6 border-2 border-tvTextMuted border-t-transparent rounded-full animate-spin"></span><p className="text-[9px] uppercase">Analisando {volScanProgress}% dos timeframes...</p></>
                                                        ) : (
                                                            <><p className="text-[10px] uppercase tracking-wide">Modo Matrix</p><p className="text-[8px]">Clique em Rastrear para ver RVOL em 15m/1h/4h/1d simultaneamente.</p></>
                                                        )}
                                                    </div>
                                                ) : (
                                                    volumeMultiResults.map((item) => (
                                                        <div key={item.symbol} onClick={() => handleOpenSymbol(item.symbol, '1h')} className="grid grid-cols-[1fr_auto_auto_auto_auto_auto] gap-x-3 px-3 py-2 cursor-pointer hover:bg-[#2a2e39] border-b border-[#1e222d] items-center">
                                                            <div className="flex flex-col min-w-0">
                                                                <span className="text-[10px] font-bold text-white truncate">{item.symbol.replace('USDT','')}</span>
                                                                <span className={`text-[8px] ${item.change >= 0 ? 'text-[#089981]' : 'text-[#F23645]'}`}>{item.change > 0 ? '+' : ''}{item.change.toFixed(1)}%</span>
                                                            </div>
                                                            {['15m','1h','4h','1d'].map(tf => {
                                                                const rv = item.tfs[tf] ?? 0;
                                                                return (
                                                                    <div key={tf} className="flex items-center justify-center w-8" title={`RVOL ${tf}: ${rv.toFixed(2)}x`}>
                                                                        <span className={getVolumeRvolDot(rv)}></span>
                                                                    </div>
                                                                );
                                                            })}
                                                            <span className="text-[9px] font-black text-right font-mono" style={{ color: item.maxRvol > 2.5 ? '#C6FF00' : item.maxRvol > 1.5 ? '#00E5FF' : '#787b86' }}>{item.maxRvol.toFixed(1)}x</span>
                                                        </div>
                                                    ))
                                                )}
                                            </div>
                                        )}
                                    </div>
                                )}

                                {/* TRADE MONITOR TAB */}
                                {sidebarTab === 'TRADES' && (
                                    <div className="flex flex-col h-full min-h-0 animate-fade-in overflow-hidden">
                                        <TradeMonitor
                                            openTrades={openTrades}
                                            closedTrades={closedTrades}
                                            tfStats={tfStats}
                                            onClose={closeTrade}
                                            onClearHistory={clearHistory}
                                            defaultLeverage={defaultLeverage}
                                            defaultCapital={defaultCapital}
                                            onLeverageChange={setDefaultLeverage}
                                            onCapitalChange={setDefaultCapital}
                                            portfolioHeat={portfolioHeat}
                                            onViewChart={(trade) => {
                                                handleOpenSymbol(trade.symbol, trade.timeframe);
                                            }}
                                        />
                                    </div>
                                )}

                                {/* BACKTEST / STRATEGY LAB TAB */}
                                {sidebarTab === 'BACKTEST' && (
                                    <div className="flex flex-col h-full animate-fade-in">
                                        <BacktestPanel symbol={activeTab.symbol} watchlist={watchlist} />
                                    </div>
                                )}

                                {/* INTEL TAB — DNA + Futures + Signals */}
                                {sidebarTab === 'INTEL' && (
                                    <div className="flex flex-col h-full animate-fade-in">
                                        <CoinIntelPanel
                                            symbol={activeTab.symbol}
                                            dna={dnaProfiles[activeTab.symbol] ?? null}
                                            isDnaLoading={!!dnaLoading[activeTab.symbol]}
                                            dnaProgress={dnaProgress[activeTab.symbol]}
                                            onBuildDNA={buildDNA}
                                        />
                                    </div>
                                )}
                            </div>
                        </aside>
                    </>
                )}
            </div>

            {/* --- QUICK SEARCH MODAL (TRADINGVIEW SPOTLIGHT STYLE) --- */}
            {
                quickSearchVisible && (
                    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 backdrop-blur-sm animate-fade-in" onClick={() => setQuickSearchVisible(false)}>
                        <div className="w-[500px] max-w-[90%] bg-[#1e222d] border border-tvBorder rounded-lg shadow-2xl flex flex-col overflow-hidden" onClick={e => e.stopPropagation()}>
                            <div className="flex items-center px-4 py-3 border-b border-tvBorder">
                                <svg className="w-5 h-5 text-tvTextMuted mr-3" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" /></svg>
                                <input
                                    ref={quickSearchInputRef}
                                    type="text"
                                    value={quickSearchTerm}
                                    onChange={e => setQuickSearchTerm(e.target.value)}
                                    placeholder="Buscar ativo (ex: BTC, ETH...)"
                                    className="flex-1 bg-transparent border-none outline-none text-lg text-white font-mono uppercase"
                                />
                                <button onClick={() => setQuickSearchVisible(false)} className="text-tvTextMuted hover:text-white px-2 text-xs bg-[#2a2e39] rounded py-1">ESC</button>
                            </div>
                            <div className="max-h-[400px] overflow-y-auto custom-scrollbar">
                                {getQuickSearchResults().length === 0 ? (
                                    <div className="p-8 text-center text-tvTextMuted text-xs">Nenhum ativo encontrado</div>
                                ) : (
                                    getQuickSearchResults().map(item => (
                                        <div
                                            key={item.symbol}
                                            onClick={() => handleOpenSymbol(item.symbol)}
                                            className="flex items-center justify-between px-4 py-3 hover:bg-[#2a2e39] cursor-pointer border-b border-[#2a2e39] last:border-0 group"
                                        >
                                            <div className="flex items-center gap-3">
                                                <div className="w-8 h-8 rounded-full bg-[#131722] flex items-center justify-center border border-tvBorder text-[10px] font-bold text-tvTextMuted group-hover:border-[#C6FF00] group-hover:text-[#C6FF00] transition-colors">
                                                    {item.symbol.substring(0, 1)}
                                                </div>
                                                <div className="flex flex-col">
                                                    <span className="text-sm font-bold text-white group-hover:text-[#C6FF00] transition-colors">{item.symbol}</span>
                                                    <span className="text-[10px] text-tvTextMuted">CRYPTO • BINANCE</span>
                                                </div>
                                            </div>
                                            <div className="text-right">
                                                <div className="text-xs font-mono text-tvText">{item.lastPrice}</div>
                                                <div className={`text-[10px] ${parseFloat(item.priceChangePercent) >= 0 ? 'text-[#C6FF00]' : 'text-tvRed'}`}>
                                                    {parseFloat(item.priceChangePercent) > 0 ? '+' : ''}{item.priceChangePercent}%
                                                </div>
                                            </div>
                                        </div>
                                    ))
                                )}
                            </div>
                        </div>
                    </div>
                )
            }

            {/* --- CONTEXT MENU --- */}
            {
                contextMenu.visible && (
                    <div
                        className="fixed z-50 bg-[#1e222d] border border-tvBorder rounded shadow-2xl py-1 w-40 animate-fade-in backdrop-blur-sm"
                        style={{ top: contextMenu.y, left: contextMenu.x }}
                    >
                        <div className="px-3 py-2 text-[10px] text-tvTextMuted border-b border-tvBorder mb-1 font-bold">
                            {contextMenu.symbol}
                        </div>
                        <button
                            onClick={() => {
                                setContextMenu({ ...contextMenu, visible: false });
                                toggleMatrixAnalysis(contextMenu.symbol);
                            }}
                            className="w-full text-left px-3 py-2 text-xs text-tvText hover:bg-[#C6FF00] hover:text-black transition-colors flex items-center gap-2"
                        >
                            <span className={`w-2 h-2 rounded-full ${activeMatrixCards[contextMenu.symbol] ? 'bg-red-500' : 'bg-[#00E5FF]'}`}></span>
                            {activeMatrixCards[contextMenu.symbol] ? 'Ocultar Matrix' : 'Exibir Matrix'}
                        </button>
                        <button
                            onClick={() => {
                                setContextMenu({ ...contextMenu, visible: false });
                                toggleVolumeAnalysis(contextMenu.symbol);
                            }}
                            className="w-full text-left px-3 py-2 text-xs text-tvText hover:bg-[#ffffff] hover:text-black transition-colors flex items-center gap-2"
                        >
                            <span className={`w-2 h-2 rounded-full ${activeVolumeCards[contextMenu.symbol] ? 'bg-red-500' : 'bg-white'}`}></span>
                            {activeVolumeCards[contextMenu.symbol] ? 'Ocultar Volume' : 'Exibir Volume'}
                        </button>
                        <button
                            onClick={() => {
                                setContextMenu({ ...contextMenu, visible: false });
                                handleOpenSymbol(contextMenu.symbol, '15m');
                            }}
                            className="w-full text-left px-3 py-2 text-xs text-tvText hover:bg-[#2a2e39] transition-colors"
                        >
                            Abrir Gráfico
                        </button>
                    </div>
                )
            }

            {/* MOBILE BOTTOM NAVIGATION */}
            <MobileNav
                activeTab={mobileTab}
                onTabChange={(tab) => {
                    setMobileTab(tab);
                    if (tab === 'LIST') {
                        setSidebarTab('MARKET');
                        setShowRightPanel(false); // Mobile List is now full screen
                    } else if (tab === 'SCANNER') {
                        setSidebarTab('SCANNER');
                        setShowRightPanel(false); // Mobile Scanner is now full screen
                    } else if (tab === 'CHART') {
                        setShowRightPanel(false);
                    }
                }}
                onMenuToggle={() => setMobileMenuOpen(true)}
                hasAlerts={alerts.length > 0}
            />

            {/* MOBILE SIDEBAR OVERLAY */}
            <MobileSidebar isOpen={mobileMenuOpen} onClose={() => setMobileMenuOpen(false)}>
                <div className="p-4 flex flex-col gap-4">
                    {/* Exchange Selector */}
                    <div className="flex flex-col gap-2">
                        <label className="text-[10px] text-tvTextMuted font-bold uppercase tracking-widest">Corretora</label>
                        <ExchangeSelector
                            selectedExchange={selectedExchange}
                            onExchangeChange={(e) => { setSelectedExchange(e); setMobileMenuOpen(false); }}
                            isLoading={isLoadingExchange}
                        />
                    </div>

                    {/* Quick Actions */}
                    <div className="flex flex-col gap-2">
                        <label className="text-[10px] text-tvTextMuted font-bold uppercase tracking-widest">Ações Rápidas</label>
                        <button
                            onClick={() => { setQuickSearchVisible(true); setMobileMenuOpen(false); }}
                            className="flex items-center gap-3 px-4 py-3 bg-[#1e222d] rounded-lg border border-tvBorder hover:border-[#C6FF00] transition-colors"
                        >
                            <svg className="w-5 h-5 text-[#C6FF00]" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
                            </svg>
                            <span className="text-sm text-white">Buscar Ativo</span>
                        </button>
                        <button
                            onClick={() => { setScannerView('CONFIG'); setSidebarTab('SCANNER'); setShowRightPanel(true); setMobileMenuOpen(false); }}
                            className="flex items-center gap-3 px-4 py-3 bg-[#1e222d] rounded-lg border border-tvBorder hover:border-[#D500F9] transition-colors"
                        >
                            <svg className="w-5 h-5 text-[#D500F9]" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9.663 17h4.673M12 3v1m6.364 1.636l-.707.707M21 12h-1M4 12H3m3.343-5.657l-.707-.707m2.828 9.9a5 5 0 117.072 0l-.548.547A3.374 3.374 0 0014 18.469V19a2 2 0 11-4 0v-.531c0-.895-.356-1.754-.988-2.386l-.548-.547z" />
                            </svg>
                            <span className="text-sm text-white">Scanner</span>
                        </button>
                    </div>

                    {/* Alerts */}
                    {alerts.length > 0 && (
                        <div className="flex flex-col gap-2">
                            <label className="text-[10px] text-tvTextMuted font-bold uppercase tracking-widest">Alertas Recentes ({alerts.length})</label>
                            <div className="flex flex-col gap-2 max-h-40 overflow-y-auto">
                                {alerts.slice(0, 5).map((alert, i) => (
                                    <button
                                        key={i}
                                        onClick={() => { handleOpenSymbol(alert.symbol); setMobileMenuOpen(false); }}
                                        className={`flex items-center justify-between px-3 py-2 rounded-lg border ${alert.type === 'BUY' ? 'border-[#C6FF00] bg-[#C6FF0010]' : 'border-[#9C27B0] bg-[#9C27B010]'}`}
                                    >
                                        <span className="font-bold text-white text-sm">{alert.symbol}</span>
                                        <span className={`text-xs ${alert.type === 'BUY' ? 'text-[#C6FF00]' : 'text-[#9C27B0]'}`}>{alert.type} • {alert.timeframe}</span>
                                    </button>
                                ))}
                            </div>
                        </div>
                    )}

                    {/* Settings */}
                    <div className="flex flex-col gap-2 pt-4 border-t border-tvBorder">
                        <label className="text-[10px] text-tvTextMuted font-bold uppercase tracking-widest">Configurações</label>
                        <div className="flex items-center justify-between px-4 py-3 bg-[#1e222d] rounded-lg border border-tvBorder">
                            <span className="text-sm text-white">Alertas Sonoros</span>
                            <button
                                onClick={() => toggleSound()}
                                className={`w-10 h-6 rounded-full transition-colors ${soundEnabled ? 'bg-[#C6FF00]' : 'bg-[#2a2e39]'}`}
                            >
                                <div className={`w-5 h-5 bg-white rounded-full shadow transition-transform ${soundEnabled ? 'translate-x-4' : 'translate-x-0.5'}`} />
                            </button>
                        </div>
                    </div>
                </div>
            </MobileSidebar>

            {/* QUICK ACTION BUTTON (FAB) */}
            <QuickActionButton
                icon="search"
                onClick={() => setQuickSearchVisible(true)}
            />

            {/* PROFESSIONAL FOOTER (hidden on mobile) */}
            <footer className="hidden md:flex h-6 bg-[#1e222d] border-t border-tvBorder items-center justify-between px-3 shrink-0 text-[9px] text-tvTextMuted select-none z-30">
                <div className="flex items-center gap-4">
                    <div className="flex items-center gap-1.5">
                        <span className="w-1.5 h-1.5 rounded-full bg-[#00E5FF] animate-pulse"></span>
                        <span className="font-mono tracking-wide">SYSTEM: ONLINE</span>
                    </div>
                    <div className="hidden md:flex items-center gap-1.5">
                        <span>DATA:</span>
                        <span className="text-white">{marketType === 'B3' ? 'BINANCE REALTIME' : 'BINANCE REALTIME'}</span>
                    </div>
                    {marketType === 'B3' && (
                        <div className="flex items-center gap-1 px-2 py-0.5 rounded bg-yellow-500/20 border border-yellow-500/50 text-yellow-400 font-bold animate-pulse">
                            ⚠ DADOS B3 SIMULADOS — não use para decisões reais
                        </div>
                    )}
                </div>
                <div className="flex items-center gap-4">
                    <span className="hidden md:inline">LATENCY: 42ms</span>
                    <span className="font-black text-white tracking-widest opacity-50">888+ v2.0 ENTERPRISE</span>
                </div>
            </footer>

            {/* MODALS */}
            <SignalExplanationModal 
                visible={explanationModalVisible}
                result={selectedSignalResult}
                onClose={() => setExplanationModalVisible(false)}
            />

        </div >
    );
};

export default App;