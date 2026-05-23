/**
 * ZIIII TRADE — GLOBAL APP STORE (Zustand)
 * 
 * Substitui os 40+ useState/useLocalStorage espalhados no App.tsx.
 * Cada slice agrupa estado por domínio. Sem prop drilling.
 *
 * COMO USAR:
 *   import { useAppStore } from '../store/appStore';
 *   const { activeSymbol, setActiveSymbol } = useAppStore();
 */

import { create } from 'zustand';
import { persist } from 'zustand/middleware';

// ─── TIPOS ────────────────────────────────────────────────────────────────────

export type MarketType = 'CRYPTO' | 'B3';
export type ChartType = 'TV' | 'QUANT';
export type SidebarTab = 'MARKET' | 'SCANNER' | 'VOLUME' | 'TRADES' | 'BACKTEST' | 'INTEL' | 'PULLBACK' | 'MASTER';
export type ScannerView = 'CONFIG' | 'RESULTS' | 'ANALYSIS';

export interface ChartTab {
  id: string;
  symbol: string;
  interval: string;
}

// ─── SLICES ───────────────────────────────────────────────────────────────────

interface ChartSlice {
  tabs: ChartTab[];
  activeTabId: string;
  chartType: ChartType;
  chartSplitView: boolean;
  visibleIndicators: string[];
  showRightPanel: boolean;
  activeTool: string;
  currentPrice: number | null;
  // actions
  setTabs: (tabs: ChartTab[]) => void;
  setActiveTabId: (id: string) => void;
  setChartType: (type: ChartType) => void;
  setChartSplitView: (v: boolean) => void;
  toggleIndicator: (key: string) => void;
  setShowRightPanel: (v: boolean) => void;
  setActiveTool: (tool: string) => void;
  setCurrentPrice: (price: number | null) => void;
  openSymbol: (symbol: string, interval?: string) => void;
  closeTab: (id: string) => void;
  updateActiveInterval: (interval: string) => void;
}

interface UISlice {
  sidebarTab: SidebarTab;
  scannerView: ScannerView;
  sidebarWidth: number;
  isMobile: boolean;
  mobileTab: 'CHART' | 'LIST' | 'SCANNER' | 'SETTINGS';
  mobileMenuOpen: boolean;
  quickSearchVisible: boolean;
  quickSearchTerm: string;
  showLiquidations: boolean;
  // actions
  setSidebarTab: (tab: SidebarTab) => void;
  setScannerView: (view: ScannerView) => void;
  setSidebarWidth: (w: number) => void;
  setIsMobile: (v: boolean) => void;
  setMobileTab: (tab: 'CHART' | 'LIST' | 'SCANNER' | 'SETTINGS') => void;
  setMobileMenuOpen: (v: boolean) => void;
  setQuickSearchVisible: (v: boolean) => void;
  setQuickSearchTerm: (term: string) => void;
  setShowLiquidations: (v: boolean) => void;
}

interface MarketSlice {
  marketType: MarketType;
  selectedExchange: string;
  isLoadingExchange: boolean;
  // actions
  setMarketType: (type: MarketType) => void;
  setSelectedExchange: (exchange: string) => void;
  setIsLoadingExchange: (v: boolean) => void;
}

interface TradeSettingsSlice {
  defaultLeverage: number;
  defaultCapital: number;
  soundEnabled: boolean;
  // actions
  setDefaultLeverage: (v: number) => void;
  setDefaultCapital: (v: number) => void;
  setSoundEnabled: (v: boolean) => void;
}

interface ScannerSettingsSlice {
  scanInterval: string;
  volumeScanInterval: string;
  volumeViewMode: 'SIMPLE' | 'MATRIX';
  masterMinConvergence: 2 | 3 | 4;
  masterCombineVolume: boolean;
  masterViewMode: 'LIST' | 'MATRIX';
  pullbackTF: string;
  // actions
  setScanInterval: (v: string) => void;
  setVolumeScanInterval: (v: string) => void;
  setVolumeViewMode: (v: 'SIMPLE' | 'MATRIX') => void;
  setMasterMinConvergence: (v: 2 | 3 | 4) => void;
  setMasterCombineVolume: (v: boolean) => void;
  setMasterViewMode: (v: 'LIST' | 'MATRIX') => void;
  setPullbackTF: (v: string) => void;
}

// ─── STORE COMPLETO ───────────────────────────────────────────────────────────

type AppStore = ChartSlice & UISlice & MarketSlice & TradeSettingsSlice & ScannerSettingsSlice;

const DEFAULT_TABS: ChartTab[] = [{ id: '1', symbol: 'BTCUSDT', interval: '1h' }];

