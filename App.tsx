import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import Chart from './components/Chart';
import ProChart from './components/ProChart';
import MTFMiniChart from './components/MTFMiniChart';
import ExchangeSelector, { ExchangeBadge } from './components/ExchangeSelector';
import CandleTimer from './components/CandleTimer';
import { InfoIcon } from './components/Tooltip';
import MobileNav, { MobileHeader, MobileSidebar, QuickActionButton } from './components/MobileNav';
import MobileMarketList from './components/MobileMarketList';
import { useUiState } from './hooks/useUiState';
import { useTranslation } from './hooks/useTranslation';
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
import { useMarketCapRanks } from './hooks/useMarketCapRanks';
import { useLiquidations } from './hooks/useLiquidations';
import { useChampionTrades } from './hooks/useChampionTrades';
import type { ChampionChartMarker } from './components/Chart';
import TradeMonitor from './components/TradeMonitor';
import BacktestPanel from './components/BacktestPanel';
import CoinIntelPanel from './components/CoinIntelPanel';
import ChampionPanel from './components/ChampionPanel';
import ScannerHubPanel from './components/ScannerHubPanel';
import CorrIntelligencePanel from './components/CorrIntelligencePanel';
import SwingMatrixPanel from './components/SwingMatrixPanel';
import CandlePatternPanel from './components/CandlePatternPanel';
import ScannerMarketFilter, { DEFAULT_SCANNER_MARKET } from './components/ScannerMarketFilter';
import type { ScannerMarket } from './services/exchangeTypes';
import { fetchScannerSymbols } from './services/exchangeManager';
import type { SwingRow } from './hooks/useSwingScanner';
import type { SwingLevel } from './components/Chart';

