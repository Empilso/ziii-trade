import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import Chart from './components/Chart';
import ProChart from './components/ProChart';
import ExchangeSelector, { ExchangeBadge } from './components/ExchangeSelector';
import CandleTimer from './components/CandleTimer';
import { InfoIcon } from './components/Tooltip';
import MobileNav, { MobileHeader, MobileSidebar, QuickActionButton } from './components/MobileNav';
import MobileMarketList from './components/MobileMarketList';
import SignalExplanationModal, { ScanResult } from './components/SignalExplanationModal';
import { Ticker24h, fetchHistoricalData, fetchMultiFrameData, FearGreedData, OrderBookPressure, fetchBinanceMarketData } from './services/binanceService';
import { ExchangeType, fetchPairsFromExchange, AVAILABLE_EXCHANGES } from './services/exchangeManager';
import { calculateDidiIndex, calculateBollingerBands, calculateTRIX, calculateVolumeSMA, calculateEMA, calculateRVOL } from './utils/indicators';
import { STRATEGY_LIST } from './utils/strategies';
import { Signal, checkAgulhadaSignal, IndicatorStatus } from './utils/signals';
import { useWatchlist } from './hooks/useWatchlist';
import { useAlerts } from './hooks/useAlerts';
import { useMarketData } from './hooks/useMarketData';
import type { VolumeAnalysisResult } from './hooks/useMarketData';
import { useLocalStorage } from './hooks/useLocalStorage';
import { useTrackedTrades } from './hooks/useTrackedTrades';
import { useCoinDNA } from './hooks/useCoinDNA';
import { useSignalDatabase } from './hooks/useSignalDatabase';
import { usePullbackScanner } from './hooks/usePullbackScanner';
import type { PullbackSignal } from './hooks/usePullbackScanner';
import { useMasterScanner } from './hooks/useMasterScanner';
import type { MasterSignal, MasterBadge, TFResult, TFIndicatorDetail, MasterIndicatorFilter } from './hooks/useMasterScanner';
import { useLiquidations } from './hooks/useLiquidations';
import { useChampionTrades } from './hooks/useChampionTrades';
import type { ChampionChartMarker } from './components/Chart';
import TradeMonitor from './components/TradeMonitor';
import BacktestPanel from './components/BacktestPanel';
import CoinIntelPanel from './components/CoinIntelPanel';
import ChampionPanel from './components/ChampionPanel';
import ScannerHubPanel from './components/ScannerHubPanel';