export const useAppStore = create<AppStore>()(
  persist(
    (set, get) => ({
      // ── CHART SLICE ──
      tabs: DEFAULT_TABS,
      activeTabId: '1',
      chartType: 'TV',
      chartSplitView: false,
      visibleIndicators: ['Didi', 'ADX', 'BB', 'EMA20'],
      showRightPanel: window.innerWidth > 768,
      activeTool: 'Cursor',
      currentPrice: null,

      setTabs: (tabs) => set({ tabs }),
      setActiveTabId: (id) => set({ activeTabId: id }),
      setChartType: (chartType) => set({ chartType }),
      setChartSplitView: (chartSplitView) => set({ chartSplitView }),
      toggleIndicator: (key) => set((s) => ({
        visibleIndicators: s.visibleIndicators.includes(key)
          ? s.visibleIndicators.filter(k => k !== key)
          : [...s.visibleIndicators, key]
      })),
      setShowRightPanel: (showRightPanel) => set({ showRightPanel }),
      setActiveTool: (activeTool) => set({ activeTool }),
      setCurrentPrice: (currentPrice) => set({ currentPrice }),

      openSymbol: (symbol, interval = '1h') => {
        const { tabs, activeTabId } = get();
        const existing = tabs.find(t => t.symbol === symbol);
        if (existing) {
          set({ activeTabId: existing.id });
          if (existing.interval !== interval) {
            set({ tabs: tabs.map(t => t.id === existing.id ? { ...t, interval } : t) });
          }
        } else {
          const newTab: ChartTab = { id: Date.now().toString(), symbol, interval };
          set({ tabs: [...tabs, newTab], activeTabId: newTab.id });
        }
        if (window.innerWidth < 768) set({ showRightPanel: false });
      },

      closeTab: (id) => {
        const { tabs, activeTabId } = get();
        const newTabs = tabs.filter(t => t.id !== id);
        if (newTabs.length === 0) {
          const fallback: ChartTab = { id: Date.now().toString(), symbol: 'BTCUSDT', interval: '1h' };
          set({ tabs: [fallback], activeTabId: fallback.id });
        } else {
          set({ tabs: newTabs });
          if (activeTabId === id) set({ activeTabId: newTabs[newTabs.length - 1].id });
        }
      },

      updateActiveInterval: (interval) => {
        const { tabs, activeTabId } = get();
        set({ tabs: tabs.map(t => t.id === activeTabId ? { ...t, interval } : t) });
      },

      // ── UI SLICE ──
      sidebarTab: 'MARKET',
      scannerView: 'CONFIG',
      sidebarWidth: 320,
      isMobile: window.innerWidth < 768,
      mobileTab: 'CHART',
      mobileMenuOpen: false,
      quickSearchVisible: false,
      quickSearchTerm: '',
      showLiquidations: false,

      setSidebarTab: (sidebarTab) => set({ sidebarTab }),
      setScannerView: (scannerView) => set({ scannerView }),
      setSidebarWidth: (sidebarWidth) => set({ sidebarWidth }),
      setIsMobile: (isMobile) => set({ isMobile }),
      setMobileTab: (mobileTab) => set({ mobileTab }),
      setMobileMenuOpen: (mobileMenuOpen) => set({ mobileMenuOpen }),
      setQuickSearchVisible: (quickSearchVisible) => set({ quickSearchVisible }),
      setQuickSearchTerm: (quickSearchTerm) => set({ quickSearchTerm }),
      setShowLiquidations: (showLiquidations) => set({ showLiquidations }),

      // ── MARKET SLICE ──
      marketType: 'CRYPTO',
      selectedExchange: 'BINANCE',
      isLoadingExchange: false,

      setMarketType: (marketType) => set({ marketType }),
      setSelectedExchange: (selectedExchange) => set({ selectedExchange }),
      setIsLoadingExchange: (isLoadingExchange) => set({ isLoadingExchange }),

      // ── TRADE SETTINGS SLICE ──
      defaultLeverage: 10,
      defaultCapital: 100,
      soundEnabled: true,

      setDefaultLeverage: (defaultLeverage) => set({ defaultLeverage }),
      setDefaultCapital: (defaultCapital) => set({ defaultCapital }),
      setSoundEnabled: (soundEnabled) => set({ soundEnabled }),

      // ── SCANNER SETTINGS SLICE ──
      scanInterval: '1h',
      volumeScanInterval: '1h',
      volumeViewMode: 'SIMPLE',
      masterMinConvergence: 2,
      masterCombineVolume: true,
      masterViewMode: 'LIST',
      pullbackTF: '1h',

      setScanInterval: (scanInterval) => set({ scanInterval }),
      setVolumeScanInterval: (volumeScanInterval) => set({ volumeScanInterval }),
      setVolumeViewMode: (volumeViewMode) => set({ volumeViewMode }),
      setMasterMinConvergence: (masterMinConvergence) => set({ masterMinConvergence }),
      setMasterCombineVolume: (masterCombineVolume) => set({ masterCombineVolume }),
      setMasterViewMode: (masterViewMode) => set({ masterViewMode }),
      setPullbackTF: (pullbackTF) => set({ pullbackTF }),
    }),
    {
      name: 'ziii-app-store',
      // Só persistir preferências — não persistir estado volátil (price, mobile state, etc.)
      partialize: (s) => ({
        tabs: s.tabs,
        activeTabId: s.activeTabId,
        chartType: s.chartType,
        visibleIndicators: s.visibleIndicators,
        sidebarTab: s.sidebarTab,
        sidebarWidth: s.sidebarWidth,
        marketType: s.marketType,
        selectedExchange: s.selectedExchange,
        defaultLeverage: s.defaultLeverage,
        defaultCapital: s.defaultCapital,
        soundEnabled: s.soundEnabled,
        scanInterval: s.scanInterval,
        volumeScanInterval: s.volumeScanInterval,
        volumeViewMode: s.volumeViewMode,
        masterMinConvergence: s.masterMinConvergence,
        masterCombineVolume: s.masterCombineVolume,
        masterViewMode: s.masterViewMode,
        pullbackTF: s.pullbackTF,
        showLiquidations: s.showLiquidations,
      }),
    }
  )
);

// ─── SELECTORS (evita re-renders desnecessários) ──────────────────────────────

export const useActiveTab = () =>
  useAppStore(s => s.tabs.find(t => t.id === s.activeTabId) ?? s.tabs[0]);

export const useVisibleIndicatorsSet = () =>
  useAppStore(s => new Set(s.visibleIndicators));