type MarketType = 'CRYPTO' | 'B3';
type WatchlistFilter = 'ALL' | 'GAINERS' | 'LOSERS' | 'VOL' | 'AI' | 'DEFI' | 'L1' | 'GAMING' | 'MEME';
type ChartType = 'TV' | 'QUANT';
type SidebarTab = 'MARKET' | 'VOLUME' | 'TRADES' | 'BACKTEST' | 'INTEL' | 'PULLBACK' | 'MASTER' | 'CHAMPION' | 'CORR' | 'BOUNCES';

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
    // --- UI STATE (density, accent, lang, panel collapse/resize) ---
    const ui = useUiState();
    const t = useTranslation(ui.lang);

    const [tabs, setTabs] = useLocalStorage<ChartTab[]>('ziii_tabs', [{ id: '1', symbol: 'BTCUSDT', interval: '1h' }]);
    const [activeTabId, setActiveTabId] = useLocalStorage<string>('ziii_activeTab', '1');

    const [marketType, setMarketType] = useLocalStorage<MarketType>('ziii_marketType', 'CRYPTO');
    const [selectedExchange, setSelectedExchange] = useLocalStorage<ExchangeType>('ziii_exchange', 'BINANCE');

    // --- SCANNER MARKET FILTER (Binance/BingX × Spot/Perp) ---
    const [masterScanMarket, setMasterScanMarket] = useLocalStorage<ScannerMarket>('ziii_masterScanMarket', DEFAULT_SCANNER_MARKET);
    const [setupScanMarket, setSetupScanMarket] = useLocalStorage<ScannerMarket>('ziii_setupScanMarket', DEFAULT_SCANNER_MARKET);
    const [volumeScanMarket, setVolumeScanMarket] = useLocalStorage<ScannerMarket>('ziii_volumeScanMarket', DEFAULT_SCANNER_MARKET);
    const [scanMarketSymbols, setScanMarketSymbols] = useState<Record<string, string[]>>({});
    const [isLoadingExchange, setIsLoadingExchange] = useState(false);
    const [currentPrice, setCurrentPrice] = useState<number | null>(null);
    const [swingRows, setSwingRows] = useState<SwingRow[]>([]);

    const [isMobile, setIsMobile] = useState(window.innerWidth < 768);
    const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
    const [mobileTab, setMobileTab] = useState<'CHART' | 'LIST' | 'SETTINGS'>('CHART');
    const [chartType, setChartType] = useLocalStorage<ChartType>('ziii_chartType', 'TV');
    const [chartSplitView, setChartSplitView] = useState(false);
    const [mtfLayout, setMtfLayout] = useState(false);
    const [mtfTFs, setMtfTFs] = useLocalStorage<[string, string, string]>('ziii_mtf_tfs', ['15m', '1h', '4h']);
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
    const [showTradeHistory, setShowTradeHistory] = useState(true);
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
        if (newWidth >= 250 && newWidth <= 600) {
            ui.setWlWidth(newWidth);
        }
    }, [ui]);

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

    const swingLevels = useMemo<SwingLevel[]>(() => {
        const row = swingRows.find(r => r.symbol === activeTab?.symbol)
        if (!row) return []
        const entries = row.cells as Record<string, { type: string; pivotPrice: number; touches: number; score: number } | undefined>
        return Object.entries(entries)
            .filter(([, c]) => c && c.type !== 'NEUTRAL')
            .map(([tf, c]) => ({
                price: c!.pivotPrice,
                type: c!.type as 'TOP' | 'BOTTOM',
                tf,
                touches: c!.touches,
                score: c!.score,
            }))
    }, [swingRows, activeTab?.symbol])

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
    const [masterMinVolM, setMasterMinVolM] = useLocalStorage<number>('ziii_masterMinVol', 0);
    const [masterTopN, setMasterTopN] = useLocalStorage<number>('ziii_masterTopN', 0);
    const { ranks: mktCapRanks, loading: mktCapLoading, error: mktCapError, lastUpdated: mktCapUpdated, filterTopN, getMarketCap, refresh: refreshMktCap } = useMarketCapRanks();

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
    const filterMasterByVol = (syms: { symbol: string }[]) => {
        const minUsdt = masterMinVolM * 1_000_000;
        let result = syms;
        if (minUsdt > 0) {
            result = result.filter(item => {
                const wl = watchlist.find(w => w.symbol === item.symbol);
                if (!wl) return true;
                return parseFloat(wl.quoteVolume) >= minUsdt;
            });
        }
        if (masterTopN > 0) {
            result = filterTopN(result, masterTopN);
        }
        return result;
    };

    const [masterViewMode, setMasterViewMode] = useLocalStorage<'LIST' | 'MATRIX' | 'SWING' | 'CANDLE'>('ziii_masterView', 'LIST');
    const [masterSwingCombine, setMasterSwingCombine] = useState(false);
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
        const volKey = JSON.stringify(volumeScanMarket);
        let volSyms = scanMarketSymbols[volKey];
        if (!volSyms) {
            volSyms = await fetchScannerSymbols(volumeScanMarket);
            setScanMarketSymbols(prev => ({ ...prev, [volKey]: volSyms }));
        }
        const targets = volSyms.length > 0
            ? volSyms.map(s => ({ symbol: s, lastPrice: '0', priceChangePercent: '0', quoteVolume: '0', type: 'CRYPTO' as const, exchange: volumeScanMarket.exchange, sector: undefined }))
            : watchlist;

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
            default: return <span className={`${sNeutral} rounded-full bg-bg-active`} title="Neutro"></span>;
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
        <div className="flex flex-col h-screen font-sans bg-bg text-text overflow-hidden">

            {/* ── PRESET EDIT MODAL ── */}
            {editingPresetId && presetEditDraft && (() => {
                const pid = editingPresetId;
                const meta = PRESET_LABELS[pid];
                const draft = presetEditDraft;
                const upd = (patch: Partial<typeof draft>) => setPresetEditDraft({ ...draft, ...patch });
                const Toggle = ({ on, onToggle, label, sub, col }: { on: boolean; onToggle: () => void; label: string; sub?: string; col?: string }) => (
                    <div className="flex items-center justify-between">
                        <div><div className="text-[11px] text-text-muted font-black uppercase">{label}</div>{sub && <div className="text-[11px] text-text-dim">{sub}</div>}</div>
                        <button onClick={onToggle} className="text-[11px] font-black px-2 py-0.5 rounded border transition-all min-w-[36px]"
                            style={{ borderColor: on ? `${col ?? '#00E5FF'}60` : '#2a2e39', backgroundColor: on ? `${col ?? '#00E5FF'}20` : 'transparent', color: on ? (col ?? '#00E5FF') : '#555e6e' }}>
                            {on ? 'ON' : 'OFF'}
                        </button>
                    </div>
                );
                const Slider = ({ label, val, min, max, step, unit, color, onChange }: { label: string; val: number; min: number; max: number; step: number; unit?: string; color?: string; onChange: (v: number) => void }) => (
                    <div>
                        <div className="flex items-center justify-between mb-0.5">
                            <span className="text-[11px] text-text-muted font-black uppercase">{label}</span>
                            <span className="text-[11px] font-black" style={{ color: color ?? '#00E5FF' }}>{val}{unit ?? ''}</span>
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
                    runMaster(filterMasterByVol(watchlist), defaultCapital, saved.conv, saved.vol, saved.bb, saved.minRvol, filters);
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
                                        <div className="text-[11px] text-text-muted leading-snug max-w-[220px]">{meta.desc}</div>
                                    </div>
                                    <button onClick={closePresetEdit} className="ml-auto text-text-muted hover:text-white text-xl leading-none w-6 h-6 flex items-center justify-center">×</button>
                                </div>
                            </div>

                            {/* Scrollable content */}
                            <div className="overflow-y-auto px-5 py-4 flex flex-col gap-4" style={{ maxHeight: 'calc(90vh - 120px)', scrollbarWidth: 'thin', scrollbarColor: '#2a2e39 transparent' }}>

                                {/* CONFLUÊNCIA */}
                                <section>
                                    <div className="text-[11px] font-black uppercase tracking-widest text-text-muted mb-2 flex items-center gap-2">
                                        <span className="h-px flex-1 bg-bg-active"></span>
                                        Confluência de Timeframes
                                        <span className="h-px flex-1 bg-bg-active"></span>
                                    </div>
                                    <div className="flex gap-1.5">
                                        {([2, 3, 4] as const).map(v => (
                                            <button key={v} onClick={() => upd({ conv: v })}
                                                className="flex-1 py-2 rounded-lg border text-[11px] font-black transition-all"
                                                style={{ borderColor: draft.conv === v ? `${meta.color}60` : '#2a2e39', backgroundColor: draft.conv === v ? `${meta.color}20` : 'transparent', color: draft.conv === v ? meta.color : '#555e6e' }}>
                                                {v} TF
                                                <div className="text-[11px] font-normal opacity-70 mt-0.5">
                                                    {v === 2 ? 'Setup' : v === 3 ? 'Mestre' : 'Grand Mestre'}
                                                </div>
                                            </button>
                                        ))}
                                    </div>
                                </section>

                                {/* INDICADORES */}
                                <section>
                                    <div className="text-[11px] font-black uppercase tracking-widest text-text-muted mb-2 flex items-center gap-2">
                                        <span className="h-px flex-1 bg-bg-active"></span>
                                        Filtros de Indicadores
                                        <span className="h-px flex-1 bg-bg-active"></span>
                                    </div>
                                    <div className="flex flex-col gap-2.5 bg-[#0d0f16] rounded-xl p-3 border border-border-strong">

                                        {/* ADX */}
                                        <div className="flex flex-col gap-1.5">
                                            <div className="flex items-center justify-between">
                                                <div>
                                                    <span className="text-[11px] font-black text-white">ADX</span>
                                                    <span className="text-[11px] text-text-muted ml-1.5">Força da Tendência</span>
                                                </div>
                                                <button onClick={() => upd({ minAdx: draft.minAdx > 0 ? 0 : 20 })}
                                                    className="text-[11px] font-black px-2 py-0.5 rounded border transition-all"
                                                    style={{ borderColor: draft.minAdx > 0 ? '#C6FF0060' : '#2a2e39', backgroundColor: draft.minAdx > 0 ? '#C6FF0015' : 'transparent', color: draft.minAdx > 0 ? '#C6FF00' : '#555e6e' }}>
                                                    {draft.minAdx > 0 ? `≥ ${draft.minAdx}` : 'OFF'}
                                                </button>
                                            </div>
                                            {draft.minAdx > 0 && <Slider label="Mínimo ADX" val={draft.minAdx} min={10} max={50} step={1} color="#C6FF00" onChange={v => upd({ minAdx: v })} />}
                                        </div>

                                        <div className="h-px bg-bg-active" />

                                        {/* Didi */}
                                        <div className="flex flex-col gap-1.5">
                                            <div className="flex items-center justify-between">
                                                <div>
                                                    <span className="text-[11px] font-black text-white">Didi Index</span>
                                                    <span className="text-[11px] text-text-muted ml-1.5">Cruzamento recente</span>
                                                </div>
                                                <button onClick={() => upd({ requireDidi: !draft.requireDidi })}
                                                    className="text-[11px] font-black px-2 py-0.5 rounded border transition-all"
                                                    style={{ borderColor: draft.requireDidi ? '#FF980060' : '#2a2e39', backgroundColor: draft.requireDidi ? '#FF980015' : 'transparent', color: draft.requireDidi ? '#FF9800' : '#555e6e' }}>
                                                    {draft.requireDidi ? 'ON' : 'OFF'}
                                                </button>
                                            </div>
                                            {draft.requireDidi && <Slider label="Máx. candles desde cruzamento" val={draft.maxDidiAgo} min={1} max={15} step={1} unit="c" color="#FF9800" onChange={v => upd({ maxDidiAgo: v })} />}
                                        </div>

                                        <div className="h-px bg-bg-active" />

                                        {/* Bollinger Bands */}
                                        <div className="flex items-center justify-between">
                                            <div>
                                                <span className="text-[11px] font-black text-white">Bollinger Bands</span>
                                                <span className="text-[11px] text-text-muted ml-1.5">Exigir abertura das bandas</span>
                                            </div>
                                            <button onClick={() => upd({ requireBBOpen: !draft.requireBBOpen })}
                                                className="text-[11px] font-black px-2 py-0.5 rounded border transition-all"
                                                style={{ borderColor: draft.requireBBOpen ? '#00E5FF60' : '#2a2e39', backgroundColor: draft.requireBBOpen ? '#00E5FF15' : 'transparent', color: draft.requireBBOpen ? '#00E5FF' : '#555e6e' }}>
                                                {draft.requireBBOpen ? 'ON' : 'OFF'}
                                            </button>
                                        </div>

                                        <div className="h-px bg-bg-active" />

                                        {/* Stochastic */}
                                        <div className="flex flex-col gap-1.5">
                                            <div className="flex items-center justify-between">
                                                <div>
                                                    <span className="text-[11px] font-black text-white">Stochastic RSI</span>
                                                    <span className="text-[11px] text-text-muted ml-1.5">Zona de entrada %K</span>
                                                </div>
                                                <button onClick={() => upd({ stochBuyMax: draft.stochBuyMax < 100 ? 100 : 40, stochSellMin: draft.stochSellMin > 0 ? 0 : 60 })}
                                                    className="text-[11px] font-black px-2 py-0.5 rounded border transition-all"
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

                                        <div className="h-px bg-bg-active" />

                                        {/* RSI */}
                                        <div className="flex flex-col gap-1.5">
                                            <div className="flex items-center justify-between">
                                                <div>
                                                    <span className="text-[11px] font-black text-white">RSI</span>
                                                    <span className="text-[11px] text-text-muted ml-1.5">Zona de força / fraqueza</span>
                                                </div>
                                                <button onClick={() => upd({ rsiBuyMax: draft.rsiBuyMax < 100 ? 100 : 55, rsiSellMin: draft.rsiSellMin > 0 ? 0 : 45 })}
                                                    className="text-[11px] font-black px-2 py-0.5 rounded border transition-all"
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

                                        <div className="h-px bg-bg-active" />

                                        {/* RVOL convergência */}
                                        <div className="flex flex-col gap-1.5">
                                            <Slider label="RVOL mínimo por TF" val={draft.minRvolConv} min={1.0} max={4.0} step={0.1} unit="x" color="#00E5FF" onChange={v => upd({ minRvolConv: parseFloat(v.toFixed(1)) })} />
                                            <div className="text-[11px] text-text-dim">1.0 = sem filtro · 1.5 = acima da média · 2.5 = explosivo</div>
                                        </div>
                                    </div>
                                </section>

                                {/* VOL BOOST + BB PULLBACK */}
                                <section>
                                    <div className="text-[11px] font-black uppercase tracking-widest text-text-muted mb-2 flex items-center gap-2">
                                        <span className="h-px flex-1 bg-bg-active"></span>
                                        Modos Especiais
                                        <span className="h-px flex-1 bg-bg-active"></span>
                                    </div>
                                    <div className="flex flex-col gap-2 bg-[#0d0f16] rounded-xl p-3 border border-border-strong">
                                        <Toggle on={draft.vol} onToggle={() => upd({ vol: !draft.vol })} label="Volume Explosivo" sub="Incluir sinais por RVOL alto" col="#00E5FF" />
                                        {draft.vol && <Slider label="RVOL mínimo (boost)" val={draft.minRvol} min={1.0} max={5.0} step={0.1} unit="x" color="#00E5FF" onChange={v => upd({ minRvol: parseFloat(v.toFixed(1)) })} />}
                                        <div className="h-px bg-bg-active" />
                                        <Toggle on={draft.bb} onToggle={() => upd({ bb: !draft.bb })} label="Pullback na Banda (BB)" sub="Exige toque na Bollinger Band" col="#FF9800" />
                                    </div>
                                </section>
                            </div>

                            {/* Footer */}
                            <div className="px-5 py-3 border-t border-border-strong flex gap-2">
                                <button onClick={() => setPresetEditDraft({ ...DEFAULT_MASTER_PRESETS[pid] })}
                                    className="px-3 py-1.5 text-[11px] font-black uppercase rounded-lg border border-border-strong text-text-muted hover:text-white hover:border-[#787b86] transition-all">
                                    Reset
                                </button>
                                <button onClick={savePresetEdit}
                                    className="flex-1 py-1.5 text-[11px] font-black uppercase rounded-lg border transition-all"
                                    style={{ borderColor: `${meta.color}40`, backgroundColor: `${meta.color}12`, color: meta.color }}>
                                    Salvar
                                </button>
                                <button onClick={saveAndRun}
                                    className="flex-1 py-1.5 text-[11px] font-black uppercase rounded-lg transition-all text-black"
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

            {/* TOP HEADER BAR — novo design (desktop only) */}
            <header className="hidden md:flex h-16 shrink-0 items-stretch bg-bg-panel border-b border-border z-30">
                {/* Logo strip */}
                <div className="flex items-center gap-2.5 px-3.5 border-r border-border shrink-0" style={{ width: 188 }}>
                    <div className="w-7 h-7 flex items-center justify-center font-mono font-black text-sm rounded"
                        style={{ color: 'var(--accent)', border: '1px solid var(--accent-line)', boxShadow: '0 0 14px var(--accent-soft)' }}>z</div>
                    <div className="flex flex-col leading-tight">
                        <span className="font-black" style={{ fontSize: 'var(--t-sub)', letterSpacing: '-0.02em' }}>ziii</span>
                        <span className="cap" style={{ color: 'var(--accent)' }}>terminal de sinais</span>
                    </div>
                </div>

                {/* Symbol block */}
                {(() => {
                    const activeItem = watchlist.find(w => w.symbol === activeTab.symbol);
                    const ch = activeItem ? parseFloat(activeItem.priceChangePercent) : 0;
                    const priceColor = ch >= 0 ? 'var(--accent)' : 'var(--red)';
                    return (
                        <div className="flex items-center gap-4 px-5 border-r border-border shrink-0">
                            <div className="flex flex-col gap-0.5">
                                <div className="flex items-baseline gap-2">
                                    <span className="font-mono font-black" style={{ fontSize: 22, letterSpacing: '-0.01em' }}>{activeTab.symbol.replace('USDT', '')}</span>
                                    <span className="font-semibold" style={{ fontSize: 'var(--t-meta)', color: 'var(--text-dim)' }}>/USDT</span>
                                    {(() => {
                                        const mc = getMarketCap(activeTab.symbol.replace('USDT', ''));
                                        if (!mc) return null;
                                        return (
                                            <span title={`Market Cap: $${formatMarketCap(mc.marketCapUsd)}`}
                                                style={{ fontSize: 10, fontWeight: 800, color: 'var(--accent)', border: '1px solid var(--accent-line)', borderRadius: 4, padding: '1px 5px', letterSpacing: '0.04em', lineHeight: 1.4 }}>
                                                #{mc.rank}
                                            </span>
                                        );
                                    })()}
                                </div>
                                <div className="flex items-center gap-2">
                                    <span className="cap">binance spot+perp</span>
                                    {(() => {
                                        const mc = getMarketCap(activeTab.symbol.replace('USDT', ''));
                                        if (!mc) return null;
                                        return <span className="cap" style={{ color: 'var(--text-dim)' }}>MCap {formatMarketCap(mc.marketCapUsd)}</span>;
                                    })()}
                                </div>
                            </div>
                            <div className="flex flex-col items-end gap-1">
                                <span className="font-mono tabular-nums font-bold" style={{ fontSize: 'var(--t-hero)', color: priceColor, textShadow: ch >= 0 ? '0 0 18px var(--accent-soft)' : 'none', letterSpacing: '-0.02em' }}>
                                    {currentPrice ? currentPrice.toLocaleString(undefined, { minimumFractionDigits: currentPrice < 1 ? 4 : 2 }) : '---'}
                                </span>
                                <div className="flex items-baseline gap-2">
                                    <span className="font-mono tabular-nums font-semibold" style={{ fontSize: 'var(--t-meta)', color: priceColor }}>
                                        {ch >= 0 ? '+' : ''}{ch.toFixed(2)}%
                                    </span>
                                </div>
                            </div>
                        </div>
                    );
                })()}

                {/* KPI strip */}
                <div className="flex flex-1 items-stretch overflow-hidden">
                    {[
                        { label: t('kpi.vol24'), value: (() => { const a = watchlist.find(w => w.symbol === activeTab.symbol); return a ? formatLargeNumber(a.quoteVolume) : '---'; })(), sub: 'USDT' },
                        { label: t('kpi.funding'), value: '+0.018%', sub: '8h', color: 'var(--accent)' },
                        { label: t('kpi.oi_label'), value: '---', sub: '' },
                        { label: t('kpi.ls'), value: '---', sub: '', color: 'var(--accent)' },
                        { label: t('kpi.liq24'), value: '---', sub: '', color: 'var(--red)' },
                    ].map(kpi => (
                        <div key={kpi.label} className="flex flex-col justify-center gap-0.5 px-3.5 border-r border-border min-w-0">
                            <span className="cap truncate">{kpi.label}</span>
                            <span className="font-mono tabular-nums font-semibold truncate" style={{ fontSize: 'var(--t-strong)', color: kpi.color || 'var(--text)' }}>{kpi.value}</span>
                            {kpi.sub && <span className="font-mono" style={{ fontSize: 'var(--t-label)', color: 'var(--text-dim)' }}>{kpi.sub}</span>}
                        </div>
                    ))}
                </div>

                {/* Right: clock + controls */}
                <div className="flex items-center gap-3 px-3.5 shrink-0">
                    <CandleTimer interval={activeTab.interval} />
                    {/* Density toggle */}
                    <div className="flex rounded overflow-hidden border border-border">
                        {(['compact', 'normal', 'comfortable'] as const).map(d => (
                            <button key={d} onClick={() => ui.setDensity(d)}
                                className="px-2 py-1 transition-colors"
                                style={{ fontSize: 'var(--t-cap)', fontWeight: 700, textTransform: 'uppercase', background: ui.density === d ? 'var(--accent)' : 'transparent', color: ui.density === d ? 'var(--accent-text)' : 'var(--text-dim)' }}>
                                {d === 'compact' ? 'C' : d === 'normal' ? 'N' : 'O'}
                            </button>
                        ))}
                    </div>
                    {/* Lang toggle */}
                    <button onClick={() => ui.setLang(ui.lang === 'pt' ? 'en' : 'pt')}
                        className="px-2 py-1 rounded border border-border transition-colors hover:border-border-strong"
                        style={{ fontSize: 'var(--t-cap)', fontWeight: 700, color: 'var(--text-muted)' }}>
                        {ui.lang.toUpperCase()}
                    </button>
                    {/* Sound toggle */}
                    <button onClick={() => toggleSound()} title="Alertas Sonoros"
                        className="p-1.5 rounded transition-colors"
                        style={{ color: soundEnabled ? 'var(--accent)' : 'var(--text-muted)', background: soundEnabled ? 'var(--accent-soft)' : 'transparent' }}>
                        {soundEnabled ? (
                            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9" /></svg>
                        ) : (
                            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5.586 15H4a1 1 0 01-1-1v-4a1 1 0 011-1h1.586l4.707-4.707C10.923 3.663 12 4.109 12 5v14c0 .891-1.077 1.337-1.707.707L5.586 15z" /><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 14l2-2m0 0l2-2m-2 2l-2-2m2 2l2 2" /></svg>
                        )}
                    </button>
                    <button onClick={() => setShowRightPanel(!showRightPanel)}
                        className="p-1.5 rounded transition-colors"
                        style={{ color: showRightPanel ? 'var(--accent)' : 'var(--text-muted)' }}>
                        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h16" /></svg>
                    </button>
                </div>
            </header>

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
                        {/* --- LEFT DRAWING TOOLBAR (Hidden on mobile) — novo design --- */}
                        <aside className="hidden md:flex w-12 bg-bg-panel border-r border-border flex-col items-center py-2 gap-1 shrink-0 z-20 left-toolbar">
                            {Object.keys(Icons).map(tool => (
                                <button
                                    key={tool}
                                    onClick={() => setActiveTool(tool)}
                                    className="p-2 rounded transition-colors"
                                    style={{
                                        color: activeTool === tool ? 'var(--accent)' : 'var(--text-muted)',
                                        background: activeTool === tool ? 'var(--accent-soft)' : 'transparent',
                                    }}
                                    title={tool}
                                >
                                    {/* @ts-ignore */}
                                    {Icons[tool]()}
                                </button>
                            ))}
                        </aside>

                        {/* --- MAIN CHART AREA --- */}
                        <main className="flex-1 flex flex-col relative h-full min-w-0">

                            {/* ALERT TOAST NOTIFICATION — novo design */}
                            {showToast && alerts.length > 0 && (
                                <div className="absolute bottom-4 right-4 z-50 rounded-lg shadow-2xl p-4 w-72 animate-fade-in flex flex-col gap-1 cursor-pointer"
                                    style={{ background: 'var(--bg-elevated)', border: `1px solid ${alerts[0].type === 'BUY' ? 'var(--accent-line)' : 'rgba(164,123,255,0.3)'}`, borderLeft: `3px solid ${alerts[0].type === 'BUY' ? 'var(--accent)' : 'var(--purple)'}` }}
                                    onClick={() => handleOpenSymbol(alerts[0].symbol, alerts[0].timeframe !== 'MULTI' ? alerts[0].timeframe : '1h')}>
                                    <div className="flex justify-between items-start">
                                        <div className="flex items-center gap-2">
                                            <div className="p-1.5 rounded-full" style={{ background: alerts[0].type === 'BUY' ? 'var(--accent-soft)' : 'rgba(164,123,255,0.1)', color: alerts[0].type === 'BUY' ? 'var(--accent)' : 'var(--purple)' }}>
                                                {alerts[0].type === 'BUY' ? <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 7h8m0 0v8m0-8l-8 8-4-4-6 6" /></svg> : <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 17h8m0 0V9m0 8l-8-8-4 4-6-6" /></svg>}
                                            </div>
                                            <div>
                                                <h4 className="font-black text-text-bright" style={{ fontSize: 'var(--t-body)' }}>{alerts[0].symbol}</h4>
                                                <span className="font-mono" style={{ fontSize: 'var(--t-label)', color: 'var(--text-muted)' }}>{alerts[0].timeframe} · SCORE: {alerts[0].score}</span>
                                            </div>
                                        </div>
                                        <button onClick={(e) => { e.stopPropagation(); setShowToast(false); }} style={{ color: 'var(--text-muted)' }}><svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" /></svg></button>
                                    </div>
                                    <p style={{ fontSize: 'var(--t-label)', color: 'var(--text-muted)' }} className="mt-1">{alerts[0].message}</p>
                                </div>
                            )}

                            {/* QUICK TRADE FLOATING PANEL (ABSOLUTE) */}


                            {/* TABS HEADER — novo design */}
                            <div className="flex bg-bg border-b border-border overflow-x-auto custom-scrollbar pt-1 shrink-0 items-end pr-2"
                                style={{ background: 'var(--bg-panel)' }}>
                                {tabs.map(tab => (
                                    <div
                                        key={tab.id}
                                        onClick={() => setActiveTabId(tab.id)}
                                        className="group flex items-center gap-2 px-3 py-1.5 border-r border-border cursor-pointer transition-colors min-w-[110px] justify-between rounded-t mx-0.5"
                                        style={{
                                            background: activeTabId === tab.id ? 'var(--bg-surface)' : 'transparent',
                                            borderTop: `2px solid ${activeTabId === tab.id ? 'var(--accent)' : 'transparent'}`,
                                        }}
                                    >
                                        <div className="flex flex-col">
                                            <span className="font-bold" style={{ fontSize: 'var(--t-meta)', color: activeTabId === tab.id ? 'var(--accent)' : 'var(--text)' }}>{tab.symbol}</span>
                                            <span style={{ fontSize: 'var(--t-cap)', color: 'var(--text-dim)' }}>{tab.interval}</span>
                                        </div>
                                        <button
                                            onClick={(e) => handleCloseTab(e, tab.id)}
                                            className="opacity-0 group-hover:opacity-100 p-1 rounded-full transition-all"
                                            style={{ color: 'var(--text-muted)' }}
                                        >
                                            <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" /></svg>
                                        </button>
                                    </div>
                                ))}

                                {/* HEADER MATRIX DISPLAY (FOR ACTIVE SYMBOL) */}
                                {headerMatrix && activeTabId && tabs.find(t => t.id === activeTabId)?.symbol === headerMatrix.symbol && (
                                    <div className="ml-3 pb-1.5 flex items-center gap-3 animate-fade-in border-l border-border pl-3">
                                        {headerMatrix.loading ? (
                                            <div className="flex items-center gap-2">
                                                <span className="w-2 h-2 rounded-full animate-spin" style={{ border: '2px solid var(--cyan)', borderTopColor: 'transparent' }} />
                                                <span className="cap">Analisando...</span>
                                            </div>
                                        ) : (
                                            <>
                                                {['15m', '1h', '4h', '1d'].map((tf) => (
                                                    <div key={tf} className="flex flex-col items-center gap-0.5">
                                                        {/* @ts-ignore */}
                                                        {getMatrixIcon(headerMatrix.timeframes[tf], 'small')}
                                                        <span className="cap">{tf}</span>
                                                    </div>
                                                ))}
                                                <div className="flex flex-col items-end border-l border-border pl-2 ml-1">
                                                    <span className="font-mono font-black leading-none" style={{ fontSize: 'var(--t-meta)', color: headerMatrix.score >= 50 ? 'var(--accent)' : 'var(--text-muted)' }}>
                                                        {headerMatrix.score}
                                                    </span>
                                                    <span className="cap">SCORE</span>
                                                </div>
                                            </>
                                        )}
                                    </div>
                                )}

                                {/* VOLUME FLOW badge */}
                                {activeSymbolVol && activeSymbolVol.symbol === activeTab.symbol && !activeSymbolVol.loading && (
                                    <div className="ml-3 pb-1.5 flex items-center gap-2 animate-fade-in border-l border-border pl-3 hidden md:flex">
                                        <div className="flex flex-col">
                                            <span className="cap">VOL {activeTab.interval}</span>
                                            <span className="font-mono font-semibold" style={{ fontSize: 'var(--t-label)', color: activeSymbolVol.status === 'EXPLOSION' ? 'var(--accent)' : 'var(--text)' }}>
                                                {activeSymbolVol.rvol.toFixed(1)}x
                                            </span>
                                        </div>
                                    </div>
                                )}

                                {/* PRESSURE badge */}
                                {coinSentiment && coinSentiment.symbol === activeTab.symbol && (
                                    <div className="ml-3 pb-1.5 flex items-center gap-2 animate-fade-in border-l border-border pl-3 hidden md:flex">
                                        <div className="flex flex-col gap-0.5">
                                            <span className="cap">PRESSURE</span>
                                            <div className="w-20 h-1.5 rounded-full overflow-hidden flex" style={{ background: 'var(--bg-active)' }}>
                                                <div className="h-full" style={{ width: `${coinSentiment.buyPercentage}%`, background: 'var(--green)' }} />
                                                <div className="h-full" style={{ width: `${100 - coinSentiment.buyPercentage}%`, background: 'var(--red)' }} />
                                            </div>
                                        </div>
                                        <span className="font-semibold" style={{ fontSize: 'var(--t-label)', color: coinSentiment.buyPercentage > 50 ? 'var(--green)' : 'var(--red)' }}>
                                            {coinSentiment.buyPercentage > 50 ? t('pressure.bulls') : t('pressure.bears')}
                                        </span>
                                    </div>
                                )}

                                <div className="flex items-center px-2 ml-auto gap-2">
                                    <div className="p-1.5 rounded cursor-pointer transition-colors" onClick={() => setShowRightPanel(true)}>
                                        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" style={{ color: 'var(--text-muted)' }}><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" /></svg>
                                    </div>
                                </div>
                            </div>

                            {/* CONTROLS BAR — novo design */}
                            <header className="bg-bg-surface border-b border-border flex items-center justify-between px-2 shrink-0 z-10 py-1 gap-2">
                                <div className="flex items-center gap-2 overflow-x-auto custom-scrollbar w-full pb-0.5">
                                    {/* TF selector */}
                                    <div className="flex rounded overflow-hidden border border-border bg-bg-panel">
                                        {intervals.map(int => (
                                            <button key={int} onClick={() => updateActiveTabInterval(int)}
                                                className="px-2 py-0.5 transition-colors font-mono font-bold"
                                                style={{
                                                    fontSize: 'var(--t-label)',
                                                    background: activeTab.interval === int ? 'var(--accent)' : 'transparent',
                                                    color: activeTab.interval === int ? 'var(--accent-text)' : 'var(--text-muted)',
                                                }}>
                                                {int}
                                            </button>
                                        ))}
                                    </div>
                                    <div className="h-4 w-px bg-border" />
                                    {/* Indicator dropdown */}
                                    {(() => {
                                        const IND_LIST = [
                                            { id: 'Didi',  label: 'Agulhada',  short: 'DDI', color: 'var(--cyan)' },
                                            { id: 'ADX',   label: 'ADX + DI',  short: 'ADX', color: 'var(--text)' },
                                            { id: 'TRIX',  label: 'TRIX',      short: 'TRX', color: 'var(--purple)' },
                                            { id: 'STOCH', label: 'Stoch RSI', short: 'STK', color: 'var(--accent)' },
                                            { id: 'RSI',   label: 'IFR (RSI)', short: 'RSI', color: 'var(--red)' },
                                            { id: 'OBV',   label: 'OBV',       short: 'OBV', color: '#FFFF00' },
                                            { id: 'BB',    label: 'Bandas BB', short: 'BB',  color: 'var(--blue)' },
                                            { id: 'EMA20', label: 'Médias',    short: 'EMA', color: 'var(--amber)' },
                                        ];
                                        const activeInds = IND_LIST.filter(i => visibleIndicators.has(i.id));
                                        const signalInds = IND_LIST.filter(i => indicatorStates[i.id] && indicatorStates[i.id] !== 'NEUTRAL');
                                        return (
                                            <div className="flex items-center gap-1.5">
                                                <button
                                                    onClick={(e) => {
                                                        const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
                                                        setIndBtnPos({ left: rect.left, bottom: rect.bottom });
                                                        setShowIndicatorDropdown(v => !v);
                                                    }}
                                                    className="flex items-center gap-1.5 px-2 py-1 rounded border transition-all"
                                                    style={{
                                                        fontSize: 'var(--t-cap)',
                                                        fontWeight: 700,
                                                        borderColor: showIndicatorDropdown ? 'var(--accent-line)' : 'var(--border)',
                                                        background: showIndicatorDropdown ? 'var(--accent-soft)' : 'transparent',
                                                        color: showIndicatorDropdown ? 'var(--accent)' : 'var(--text-dim)',
                                                    }}>
                                                    <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><polyline points="22 12 18 12 15 21 9 3 6 12 2 12"/></svg>
                                                    <span className="hidden sm:inline uppercase tracking-wide">IND</span>
                                                    {activeInds.length > 0 && (
                                                        <span className="rounded-full text-[11px] font-black w-3.5 h-3.5 flex items-center justify-center leading-none"
                                                            style={{ background: 'var(--accent)', color: 'var(--accent-text)' }}>
                                                            {activeInds.length}
                                                        </span>
                                                    )}
                                                </button>
                                                {signalInds.map(i => (
                                                    <span key={i.id} title={`${i.short}: ${indicatorStates[i.id]}`}
                                                        className="w-1.5 h-1.5 rounded-full"
                                                        style={{ background: indicatorStates[i.id] === 'BUY' ? 'var(--accent)' : 'var(--purple)', boxShadow: `0 0 4px ${indicatorStates[i.id] === 'BUY' ? 'var(--accent)' : 'var(--purple)'}` }} />
                                                ))}
                                                {showIndicatorDropdown && indBtnPos && (
                                                    <>
                                                        <div className="fixed inset-0 z-40" onClick={() => setShowIndicatorDropdown(false)} />
                                                        <div className="fixed z-50 rounded-lg shadow-2xl p-2 w-52"
                                                            style={{ top: indBtnPos.bottom + 6, left: indBtnPos.left, minWidth: 200, background: 'var(--bg-elevated)', border: '1px solid var(--border-strong)' }}>
                                                            <div className="cap mb-2 px-1">{t('chart.indicators')}</div>
                                                            <div className="flex flex-col gap-0.5">
                                                                {IND_LIST.map(ind => {
                                                                    const isOn = visibleIndicators.has(ind.id);
                                                                    const sig = indicatorStates[ind.id];
                                                                    const hasSig = sig && sig !== 'NEUTRAL';
                                                                    return (
                                                                        <button key={ind.id} onClick={() => toggleIndicator(ind.id)}
                                                                            className="flex items-center gap-2 px-2.5 py-1.5 rounded-md transition-all text-left"
                                                                            style={{ background: isOn ? 'var(--bg-active)' : 'transparent' }}>
                                                                            <span className="w-2 h-2 rounded-sm flex-shrink-0 transition-all"
                                                                                style={{ background: isOn ? ind.color : 'var(--text-faint)' }} />
                                                                            <span className="flex-1 font-semibold" style={{ fontSize: 'var(--t-label)', color: isOn ? 'var(--text)' : 'var(--text-dim)' }}>{ind.label}</span>
                                                                            <span className="font-bold px-1 rounded" style={{ fontSize: 'var(--t-cap)', color: ind.color, opacity: isOn ? 0.7 : 0.3 }}>{ind.short}</span>
                                                                            {hasSig && (
                                                                                <span className="w-1.5 h-1.5 rounded-full flex-shrink-0"
                                                                                    style={{ background: sig === 'BUY' ? 'var(--accent)' : 'var(--purple)' }} />
                                                                            )}
                                                                        </button>
                                                                    );
                                                                })}
                                                            </div>
                                                            <div className="mt-2 pt-2 border-t border-border flex gap-1.5 px-1">
                                                                <button onClick={() => { IND_LIST.forEach(i => { if (!visibleIndicators.has(i.id)) toggleIndicator(i.id); }); setShowIndicatorDropdown(false); }}
                                                                    className="flex-1 py-1 rounded transition-all"
                                                                    style={{ fontSize: 'var(--t-cap)', background: 'var(--bg-active)', color: 'var(--text-muted)' }}>
                                                                    Todos ON
                                                                </button>
                                                                <button onClick={() => { IND_LIST.forEach(i => { if (visibleIndicators.has(i.id)) toggleIndicator(i.id); }); setShowIndicatorDropdown(false); }}
                                                                    className="flex-1 py-1 rounded transition-all"
                                                                    style={{ fontSize: 'var(--t-cap)', background: 'var(--bg-active)', color: 'var(--text-muted)' }}>
                                                                    Limpar
                                                                </button>
                                                            </div>
                                                        </div>
                                                    </>
                                                )}
                                            </div>
                                        );
                                    })()}

                                    {/* TOGGLE TRADE LINES */}
                                    <button
                                        onClick={() => setShowTradeLines(v => !v)}
                                        title={showTradeLines ? 'Ocultar operações no gráfico' : 'Mostrar operações no gráfico'}
                                        className="flex items-center gap-1 px-2 py-1 rounded border transition-all shrink-0"
                                        style={{
                                            fontSize: 'var(--t-cap)',
                                            fontWeight: 700,
                                            borderColor: showTradeLines ? 'rgba(0,192,138,0.4)' : 'var(--border)',
                                            background: showTradeLines ? 'var(--green-soft)' : 'transparent',
                                            color: showTradeLines ? 'var(--green)' : 'var(--text-dim)',
                                        }}>
                                        <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                                            {showTradeLines ? <><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></> : <><path d="M17.94 17.94A10.07 10.07 0 0112 20c-7 0-11-8-11-8a18.45 18.45 0 015.06-5.94"/><path d="M9.9 4.24A9.12 9.12 0 0112 4c7 0 11 8 11 8a18.5 18.5 0 01-2.16 3.19"/><line x1="1" y1="1" x2="23" y2="23"/></>}
                                        </svg>
                                        <span className="hidden sm:inline uppercase tracking-wide">OPS</span>
                                        {openTrades.length > 0 && (
                                            <span className="rounded-full text-[11px] font-black w-3.5 h-3.5 flex items-center justify-center leading-none"
                                                style={{ background: showTradeLines ? 'var(--green)' : 'var(--bg-active)', color: showTradeLines ? 'var(--bg)' : 'var(--text-dim)' }}>
                                                {openTrades.length > 9 ? '9+' : openTrades.length}
                                            </span>
                                        )}
                                    </button>

                                    {/* TOGGLE HISTÓRICO DE TRADES */}
                                    {closedTrades.length > 0 && (
                                        <button
                                            onClick={() => setShowTradeHistory(v => !v)}
                                            title={showTradeHistory ? 'Ocultar histórico de operações' : 'Mostrar histórico de operações'}
                                            className="flex items-center gap-1 px-2 py-1 rounded border transition-all shrink-0"
                                            style={{
                                                fontSize: 'var(--t-cap)',
                                                fontWeight: 700,
                                                borderColor: showTradeHistory ? 'rgba(198,255,0,0.4)' : 'var(--border)',
                                                background: showTradeHistory ? 'rgba(198,255,0,0.08)' : 'transparent',
                                                color: showTradeHistory ? 'var(--accent)' : 'var(--text-dim)',
                                            }}>
                                            <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                                                {showTradeHistory
                                                    ? <><polyline points="1 4 1 10 7 10"/><path d="M3.51 15a9 9 0 1 0 .49-3.51"/></>
                                                    : <><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></>}
                                            </svg>
                                            <span className="hidden sm:inline uppercase tracking-wide">HIST</span>
                                            <span className="rounded-full text-[11px] font-black w-3.5 h-3.5 flex items-center justify-center leading-none"
                                                style={{ background: showTradeHistory ? 'var(--accent)' : 'var(--bg-active)', color: showTradeHistory ? '#000' : 'var(--text-dim)' }}>
                                                {closedTrades.length > 9 ? '9+' : closedTrades.length}
                                            </span>
                                        </button>
                                    )}
                                </div>

                                <div className="flex items-center gap-2 pl-2 border-l border-border shrink-0">
                                    <div className="font-mono mr-2 hidden md:block">
                                        <span className="font-bold tabular-nums" style={{ fontSize: 'var(--t-body)', color: currentPrice ? 'var(--accent)' : 'var(--text)' }}>
                                            {currentPrice ? currentPrice.toFixed(2) : '---'}
                                        </span>
                                    </div>
                                    {currentPrice > 0 && (
                                        <>
                                            <button
                                                onClick={() => { addTrade(activeTab.symbol, 'BUY', currentPrice, activeTab.interval, 50, currentPrice * 0.015, defaultLeverage, defaultCapital); }}
                                                className="font-bold px-2 py-1 rounded border transition-colors whitespace-nowrap"
                                                style={{ fontSize: 'var(--t-label)', background: 'var(--green-soft)', color: 'var(--green)', borderColor: 'rgba(0,192,138,0.3)' }}>
                                                ▲ BUY
                                            </button>
                                            <button
                                                onClick={() => { addTrade(activeTab.symbol, 'SELL', currentPrice, activeTab.interval, 50, currentPrice * 0.015, defaultLeverage, defaultCapital); }}
                                                className="font-bold px-2 py-1 rounded border transition-colors whitespace-nowrap"
                                                style={{ fontSize: 'var(--t-label)', background: 'var(--red-soft)', color: 'var(--red)', borderColor: 'rgba(255,77,109,0.3)' }}>
                                                ▼ SELL
                                            </button>
                                        </>
                                    )}
                                    {/* Layout: Split (indicadores) */}
                                    <button
                                        onClick={() => { setChartSplitView(v => !v); setMtfLayout(false); }}
                                        title="Split view — gráfico + indicadores"
                                        className="p-1.5 rounded transition-colors border"
                                        style={{ color: chartSplitView && !mtfLayout ? 'var(--accent)' : 'var(--text-muted)', borderColor: chartSplitView && !mtfLayout ? 'var(--accent-line)' : 'transparent', background: chartSplitView && !mtfLayout ? 'var(--accent-soft)' : 'transparent' }}>
                                        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 3H5a2 2 0 00-2 2v14a2 2 0 002 2h4M15 3h4a2 2 0 012 2v14a2 2 0 01-2 2h-4M12 3v18" />
                                        </svg>
                                    </button>
                                    {/* Layout: 3 Timeframes (ativa splitView automaticamente) */}
                                    <button
                                        onClick={() => {
                                            const next = !mtfLayout;
                                            setMtfLayout(next);
                                            setChartSplitView(next); // 3TF sempre usa split
                                        }}
                                        title="Multi-Timeframe — 3 TFs à esquerda + indicadores à direita"
                                        className="p-1.5 rounded transition-colors border text-[11px] font-black"
                                        style={{ color: mtfLayout ? '#c084fc' : 'var(--text-muted)', borderColor: mtfLayout ? 'rgba(192,132,252,0.4)' : 'transparent', background: mtfLayout ? 'rgba(192,132,252,0.12)' : 'transparent' }}>
                                        3TF
                                    </button>
                                    <button
                                        onClick={() => setShowLiquidations(v => !v)}
                                        title="Liquidações"
                                        className="p-1.5 rounded transition-colors border font-bold"
                                        style={{ fontSize: 'var(--t-label)', color: showLiquidations ? 'var(--red)' : 'var(--text-muted)', borderColor: showLiquidations ? 'rgba(255,77,109,0.3)' : 'transparent', background: showLiquidations ? 'var(--red-soft)' : 'transparent' }}>
                                        LIQ
                                    </button>
                                </div>
                            </header>
                            {/* CHART */}
                            <div className="flex-1 relative bg-bg overflow-hidden">
                                {chartType === 'TV' ? (
                                    <Chart
                                        symbol={activeTab.symbol}
                                        interval={activeTab.interval}
                                        visibleIndicators={visibleIndicators}
                                        onSignalsUpdate={setLiveSignals}
                                        onPriceUpdate={(p) => { setCurrentPrice(p); updateSignalPrice(activeTab.symbol, p); }}
                                        openTrades={openTrades}
                                        closedTrades={showTradeHistory ? closedTrades : []}
                                        onUpdateTrade={updateSLTP}
                                        splitView={chartSplitView}
                                        focusTimestamp={focusTimestamp}
                                        championMarkers={championMarkers}
                                        showTradeLines={showTradeLines}
                                        swingLevels={swingLevels}
                                        mtfMode={mtfLayout}
                                        mtfTFs={mtfTFs}
                                        onMtfTFChange={(i, tf) => {
                                            const next = [...mtfTFs] as [string, string, string];
                                            next[i] = tf;
                                            setMtfTFs(next);
                                        }}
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
                                        closedTrades={showTradeHistory ? closedTrades : []}
                                    />
                                )}
                            </div>
                        </main>

                        {/* --- RIGHT SIDEBAR — novo design com collapse + resize --- */}
                        <aside 
                            className={`bg-bg-panel border-l border-border flex flex-col transition-all duration-300 absolute md:relative right-0 h-full overflow-hidden z-20 shadow-2xl md:shadow-none ${showRightPanel ? 'translate-x-0' : 'translate-x-full md:hidden'}`}
                            style={{ width: isMobile ? '100%' : (ui.wlCollapsed ? 32 : `${ui.wlWidth}px`) }}
                        >
                            {/* RESIZER HANDLE — novo design */}
                            {!isMobile && showRightPanel && !ui.wlCollapsed && (
                                <div 
                                    className="absolute left-0 top-0 bottom-0 w-1.5 bg-transparent hover:bg-[var(--accent-line)] cursor-col-resize z-30 transition-colors group"
                                    onMouseDown={handleSidebarMouseDown}
                                >
                                    <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-0.5 h-10 rounded-full transition-colors"
                                        style={{ background: 'var(--border-strong)' }} />
                                </div>
                            )}

                            {/* --- MARKET MOOD COMPACT (novo design) --- */}
                            <div className="px-3 py-2 bg-bg-panel border-b border-border shrink-0">
                                {globalSentiment ? (() => {
                                    const score = parseInt(globalSentiment.value);
                                    const scoreColor = score <= 24 ? 'var(--red)' : score <= 49 ? 'var(--amber)' : score <= 74 ? 'var(--green)' : 'var(--accent)';
                                    const hist = globalSentiment.history || [];
                                    const yesterday = hist[1];
                                    const avg7 = hist.slice(0, 7).length ? hist.slice(0, 7).reduce((s: number, h: {value: string}) => s + parseInt(h.value), 0) / hist.slice(0, 7).length : 0;
                                    const W = 220, H = 16;
                                    const vals = [...hist].reverse().map((h: {value: string}) => parseInt(h.value));
                                    const sparkPoints = vals.map((v, i) => {
                                        const x = vals.length < 2 ? W / 2 : (i / (vals.length - 1)) * W;
                                        const y = H - 1 - ((v / 100) * (H - 2));
                                        return `${x.toFixed(1)},${y.toFixed(1)}`;
                                    }).join(' ');
                                    return (
                                        <div className="flex items-center gap-3">
                                            <div className="flex items-baseline gap-1.5 shrink-0">
                                                <span className="font-mono tabular-nums font-bold leading-none" style={{ fontSize: 'var(--t-h)', color: scoreColor }}>{score}</span>
                                                <span className="cap" style={{ color: scoreColor }}>{globalSentiment.value_classification}</span>
                                            </div>
                                            <div className="flex-1 relative h-1.5 rounded-full overflow-hidden" style={{ background: 'linear-gradient(to right, var(--red) 0%, var(--amber) 25%, #ffeb3b 48%, var(--green) 55%, var(--accent) 100%)' }}>
                                                <div className="absolute top-0 bottom-0 right-0" style={{ left: `${score}%`, background: 'var(--bg-panel)', opacity: 0.6 }} />
                                                <div className="absolute top-1/2 -translate-y-1/2 w-1 h-3 bg-white rounded-sm shadow-lg" style={{ left: `calc(${score}% - 2px)` }} />
                                            </div>
                                            {trendInfo && (
                                                <div className="flex items-center gap-1 shrink-0">
                                                    <span className="cap" style={{ color: 'var(--cyan)' }}>HOT</span>
                                                    <span className="font-semibold text-text-bright" style={{ fontSize: 'var(--t-label)' }}>{trendInfo.hotSector}</span>
                                                    <span className="font-semibold" style={{ fontSize: 'var(--t-label)', color: trendInfo.hotSectorChange >= 0 ? 'var(--green)' : 'var(--red)' }}>{trendInfo.hotSectorChange > 0 ? '+' : ''}{trendInfo.hotSectorChange.toFixed(1)}%</span>
                                                </div>
                                            )}
                                            {vals.length > 1 && (
                                                <div className="flex items-center gap-2 shrink-0">
                                                    <svg width="60" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" style={{ height: 12 }}>
                                                        <polyline points={sparkPoints} fill="none" stroke={scoreColor} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
                                                    </svg>
                                                    <div className="flex items-center gap-2 shrink-0" style={{ fontSize: 'var(--t-label)', color: 'var(--text-muted)' }}>
                                                        {yesterday && <span>D:<span className="font-bold ml-0.5 text-text">{yesterday.value}</span></span>}
                                                        <span>7d:<span className="font-bold ml-0.5 text-text">{avg7.toFixed(0)}</span></span>
                                                    </div>
                                                </div>
                                            )}
                                        </div>
                                    );
                                })() : (
                                    <div className="flex items-center gap-2 py-1">
                                        <span className="cap">MARKET MOOD</span>
                                        <div className="flex-1 h-px bg-border" />
                                    </div>
                                )}
                            </div>

                            {/* SIDEBAR TABS — novo design */}
                            <div className="flex flex-wrap border-b border-border bg-bg-panel shrink-0">
                                {[
                                    { id: 'MARKET',   label: t('nav.watchlist'), color: 'var(--blue)' },
                                    { id: 'PULLBACK', label: t('nav.setup'),      color: 'var(--amber)' },
                                    { id: 'MASTER',   label: t('nav.master'),    color: 'var(--purple)' },
                                    { id: 'BOUNCES',  label: 'CUDIMUSKITO',      color: '#c084fc' },
                                    { id: 'TRADES',   label: t('nav.trades'),    color: 'var(--green)', badge: openTrades.length },
                                    { id: 'CORR',     label: t('nav.corr'),      color: 'var(--accent)' },
                                    { id: 'VOLUME',   label: t('nav.volume'),    color: 'var(--text)' },
                                    { id: 'BACKTEST', label: t('nav.lab'),       color: 'var(--accent)' },
                                    { id: 'INTEL',    label: t('nav.intel'),     color: 'var(--cyan)' },
                                    { id: 'CHAMPION', label: t('nav.champion'),  color: 'var(--purple)' },
                                ].map(tab => (
                                    <button
                                        key={tab.id}
                                        onClick={() => { setSidebarTab(tab.id as SidebarTab); if (tab.id === 'INTEL') getDNA(activeTab.symbol); }}
                                        className="relative py-1.5 px-2 border-b-2 transition-all duration-150"
                                        style={{
                                            fontSize: 'var(--t-cap)',
                                            fontWeight: 700,
                                            letterSpacing: '0.06em',
                                            textTransform: 'uppercase',
                                            borderBottomColor: sidebarTab === tab.id ? tab.color : 'transparent',
                                            color: sidebarTab === tab.id ? tab.color : 'var(--text-dim)',
                                            background: sidebarTab === tab.id ? `color-mix(in srgb, ${tab.color} 8%, transparent)` : 'transparent',
                                        }}
                                    >
                                        {tab.label}
                                        {tab.badge != null && tab.badge > 0 && (
                                            <span className="absolute top-0.5 right-0.5 w-3 h-3 text-[11px] rounded-full inline-flex items-center justify-center font-black"
                                                style={{ background: 'var(--green)', color: 'var(--bg)' }}>
                                                {tab.badge > 9 ? '9+' : tab.badge}
                                            </span>
                                        )}
                                    </button>
                                ))}
                            </div>

                            <div className="flex-1 min-h-0 overflow-hidden flex flex-col bg-bg">

                                {/* WATCHLIST WITH SECTOR TABS */}
                                {sidebarTab === 'MARKET' && (
                                    <div className="flex flex-col h-full min-h-0 animate-fade-in">
                                        {/* EXCHANGE SELECTOR */}
                                        <div className="p-1.5 border-b border-border bg-bg-panel/50 shrink-0">
                                            <ExchangeSelector
                                                selectedExchange={selectedExchange}
                                                onExchangeChange={setSelectedExchange}
                                                isLoading={isLoadingExchange}
                                            />
                                        </div>

                                        {/* SECTOR TABS */}
                                        <div className="flex overflow-x-auto no-scrollbar px-2 py-1.5 gap-1 border-b border-border shrink-0 bg-bg-panel">
                                            {['ALL', 'AI', 'DEFI', 'L1', 'GAMING', 'MEME'].map(f => (
                                                <button
                                                    key={f}
                                                    onClick={() => setWatchlistFilter(f as WatchlistFilter)}
                                                    className="px-2 py-0.5 rounded whitespace-nowrap transition-all border"
                                                    style={{
                                                        fontSize: 'var(--t-cap)',
                                                        fontWeight: 700,
                                                        textTransform: 'uppercase',
                                                        background: watchlistFilter === f ? 'var(--blue)' : 'transparent',
                                                        color: watchlistFilter === f ? '#fff' : 'var(--text-dim)',
                                                        borderColor: watchlistFilter === f ? 'var(--blue)' : 'var(--border)',
                                                    }}>
                                                    {f}
                                                </button>
                                            ))}
                                        </div>

                                        <div className="px-2 py-1.5 border-b border-border shrink-0 bg-bg-panel">
                                            <div className="relative flex items-center gap-2 px-2.5 rounded"
                                                style={{ height: 'var(--field-h)', background: 'var(--bg-surface)', border: '1px solid var(--border)' }}>
                                                <svg className="w-3 h-3 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" style={{ color: 'var(--text-dim)' }}><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" /></svg>
                                                <input type="text" placeholder={t('wl.search')} value={searchTerm} onChange={e => setSearchTerm(e.target.value)}
                                                    className="flex-1 bg-transparent border-none outline-none"
                                                    style={{ fontSize: 'var(--t-meta)', color: 'var(--text)' }}
                                                />
                                                <span className="font-mono shrink-0" style={{ fontSize: 'var(--t-label)', color: 'var(--text-dim)' }}>{filteredWatchlist.length} {t('wl.pairs')}</span>
                                            </div>
                                        </div>
                                        <div className="flex-1 overflow-y-auto custom-scrollbar p-2 flex flex-col gap-1">
                                            {filteredWatchlist.map(item => {
                                                const change = parseFloat(item.priceChangePercent);
                                                const volumeData = activeVolumeCards[item.symbol];
                                                const openTrade = openTrades.find(t => t.symbol === item.symbol && t.status === 'OPEN');
                                                const isActive = activeTab.symbol === item.symbol;
                                                const tone = change >= 0 ? 'var(--accent)' : 'var(--red)';
                                                return (
                                                    <React.Fragment key={item.symbol}>
                                                        <div
                                                            onClick={() => handleOpenSymbol(item.symbol)}
                                                            onContextMenu={(e) => handleContextMenu(e, item.symbol)}
                                                            className="cursor-pointer transition-all group"
                                                            style={{
                                                                display: 'grid',
                                                                gridTemplateColumns: '1fr auto',
                                                                gap: '4px 10px',
                                                                padding: '8px 10px',
                                                                background: isActive ? 'var(--accent-soft)' : 'var(--bg-surface)',
                                                                border: `1px solid ${isActive ? 'var(--accent-line)' : 'var(--border)'}`,
                                                                borderRadius: 'var(--r)',
                                                            }}>
                                                            <div className="flex items-center gap-1.5">
                                                                <span className="font-mono font-bold" style={{ fontSize: 'var(--t-body)', color: isActive ? 'var(--accent)' : 'var(--text)' }}>{item.symbol.replace('USDT', '')}</span>
                                                                {item.sector && item.sector !== 'OTHER' && (
                                                                    <span className="font-semibold px-1 rounded" style={{ fontSize: 'var(--t-cap)', background: 'var(--bg-elevated)', color: 'var(--text-dim)', border: '1px solid var(--border)' }}>{item.sector}</span>
                                                                )}
                                                            </div>
                                                            <span className="font-mono tabular-nums font-bold" style={{ fontSize: 'var(--t-body)', color: tone }}>
                                                                {change >= 0 ? '+' : ''}{change.toFixed(2)}%
                                                            </span>
                                                            <div className="flex items-center gap-1.5">
                                                                <span className="font-mono tabular-nums" style={{ fontSize: 'var(--t-label)', color: 'var(--text-muted)' }}>
                                                                    ${parseFloat(item.lastPrice).toLocaleString(undefined, { minimumFractionDigits: parseFloat(item.lastPrice) < 1 ? 4 : 2 })}
                                                                </span>
                                                                {openTrade && (
                                                                    <span className="font-bold px-1.5 py-0.5 rounded" style={{ fontSize: 'var(--t-cap)', color: openTrade.pnlPercent >= 0 ? 'var(--green)' : 'var(--red)', background: openTrade.pnlPercent >= 0 ? 'var(--green-soft)' : 'var(--red-soft)', border: `1px solid ${openTrade.pnlPercent >= 0 ? 'rgba(0,192,138,0.25)' : 'rgba(255,77,109,0.25)'}` }}>
                                                                        {openTrade.type === 'BUY' ? '▲' : '▼'} {openTrade.pnlPercent >= 0 ? '+' : ''}{openTrade.pnlPercent.toFixed(1)}%
                                                                    </span>
                                                                )}
                                                            </div>
                                                            <span className="font-mono" style={{ fontSize: 'var(--t-label)', color: 'var(--text-dim)' }}>
                                                                {formatLargeNumber(item.quoteVolume)}
                                                            </span>
                                                        </div>

                                                        {/* INLINE VOLUME EXPANSION */}
                                                        {volumeData && (
                                                            <div className="animate-fade-in p-2 rounded" style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border-strong)' }}>
                                                                {volumeData.loading ? (
                                                                    <div className="flex justify-center items-center py-2 gap-2">
                                                                        <span className="w-4 h-4 rounded-full animate-spin" style={{ border: '2px solid var(--text-muted)', borderTopColor: 'transparent' }} />
                                                                        <span className="cap">Analisando Fluxo...</span>
                                                                    </div>
                                                                ) : (
                                                                    <div className="flex flex-col gap-1.5">
                                                                        <div className="flex justify-between items-center">
                                                                            <span className="cap">Status Fluxo</span>
                                                                            <span className="font-mono font-bold" style={{ fontSize: 'var(--t-label)', color: volumeData.status === 'EXPLOSION' ? 'var(--accent)' : 'var(--text)' }}>{volumeData.status}</span>
                                                                        </div>
                                                                        <div className="w-full h-1.5 rounded-full overflow-hidden flex" style={{ background: 'var(--bg-active)' }}>
                                                                            <div className="h-full" style={{ width: `${Math.min(volumeData.rvol * 25, 100)}%`, background: volumeData.rvol > 1 ? 'var(--accent)' : 'var(--purple)' }} />
                                                                        </div>
                                                                        <div className="flex justify-between" style={{ fontSize: 'var(--t-label)', color: 'var(--text-muted)' }}>
                                                                            <span>Avg: {formatLargeNumber(volumeData.avgVol)}</span>
                                                                            <span className="font-mono font-bold" style={{ color: 'var(--accent)' }}>{volumeData.rvol.toFixed(2)}x</span>
                                                                        </div>
                                                                    </div>
                                                                )}
                                                            </div>
                                                        )}
                                                    </React.Fragment>
                                                );
                                            })}
                                        </div>
                                    </div>
                                )}

                                {/* ─── AGULHADA BB PULLBACK TAB ─────────────────────────────── */}
                                {sidebarTab === 'PULLBACK' && (
                                    <div className="flex flex-col h-full min-h-0 animate-fade-in bg-bg-panel">

                                {/* Header */}
                                        <div className="shrink-0 px-3 py-2 border-b border-border bg-bg-surface">
                                            <div className="flex items-center justify-between gap-2">
                                                <div className="flex items-center gap-1.5">
                                                    <span className="w-1 h-2.5 bg-[#FF9800] rounded-full"></span>
                                                    <span className="text-[11px] text-white font-black uppercase">Pullback</span>
                                                    <span className="text-[11px] text-text-dim font-bold hidden sm:inline">Didi + BB</span>
                                                </div>
                                                <div className="flex items-center gap-1.5">
                                                    <select
                                                        value={pullbackTF}
                                                        onChange={e => setPullbackTF(e.target.value)}
                                                        disabled={isPullbackRunning}
                                                        className="bg-bg-panel border border-border-strong text-[11px] rounded px-1 py-0.5 text-white focus:border-[#FF9800] outline-none disabled:opacity-50 font-bold"
                                                    >
                                                        {['5m','15m','1h','4h'].map(tf => <option key={tf} value={tf}>{tf}</option>)}
                                                    </select>
                                                    <button
                                                        onClick={async () => {
                                                            const key = JSON.stringify(setupScanMarket);
                                                            let syms = scanMarketSymbols[key];
                                                            if (!syms) {
                                                                syms = await fetchScannerSymbols(setupScanMarket);
                                                                setScanMarketSymbols(prev => ({ ...prev, [key]: syms }));
                                                            }
                                                            const src = syms.length > 0 ? syms.map(s => ({ symbol: s })) : watchlist;
                                                            runPullback(src, pullbackTF, defaultCapital);
                                                        }}
                                                        className={`text-[11px] font-black uppercase px-2.5 py-1 rounded transition-all ${isPullbackRunning ? 'bg-[#F23645] text-white animate-pulse' : 'bg-[#FF9800] text-black hover:bg-[#ffb74d]'}`}
                                                    >
                                                        {isPullbackRunning ? 'CANCELAR' : 'VARRER'}
                                                    </button>
                                                </div>
                                            </div>
                                            <ScannerMarketFilter
                                                value={setupScanMarket}
                                                onChange={async (v) => {
                                                    setSetupScanMarket(v);
                                                    const key = JSON.stringify(v);
                                                    if (!scanMarketSymbols[key]) {
                                                        const syms = await fetchScannerSymbols(v);
                                                        setScanMarketSymbols(prev => ({ ...prev, [key]: syms }));
                                                    }
                                                }}
                                                disabled={isPullbackRunning}
                                                className="mt-1.5"
                                            />
                                        </div>

                                        {/* Barra de progresso */}
                                        {isPullbackRunning && (
                                            <div className="h-0.5 w-full bg-bg-panel shrink-0">
                                                <div className="h-full bg-[#FF9800] transition-all duration-300 shadow-[0_0_10px_#FF9800]" style={{ width: `${pullbackProgress}%` }}></div>
                                            </div>
                                        )}

                                        {/* Status log */}
                                        {(isPullbackRunning || pullbackLog) && (
                                            <div className="px-3 py-1 border-b border-border bg-bg">
                                                <span className="text-[11px] text-text-muted font-mono">{isPullbackRunning ? `${pullbackProgress}% · ${pullbackLog}` : pullbackLog}</span>
                                            </div>
                                        )}

                                        {/* Resultados */}
                                        <div className="flex-1 overflow-y-auto custom-scrollbar">
                                            {pullbackSignals.length === 0 ? (
                                                <div className="flex flex-col items-center justify-center h-full opacity-30 text-center p-4 gap-3">
                                                    {isPullbackRunning ? (
                                                        <><span className="w-6 h-6 border-2 border-[#FF9800] border-t-transparent rounded-full animate-spin"></span><p className="text-[11px] uppercase">Buscando setups...</p></>
                                                    ) : (
                                                        <>
                                                            <div className="text-3xl">⚡</div>
                                                            <div>
                                                                <p className="text-[12px] uppercase font-bold text-white">Nenhum setup ainda</p>
                                                                <p className="text-[11px] mt-1">Clique em Varrer para encontrar<br/>Agulhadas com pullback à BB.</p>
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
                                                            className="px-3 py-3 cursor-pointer hover:bg-bg-surface transition-colors group"
                                                        >
                                                            {/* Linha 1: Symbol + badges */}
                                                            <div className="flex items-center justify-between mb-1.5">
                                                                <div className="flex items-center gap-2">
                                                                    <span className={`text-[11px] font-black px-1.5 py-0.5 rounded ${sig.direction === 'BUY' ? 'bg-[#089981]/20 text-green border border-[#089981]/40' : 'bg-[#F23645]/20 text-red border border-[#F23645]/40'}`}>
                                                                        {sig.direction === 'BUY' ? '▲ BUY' : '▼ SELL'}
                                                                    </span>
                                                                    <span className="text-[11px] font-black text-white group-hover:text-amber transition-colors">{sig.symbol.replace('USDT', '')}</span>
                                                                    <span className="text-[11px] bg-bg-panel border border-border-strong px-1 rounded font-mono text-text-muted">{sig.timeframe}</span>
                                                                </div>
                                                                <div className="flex items-center gap-1">
                                                                    <span className={`text-[11px] font-bold ${sig.htfTrend === 'UP' ? 'text-green' : 'text-red'}`}>
                                                                        4h {sig.htfTrend === 'UP' ? '↑' : '↓'}
                                                                    </span>
                                                                </div>
                                                            </div>

                                                            {/* Linha 2: Preço + setup info */}
                                                            <div className="flex items-center justify-between mb-1">
                                                                <span className="text-[11px] font-mono text-white">${sig.price < 1 ? sig.price.toFixed(4) : sig.price < 100 ? sig.price.toFixed(2) : sig.price.toFixed(1)}</span>
                                                                <span className="text-[11px] text-amber">⚡ Agulhada {sig.agulhadaBarsAgo}c atrás</span>
                                                            </div>

                                                            {/* Linha 3: Banda tocada */}
                                                            <div className="flex items-center gap-1 mb-1.5">
                                                                <span className="text-[11px] text-text-muted">BB{sig.direction === 'BUY' ? ' inferior' : ' superior'}:</span>
                                                                <span className="text-[11px] font-mono text-amber">
                                                                    ${sig.direction === 'BUY'
                                                                        ? (sig.lowerBB < 1 ? sig.lowerBB.toFixed(4) : sig.lowerBB.toFixed(2))
                                                                        : (sig.upperBB < 1 ? sig.upperBB.toFixed(4) : sig.upperBB.toFixed(2))}
                                                                </span>
                                                                <span className="text-[11px] text-text-muted ml-1">ATR {sig.atrPct.toFixed(1)}%</span>
                                                            </div>

                                                            {/* Linha 4: SL / TP / Kelly */}
                                                            <div className="flex items-center gap-2 text-[11px] font-mono">
                                                                <span className="text-red bg-[#F23645]/10 px-1.5 py-0.5 rounded border border-[#F23645]/30">SL -{sig.slPct.toFixed(1)}%</span>
                                                                <span className="text-green bg-[#089981]/10 px-1.5 py-0.5 rounded border border-[#089981]/30">TP +{sig.tpPct.toFixed(1)}%</span>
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
                                                                    className="ml-auto text-[11px] font-bold uppercase px-2 py-0.5 rounded bg-blue-500/10 text-blue-400 border border-blue-500/40 hover:bg-blue-500/20 transition-colors whitespace-nowrap"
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
                                    <div className="flex flex-col h-full min-h-0 animate-fade-in bg-bg-panel">

                                {/* Header */}
                                        <div className="shrink-0 px-2 pt-2 pb-1.5 border-b border-border bg-bg-surface">
                                            {/* Row 1: title + view toggle + scan */}
                                            <div className="flex items-center gap-1.5 mb-2">
                                                <span className="w-1 h-2.5 bg-[#E040FB] rounded-full shadow-[0_0_6px_#E040FB] shrink-0"></span>
                                                <span className="text-[11px] font-black text-purple uppercase flex-1">Mestre Multi-TF</span>
                                                <div className="flex rounded overflow-hidden border border-border-strong bg-bg-panel shrink-0">
                                                    <button onClick={() => setMasterViewMode('LIST')} className={`px-2 py-0.5 text-[11px] font-black uppercase transition-all ${masterViewMode === 'LIST' ? 'bg-[#E040FB] text-black' : 'text-text-dim hover:text-white'}`}>LIST</button>
                                                    <button onClick={() => setMasterViewMode('MATRIX')} className={`px-2 py-0.5 text-[11px] font-black uppercase transition-all ${masterViewMode === 'MATRIX' ? 'bg-[#C6FF00] text-black' : 'text-text-dim hover:text-white'}`}>MTX</button>
                                                    <button onClick={() => setMasterViewMode('SWING')} className={`px-2 py-0.5 text-[11px] font-black uppercase transition-all ${masterViewMode === 'SWING' ? 'bg-[#FF9800] text-black' : 'text-text-dim hover:text-white'}`}>SW</button>
                                                    <button onClick={() => setMasterViewMode('CANDLE')} className={`px-2 py-0.5 text-[11px] font-black uppercase transition-all ${masterViewMode === 'CANDLE' ? 'bg-[#4dd7e0] text-black' : 'text-text-dim hover:text-white'}`}>CP</button>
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
                                                        const symbols = scanMarketSymbols[JSON.stringify(masterScanMarket)];
                                                        const rawSrc = (symbols && symbols.length > 0)
                                                            ? symbols.map(s => ({ symbol: s }))
                                                            : watchlist;
                                                        const src = filterMasterByVol(rawSrc);
                                                        runMaster(src, defaultCapital, masterMinConvergence, masterCombineVolume, masterPullbackBand, cfg?.minRvol ?? 2.5, filters);
                                                    }}
                                                    className={`text-[11px] font-black uppercase px-2.5 py-1 rounded transition-all duration-200 shrink-0 ${isMasterRunning ? 'bg-[#F23645] text-white animate-pulse' : 'bg-[#E040FB] text-white hover:bg-[#f062ff]'}`}
                                                >
                                                    {isMasterRunning ? '■ STOP' : '▶ SCAN'}
                                                </button>
                                            </div>

                                            {/* Row 1b: market filter */}
                                            <ScannerMarketFilter
                                                value={masterScanMarket}
                                                onChange={async (v) => {
                                                    setMasterScanMarket(v);
                                                    const key = JSON.stringify(v);
                                                    if (!scanMarketSymbols[key]) {
                                                        const syms = await fetchScannerSymbols(v);
                                                        setScanMarketSymbols(prev => ({ ...prev, [key]: syms }));
                                                    }
                                                }}
                                                disabled={isMasterRunning}
                                                className="mb-1.5"
                                            />

                                            {/* Filtros de qualidade: Mkt Cap (CoinGecko) + Vol 24h */}
                                            {(() => {
                                                const symbols = scanMarketSymbols[JSON.stringify(masterScanMarket)];
                                                const rawSrc = (symbols && symbols.length > 0) ? symbols.map(s => ({ symbol: s })) : watchlist;
                                                const totalPairs = rawSrc.length;
                                                const filteredPairs = filterMasterByVol(rawSrc).length;
                                                const anyFilter = masterTopN > 0 || masterMinVolM > 0;
                                                const TOP_N_OPTIONS = [
                                                    { label: 'OFF', value: 0 },
                                                    { label: 'Top 50', value: 50 },
                                                    { label: 'Top 100', value: 100 },
                                                    { label: 'Top 200', value: 200 },
                                                    { label: 'Top 500', value: 500 },
                                                ];
                                                const mktCapAge = mktCapUpdated
                                                    ? Math.round((Date.now() - mktCapUpdated) / 60000)
                                                    : null;
                                                return (
                                                    <div className="mb-1.5 px-0.5 flex flex-col gap-1">
                                                        {/* Linha 1: Mkt Cap (CoinGecko) */}
                                                        <div className="flex items-center gap-1.5">
                                                            <span className="text-[10px] font-black uppercase shrink-0 w-14" style={{ color: 'var(--text-dim)' }}>Mkt Cap</span>
                                                            <div className="flex gap-1 flex-1 flex-wrap">
                                                                {TOP_N_OPTIONS.map(opt => (
                                                                    <button
                                                                        key={opt.value}
                                                                        onClick={() => setMasterTopN(opt.value)}
                                                                        disabled={isMasterRunning || (opt.value > 0 && mktCapRanks.length === 0)}
                                                                        className="px-1.5 py-0.5 rounded text-[10px] font-black uppercase transition-all border"
                                                                        style={{
                                                                            background: masterTopN === opt.value ? '#E040FB' : 'transparent',
                                                                            color: masterTopN === opt.value ? '#000' : 'var(--text-dim)',
                                                                            borderColor: masterTopN === opt.value ? '#E040FB' : 'var(--border)',
                                                                        }}
                                                                    >{opt.label}</button>
                                                                ))}
                                                            </div>
                                                            {/* Status CoinGecko */}
                                                            {mktCapLoading ? (
                                                                <span className="text-[10px] animate-pulse shrink-0" style={{ color: '#E040FB' }}>carregando…</span>
                                                            ) : mktCapError ? (
                                                                <button onClick={() => refreshMktCap()} className="text-[10px] shrink-0" style={{ color: '#F23645' }} title={mktCapError}>↻ erro</button>
                                                            ) : mktCapRanks.length > 0 ? (
                                                                <button onClick={() => refreshMktCap()} title={`Atualizado há ${mktCapAge}min — clique para forçar`} className="text-[10px] shrink-0 hover:opacity-70" style={{ color: 'var(--text-muted)' }}>
                                                                    {mktCapAge !== null && mktCapAge < 60 ? `${mktCapAge}min` : '↻'}
                                                                </button>
                                                            ) : null}
                                                        </div>
                                                        {/* Linha 2: Vol mín 24h */}
                                                        <div className="flex items-center gap-1.5">
                                                            <span className="text-[10px] font-black uppercase shrink-0 w-14" style={{ color: 'var(--text-dim)' }}>Vol 24h</span>
                                                            <input
                                                                type="range" min={0} max={500} step={10}
                                                                value={masterMinVolM}
                                                                onChange={e => setMasterMinVolM(Number(e.target.value))}
                                                                className="flex-1 h-1"
                                                                style={{ accentColor: '#E040FB' }}
                                                                disabled={isMasterRunning}
                                                            />
                                                            <span className="text-[10px] font-mono font-black shrink-0 w-10 text-right" style={{ color: '#E040FB' }}>
                                                                {masterMinVolM > 0 ? `$${masterMinVolM}M` : 'OFF'}
                                                            </span>
                                                        </div>
                                                        {/* Contagem pares após filtros */}
                                                        {anyFilter && totalPairs > 0 && (
                                                            <div className="text-[10px] font-mono text-right" style={{ color: 'var(--text-muted)' }}>
                                                                {totalPairs} pares → <span style={{ color: '#C6FF00' }} className="font-black">{filteredPairs}</span> após filtros
                                                            </div>
                                                        )}
                                                    </div>
                                                );
                                            })()}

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
                                                                        <span className="text-[12px] leading-none mb-0.5">{p.stars}</span>
                                                                        <span className="text-[11px] font-black uppercase leading-none">{p.label}</span>
                                                                        {activeFilters > 0 && (
                                                                            <span className="text-[11px] font-black mt-0.5 px-1 rounded-full"
                                                                                style={{ color: p.color, backgroundColor: `${p.color}25` }}>
                                                                                {activeFilters}F
                                                                            </span>
                                                                        )}
                                                                    </button>
                                                                    {/* Info tooltip */}
                                                                    <div className="absolute bottom-full left-1/2 -translate-x-1/2 mb-1.5 z-[9999] hidden group-hover/preset:block pointer-events-none">
                                                                        <div className="bg-[#0d0f16] border rounded-lg px-2.5 py-2 text-[11px] w-44 shadow-xl leading-relaxed"
                                                                            style={{ borderColor: `${p.color}40`, color: p.color }}>
                                                                            <div className="font-black uppercase mb-1 flex items-center gap-1">
                                                                                <span>{p.stars}</span>
                                                                                <span>{p.label}</span>
                                                                                <span className="ml-auto text-[11px] opacity-60">{cfg.conv}TF{cfg.vol ? ' +VOL' : ''}{cfg.bb ? ' +BB' : ''}</span>
                                                                            </div>
                                                                            <p className="text-text-muted font-normal leading-snug">{p.desc}</p>
                                                                        </div>
                                                                    </div>
                                                                    {/* Edit button */}
                                                                    <button
                                                                        onClick={(e) => { e.stopPropagation(); openPresetEdit(p.id); }}
                                                                        className="absolute top-0.5 right-0.5 opacity-0 group-hover/preset:opacity-100 transition-opacity text-[11px] text-text-muted hover:text-white bg-bg-surface rounded p-0.5 leading-none z-10"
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
                                            <div className="h-0.5 w-full bg-bg-panel shrink-0">
                                                <div className="h-full bg-[#E040FB] transition-all duration-500 shadow-[0_0_12px_#E040FB]" style={{ width: `${masterProgress}%` }}></div>
                                            </div>
                                        )}

                                        {/* Status log — só mostra para modos MESTRE (não CP que tem seu próprio scanner) */}
                                        {masterViewMode !== 'CANDLE' && (isMasterRunning || masterLog) && (
                                            <div className="px-3 py-1.5 border-b border-border bg-bg flex items-center gap-2">
                                                <span className="w-1 h-1 bg-tvBlue rounded-full animate-ping"></span>
                                                <span className="text-[11px] text-text-muted font-mono font-bold uppercase tracking-tight overflow-hidden text-ellipsis whitespace-nowrap">
                                                    {isMasterRunning ? `${masterProgress}% · ${masterLog}` : masterLog}
                                                </span>
                                            </div>
                                        )}

                                        {/* Resultados */}
                                        <div className="flex-1 overflow-y-auto custom-scrollbar">
                                            {/* CP é independente — não precisa do MESTRE scan para funcionar */}
                                            {masterViewMode === 'CANDLE' ? (
                                                <div className="flex flex-col h-full min-h-0">
                                                    <CandlePatternPanel
                                                        onSelectSymbol={(symbol, tf) => handleOpenSymbol(symbol, tf)}
                                                        onAddTrade={(symbol, direction, price, tf, score) => addTrade(symbol, direction, price, tf, score, price * 0.015, defaultLeverage, defaultCapital)}
                                                    />
                                                </div>
                                            ) : masterSignals.length === 0 ? (
                                                <div className="flex flex-col items-center justify-center h-full opacity-30 text-center p-8 gap-4 bg-bg-panel">
                                                    {isMasterRunning ? (
                                                        <div className="flex flex-col items-center gap-3">
                                                            <div className="w-8 h-8 border-2 border-[#E040FB] border-t-transparent rounded-full animate-spin"></div>
                                                            <p className="text-[11px] font-black uppercase tracking-widest">Infiltrando mercado...</p>
                                                        </div>
                                                    ) : (
                                                        <>
                                                            <div className="text-4xl filter grayscale opacity-50">★</div>
                                                            <div>
                                                                <p className="text-[12px] uppercase font-black text-white tracking-widest">Varredura Necessária</p>
                                                                <p className="text-[11px] mt-2 leading-relaxed font-bold text-text-muted uppercase">Inicie o scanner para detectar<br/>convergências institucionais.</p>
                                                            </div>
                                                        </>
                                                    )}
                                                </div>
                                            ) : (
                                                <>
                                                    {masterViewMode === 'SWING' ? (
                                                        <div className="flex flex-col h-full min-h-0">
                                                            {/* Banner de combinação */}
                                                            <div className="shrink-0 px-3 py-1.5 border-b border-border-strong flex items-center justify-between bg-bg-surface">
                                                                <span className="text-[10px] font-black uppercase text-[#FF9800]">SW SWING MATRIX</span>
                                                                <button
                                                                    onClick={() => setMasterSwingCombine(v => !v)}
                                                                    className="flex items-center gap-1.5 px-2 py-0.5 rounded text-[10px] font-black uppercase transition-all"
                                                                    style={{
                                                                        background: masterSwingCombine ? 'rgba(224,64,251,0.2)' : 'rgba(255,255,255,0.05)',
                                                                        color: masterSwingCombine ? '#E040FB' : 'var(--text-dim)',
                                                                        border: `1px solid ${masterSwingCombine ? 'rgba(224,64,251,0.4)' : 'transparent'}`,
                                                                    }}
                                                                >
                                                                    🔗 {masterSwingCombine ? `Mestre (${masterSignals.length})` : 'Combinar Mestre'}
                                                                </button>
                                                            </div>
                                                            <div className="flex-1 min-h-0">
                                                                <SwingMatrixPanel
                                                                    onlySymbols={masterSwingCombine && masterSignals.length > 0
                                                                        ? masterSignals.map((s: MasterSignal) => s.symbol)
                                                                        : undefined}
                                                                    onSelectSymbol={(symbol, tf) => handleOpenSymbol(symbol, tf)}
                                                                    onAddTrade={(symbol, direction, price, tf, score) => addTrade(symbol, direction, price, tf, score, price * 0.015, defaultLeverage, defaultCapital)}
                                                                    onRowsChange={setSwingRows}
                                                                />
                                                            </div>
                                                        </div>
                                                    ) : masterViewMode === 'MATRIX' ? (
                                                        <div className="flex flex-col animate-fade-in">
                                                            <div className="grid grid-cols-[1fr_auto_auto_auto_auto_auto] gap-x-3 px-4 py-2 bg-bg border-b border-border-strong sticky top-0 z-10">
                                                                <span className="text-[11px] text-text-muted font-black uppercase tracking-widest">Moeda</span>
                                                                {['15m', '1h', '4h', '1d'].map(tf => (
                                                                    <span key={tf} className="text-[11px] text-text-muted font-black uppercase text-center w-8">{tf}</span>
                                                                ))}
                                                                <span className="text-[11px] text-text-muted font-black uppercase text-right w-8">MAX</span>
                                                            </div>
                                                            {masterSignals.map((sig: MasterSignal) => {
                                                                const isOpenTrade = openTrades.some(t => t.symbol === sig.symbol && t.status === 'OPEN');
                                                                return (
                                                                <div 
                                                                    key={sig.symbol} 
                                                                    onClick={() => handleOpenSymbol(sig.symbol, '1h')}
                                                                    className={`grid grid-cols-[1fr_auto_auto_auto_auto_auto] gap-x-3 px-4 py-3 cursor-pointer hover:bg-white/5 border-b border-border items-center transition-colors group relative ${isOpenTrade ? 'bg-[#C6FF00]/10 border-l-2 border-l-[#C6FF00]' : ''}`}
                                                                >
                                                                    <div className="flex flex-col min-w-0">
                                                                        <div className="flex items-center gap-2 flex-wrap">
                                                                            <span className="text-[12px] font-black text-white group-hover:text-purple transition-colors">{sig.symbol.replace('USDT', '')}</span>
                                                                            <span className="text-[11px] font-black px-1 rounded" style={{
                                                                                color: sig.badge === 'GRAND_MASTER' ? '#FFD700' : sig.badge === 'MASTER' ? '#E040FB' : '#B39DDB',
                                                                                backgroundColor: `${sig.badge === 'GRAND_MASTER' ? '#FFD700' : sig.badge === 'MASTER' ? '#E040FB' : '#B39DDB'}15`
                                                                            }}>
                                                                                {sig.convergenceCount}TF
                                                                            </span>
                                                                            {(masterScanMarket.exchange !== 'BINANCE' || masterScanMarket.marketType !== 'SPOT') && (
                                                                                <span className="text-[10px] font-black px-1 rounded" style={{
                                                                                    color: masterScanMarket.exchange === 'BINGX' ? '#1890FF' : '#F0B90B',
                                                                                    background: masterScanMarket.exchange === 'BINGX' ? '#1890FF15' : '#F0B90B15',
                                                                                    border: `1px solid ${masterScanMarket.exchange === 'BINGX' ? '#1890FF40' : '#F0B90B40'}`,
                                                                                }}>
                                                                                    {masterScanMarket.exchange === 'BINGX' ? '🔵' : '🟡'} {masterScanMarket.marketType}
                                                                                </span>
                                                                            )}
                                                                        </div>
                                                                        <div className="flex items-center gap-1.5 flex-wrap">
                                                                            <span className={`text-[11px] font-bold ${sig.direction === 'BUY' ? 'text-green' : 'text-red'}`}>
                                                                                {sig.direction === 'BUY' ? '▲ LONG' : '▼ SHORT'}
                                                                            </span>
                                                                            <span className="text-[11px] text-text-muted font-mono">${sig.price < 1 ? sig.price.toFixed(4) : sig.price.toFixed(2)}</span>
                                                                            {(() => {
                                                                                const cap = getMarketCap(sig.symbol);
                                                                                const rank = mktCapRanks.find(r => r.binanceSymbol === sig.symbol)?.rank;
                                                                                if (!cap) return null;
                                                                                const fmt = cap >= 1e9
                                                                                    ? `$${(cap / 1e9).toFixed(1)}B`
                                                                                    : `$${(cap / 1e6).toFixed(0)}M`;
                                                                                return (
                                                                                    <span className="text-[10px] font-mono px-1 rounded" style={{ color: '#C6FF00', background: '#C6FF0012', border: '1px solid #C6FF0025' }}>
                                                                                        {rank ? `#${rank} ` : ''}{fmt}
                                                                                    </span>
                                                                                );
                                                                            })()}
                                                                        </div>
                                                                    </div>
                                                                    {['15m', '1h', '4h', '1d'].map(tf => {
                                                                        const res = sig.tfResults.find(r => r.tf === tf);
                                                                        const rv = res?.detail?.rvolNow ?? 0;
                                                                        const isFired = res?.fired && res.direction === sig.direction;
                                                                        
                                                                        return (
                                                                            <div key={tf} className="flex flex-col items-center justify-center w-8 gap-1">
                                                                                <div 
                                                                                    className={`w-2 h-2 rounded-full transition-all duration-300 ${!isFired ? 'bg-bg-active' : ''}`}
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
                                                                        <span className="text-[11px] font-black font-mono" style={{ color: sig.maxRvol > 2.5 ? '#C6FF00' : sig.maxRvol > 1.5 ? '#00E5FF' : '#787b86' }}>
                                                                            {sig.maxRvol.toFixed(1)}x
                                                                        </span>
                                                                        <span className="text-[11px] text-text-muted font-bold">RVOL</span>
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
                                                                    <div key={cardKey} className={`border-b border-border ${isOpenTrade ? 'bg-[#C6FF00]/10 border-l-2 border-l-[#C6FF00]' : ''}`}>
                                                                        <div
                                                                            onClick={toggleExpand}
                                                                            className="px-3 py-2 cursor-pointer hover:bg-bg-surface transition-colors flex items-center gap-2"
                                                                        >
                                                                            <span className="text-[11px] font-black shrink-0" style={{ color: badgeColor }}>{badgeStars}</span>
                                                                            <span className="text-[11px] font-black text-white shrink-0">{sig.symbol.replace('USDT', '')}</span>
                                                                            <span className={`text-[11px] font-black px-1 py-0.5 rounded shrink-0 ${sig.direction === 'BUY' ? 'bg-[#089981]/20 text-green border border-[#089981]/40' : 'bg-[#F23645]/20 text-red border border-[#F23645]/40'}`}>
                                                                                {sig.direction === 'BUY' ? '▲' : '▼'}
                                                                            </span>
                                                                            <span className={getVolumeRvolDot(sig.maxRvol ?? 0)} title={`RVOL ${(sig.maxRvol ?? 0).toFixed(1)}x`} />
                                                                            <span className="text-[11px] font-mono shrink-0" style={{ color: (sig.maxRvol ?? 0) > 2.5 ? '#C6FF00' : (sig.maxRvol ?? 0) > 1.5 ? '#00E5FF' : '#787b86' }}>{(sig.maxRvol ?? 0).toFixed(1)}x</span>
                                                                            <span className="text-[11px] font-bold px-1 py-0.5 rounded shrink-0" style={{ color: badgeColor, backgroundColor: `${badgeColor}15`, border: `1px solid ${badgeColor}40` }}>{sig.convergenceCount}TF</span>
                                                                            <span className="flex-1" />
                                                                            {/* Volume absoluto do TF 1h */}
                                                                            {(() => {
                                                                                const ref = sig.tfResults.find((r: TFResult) => r.tf === '1h') ?? sig.tfResults[0];
                                                                                const vol = ref?.detail?.volCurrentUSDT ?? 0;
                                                                                return vol > 0 ? (
                                                                                    <span className="text-[11px] font-mono shrink-0 text-text-muted" title="Volume atual (1h) em USDT">
                                                                                        <span className="text-text-muted">Vol </span>
                                                                                        <span className="text-white font-bold">{formatLargeNumber(vol)}</span>
                                                                                    </span>
                                                                                ) : null;
                                                                            })()}
                                                                            <span className="text-[11px] font-mono text-white shrink-0">${sig.price < 1 ? sig.price.toFixed(4) : sig.price < 100 ? sig.price.toFixed(2) : sig.price.toFixed(1)}</span>
                                                                            {mkCap != null && (
                                                                                <span className="text-[11px] font-bold shrink-0 text-cyan" title="Market Cap">
                                                                                    <span className="text-text-muted">MCap </span>{formatMarketCap(mkCap)}
                                                                                </span>
                                                                            )}
                                                                            <span className="text-[11px] font-bold shrink-0" style={{ color: badgeColor }}>{badgeLabel}</span>
                                                                            <span className="text-[11px] text-text-muted shrink-0 transition-transform" style={{ transform: isExpanded ? 'rotate(180deg)' : 'none' }}>▼</span>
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
                                                                                                    <span className="text-[11px] font-black" style={{ color: dotColor }}>{tf.tf}</span>
                                                                                                    <span className="text-[11px] px-1 rounded font-bold" style={{ color: dotColor, backgroundColor: `${dotColor}20` }}>
                                                                                                        {tf.kick ? '⚡ KICK' : tf.regime === 'TREND' ? 'TENDÊNCIA' : 'LATERAL'}
                                                                                                    </span>
                                                                                                    {!tf.fired && <span className="text-[11px] text-[#3d4150] ml-auto">não disparou</span>}
                                                                                                    {tf.fired && !agreed && <span className="text-[11px] text-[#666] ml-auto">direção oposta</span>}
                                                                                                </div>
                                                                                                {(tf.fired || d.adxNow > 0) && (
                                                                                                    <div className="flex flex-wrap gap-1">
                                                                                                        <span className="text-[11px] px-1 py-0.5 rounded bg-bg-surface border border-border-strong"><span className="text-text-muted">ADX </span><span className={d.adxTrend === 'rising' ? 'text-accent' : 'text-red'}>{d.adxNow.toFixed(0)}{adxArrow}</span></span>
                                                                                                        <span className="text-[11px] px-1 py-0.5 rounded bg-bg-surface border border-border-strong"><span className="text-green">+{d.pdiNow.toFixed(0)}</span><span className="text-text-muted"> / </span><span className="text-red">-{d.ndiNow.toFixed(0)}</span></span>
                                                                                                        {tf.regime === 'TREND' && (
                                                                                                            <span className="text-[11px] px-1 py-0.5 rounded bg-bg-surface border border-border-strong"><span className="text-text-muted">Didi </span>{d.didiCrossedBarsAgo > 0 ? <span className="text-amber">cruzou {d.didiCrossedBarsAgo}c · {d.didiAligned ? 'alinhado' : 'fraco'}</span> : <span className="text-[#3d4150]">sem cruz</span>}</span>
                                                                                                        )}
                                                                                                        {tf.regime === 'TREND' && (
                                                                                                            <span className="text-[11px] px-1 py-0.5 rounded bg-bg-surface border border-border-strong"><span className="text-text-muted">BB </span><span className={d.bbIsOpening ? 'text-accent' : 'text-[#3d4150]'}>{d.bbIsOpening ? `abrindo ${d.bbWidthPct.toFixed(1)}%` : `fechando ${d.bbWidthPct.toFixed(1)}%`}</span></span>
                                                                                                        )}
                                                                                                        <span className="text-[11px] px-1 py-0.5 rounded bg-bg-surface border border-border-strong"><span className="text-text-muted">TRIX </span><span className={d.trixAboveSignal ? 'text-green' : 'text-red'}>{d.trixAboveSignal ? '↑ acima sig' : '↓ abaixo sig'}</span></span>
                                                                                                        <span className="text-[11px] px-1 py-0.5 rounded bg-bg-surface border border-border-strong"><span className="text-text-muted">Stoch </span><span className={d.stochK <= 20 ? 'text-green' : d.stochK >= 80 ? 'text-red' : 'text-text'}>{d.stochK.toFixed(0)}</span><span className="text-text-muted"> / {d.stochD.toFixed(0)}</span></span>
                                                                                                        <span className="text-[11px] px-1 py-0.5 rounded bg-bg-surface border border-border-strong"><span className="text-text-muted">RSI </span><span className={d.rsiNow < 30 ? 'text-green' : d.rsiNow > 70 ? 'text-red' : 'text-text'}>{d.rsiNow.toFixed(0)}</span></span>
                                                                                                        <span className="text-[11px] px-1.5 py-0.5 rounded bg-bg-surface border border-border-strong flex items-center gap-1">
                                                                                                            <span className={getVolumeRvolDot(d.rvolNow ?? 1)} />
                                                                                                            <span className="text-text-muted">Vol </span>
                                                                                                            <span className="text-white font-bold">{formatLargeNumber(d.volCurrentUSDT ?? 0)}</span>
                                                                                                            <span className="text-text-muted opacity-50 mx-0.5">|</span>
                                                                                                            <span className="text-text-muted">RVOL </span>
                                                                                                            <span style={{ color: (d.rvolNow ?? 1) > 2.5 ? '#C6FF00' : (d.rvolNow ?? 1) > 1.5 ? '#00E5FF' : '#787b86' }}>{(d.rvolNow ?? 1).toFixed(1)}x</span>
                                                                                                            {(d.volSMA20USDT ?? 0) > 0 && <span className="text-text-muted opacity-50 text-[11px]"> avg {formatLargeNumber(d.volSMA20USDT)}</span>}
                                                                                                        </span>
                                                                                                    </div>
                                                                                                )}
                                                                                            </div>
                                                                                        );
                                                                                    })}
                                                                                </div>
                                                                                <div className="flex items-center gap-2 text-[11px] font-mono">
                                                                                    <span className="text-red bg-[#F23645]/10 px-1.5 py-0.5 rounded border border-[#F23645]/30">SL -{sig.slPct.toFixed(1)}%</span>
                                                                                    <span className="text-green bg-[#089981]/10 px-1.5 py-0.5 rounded border border-[#089981]/30">TP +{sig.tpPct.toFixed(1)}%</span>
                                                                                    {sig.kellySuggestion != null && sig.kellySuggestion > 0 && <span className="text-[#FFD700] bg-[#FFD700]/10 px-1.5 py-0.5 rounded border border-[#FFD700]/30">~${sig.kellySuggestion}</span>}
                                                                                    <button onClick={(e) => { e.stopPropagation(); handleOpenExplanation({ symbol: sig.symbol, type: sig.direction, strength: sig.badge === 'GRAND_MASTER' ? 'STRONG' : sig.badge === 'MASTER' ? 'MEDIUM' : 'WEAK', indicator: 'SINAL MESTRE', price: sig.price, time: sig.foundAt, interval: 'MULTI-TF', confluence: sig.tfResults.filter(tf => tf.fired).map(tf => `${tf.tf}: ${tf.kick ? 'KICK' : 'ALINHADO'}`), score: sig.badge === 'GRAND_MASTER' ? 95 : sig.badge === 'MASTER' ? 85 : 70, slPct: sig.slPct, tpPct: sig.tpPct, atrPct: sig.atrPct, kellySuggestionUSDT: sig.kellySuggestion }); }} className="text-[11px] font-bold uppercase px-2 py-0.5 rounded bg-blue-500/10 text-blue-400 border border-blue-500/40 hover:bg-blue-500/20 transition-colors whitespace-nowrap">Explicação</button>
                                                                                    <button onClick={() => handleOpenSymbol(sig.symbol, '1h')} className="text-[11px] font-bold uppercase px-2 py-0.5 rounded bg-bg-active text-text-muted border border-[#3a3e49] hover:text-white transition-colors whitespace-nowrap">Ver Gráfico</button>
                                                                                    <button onClick={() => { const score = sig.badge === 'GRAND_MASTER' ? 95 : sig.badge === 'MASTER' ? 85 : 70; addTrade(sig.symbol, sig.direction, sig.price, '1h', score, sig.price * 0.01, defaultLeverage, defaultCapital, sig.tfResults); }} className="ml-auto text-[11px] font-bold uppercase px-2 py-0.5 rounded bg-[#E040FB]/15 text-purple border border-[#E040FB]/40 hover:bg-[#E040FB]/30 transition-colors whitespace-nowrap">+ Acompanhar</button>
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
                                    <div className="flex flex-col h-full min-h-0 animate-fade-in bg-bg-panel">
                                        {/* Header compact */}
                                        <div className="px-3 py-1.5 border-b border-border bg-bg-surface flex flex-col gap-1.5 shrink-0">
                                            <div className="flex items-center gap-1.5">
                                                <div className="flex rounded overflow-hidden border border-border-strong shrink-0">
                                                    <button onClick={() => setVolumeViewMode('SIMPLE')} className={`px-2 py-0.5 text-[11px] font-black uppercase transition-colors ${volumeViewMode === 'SIMPLE' ? 'bg-[#00E5FF] text-black' : 'text-text-dim hover:text-white'}`}>Simples</button>
                                                    <button onClick={() => setVolumeViewMode('MATRIX')} className={`px-2 py-0.5 text-[11px] font-black uppercase transition-colors ${volumeViewMode === 'MATRIX' ? 'bg-[#C6FF00] text-black' : 'text-text-dim hover:text-white'}`}>Matrix</button>
                                                </div>
                                                {volumeViewMode === 'SIMPLE' && (
                                                    <select
                                                        value={volumeScanInterval}
                                                        onChange={(e) => setVolumeScanInterval(e.target.value)}
                                                        disabled={isVolumeScanning}
                                                        className="bg-bg-panel border border-border-strong text-[11px] rounded px-1 py-0.5 text-white focus:border-[#C6FF00] outline-none disabled:opacity-50 font-bold"
                                                    >
                                                        {intervals.map(i => <option key={i} value={i}>{i}</option>)}
                                                    </select>
                                                )}
                                                <button
                                                    onClick={volumeViewMode === 'SIMPLE' ? runVolumeScanner : runVolumeMultiScanner}
                                                    className={`ml-auto text-[11px] font-black uppercase px-2.5 py-0.5 rounded transition-colors ${isVolumeScanning ? 'bg-[#F23645] text-white animate-pulse' : 'bg-bg-active text-accent hover:bg-[#363a45]'}`}
                                                >
                                                    {isVolumeScanning ? 'Parar' : 'Rastrear'}
                                                </button>
                                            </div>
                                            <ScannerMarketFilter
                                                value={volumeScanMarket}
                                                onChange={async (v) => {
                                                    setVolumeScanMarket(v);
                                                    const key = JSON.stringify(v);
                                                    if (!scanMarketSymbols[key]) {
                                                        const syms = await fetchScannerSymbols(v);
                                                        setScanMarketSymbols(prev => ({ ...prev, [key]: syms }));
                                                    }
                                                }}
                                                disabled={isVolumeScanning}
                                            />
                                        </div>

                                        {/* Progress Bar */}
                                        {isVolumeScanning && (
                                            <div className="h-0.5 w-full bg-bg-panel shrink-0">
                                                <div className="h-full bg-[#00E5FF] transition-all duration-300 shadow-[0_0_10px_#00E5FF]" style={{ width: `${volScanProgress}%` }}></div>
                                            </div>
                                        )}

                                        {/* SIMPLE MODE */}
                                        {volumeViewMode === 'SIMPLE' && (
                                            <div className="flex-1 overflow-y-auto custom-scrollbar">
                                                {volumeResults.length === 0 ? (
                                                    <div className="flex flex-col items-center justify-center h-full opacity-30 text-center p-4 gap-2">
                                                        {isVolumeScanning ? (
                                                            <><span className="w-6 h-6 border-2 border-tvTextMuted border-t-transparent rounded-full animate-spin"></span><p className="text-[11px] uppercase">Buscando anomalias...</p></>
                                                        ) : (
                                                            <><p className="text-[12px] uppercase tracking-wide">Sem dados de fluxo</p><p className="text-[11px]">Clique em Rastrear para buscar moedas com entrada de volume.</p></>
                                                        )}
                                                    </div>
                                                ) : (
                                                    volumeResults.map((item) => {
                                                        const percentage = Math.min((item.rvol / 5) * 100, 100);
                                                        const isOpenTrade = openTrades.some(t => t.symbol === item.symbol && t.status === 'OPEN');
                                                        return (
                                                            <div key={item.symbol} onClick={() => handleOpenSymbol(item.symbol, volumeScanInterval)} className={`relative flex flex-col px-3 py-2.5 cursor-pointer hover:bg-bg-active border-b border-border group overflow-hidden gap-1 ${isOpenTrade ? 'bg-[#C6FF00]/10 border-l-2 border-l-[#C6FF00]' : ''}`}>
                                                                <div className="flex justify-between items-center z-10">
                                                                    <div className="flex items-center gap-2">
                                                                        <span className={`w-1.5 h-1.5 rounded-full ${item.status === 'EXPLOSION' ? 'bg-[#C6FF00] animate-pulse' : 'bg-[#00E5FF]'}`}></span>
                                                                        <span className="text-xs font-bold text-white group-hover:text-cyan transition-colors">{item.symbol.replace('USDT', '')}</span>
                                                                    </div>
                                                                    <div className="flex items-center gap-2">
                                                                        <span className={`text-[11px] font-black uppercase ${item.status === 'EXPLOSION' ? 'text-accent' : 'text-white'}`}>{item.status}</span>
                                                                        <span className="text-[12px] bg-bg-surface px-1.5 rounded text-cyan border border-border-strong font-mono font-bold">{item.rvol.toFixed(2)}x</span>
                                                                    </div>
                                                                </div>
                                                                <div className="w-full h-1 bg-bg-surface rounded-full overflow-hidden flex relative z-10 mt-1">
                                                                    <div className="h-full bg-white opacity-20" style={{ width: '20%' }}></div>
                                                                    <div className={`h-full ${item.rvol > 2 ? 'bg-[#C6FF00] shadow-[0_0_10px_#C6FF00]' : 'bg-[#00E5FF]'}`} style={{ width: `${percentage}%` }}></div>
                                                                </div>
                                                                <div className="flex justify-between items-center z-10 mt-0.5">
                                                                    <span className="text-[11px] text-text-muted">Vol {volumeScanInterval}: {formatLargeNumber(item.currentVol)}</span>
                                                                    <span className={`text-[11px] ${item.change >= 0 ? 'text-accent' : 'text-purple'}`}>{item.change > 0 ? '+' : ''}{item.change.toFixed(2)}%</span>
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
                                                    <div className="grid grid-cols-[1fr_auto_auto_auto_auto_auto] gap-x-3 px-3 py-1.5 bg-bg border-b border-border-strong sticky top-0">
                                                        <span className="text-[11px] text-text-muted font-bold uppercase">Moeda</span>
                                                        {['15m','1h','4h','1d'].map(tf => (
                                                            <span key={tf} className="text-[11px] text-text-muted font-bold uppercase text-center w-8">{tf}</span>
                                                        ))}
                                                        <span className="text-[11px] text-text-muted font-bold uppercase text-right">Max</span>
                                                    </div>
                                                )}
                                                {volumeMultiResults.length === 0 ? (
                                                    <div className="flex flex-col items-center justify-center h-full opacity-30 text-center p-4 gap-2">
                                                        {isVolumeScanning ? (
                                                            <><span className="w-6 h-6 border-2 border-tvTextMuted border-t-transparent rounded-full animate-spin"></span><p className="text-[11px] uppercase">Analisando {volScanProgress}% dos timeframes...</p></>
                                                        ) : (
                                                            <><p className="text-[12px] uppercase tracking-wide">Modo Matrix</p><p className="text-[11px]">Clique em Rastrear para ver RVOL em 15m/1h/4h/1d simultaneamente.</p></>
                                                        )}
                                                    </div>
                                                ) : (
                                                    volumeMultiResults.map((item) => {
                                                        const isOpenTrade = openTrades.some(t => t.symbol === item.symbol && t.status === 'OPEN');
                                                        return (
                                                        <div key={item.symbol} onClick={() => handleOpenSymbol(item.symbol, '1h')} className={`grid grid-cols-[1fr_auto_auto_auto_auto_auto] gap-x-3 px-3 py-2 cursor-pointer hover:bg-bg-active border-b border-border items-center ${isOpenTrade ? 'bg-[#C6FF00]/10 border-l-2 border-l-[#C6FF00]' : ''}`}>
                                                            <div className="flex flex-col min-w-0">
                                                                <span className="text-[12px] font-bold text-white truncate">{item.symbol.replace('USDT','')}</span>
                                                                <span className={`text-[11px] ${item.change >= 0 ? 'text-green' : 'text-red'}`}>{item.change > 0 ? '+' : ''}{item.change.toFixed(1)}%</span>
                                                            </div>
                                                            {['15m','1h','4h','1d'].map(tf => {
                                                                const rv = item.tfs[tf] ?? 0;
                                                                return (
                                                                    <div key={tf} className="flex items-center justify-center w-8" title={`RVOL ${tf}: ${rv.toFixed(2)}x`}>
                                                                        <span className={getVolumeRvolDot(rv)}></span>
                                                                    </div>
                                                                );
                                                            })}
                                                            <span className="text-[11px] font-black text-right font-mono" style={{ color: item.maxRvol > 2.5 ? '#C6FF00' : item.maxRvol > 1.5 ? '#00E5FF' : '#787b86' }}>{item.maxRvol.toFixed(1)}x</span>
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

                                {/* BOUNCES TAB — Candle Patterns + S/R Scanner dedicado */}
                                {sidebarTab === 'BOUNCES' && (
                                    <div className="flex flex-col h-full min-h-0 animate-fade-in">
                                        <CandlePatternPanel
                                            onSelectSymbol={(symbol, tf) => handleOpenSymbol(symbol, tf)}
                                            onAddTrade={(symbol, direction, price, tf, score) => addTrade(symbol, direction, price, tf, score, price * 0.015, defaultLeverage, defaultCapital)}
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

                                {/* CORR INTELLIGENCE TAB */}
                                {sidebarTab === 'CORR' && (
                                    <div className="flex flex-col h-full min-h-0 animate-fade-in">
                                        <CorrIntelligencePanel />
                                    </div>
                                )}
                            </div>
                        </aside>
                    </>
                )}
            </div>

            {/* --- QUICK SEARCH MODAL --- */}
            {quickSearchVisible && (
                <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 backdrop-blur-sm animate-fade-in" onClick={() => setQuickSearchVisible(false)}>
                    <div className="w-[500px] max-w-[90%] flex flex-col overflow-hidden rounded-lg shadow-2xl" style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border-strong)' }} onClick={e => e.stopPropagation()}>
                        <div className="flex items-center px-4 py-3 gap-3 border-b border-border">
                            <svg className="w-5 h-5 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" style={{ color: 'var(--text-dim)' }}><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" /></svg>
                            <input ref={quickSearchInputRef} type="text" value={quickSearchTerm} onChange={e => setQuickSearchTerm(e.target.value)}
                                placeholder={t('wl.search')}
                                className="flex-1 bg-transparent border-none outline-none font-mono uppercase"
                                style={{ fontSize: 'var(--t-h)', color: 'var(--text)' }} />
                            <button onClick={() => setQuickSearchVisible(false)} className="px-2 py-1 rounded font-mono font-bold"
                                style={{ fontSize: 'var(--t-label)', background: 'var(--bg-active)', color: 'var(--text-muted)' }}>ESC</button>
                        </div>
                        <div className="max-h-[400px] overflow-y-auto custom-scrollbar">
                            {getQuickSearchResults().length === 0 ? (
                                <div className="p-8 text-center cap">Nenhum ativo encontrado</div>
                            ) : getQuickSearchResults().map(item => {
                                const ch = parseFloat(item.priceChangePercent);
                                const isOpen = openTrades.some(t => t.symbol === item.symbol && t.status === 'OPEN');
                                return (
                                    <div key={item.symbol} onClick={() => handleOpenSymbol(item.symbol)}
                                        className="flex items-center justify-between px-4 py-3 cursor-pointer border-b transition-colors"
                                        style={{ borderColor: 'var(--border)', background: isOpen ? 'var(--accent-soft)' : 'transparent' }}
                                        onMouseEnter={e => (e.currentTarget.style.background = 'var(--bg-hover)')}
                                        onMouseLeave={e => (e.currentTarget.style.background = isOpen ? 'var(--accent-soft)' : 'transparent')}>
                                        <div className="flex items-center gap-3">
                                            <div className="w-8 h-8 rounded-full flex items-center justify-center font-mono font-bold"
                                                style={{ background: 'var(--bg-surface)', border: '1px solid var(--border)', fontSize: 'var(--t-label)', color: 'var(--text-muted)' }}>
                                                {item.symbol[0]}
                                            </div>
                                            <div className="flex flex-col">
                                                <span className="font-bold" style={{ fontSize: 'var(--t-body)', color: 'var(--text)' }}>{item.symbol}</span>
                                                <span className="cap">CRYPTO · BINANCE</span>
                                            </div>
                                        </div>
                                        <div className="text-right">
                                            <div className="font-mono tabular-nums" style={{ fontSize: 'var(--t-body)', color: 'var(--text)' }}>{item.lastPrice}</div>
                                            <div className="font-mono tabular-nums font-semibold" style={{ fontSize: 'var(--t-label)', color: ch >= 0 ? 'var(--accent)' : 'var(--red)' }}>
                                                {ch > 0 ? '+' : ''}{item.priceChangePercent}%
                                            </div>
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    </div>
                </div>
            )}

            {/* --- CONTEXT MENU --- */}
            {contextMenu.visible && (
                <div className="fixed z-50 rounded shadow-2xl py-1 w-40 animate-fade-in"
                    style={{ top: contextMenu.y, left: contextMenu.x, background: 'var(--bg-elevated)', border: '1px solid var(--border-strong)' }}>
                    <div className="px-3 py-2 border-b border-border mb-1 font-bold cap">{contextMenu.symbol}</div>
                    <button onClick={() => { setContextMenu({ ...contextMenu, visible: false }); toggleVolumeAnalysis(contextMenu.symbol); }}
                        className="w-full text-left px-3 py-2 flex items-center gap-2 transition-colors"
                        style={{ fontSize: 'var(--t-body)', color: 'var(--text)' }}
                        onMouseEnter={e => (e.currentTarget.style.background = 'var(--bg-hover)')}
                        onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}>
                        <span className="w-2 h-2 rounded-full" style={{ background: activeVolumeCards[contextMenu.symbol] ? 'var(--red)' : 'var(--text)' }} />
                        {activeVolumeCards[contextMenu.symbol] ? 'Ocultar Volume' : 'Exibir Volume'}
                    </button>
                    <button onClick={() => { setContextMenu({ ...contextMenu, visible: false }); handleOpenSymbol(contextMenu.symbol, '15m'); }}
                        className="w-full text-left px-3 py-2 transition-colors"
                        style={{ fontSize: 'var(--t-body)', color: 'var(--text)' }}
                        onMouseEnter={e => (e.currentTarget.style.background = 'var(--bg-hover)')}
                        onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}>
                        Abrir Gráfico
                    </button>
                </div>
            )}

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
                        <label className="text-[12px] text-text-muted font-bold uppercase tracking-widest">Corretora</label>
                        <ExchangeSelector
                            selectedExchange={selectedExchange}
                            onExchangeChange={(e) => { setSelectedExchange(e); setMobileMenuOpen(false); }}
                            isLoading={isLoadingExchange}
                        />
                    </div>

                    {/* Quick Actions */}
                    <div className="flex flex-col gap-2">
                        <label className="text-[12px] text-text-muted font-bold uppercase tracking-widest">Ações Rápidas</label>
                        <button
                            onClick={() => { setQuickSearchVisible(true); setMobileMenuOpen(false); }}
                            className="flex items-center gap-3 px-4 py-3 bg-bg-surface rounded-lg border border-border hover:border-[#C6FF00] transition-colors"
                        >
                            <svg className="w-5 h-5 text-accent" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
                            </svg>
                            <span className="text-sm text-white">Buscar Ativo</span>
                        </button>
                    </div>

                    {/* Alerts */}
                    {alerts.length > 0 && (
                        <div className="flex flex-col gap-2">
                            <label className="text-[12px] text-text-muted font-bold uppercase tracking-widest">Alertas Recentes ({alerts.length})</label>
                            <div className="flex flex-col gap-2 max-h-40 overflow-y-auto">
                                {alerts.slice(0, 5).map((alert, i) => (
                                    <button
                                        key={i}
                                        onClick={() => { handleOpenSymbol(alert.symbol); setMobileMenuOpen(false); }}
                                        className={`flex items-center justify-between px-3 py-2 rounded-lg border ${alert.type === 'BUY' ? 'border-[#C6FF00] bg-[#C6FF0010]' : 'border-[#9C27B0] bg-[#9C27B010]'}`}
                                    >
                                        <span className="font-bold text-white text-sm">{alert.symbol}</span>
                                        <span className={`text-xs ${alert.type === 'BUY' ? 'text-accent' : 'text-purple'}`}>{alert.type} • {alert.timeframe}</span>
                                    </button>
                                ))}
                            </div>
                        </div>
                    )}

                    {/* Settings */}
                    <div className="flex flex-col gap-2 pt-4 border-t border-border">
                        <label className="text-[12px] text-text-muted font-bold uppercase tracking-widest">Configurações</label>
                        <div className="flex items-center justify-between px-4 py-3 bg-bg-surface rounded-lg border border-border">
                            <span className="text-sm text-white">Alertas Sonoros</span>
                            <button
                                onClick={() => toggleSound()}
                                className={`w-10 h-6 rounded-full transition-colors ${soundEnabled ? 'bg-[#C6FF00]' : 'bg-bg-active'}`}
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

            {/* STATUS BAR — novo design (hidden on mobile) */}
            <footer className="hidden md:flex h-[30px] bg-bg-panel border-t border-border items-center px-3 shrink-0 select-none z-30 gap-4"
                style={{ fontFamily: 'var(--mono)', fontSize: 'var(--t-label)', color: 'var(--text-muted)' }}>
                <span className="flex items-center gap-1.5">
                    <span className="w-1.5 h-1.5 rounded-full animate-pulse" style={{ background: 'var(--accent)' }} />
                    <span style={{ color: 'var(--text)' }}>WS 42ms</span>
                </span>
                <span style={{ color: 'var(--text-dim)' }}>·</span>
                <span>{t('stat.heat')} <span style={{ color: 'var(--accent)' }}>{(portfolioHeat?.totalHeatPct ?? 0).toFixed(1)}%</span></span>
                <span>{t('stat.pl')} <span style={{ color: openTrades.reduce((s, tr) => s + (tr.pnlPercent || 0), 0) >= 0 ? 'var(--accent)' : 'var(--red)' }}>
                    {openTrades.reduce((s, tr) => s + (tr.pnlPercent || 0), 0) >= 0 ? '+' : ''}{openTrades.reduce((s, tr) => s + (tr.pnlPercent || 0), 0).toFixed(1)}%
                </span></span>
                {marketType === 'B3' && (
                    <span className="px-2 py-0.5 rounded font-bold animate-pulse" style={{ background: 'var(--amber-soft)', color: 'var(--amber)', border: '1px solid rgba(255,168,74,0.3)' }}>
                        ⚠ DADOS B3 SIMULADOS
                    </span>
                )}
                <div className="flex-1" />
                <span>BTC.D <span style={{ color: 'var(--text)' }}>---</span></span>
                <span>TVL <span style={{ color: 'var(--accent)' }}>---</span></span>
                <span>{t('header.fg')} <span style={{ color: 'var(--accent)' }}>{globalSentiment ? globalSentiment.value : '---'}</span></span>
                <span style={{ color: 'var(--text-dim)' }}>·</span>
                <span className="font-black tracking-widest opacity-40" style={{ color: 'var(--text)' }}>888+ v2.0</span>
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