type MarketType = 'CRYPTO' | 'B3';
type WatchlistFilter = 'ALL' | 'GAINERS' | 'LOSERS' | 'VOL' | 'AI' | 'DEFI' | 'L1' | 'GAMING' | 'MEME';
type ChartType = 'TV' | 'QUANT';
type SidebarTab = 'MARKET' | 'VOLUME' | 'TRADES' | 'BACKTEST' | 'INTEL' | 'PULLBACK' | 'MASTER' | 'CHAMPION' | 'CORR';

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
    const [mobileTab, setMobileTab] = useState<'CHART' | 'LIST' | 'SETTINGS'>('CHART');
    const [chartType, setChartType] = useLocalStorage<ChartType>('ziii_chartType', 'TV');
    const [chartSplitView, setChartSplitView] = useState(false);
    const [visibleIndicatorsArr, setVisibleIndicatorsArr] = useLocalStorage<string[]>('ziii_indicators', ['Didi', 'ADX', 'BB', 'EMA20']);
    const visibleIndicators = useMemo(() => new Set(visibleIndicatorsArr), [visibleIndicatorsArr]);
    const setVisibleIndicators = useCallback((s: Set<string>) => setVisibleIndicatorsArr(Array.from(s)), [setVisibleIndicatorsArr]);
    const [sidebarTab, setSidebarTab] = useLocalStorage<SidebarTab>('ziii_sidebarTab', 'MARKET');
    const [showRightPanel, setShowRightPanel] = useState(!window.matchMedia('(max-width: 768px)').matches);

    const [liveSignals, setLiveSignals] = useState<Signal[]>([]);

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
    const [activeVolumeCards, setActiveVolumeCards] = useState<Record<string, VolumeAnalysisResult>>({});

    const [activeTool, setActiveTool] = useState<string>('Cursor');
    const [showIndicatorDropdown, setShowIndicatorDropdown] = useState(false);
    const [indBtnPos, setIndBtnPos] = useState<{ left: number; bottom: number } | null>(null);
    const prevSidebarTabRef = useRef<SidebarTab>('MARKET');
    const [showTradeLines, setShowTradeLines] = useState(true);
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
    const [masterPullbackBand, setMasterPullbackBand] = useLocalStorage<boolean>('ziii_masterPB', false);

    interface MasterPresetConfig {
        conv: 2 | 3 | 4; vol: boolean; bb: boolean; minRvol: number;
        // Indicator filters
        minAdx: number; requireDidi: boolean; maxDidiAgo: number;
        requireBBOpen: boolean;
        stochBuyMax: number; stochSellMin: number;
        rsiBuyMax: number; rsiSellMin: number;
        minRvolConv: number;
    }
    const PRESET_DEFAULT_IND: Omit<MasterPresetConfig, 'conv' | 'vol' | 'bb' | 'minRvol'> = {
        minAdx: 0, requireDidi: false, maxDidiAgo: 8, requireBBOpen: false,
        stochBuyMax: 100, stochSellMin: 0, rsiBuyMax: 100, rsiSellMin: 0, minRvolConv: 1,
    };
    const DEFAULT_MASTER_PRESETS: Record<string, MasterPresetConfig> = {
        grand:    { conv: 4, vol: false, bb: false, minRvol: 2.5, ...PRESET_DEFAULT_IND },
        master:   { conv: 3, vol: false, bb: false, minRvol: 2.5, ...PRESET_DEFAULT_IND },
        setup:    { conv: 2, vol: false, bb: false, minRvol: 2.5, ...PRESET_DEFAULT_IND },
        volume:   { conv: 2, vol: true,  bb: false, minRvol: 2.5, ...PRESET_DEFAULT_IND },
        pullback: { conv: 2, vol: false, bb: true,  minRvol: 2.5, ...PRESET_DEFAULT_IND },
    };
    const [masterPresets, setMasterPresets] = useLocalStorage<Record<string, MasterPresetConfig>>('ziii_masterPresets', DEFAULT_MASTER_PRESETS);
    const [editingPresetId, setEditingPresetId] = useState<string | null>(null);
    const [presetEditDraft, setPresetEditDraft] = useState<MasterPresetConfig | null>(null);
    const openPresetEdit = (id: string) => {
        setPresetEditDraft({ ...(masterPresets[id] ?? DEFAULT_MASTER_PRESETS[id]) });
        setEditingPresetId(id);
    };
    const closePresetEdit = () => { setEditingPresetId(null); setPresetEditDraft(null); };
    const savePresetEdit = () => {
        if (!editingPresetId || !presetEditDraft) return;
        setMasterPresets({ ...masterPresets, [editingPresetId]: presetEditDraft });
        closePresetEdit();
    };
    const [masterViewMode, setMasterViewMode] = useLocalStorage<'LIST' | 'MATRIX'>('ziii_masterView', 'LIST');
    const [masterExpanded, setMasterExpanded] = useState<Set<string>>(new Set());
    const [masterMarketCaps, setMasterMarketCaps] = useState<Record<string, number>>({});
    const [showLiquidations, setShowLiquidations] = useLocalStorage<boolean>('ziii_showLiq', false);
    const { getEventsForSymbol } = useLiquidations(
        watchlist.slice(0, 20).map(t => t.symbol),
        showLiquidations
    );

    const {
        traders: championTraders, analyzing: championAnalyzing, analyzeProgress: championAnalyzeProgress,
        addTrader: addChampionTrader, removeTrader: removeChampionTrader,
        importTrades: importChampionTrades, analyzeAll: analyzeChampionAll,
        clearAll: clearChampionAll, clearTraderTrades: clearChampionTraderTrades,
    } = useChampionTrades();

    const [focusTimestamp, setFocusTimestamp] = useState<number | null>(null);

    // Build champion markers for currently active symbol
    const championMarkers = useMemo<ChampionChartMarker[]>(() => {
        const sym = activeTab?.symbol;
        if (!sym) return [];
        const out: ChampionChartMarker[] = [];
        championTraders.forEach(trader => {
            trader.trades.filter(t => t.symbol === sym).forEach(t => {
                const entryMs = new Date(t.entryTime).getTime();
                const exitMs = new Date(t.exitTime).getTime();
                if (!isNaN(entryMs)) {
                    out.push({ time: entryMs, type: t.type === 'LONG' ? 'ENTRY_LONG' : 'ENTRY_SHORT', price: t.entryPrice, traderColor: trader.color, label: `${trader.name} ${t.type}` });
                }
                if (!isNaN(exitMs) && t.exitPrice) {
                    out.push({ time: exitMs, type: t.pnlPercent >= 0 ? 'EXIT_WIN' : 'EXIT_LOSS', price: t.exitPrice, pnl: t.pnlPercent, traderColor: trader.color, label: `${trader.name} ${t.pnlPercent >= 0 ? '+' : ''}${t.pnlPercent.toFixed(1)}%` });
                }
            });
        });
        return out;
    }, [championTraders, activeTab?.symbol]);

    // Fetch market proxy data from Binance Futures (replaces CoinGecko)
    useEffect(() => {
        if (masterSignals.length === 0) return;
        const symbols = [...new Set(masterSignals.map(s => s.symbol))] as string[];
        const load = () => fetchBinanceMarketData(symbols).then(data => {
            if (Object.keys(data).length > 0) {
                const caps: Record<string, number> = {};
                for (const [sym, d] of Object.entries(data)) caps[sym] = d.marketCapProxy;
                setMasterMarketCaps(prev => ({ ...prev, ...caps }));
            }
        }).catch(() => {});
        load();
        const id = setInterval(load, 60_000);
        return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [masterSignals.map(s => s.symbol).sort().join(',')]);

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

    // Preset edit modal data
    const PRESET_LABELS: Record<string, { label: string; stars: string; color: string; desc: string }> = {
        grand:    { label: 'GRAND',  stars: '★★★★', color: '#FFD700', desc: 'Máxima confluência — 4 timeframes alinhados' },
        master:   { label: 'MESTRE', stars: '★★★',  color: '#E040FB', desc: 'Alta confluência — 3 de 4 timeframes' },
        setup:    { label: 'SETUP',  stars: '★★',   color: '#B39DDB', desc: 'Confluência básica — 2 de 4 timeframes' },
        volume:   { label: 'VOL+',   stars: '⚡',   color: '#00E5FF', desc: 'Volume explosivo com RVOL acima do limiar' },
        pullback: { label: 'BB PB',  stars: '↩',    color: '#FF9800', desc: 'Pullback na Bollinger Band' },
    };

    return (
        <div className="flex flex-col h-screen font-sans bg-tvBg text-tvText overflow-hidden">

            {/* ── PRESET EDIT MODAL ── */}
            {editingPresetId && presetEditDraft && (() => {
                const pid = editingPresetId;
                const meta = PRESET_LABELS[pid];
                const draft = presetEditDraft;
                const upd = (patch: Partial<typeof draft>) => setPresetEditDraft({ ...draft, ...patch });
                const Toggle = ({ on, onToggle, label, sub, col }: { on: boolean; onToggle: () => void; label: string; sub?: string; col?: string }) => (
                    <div className="flex items-center justify-between">
                        <div><div className="text-[9px] text-[#787b86] font-black uppercase">{label}</div>{sub && <div className="text-[7px] text-[#555e6e]">{sub}</div>}</div>
                        <button onClick={onToggle} className="text-[8px] font-black px-2 py-0.5 rounded border transition-all min-w-[36px]"
                            style={{ borderColor: on ? `${col ?? '#00E5FF'}60` : '#2a2e39', backgroundColor: on ? `${col ?? '#00E5FF'}20` : 'transparent', color: on ? (col ?? '#00E5FF') : '#555e6e' }}>
                            {on ? 'ON' : 'OFF'}
                        </button>
                    </div>
                );
                const Slider = ({ label, val, min, max, step, unit, color, onChange }: { label: string; val: number; min: number; max: number; step: number; unit?: string; color?: string; onChange: (v: number) => void }) => (
                    <div>
                        <div className="flex items-center justify-between mb-0.5">
                            <span className="text-[8px] text-[#787b86] font-black uppercase">{label}</span>
                            <span className="text-[8px] font-black" style={{ color: color ?? '#00E5FF' }}>{val}{unit ?? ''}</span>
                        </div>
                        <input type="range" min={min} max={max} step={step} value={val}
                            onChange={e => onChange(parseFloat(e.target.value))}
                            className="w-full h-1.5" style={{ accentColor: color ?? '#00E5FF' }} />
                    </div>
                );
                const saveAndRun = () => {
                    const saved = { ...draft };
                    setMasterPresets({ ...masterPresets, [pid]: saved });
                    setMasterMinConvergence(saved.conv);
                    setMasterCombineVolume(saved.vol);
                    setMasterPullbackBand(saved.bb);
                    const filters: MasterIndicatorFilter = {
                        minAdx: saved.minAdx, requireDidi: saved.requireDidi, maxDidiAgo: saved.maxDidiAgo,
                        requireBBOpen: saved.requireBBOpen,
                        stochBuyMax: saved.stochBuyMax, stochSellMin: saved.stochSellMin,
                        rsiBuyMax: saved.rsiBuyMax, rsiSellMin: saved.rsiSellMin,
                        minRvolConv: saved.minRvolConv,
                    };
                    runMaster(watchlist, defaultCapital, saved.conv, saved.vol, saved.bb, saved.minRvol, filters);
                    closePresetEdit();
                };
                return (
                    <div className="fixed inset-0 z-[999] flex items-center justify-center bg-black/70 backdrop-blur-sm" onClick={closePresetEdit}>
                        <div className="bg-[#13161f] border rounded-2xl shadow-2xl overflow-hidden"
                            style={{ borderColor: `${meta.color}40`, width: 340, maxHeight: '90vh' }}
                            onClick={e => e.stopPropagation()}>

                            {/* Header */}
                            <div className="px-5 pt-4 pb-3 border-b" style={{ borderColor: `${meta.color}25`, background: `linear-gradient(135deg, ${meta.color}10 0%, transparent 60%)` }}>
                                <div className="flex items-center gap-2.5">
                                    <span className="text-xl">{meta.stars}</span>
                                    <div>
                                        <div className="text-[12px] font-black uppercase tracking-wide" style={{ color: meta.color }}>{meta.label}</div>
                                        <div className="text-[8px] text-[#787b86] leading-snug max-w-[220px]">{meta.desc}</div>
                                    </div>
                                    <button onClick={closePresetEdit} className="ml-auto text-[#787b86] hover:text-white text-xl leading-none w-6 h-6 flex items-center justify-center">×</button>
                                </div>
                            </div>

                            {/* Scrollable content */}
                            <div className="overflow-y-auto px-5 py-4 flex flex-col gap-4" style={{ maxHeight: 'calc(90vh - 120px)', scrollbarWidth: 'thin', scrollbarColor: '#2a2e39 transparent' }}>

                                {/* CONFLUÊNCIA */}
                                <section>
                                    <div className="text-[8px] font-black uppercase tracking-widest text-[#787b86] mb-2 flex items-center gap-2">
                                        <span className="h-px flex-1 bg-[#2a2e39]"></span>
                                        Confluência de Timeframes
                                        <span className="h-px flex-1 bg-[#2a2e39]"></span>
                                    </div>
                                    <div className="flex gap-1.5">
                                        {([2, 3, 4] as const).map(v => (
                                            <button key={v} onClick={() => upd({ conv: v })}
                                                className="flex-1 py-2 rounded-lg border text-[9px] font-black transition-all"
                                                style={{ borderColor: draft.conv === v ? `${meta.color}60` : '#2a2e39', backgroundColor: draft.conv === v ? `${meta.color}20` : 'transparent', color: draft.conv === v ? meta.color : '#555e6e' }}>
                                                {v} TF
                                                <div className="text-[6px] font-normal opacity-70 mt-0.5">
                                                    {v === 2 ? 'Setup' : v === 3 ? 'Mestre' : 'Grand'}
                                                </div>
                                            </button>
                                        ))}
                                    </div>
                                </section>

                                {/* INDICADORES */}
                                <section>
                                    <div className="text-[8px] font-black uppercase tracking-widest text-[#787b86] mb-2 flex items-center gap-2">
                                        <span className="h-px flex-1 bg-[#2a2e39]"></span>
                                        Filtros de Indicadores
                                        <span className="h-px flex-1 bg-[#2a2e39]"></span>
                                    </div>
                                    <div className="flex flex-col gap-2.5 bg-[#0d0f16] rounded-xl p-3 border border-[#2a2e39]">

                                        {/* ADX */}
                                        <div className="flex flex-col gap-1.5">
                                            <div className="flex items-center justify-between">
                                                <div>
                                                    <span className="text-[9px] font-black text-white">ADX</span>
                                                    <span className="text-[7px] text-[#787b86] ml-1.5">Força da Tendência</span>
                                                </div>
                                                <button onClick={() => upd({ minAdx: draft.minAdx > 0 ? 0 : 20 })}
                                                    className="text-[7px] font-black px-2 py-0.5 rounded border transition-all"
                                                    style={{ borderColor: draft.minAdx > 0 ? '#C6FF0060' : '#2a2e39', backgroundColor: draft.minAdx > 0 ? '#C6FF0015' : 'transparent', color: draft.minAdx > 0 ? '#C6FF00' : '#555e6e' }}>
                                                    {draft.minAdx > 0 ? `≥ ${draft.minAdx}` : 'OFF'}
                                                </button>
                                            </div>
                                            {draft.minAdx > 0 && <Slider label="Mínimo ADX" val={draft.minAdx} min={10} max={50} step={1} color="#C6FF00" onChange={v => upd({ minAdx: v })} />}
                                        </div>

                                        <div className="h-px bg-[#2a2e39]" />

                                        {/* Didi */}
                                        <div className="flex flex-col gap-1.5">
                                            <div className="flex items-center justify-between">
                                                <div>
                                                    <span className="text-[9px] font-black text-white">Didi Index</span>
                                                    <span className="text-[7px] text-[#787b86] ml-1.5">Cruzamento recente</span>
                                                </div>
                                                <button onClick={() => upd({ requireDidi: !draft.requireDidi })}
                                                    className="text-[7px] font-black px-2 py-0.5 rounded border transition-all"
                                                    style={{ borderColor: draft.requireDidi ? '#FF980060' : '#2a2e39', backgroundColor: draft.requireDidi ? '#FF980015' : 'transparent', color: draft.requireDidi ? '#FF9800' : '#555e6e' }}>
                                                    {draft.requireDidi ? 'ON' : 'OFF'}
                                                </button>
                                            </div>
                                            {draft.requireDidi && <Slider label="Máx. candles desde cruzamento" val={draft.maxDidiAgo} min={1} max={15} step={1} unit="c" color="#FF9800" onChange={v => upd({ maxDidiAgo: v })} />}
                                        </div>

                                        <div className="h-px bg-[#2a2e39]" />

                                        {/* Bollinger Bands */}
                                        <div className="flex items-center justify-between">
                                            <div>
                                                <span className="text-[9px] font-black text-white">Bollinger Bands</span>
                                                <span className="text-[7px] text-[#787b86] ml-1.5">Exigir abertura das bandas</span>
                                            </div>
                                            <button onClick={() => upd({ requireBBOpen: !draft.requireBBOpen })}
                                                className="text-[7px] font-black px-2 py-0.5 rounded border transition-all"
                                                style={{ borderColor: draft.requireBBOpen ? '#00E5FF60' : '#2a2e39', backgroundColor: draft.requireBBOpen ? '#00E5FF15' : 'transparent', color: draft.requireBBOpen ? '#00E5FF' : '#555e6e' }}>
                                                {draft.requireBBOpen ? 'ON' : 'OFF'}
                                            </button>
                                        </div>

                                        <div className="h-px bg-[#2a2e39]" />

                                        {/* Stochastic */}
                                        <div className="flex flex-col gap-1.5">
                                            <div className="flex items-center justify-between">
                                                <div>
                                                    <span className="text-[9px] font-black text-white">Stochastic RSI</span>
                                                    <span className="text-[7px] text-[#787b86] ml-1.5">Zona de entrada %K</span>
                                                </div>
                                                <button onClick={() => upd({ stochBuyMax: draft.stochBuyMax < 100 ? 100 : 40, stochSellMin: draft.stochSellMin > 0 ? 0 : 60 })}
                                                    className="text-[7px] font-black px-2 py-0.5 rounded border transition-all"
                                                    style={{ borderColor: draft.stochBuyMax < 100 ? '#E040FB60' : '#2a2e39', backgroundColor: draft.stochBuyMax < 100 ? '#E040FB15' : 'transparent', color: draft.stochBuyMax < 100 ? '#E040FB' : '#555e6e' }}>
                                                    {draft.stochBuyMax < 100 ? `<${draft.stochBuyMax} / >${draft.stochSellMin}` : 'OFF'}
                                                </button>
                                            </div>
                                            {draft.stochBuyMax < 100 && (
                                                <div className="flex flex-col gap-1.5">
                                                    <Slider label="BUY: Stoch K máximo" val={draft.stochBuyMax} min={10} max={60} step={5} unit="" color="#089981" onChange={v => upd({ stochBuyMax: v })} />
                                                    <Slider label="SELL: Stoch K mínimo" val={draft.stochSellMin} min={40} max={90} step={5} unit="" color="#F23645" onChange={v => upd({ stochSellMin: v })} />
                                                </div>
                                            )}
                                        </div>

                                        <div className="h-px bg-[#2a2e39]" />

                                        {/* RSI */}
                                        <div className="flex flex-col gap-1.5">
                                            <div className="flex items-center justify-between">
                                                <div>
                                                    <span className="text-[9px] font-black text-white">RSI</span>
                                                    <span className="text-[7px] text-[#787b86] ml-1.5">Zona de força / fraqueza</span>
                                                </div>
                                                <button onClick={() => upd({ rsiBuyMax: draft.rsiBuyMax < 100 ? 100 : 55, rsiSellMin: draft.rsiSellMin > 0 ? 0 : 45 })}
                                                    className="text-[7px] font-black px-2 py-0.5 rounded border transition-all"
                                                    style={{ borderColor: draft.rsiBuyMax < 100 ? '#FF408160' : '#2a2e39', backgroundColor: draft.rsiBuyMax < 100 ? '#FF408115' : 'transparent', color: draft.rsiBuyMax < 100 ? '#FF4081' : '#555e6e' }}>
                                                    {draft.rsiBuyMax < 100 ? `<${draft.rsiBuyMax} / >${draft.rsiSellMin}` : 'OFF'}
                                                </button>
                                            </div>
                                            {draft.rsiBuyMax < 100 && (
                                                <div className="flex flex-col gap-1.5">
                                                    <Slider label="BUY: RSI máximo" val={draft.rsiBuyMax} min={30} max={70} step={5} unit="" color="#089981" onChange={v => upd({ rsiBuyMax: v })} />
                                                    <Slider label="SELL: RSI mínimo" val={draft.rsiSellMin} min={30} max={70} step={5} unit="" color="#F23645" onChange={v => upd({ rsiSellMin: v })} />
                                                </div>
                                            )}
                                        </div>

                                        <div className="h-px bg-[#2a2e39]" />

                                        {/* RVOL convergência */}
                                        <div className="flex flex-col gap-1.5">
                                            <Slider label="RVOL mínimo por TF" val={draft.minRvolConv} min={1.0} max={4.0} step={0.1} unit="x" color="#00E5FF" onChange={v => upd({ minRvolConv: parseFloat(v.toFixed(1)) })} />
                                            <div className="text-[7px] text-[#555e6e]">1.0 = sem filtro · 1.5 = acima da média · 2.5 = explosivo</div>
                                        </div>
                                    </div>
                                </section>

                                {/* VOL BOOST + BB PULLBACK */}
                                <section>
                                    <div className="text-[8px] font-black uppercase tracking-widest text-[#787b86] mb-2 flex items-center gap-2">
                                        <span className="h-px flex-1 bg-[#2a2e39]"></span>
                                        Modos Especiais
                                        <span className="h-px flex-1 bg-[#2a2e39]"></span>
                                    </div>
                                    <div className="flex flex-col gap-2 bg-[#0d0f16] rounded-xl p-3 border border-[#2a2e39]">
                                        <Toggle on={draft.vol} onToggle={() => upd({ vol: !draft.vol })} label="Volume Explosivo" sub="Incluir sinais por RVOL alto" col="#00E5FF" />
                                        {draft.vol && <Slider label="RVOL mínimo (boost)" val={draft.minRvol} min={1.0} max={5.0} step={0.1} unit="x" color="#00E5FF" onChange={v => upd({ minRvol: parseFloat(v.toFixed(1)) })} />}
                                        <div className="h-px bg-[#2a2e39]" />
                                        <Toggle on={draft.bb} onToggle={() => upd({ bb: !draft.bb })} label="Pullback na Banda (BB)" sub="Exige toque na Bollinger Band" col="#FF9800" />
                                    </div>
                                </section>
                            </div>

                            {/* Footer */}
                            <div className="px-5 py-3 border-t border-[#2a2e39] flex gap-2">
                                <button onClick={() => setPresetEditDraft({ ...DEFAULT_MASTER_PRESETS[pid] })}
                                    className="px-3 py-1.5 text-[8px] font-black uppercase rounded-lg border border-[#2a2e39] text-[#787b86] hover:text-white hover:border-[#787b86] transition-all">
                                    Reset
                                </button>
                                <button onClick={savePresetEdit}
                                    className="flex-1 py-1.5 text-[8px] font-black uppercase rounded-lg border transition-all"
                                    style={{ borderColor: `${meta.color}40`, backgroundColor: `${meta.color}12`, color: meta.color }}>
                                    Salvar
                                </button>
                                <button onClick={saveAndRun}
                                    className="flex-1 py-1.5 text-[8px] font-black uppercase rounded-lg transition-all text-black"
                                    style={{ backgroundColor: meta.color }}>
                                    ▶ Salvar + Rodar
                                </button>
                            </div>
                        </div>
                    </div>
                );
            })()}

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
                        openTradeSymbols={openTrades.filter(t => t.status === 'OPEN').map(t => t.symbol)}
                        onSelect={(symbol) => {
                            handleOpenSymbol(symbol);
                            setMobileTab('CHART'); // Go back to chart on select
                        }}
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
                                    {/* ── COMPACT INDICATOR DROPDOWN ── */}
                                    {(() => {
                                        const IND_LIST = [
                                            { id: 'Didi',  label: 'Agulhada',  short: 'DDI', color: '#00E5FF' },
                                            { id: 'ADX',   label: 'ADX + DI',  short: 'ADX', color: '#FFFFFF' },
                                            { id: 'TRIX',  label: 'TRIX',      short: 'TRX', color: '#D500F9' },
                                            { id: 'STOCH', label: 'Stoch RSI', short: 'STK', color: '#C6FF00' },
                                            { id: 'RSI',   label: 'IFR (RSI)', short: 'RSI', color: '#FF4081' },
                                            { id: 'OBV',   label: 'OBV',       short: 'OBV', color: '#FFFF00' },
                                            { id: 'BB',    label: 'Bandas BB', short: 'BB',  color: '#2962ff' },
                                            { id: 'EMA20', label: 'Médias',    short: 'EMA', color: '#FF9800' },
                                        ];
                                        const activeInds = IND_LIST.filter(i => visibleIndicators.has(i.id));
                                        const signalInds = IND_LIST.filter(i => indicatorStates[i.id] && indicatorStates[i.id] !== 'NEUTRAL');
                                        return (
                                            <div className="flex items-center gap-1.5">
                                                {/* Compact trigger button */}
                                                <button
                                                    onClick={(e) => {
                                                        const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
                                                        setIndBtnPos({ left: rect.left, bottom: rect.bottom });
                                                        setShowIndicatorDropdown(v => !v);
                                                    }}
                                                    className={`flex items-center gap-1.5 px-2 py-1 rounded border text-[9px] font-black transition-all ${showIndicatorDropdown ? 'bg-[#2a2e39] border-[#C6FF00]/40 text-[#C6FF00]' : 'border-[#2a2e39] text-[#787b86] hover:text-white hover:bg-[#2a2e39]'}`}
                                                >
                                                    <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><polyline points="22 12 18 12 15 21 9 3 6 12 2 12"/></svg>
                                                    <span className="hidden sm:inline uppercase tracking-wide">IND</span>
                                                    {activeInds.length > 0 && (
                                                        <span className="bg-[#C6FF00] text-black rounded-full text-[7px] font-black w-3.5 h-3.5 flex items-center justify-center leading-none">
                                                            {activeInds.length}
                                                        </span>
                                                    )}
                                                    <span className={`text-[8px] transition-transform duration-150 inline-block ${showIndicatorDropdown ? '-rotate-180' : 'rotate-0'}`}>▾</span>
                                                </button>

                                                {/* Active signal dots */}
                                                {signalInds.map(i => (
                                                    <span key={i.id} title={`${i.short}: ${indicatorStates[i.id]}`}
                                                        className={`w-1.5 h-1.5 rounded-full ${indicatorStates[i.id] === 'BUY' ? 'bg-[#C6FF00] shadow-[0_0_4px_#C6FF00]' : 'bg-[#9C27B0] shadow-[0_0_4px_#9C27B0]'}`} />
                                                ))}

                                                {/* Dropdown panel — fixed to escape overflow-x-auto clipping */}
                                                {showIndicatorDropdown && indBtnPos && (
                                                    <>
                                                        <div className="fixed inset-0 z-40" onClick={() => setShowIndicatorDropdown(false)} />
                                                        <div className="fixed z-50 bg-[#1e222d] border border-[#2a2e39] rounded-xl shadow-2xl p-2 w-52"
                                                            style={{ top: indBtnPos.bottom + 6, left: indBtnPos.left, minWidth: 200 }}>
                                                            <div className="text-[7px] text-[#787b86] font-black uppercase tracking-widest mb-2 px-1">Indicadores no Gráfico</div>
                                                            <div className="flex flex-col gap-0.5">
                                                                {IND_LIST.map(ind => {
                                                                    const isOn = visibleIndicators.has(ind.id);
                                                                    const sig = indicatorStates[ind.id];
                                                                    const hasSig = sig && sig !== 'NEUTRAL';
                                                                    return (
                                                                        <button key={ind.id} onClick={() => toggleIndicator(ind.id)}
                                                                            className={`flex items-center gap-2 px-2.5 py-1.5 rounded-lg transition-all text-left ${isOn ? 'bg-[#2a2e39]' : 'hover:bg-[#2a2e39]/50'}`}>
                                                                            <span className="w-2 h-2 rounded-sm flex-shrink-0 transition-all"
                                                                                style={{ backgroundColor: isOn ? ind.color : '#3d4150' }} />
                                                                            <span className={`text-[9px] font-bold flex-1 ${isOn ? 'text-white' : 'text-[#555e6e]'}`}>{ind.label}</span>
                                                                            <span className="text-[7px] font-black px-1 rounded" style={{ color: ind.color, opacity: isOn ? 0.7 : 0.3 }}>{ind.short}</span>
                                                                            {hasSig && (
                                                                                <span className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${sig === 'BUY' ? 'bg-[#C6FF00]' : 'bg-[#9C27B0]'}`} />
                                                                            )}
                                                                        </button>
                                                                    );
                                                                })}
                                                            </div>
                                                            <div className="mt-2 pt-2 border-t border-[#2a2e39] flex gap-1.5 px-1">
                                                                <button onClick={() => { IND_LIST.forEach(i => { if (!visibleIndicators.has(i.id)) toggleIndicator(i.id); }); setShowIndicatorDropdown(false); }}
                                                                    className="flex-1 py-1 text-[7px] font-black uppercase rounded bg-[#2a2e39] text-[#787b86] hover:text-white transition-all">
                                                                    Todos ON
                                                                </button>
                                                                <button onClick={() => { IND_LIST.forEach(i => { if (visibleIndicators.has(i.id)) toggleIndicator(i.id); }); setShowIndicatorDropdown(false); }}
                                                                    className="flex-1 py-1 text-[7px] font-black uppercase rounded bg-[#2a2e39] text-[#787b86] hover:text-white transition-all">
                                                                    Limpar
                                                                </button>
                                                            </div>
                                                        </div>
                                                    </>
                                                )}
                                            </div>
                                        );
                                    })()}

                                    {/* RELÓGIO E TIMER DE CANDLE */}
                                    <div className="ml-1 pl-2 border-l border-tvBorder">
                                        <CandleTimer interval={activeTab.interval} />
                                    </div>

                                    {/* TOGGLE TRADE LINES ON CHART */}
                                    <button
                                        onClick={() => setShowTradeLines(v => !v)}
                                        title={showTradeLines ? 'Ocultar operações no gráfico' : 'Mostrar operações no gráfico'}
                                        className={`flex items-center gap-1 px-2 py-1 rounded border text-[9px] font-black transition-all shrink-0 ${showTradeLines ? 'bg-[#089981]/20 border-[#089981]/50 text-[#089981]' : 'border-[#2a2e39] text-[#555e6e] hover:text-white hover:bg-[#2a2e39]'}`}
                                    >
                                        {showTradeLines ? (
                                            <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
                                        ) : (
                                            <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M17.94 17.94A10.07 10.07 0 0112 20c-7 0-11-8-11-8a18.45 18.45 0 015.06-5.94"/><path d="M9.9 4.24A9.12 9.12 0 0112 4c7 0 11 8 11 8a18.5 18.5 0 01-2.16 3.19"/><line x1="1" y1="1" x2="23" y2="23"/></svg>
                                        )}
                                        <span className="hidden sm:inline uppercase tracking-wide">OPS</span>
                                        {openTrades.length > 0 && (
                                            <span className={`rounded-full text-[7px] font-black w-3.5 h-3.5 flex items-center justify-center leading-none ${showTradeLines ? 'bg-[#089981] text-black' : 'bg-[#2a2e39] text-[#555e6e]'}`}>
                                                {openTrades.length > 9 ? '9+' : openTrades.length}
                                            </span>
                                        )}
                                    </button>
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
                                            focusTimestamp={focusTimestamp}
                                            championMarkers={championMarkers}
                                            showTradeLines={showTradeLines}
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
                            className={`bg-tvBg border-l border-tvBorder flex flex-col transition-all duration-300 absolute md:relative right-0 h-full overflow-hidden z-20 shadow-2xl md:shadow-none ${showRightPanel ? 'translate-x-0' : 'translate-x-full md:hidden'}`}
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

                            {/* --- MARKET MOOD COMPACT --- */}
                            <div className="px-2 py-1.5 bg-[#0d1117] border-b border-tvBorder shrink-0">
                                {globalSentiment ? (() => {
                                    const score = parseInt(globalSentiment.value);
                                    const scoreColor = score <= 24 ? '#F23645' : score <= 49 ? '#FF9800' : score === 50 ? '#787b86' : score <= 74 ? '#26a69a' : '#089981';
                                    const labelColor = score <= 24 ? 'text-[#F23645]' : score <= 49 ? 'text-[#FF9800]' : score <= 74 ? 'text-[#26a69a]' : 'text-[#089981]';
                                    const hist = globalSentiment.history || [];
                                    const yesterday = hist[1];
                                    const avg7 = hist.slice(0, 7).length ? hist.slice(0, 7).reduce((s, h) => s + parseInt(h.value), 0) / hist.slice(0, 7).length : 0;
                                    const avg30 = hist.length ? hist.reduce((s, h) => s + parseInt(h.value), 0) / hist.length : 0;
                                    const W = 220, H = 18;
                                    const vals = [...hist].reverse().map(h => parseInt(h.value));
                                    const sparkPoints = vals.map((v, i) => {
                                        const x = vals.length < 2 ? W / 2 : (i / (vals.length - 1)) * W;
                                        const y = H - 1 - ((v / 100) * (H - 2));
                                        return `${x.toFixed(1)},${y.toFixed(1)}`;
                                    }).join(' ');
                                    return (
                                        <>
                                            <div className="flex items-center gap-1.5 mb-1">
                                                <div className="flex items-baseline gap-1 shrink-0">
                                                    <span className="text-[20px] font-black tabular-nums leading-none" style={{ color: scoreColor }}>{score}</span>
                                                    <span className={`text-[8px] font-black uppercase leading-none ${labelColor}`}>{globalSentiment.value_classification}</span>
                                                </div>
                                                <div className="flex-1 relative h-1.5 rounded-full overflow-hidden" style={{ background: 'linear-gradient(to right, #F23645 0%, #FF9800 25%, #ffeb3b 48%, #26a69a 55%, #089981 100%)' }}>
                                                    <div className="absolute top-0 bottom-0 right-0 bg-[#0d1117]/60" style={{ left: `${score}%` }} />
                                                    <div className="absolute top-1/2 -translate-y-1/2 w-1 h-3 bg-white rounded-sm shadow-lg" style={{ left: `calc(${score}% - 2px)` }} />
                                                </div>
                                                {trendInfo && (
                                                    <div className="flex items-center gap-1 shrink-0">
                                                        <span className="text-[7px] font-black text-[#00E5FF]">HOT</span>
                                                        <span className="text-[8px] font-bold text-white">{trendInfo.hotSector}</span>
                                                        <span className={`text-[7px] px-0.5 rounded font-bold ${trendInfo.hotSectorChange >= 0 ? 'text-[#089981]' : 'text-[#F23645]'}`}>{trendInfo.hotSectorChange > 0 ? '+' : ''}{trendInfo.hotSectorChange.toFixed(1)}%</span>
                                                    </div>
                                                )}
                                                <div className="group/info relative shrink-0">
                                                    <svg className="w-2.5 h-2.5 text-tvTextMuted hover:text-white cursor-help" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" /></svg>
                                                    <div className="absolute right-0 top-full mt-1 w-56 p-2.5 bg-[#1e222d] border border-tvBorder rounded-lg shadow-2xl z-50 text-[8.5px] text-gray-300 hidden group-hover/info:block animate-fade-in leading-relaxed">
                                                        <p className="font-black text-white mb-1 text-[9px]">Crypto Fear & Greed Index</p>
                                                        <p className="mb-1">Fonte: <strong className="text-[#C6FF00]">Alternative.me</strong> — atualizado diariamente.</p>
                                                        <p className="text-tvTextMuted">Calculado a partir de: <strong>Volatilidade</strong> (25%), <strong>Momento/Volume</strong> (25%), <strong>Redes Sociais</strong> (15%), <strong>Dominância BTC</strong> (10%), <strong>Tendências</strong> (10%), <strong>Pesquisas</strong> (15%).</p>
                                                        <p className="mt-1.5 text-tvTextMuted border-t border-[#2a2e39] pt-1">0–24 Medo Extremo · 25–49 Medo · 50 Neutro · 51–74 Ganância · 75–100 Ganância Extrema</p>
                                                    </div>
                                                </div>
                                            </div>
                                            {vals.length > 1 && (
                                                <div className="flex items-center gap-2">
                                                    <svg width="100%" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="flex-1" style={{ height: 14 }}>
                                                        <defs><linearGradient id="fgGrad" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor={scoreColor} stopOpacity="0.3" /><stop offset="100%" stopColor={scoreColor} stopOpacity="0" /></linearGradient></defs>
                                                        <polygon points={`0,${H} ${sparkPoints} ${W},${H}`} fill="url(#fgGrad)" />
                                                        <polyline points={sparkPoints} fill="none" stroke={scoreColor} strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round" />
                                                        {vals.length > 0 && (() => { const lY = H - 1 - ((vals[vals.length - 1] / 100) * (H - 2)); return <circle cx={W} cy={lY} r="2" fill={scoreColor} />; })()}
                                                    </svg>
                                                    <div className="flex items-center gap-2 text-[7px] text-tvTextMuted shrink-0">
                                                        {yesterday && <span>D:<span className="font-bold ml-0.5" style={{ color: parseInt(yesterday.value) <= 24 ? '#F23645' : parseInt(yesterday.value) <= 49 ? '#FF9800' : '#089981' }}>{yesterday.value}</span></span>}
                                                        <span>7d:<span className="text-white font-bold ml-0.5">{avg7.toFixed(0)}</span></span>
                                                        <span>30d:<span className="text-white font-bold ml-0.5">{avg30.toFixed(0)}</span></span>
                                                    </div>
                                                </div>
                                            )}
                                        </>
                                    );
                                })() : (
                                    <div className="flex items-center gap-2 py-1">
                                        <span className="text-[9px] font-black uppercase text-tvTextMuted tracking-widest">MARKET MOOD</span>
                                        <div className="flex-1 h-1 bg-[#1e222d] rounded-full" />
                                    </div>
                                )}
                            </div>

                            {/* SIDEBAR TABS */}
                            <div className="grid grid-cols-5 border-b border-tvBorder bg-[#0d1117] shrink-0">
                                <button onClick={() => setSidebarTab('MARKET')} className={`py-1.5 text-[8px] font-black uppercase border-b-2 transition-all duration-150 ${sidebarTab === 'MARKET' ? 'border-tvBlue text-tvBlue bg-tvBlue/5' : 'border-transparent text-[#555e6e] hover:text-white hover:bg-white/5'}`}>Lista</button>
                                <button onClick={() => setSidebarTab('PULLBACK')} className={`py-1.5 text-[8px] font-black uppercase border-b-2 transition-all duration-150 ${sidebarTab === 'PULLBACK' ? 'border-[#FF9800] text-[#FF9800] bg-[#FF9800]/5' : 'border-transparent text-[#555e6e] hover:text-white hover:bg-white/5'}`}>Setup</button>
                                <button onClick={() => setSidebarTab('MASTER')} className={`py-1.5 text-[8px] font-black uppercase border-b-2 transition-all duration-150 ${sidebarTab === 'MASTER' ? 'border-[#E040FB] text-[#E040FB] bg-[#E040FB]/5' : 'border-transparent text-[#555e6e] hover:text-white hover:bg-white/5'}`}>Mestre</button>
                                <button onClick={() => setSidebarTab('TRADES')} className={`py-1.5 text-[8px] font-black uppercase border-b-2 transition-all duration-150 relative ${sidebarTab === 'TRADES' ? 'border-[#089981] text-[#089981] bg-[#089981]/5' : 'border-transparent text-[#555e6e] hover:text-white hover:bg-white/5'}`}>
                                    Trade{openTrades.length > 0 && <span className="absolute top-0.5 right-0.5 w-3 h-3 text-[6px] bg-[#089981] text-black rounded-full inline-flex items-center justify-center font-black">{openTrades.length > 9 ? '9+' : openTrades.length}</span>}
                                </button>
                                <button onClick={() => setSidebarTab('CORR')} className={`py-1.5 text-[8px] font-black uppercase border-b-2 transition-all duration-150 ${sidebarTab === 'CORR' ? 'border-[#C6FF00] text-[#C6FF00] bg-[#C6FF00]/5' : 'border-transparent text-[#555e6e] hover:text-white hover:bg-white/5'}`}>
                                    Corr
                                </button>
                                <button onClick={() => setSidebarTab('VOLUME')} className={`py-1.5 text-[8px] font-black uppercase border-b-2 transition-all duration-150 ${sidebarTab === 'VOLUME' ? 'border-white text-white bg-white/5' : 'border-transparent text-[#555e6e] hover:text-white hover:bg-white/5'}`}>Vol</button>
                                <button onClick={() => setSidebarTab('BACKTEST')} className={`py-1.5 text-[8px] font-black uppercase border-b-2 transition-all duration-150 ${sidebarTab === 'BACKTEST' ? 'border-[#C6FF00] text-[#C6FF00] bg-[#C6FF00]/5' : 'border-transparent text-[#555e6e] hover:text-white hover:bg-white/5'}`}>Lab</button>
                                <button onClick={() => { setSidebarTab('INTEL'); getDNA(activeTab.symbol); }} className={`py-1.5 text-[8px] font-black uppercase border-b-2 transition-all duration-150 ${sidebarTab === 'INTEL' ? 'border-[#00E5FF] text-[#00E5FF] bg-[#00E5FF]/5' : 'border-transparent text-[#555e6e] hover:text-white hover:bg-white/5'}`}>Intel</button>
                                <button onClick={() => setSidebarTab('CHAMPION')} className={`py-1.5 text-[8px] font-black uppercase border-b-2 transition-all duration-150 ${sidebarTab === 'CHAMPION' ? 'border-[#E040FB] text-[#E040FB] bg-[#E040FB]/5' : 'border-transparent text-[#555e6e] hover:text-white hover:bg-white/5'}`}>Camp.</button>
                            </div>

                            <div className="flex-1 min-h-0 overflow-hidden flex flex-col bg-tvBg">

                                {/* WATCHLIST WITH SECTOR TABS */}
                                {sidebarTab === 'MARKET' && (
                                    <div className="flex flex-col h-full min-h-0 animate-fade-in">
                                        {/* EXCHANGE SELECTOR */}
                                        <div className="p-1.5 border-b border-[#1e222d] bg-[#131722]/50 shrink-0">
                                            <ExchangeSelector
                                                selectedExchange={selectedExchange}
                                                onExchangeChange={setSelectedExchange}
                                                isLoading={isLoadingExchange}
                                            />
                                        </div>

                                        {/* SECTOR TABS */}
                                        <div className="flex overflow-x-auto no-scrollbar px-1.5 py-1 gap-1 border-b border-[#1e222d] shrink-0 bg-[#0d1117]">
                                            {['ALL', 'AI', 'DEFI', 'L1', 'GAMING', 'MEME'].map(f => (
                                                <button
                                                    key={f}
                                                    onClick={() => setWatchlistFilter(f as WatchlistFilter)}
                                                    className={`px-2 py-0.5 rounded text-[8px] font-black whitespace-nowrap transition-all border uppercase ${watchlistFilter === f ? 'bg-tvBlue text-white border-tvBlue' : 'bg-transparent text-[#555e6e] border-[#2a2e39] hover:text-white hover:border-tvBlue/40'}`}
                                                >
                                                    {f}
                                                </button>
                                            ))}
                                        </div>

                                        <div className="px-1.5 py-1 border-b border-tvBorder shrink-0 bg-[#0d1117]">
                                            <div className="relative">
                                                <input type="text" placeholder="Buscar ativo..." value={searchTerm} onChange={e => setSearchTerm(e.target.value)}
                                                    className="w-full bg-[#131722] border border-[#2a2e39] rounded px-2.5 py-1 text-[9px] font-bold text-white focus:border-tvBlue focus:outline-none transition-all pl-6 placeholder:text-[#555e6e]"
                                                />
                                                <svg className="w-3 h-3 absolute left-1.5 top-1/2 -translate-y-1/2 text-[#555e6e]" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" /></svg>
                                            </div>
                                        </div>
                                        <div className="flex-1 overflow-y-auto custom-scrollbar">
                                            <div className="px-3 py-2 text-[8px] font-black text-tvTextMuted uppercase tracking-widest bg-[#131722]/50 border-b border-[#1e222d]">
                                                Ativos Monitorados ({filteredWatchlist.length})
                                            </div>
                                            {filteredWatchlist.map(item => {
                                                const change = parseFloat(item.priceChangePercent);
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

                                {/* ─── AGULHADA BB PULLBACK TAB ─────────────────────────────── */}
                                {sidebarTab === 'PULLBACK' && (
                                    <div className="flex flex-col h-full min-h-0 animate-fade-in bg-[#131722]">

                                {/* Header */}
                                        <div className="shrink-0 px-3 py-2 border-b border-tvBorder bg-[#1e222d]">
                                            <div className="flex items-center justify-between gap-2">
                                                <div className="flex items-center gap-1.5">
                                                    <span className="w-1 h-2.5 bg-[#FF9800] rounded-full"></span>
                                                    <span className="text-[9px] text-white font-black uppercase">Pullback</span>
                                                    <span className="text-[7px] text-[#555e6e] font-bold hidden sm:inline">Didi + BB</span>
                                                </div>
                                                <div className="flex items-center gap-1.5">
                                                    <select
                                                        value={pullbackTF}
                                                        onChange={e => setPullbackTF(e.target.value)}
                                                        disabled={isPullbackRunning}
                                                        className="bg-[#131722] border border-[#2a2e39] text-[8px] rounded px-1 py-0.5 text-white focus:border-[#FF9800] outline-none disabled:opacity-50 font-bold"
                                                    >
                                                        {['5m','15m','1h','4h'].map(tf => <option key={tf} value={tf}>{tf}</option>)}
                                                    </select>
                                                    <button
                                                        onClick={() => runPullback(watchlist, pullbackTF, defaultCapital)}
                                                        className={`text-[8px] font-black uppercase px-2.5 py-1 rounded transition-all ${isPullbackRunning ? 'bg-[#F23645] text-white animate-pulse' : 'bg-[#FF9800] text-black hover:bg-[#ffb74d]'}`}
                                                    >
                                                        {isPullbackRunning ? 'CANCELAR' : 'VARRER'}
                                                    </button>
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
                                    <div className="flex flex-col h-full min-h-0 animate-fade-in bg-[#131722]">

                                {/* Header */}
                                        <div className="shrink-0 px-2 pt-2 pb-1.5 border-b border-tvBorder bg-[#1e222d]">
                                            {/* Row 1: title + view toggle + scan */}
                                            <div className="flex items-center gap-1.5 mb-2">
                                                <span className="w-1 h-2.5 bg-[#E040FB] rounded-full shadow-[0_0_6px_#E040FB] shrink-0"></span>
                                                <span className="text-[9px] font-black text-[#E040FB] uppercase flex-1">Mestre Multi-TF</span>
                                                <div className="flex rounded overflow-hidden border border-[#2a2e39] bg-[#131722] shrink-0">
                                                    <button onClick={() => setMasterViewMode('LIST')} className={`px-2 py-0.5 text-[7px] font-black uppercase transition-all ${masterViewMode === 'LIST' ? 'bg-[#E040FB] text-black' : 'text-[#555e6e] hover:text-white'}`}>LIST</button>
                                                    <button onClick={() => setMasterViewMode('MATRIX')} className={`px-2 py-0.5 text-[7px] font-black uppercase transition-all ${masterViewMode === 'MATRIX' ? 'bg-[#C6FF00] text-black' : 'text-[#555e6e] hover:text-white'}`}>MTX</button>
                                                </div>
                                                <button
                                                    onClick={() => {
                                                        const activePreset = Object.entries(masterPresets).find(([,c]) =>
                                                            c.conv === masterMinConvergence && c.vol === masterCombineVolume && c.bb === masterPullbackBand
                                                        );
                                                        const cfg = activePreset ? activePreset[1] : null;
                                                        const filters: MasterIndicatorFilter | undefined = cfg ? {
                                                            minAdx: cfg.minAdx, requireDidi: cfg.requireDidi, maxDidiAgo: cfg.maxDidiAgo,
                                                            requireBBOpen: cfg.requireBBOpen,
                                                            stochBuyMax: cfg.stochBuyMax, stochSellMin: cfg.stochSellMin,
                                                            rsiBuyMax: cfg.rsiBuyMax, rsiSellMin: cfg.rsiSellMin,
                                                            minRvolConv: cfg.minRvolConv,
                                                        } : undefined;
                                                        runMaster(watchlist, defaultCapital, masterMinConvergence, masterCombineVolume, masterPullbackBand, cfg?.minRvol ?? 2.5, filters);
                                                    }}
                                                    className={`text-[8px] font-black uppercase px-2.5 py-1 rounded transition-all duration-200 shrink-0 ${isMasterRunning ? 'bg-[#F23645] text-white animate-pulse' : 'bg-[#E040FB] text-white hover:bg-[#f062ff]'}`}
                                                >
                                                    {isMasterRunning ? '■ STOP' : '▶ SCAN'}
                                                </button>
                                            </div>

                                            {/* Row 2: preset strategy buttons */}
                                            {(() => {
                                                const presets = [
                                                    { id: 'grand',    label: 'GRAND',  stars: '★★★★', color: '#FFD700',
                                                      desc: 'Máxima confluência: todos os 4 timeframes (15m, 1h, 4h, 1d) apontando na mesma direção. Sinal raro e de alta confiança.' },
                                                    { id: 'master',   label: 'MESTRE', stars: '★★★',  color: '#E040FB',
                                                      desc: 'Alta confluência: 3 de 4 timeframes convergindo. Tendência forte confirmada em múltiplas escalas de tempo.' },
                                                    { id: 'setup',    label: 'SETUP',  stars: '★★',   color: '#B39DDB',
                                                      desc: 'Confluência básica: 2 de 4 timeframes alinhados. Bom para identificar setups emergentes antes de se consolidar.' },
                                                    { id: 'volume',   label: 'VOL+',   stars: '⚡',   color: '#00E5FF',
                                                      desc: 'Volume explosivo: inclui sinais onde RVOL ≥ limiar configurado, mesmo sem confluência máxima. Captura breakouts de volume.' },
                                                    { id: 'pullback', label: 'BB PB',  stars: '↩',    color: '#FF9800',
                                                      desc: 'Pullback na Banda: exige que o preço tenha tocado a Bollinger Band inferior (BUY) ou superior (SELL) nos últimos 3 candles. Ideal para entradas em reversão.' },
                                                ];
                                                const getConf = (id: string) => masterPresets[id] ?? DEFAULT_MASTER_PRESETS[id];
                                                const activeId = presets.find(p => {
                                                    const c = getConf(p.id);
                                                    return c.conv === masterMinConvergence && c.vol === masterCombineVolume && c.bb === masterPullbackBand;
                                                })?.id ?? null;
                                                return (
                                                    <div className="grid grid-cols-5 gap-1">
                                                        {presets.map(p => {
                                                            const cfg = getConf(p.id);
                                                            const isActive = activeId === p.id;
                                                            // Count active indicator filters
                                                            const activeFilters = [
                                                                cfg.minAdx > 0, cfg.requireDidi, cfg.requireBBOpen,
                                                                cfg.stochBuyMax < 100 || cfg.stochSellMin > 0,
                                                                cfg.rsiBuyMax < 100 || cfg.rsiSellMin > 0,
                                                                cfg.minRvolConv > 1,
                                                            ].filter(Boolean).length;
                                                            return (
                                                                <div key={p.id} className="relative group/preset">
                                                                    <button
                                                                        onClick={() => openPresetEdit(p.id)}
                                                                        className="w-full flex flex-col items-center py-1.5 px-1 rounded border transition-all duration-150"
                                                                        style={{
                                                                            borderColor: isActive ? `${p.color}60` : '#2a2e39',
                                                                            backgroundColor: isActive ? `${p.color}15` : 'transparent',
                                                                            color: isActive ? p.color : '#555e6e',
                                                                        }}
                                                                    >
                                                                        <span className="text-[10px] leading-none mb-0.5">{p.stars}</span>
                                                                        <span className="text-[7px] font-black uppercase leading-none">{p.label}</span>
                                                                        {activeFilters > 0 && (
                                                                            <span className="text-[6px] font-black mt-0.5 px-1 rounded-full"
                                                                                style={{ color: p.color, backgroundColor: `${p.color}25` }}>
                                                                                {activeFilters}F
                                                                            </span>
                                                                        )}
                                                                    </button>
                                                                    {/* Info tooltip */}
                                                                    <div className="absolute bottom-full left-1/2 -translate-x-1/2 mb-1.5 z-50 hidden group-hover/preset:block pointer-events-none">
                                                                        <div className="bg-[#0d0f16] border rounded-lg px-2.5 py-2 text-[8px] w-44 shadow-xl leading-relaxed"
                                                                            style={{ borderColor: `${p.color}40`, color: p.color }}>
                                                                            <div className="font-black uppercase mb-1 flex items-center gap-1">
                                                                                <span>{p.stars}</span>
                                                                                <span>{p.label}</span>
                                                                                <span className="ml-auto text-[7px] opacity-60">{cfg.conv}TF{cfg.vol ? ' +VOL' : ''}{cfg.bb ? ' +BB' : ''}</span>
                                                                            </div>
                                                                            <p className="text-[#787b86] font-normal leading-snug">{p.desc}</p>
                                                                        </div>
                                                                    </div>
                                                                    {/* Edit button */}
                                                                    <button
                                                                        onClick={(e) => { e.stopPropagation(); openPresetEdit(p.id); }}
                                                                        className="absolute top-0.5 right-0.5 opacity-0 group-hover/preset:opacity-100 transition-opacity text-[7px] text-[#787b86] hover:text-white bg-[#1e222d] rounded p-0.5 leading-none z-10"
                                                                        title="Editar parâmetros"
                                                                    >⚙</button>
                                                                </div>
                                                            );
                                                        })}
                                                    </div>
                                                );
                                            })()}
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
                                                            {masterSignals.map((sig: MasterSignal) => {
                                                                const isOpenTrade = openTrades.some(t => t.symbol === sig.symbol && t.status === 'OPEN');
                                                                return (
                                                                <div 
                                                                    key={sig.symbol} 
                                                                    onClick={() => handleOpenSymbol(sig.symbol, '1h')}
                                                                    className={`grid grid-cols-[1fr_auto_auto_auto_auto_auto] gap-x-3 px-4 py-3 cursor-pointer hover:bg-white/5 border-b border-[#1e222d] items-center transition-colors group relative ${isOpenTrade ? 'bg-[#C6FF00]/10 border-l-2 border-l-[#C6FF00]' : ''}`}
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
                                                                );
                                                            })}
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
                                                                const isOpenTrade = openTrades.some(t => t.symbol === sig.symbol && t.status === 'OPEN');
                                                                return (
                                                                    <div key={cardKey} className={`border-b border-[#1e222d] ${isOpenTrade ? 'bg-[#C6FF00]/10 border-l-2 border-l-[#C6FF00]' : ''}`}>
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
                                    <div className="flex flex-col h-full min-h-0 animate-fade-in bg-[#131722]">
                                        {/* Header compact */}
                                        <div className="px-3 py-1.5 border-b border-tvBorder bg-[#1e222d] flex items-center gap-1.5 shrink-0">
                                            <div className="flex rounded overflow-hidden border border-[#2a2e39] shrink-0">
                                                <button onClick={() => setVolumeViewMode('SIMPLE')} className={`px-2 py-0.5 text-[7px] font-black uppercase transition-colors ${volumeViewMode === 'SIMPLE' ? 'bg-[#00E5FF] text-black' : 'text-[#555e6e] hover:text-white'}`}>Simples</button>
                                                <button onClick={() => setVolumeViewMode('MATRIX')} className={`px-2 py-0.5 text-[7px] font-black uppercase transition-colors ${volumeViewMode === 'MATRIX' ? 'bg-[#C6FF00] text-black' : 'text-[#555e6e] hover:text-white'}`}>Matrix</button>
                                            </div>
                                            {volumeViewMode === 'SIMPLE' && (
                                                <select
                                                    value={volumeScanInterval}
                                                    onChange={(e) => setVolumeScanInterval(e.target.value)}
                                                    disabled={isVolumeScanning}
                                                    className="bg-[#131722] border border-[#2a2e39] text-[8px] rounded px-1 py-0.5 text-white focus:border-[#C6FF00] outline-none disabled:opacity-50 font-bold"
                                                >
                                                    {intervals.map(i => <option key={i} value={i}>{i}</option>)}
                                                </select>
                                            )}
                                            <button
                                                onClick={volumeViewMode === 'SIMPLE' ? runVolumeScanner : runVolumeMultiScanner}
                                                className={`ml-auto text-[8px] font-black uppercase px-2.5 py-0.5 rounded transition-colors ${isVolumeScanning ? 'bg-[#F23645] text-white animate-pulse' : 'bg-[#2a2e39] text-[#C6FF00] hover:bg-[#363a45]'}`}
                                            >
                                                {isVolumeScanning ? 'Parar' : 'Rastrear'}
                                            </button>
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
                                                        const isOpenTrade = openTrades.some(t => t.symbol === item.symbol && t.status === 'OPEN');
                                                        return (
                                                            <div key={item.symbol} onClick={() => handleOpenSymbol(item.symbol, volumeScanInterval)} className={`relative flex flex-col px-3 py-2.5 cursor-pointer hover:bg-[#2a2e39] border-b border-[#1e222d] group overflow-hidden gap-1 ${isOpenTrade ? 'bg-[#C6FF00]/10 border-l-2 border-l-[#C6FF00]' : ''}`}>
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
                                                    volumeMultiResults.map((item) => {
                                                        const isOpenTrade = openTrades.some(t => t.symbol === item.symbol && t.status === 'OPEN');
                                                        return (
                                                        <div key={item.symbol} onClick={() => handleOpenSymbol(item.symbol, '1h')} className={`grid grid-cols-[1fr_auto_auto_auto_auto_auto] gap-x-3 px-3 py-2 cursor-pointer hover:bg-[#2a2e39] border-b border-[#1e222d] items-center ${isOpenTrade ? 'bg-[#C6FF00]/10 border-l-2 border-l-[#C6FF00]' : ''}`}>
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
                                                        );
                                                    })
                                                )}
                                            </div>
                                        )}
                                    </div>
                                )}

                                {/* TRADE MONITOR TAB */}
                                {sidebarTab === 'TRADES' && (
                                    <div className="flex flex-col h-full min-h-0 animate-fade-in">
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
                                    <div className="flex flex-col h-full min-h-0 animate-fade-in">
                                        <BacktestPanel
                                            symbol={activeTab.symbol}
                                            watchlist={watchlist}
                                            onOpenSymbol={handleOpenSymbol}
                                            onAddTrade={(symbol, type, interval, score) => {
                                                const price = currentPrice || 0;
                                                addTrade(symbol, type, price, interval, score, price * 0.015, defaultLeverage, defaultCapital);
                                            }}
                                        />
                                    </div>
                                )}

                                {/* INTEL TAB — DNA + Futures + Signals */}
                                {sidebarTab === 'INTEL' && (
                                    <div className="flex flex-col h-full min-h-0 animate-fade-in">
                                        <CoinIntelPanel
                                            symbol={activeTab.symbol}
                                            dna={dnaProfiles[activeTab.symbol] ?? null}
                                            isDnaLoading={!!dnaLoading[activeTab.symbol]}
                                            dnaProgress={dnaProgress[activeTab.symbol]}
                                            onBuildDNA={buildDNA}
                                        />
                                    </div>
                                )}

                                {/* CHAMPION ANALYZER TAB */}
                                {sidebarTab === 'CHAMPION' && (
                                    <div className="flex flex-col h-full min-h-0 animate-fade-in">
                                        <ChampionPanel
                                            traders={championTraders}
                                            analyzing={championAnalyzing}
                                            analyzeProgress={championAnalyzeProgress}
                                            addTrader={addChampionTrader}
                                            removeTrader={removeChampionTrader}
                                            importTrades={importChampionTrades}
                                            analyzeAll={analyzeChampionAll}
                                            clearAll={clearChampionAll}
                                            clearTraderTrades={clearChampionTraderTrades}
                                            onOpenSymbol={(symbol, interval, timestamp) => {
                                                handleOpenSymbol(symbol, interval);
                                                if (timestamp) setFocusTimestamp(timestamp);
                                            }}
                                        />
                                    </div>
                                )}

                                {/* SCANNER HUB TAB (Lead-Lag + Double Break) */}
                                {sidebarTab === 'CORR' && (
                                    <div className="flex flex-col h-full min-h-0 animate-fade-in">
                                        <ScannerHubPanel />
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
                                    getQuickSearchResults().map(item => {
                                        const isOpenTrade = openTrades.some(t => t.symbol === item.symbol && t.status === 'OPEN');
                                        return (
                                        <div
                                            key={item.symbol}
                                            onClick={() => handleOpenSymbol(item.symbol)}
                                            className={`flex items-center justify-between px-4 py-3 hover:bg-[#2a2e39] cursor-pointer border-b border-[#2a2e39] last:border-0 group ${isOpenTrade ? 'bg-[#C6FF00]/10 border-l-2 border-l-[#C6FF00]' : ''}`}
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
                                    );})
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