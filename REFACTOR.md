# 🏗️ ZIIII TRADE — PLANO DE REFATORAÇÃO

> Baseado na filosofia de Jim Simons (separação clara de responsabilidades) + Kent Beck (passos pequenos e seguros)

## STATUS

| Fase | Item | Status |
|------|------|--------|
| 0 | Zustand store criado (`store/appStore.ts`) | ✅ FEITO |
| 1 | Extrair `ScannerPanel` do App.tsx | ⬜ PENDENTE |
| 2 | Extrair `MasterPanel` do App.tsx | ⬜ PENDENTE |
| 3 | Extrair `PullbackPanel` do App.tsx | ⬜ PENDENTE |
| 4 | Extrair `WatchlistPanel` do App.tsx | ⬜ PENDENTE |
| 5 | Extrair `VolumePanel` do App.tsx | ⬜ PENDENTE |
| 6 | Extrair `TradesPanel` do App.tsx | ⬜ PENDENTE |
| 7 | Extrair `ChartArea` (tabs + controles + chart) | ⬜ PENDENTE |
| 8 | Migrar App.tsx para usar store (remover useState) | ⬜ PENDENTE |
| 9 | Limpar @ts-ignore e tipar interfaces faltantes | ⬜ PENDENTE |

---

## FASE 0 — STORE (CONCLUÍDA)

O arquivo `store/appStore.ts` substitui os seguintes `useState`/`useLocalStorage` do App.tsx:

```
tabs, activeTabId, marketType, selectedExchange, isLoadingExchange,
currentPrice, isMobile, mobileMenuOpen, mobileTab, chartType, chartSplitView,
visibleIndicatorsArr, sidebarTab, showRightPanel, scannerView, liveSignals,
volumeScanInterval, volumeViewMode, volumeSortMode, contextMenu,
activeTool, quickSearchVisible, quickSearchTerm, sidebarWidth,
explanationModalVisible, defaultLeverage, defaultCapital,
pullbackTF, masterMinConvergence, masterCombineVolume, masterViewMode,
masterExpanded, showLiquidations
```

**Para instalar o Zustand:**
```bash
npm install zustand
```

---

## FASE 1 — EXTRAIR PAINÉIS DO SIDEBAR

### Estrutura de destino

```
components/
├── panels/
│   ├── ScannerPanel.tsx      ← Todo bloco sidebarTab === 'SCANNER'
│   ├── MasterPanel.tsx       ← Todo bloco sidebarTab === 'MASTER'
│   ├── PullbackPanel.tsx     ← Todo bloco sidebarTab === 'PULLBACK'
│   ├── WatchlistPanel.tsx    ← Todo bloco sidebarTab === 'MARKET'
│   ├── VolumePanel.tsx       ← Todo bloco sidebarTab === 'VOLUME'
│   └── TradesPanel.tsx       ← Todo bloco sidebarTab === 'TRADES'
```

### Padrão de cada Panel

```tsx
// components/panels/ScannerPanel.tsx
import { useAppStore } from '../../store';
import { useScanner } from '../../hooks/useScanner';

export function ScannerPanel() {
  // Lê do store — sem props!
  const { scannerView, setScannerView, selectedExchange } = useAppStore();
  const scanner = useScanner(...);

  return <div>...</div>;
}
```

### App.tsx após extração

```tsx
// Sidebar content — 8 linhas no lugar de ~1500
<div className="flex-1 overflow-hidden flex flex-col bg-tvBg">
  {sidebarTab === 'MARKET'   && <WatchlistPanel />}
  {sidebarTab === 'SCANNER'  && <ScannerPanel />}
  {sidebarTab === 'PULLBACK' && <PullbackPanel />}
  {sidebarTab === 'MASTER'   && <MasterPanel />}
  {sidebarTab === 'TRADES'   && <TradesPanel />}
  {sidebarTab === 'VOLUME'   && <VolumePanel />}
  {sidebarTab === 'BACKTEST' && <BacktestPanel symbol={activeTab.symbol} interval={activeTab.interval} />}
  {sidebarTab === 'INTEL'    && <CoinIntelPanel symbol={activeTab.symbol} />}
</div>
```

---

## FASE 2 — EXTRAIR ChartArea

```
components/
├── chart/
│   ├── ChartArea.tsx         ← Chart + ProChart + toolbar de indicadores
│   ├── ChartTabs.tsx         ← Barra de tabs (símbolo, timeframe, botões)
│   ├── ChartControls.tsx     ← Intervalos + indicadores + split view
│   └── AlertToast.tsx        ← Toast de alertas
```

---

## FASE 3 — MIGRAR useState → store

Cada `useState` / `useLocalStorage` no App.tsx deve ser substituído pela chamada equivalente do store:

```tsx
// ANTES
const [sidebarTab, setSidebarTab] = useLocalStorage<SidebarTab>('ziii_sidebarTab', 'MARKET');

// DEPOIS
const { sidebarTab, setSidebarTab } = useAppStore();
```

---

## REGRAS DE OURO DA REFATORAÇÃO

1. **Um painel por commit** — nunca refatorar dois painéis de uma vez
2. **App.tsx deve compilar após cada step** — sem quebrar build
3. **Não mudar lógica** — só mover código. Mudanças de comportamento = PR separado
4. **@ts-ignore** — registrar no arquivo `TODO_TYPES.md` para resolver depois
5. **Testar no browser** após cada extração antes do próximo passo

---

## PRÓXIMO PASSO IMEDIATO

```bash
# 1. Instalar Zustand
npm install zustand

# 2. Verificar que o store importa corretamente
# Adicionar em qualquer componente de teste:
import { useAppStore } from './store';

# 3. Começar extração do ScannerPanel (menor risco, mais isolado)
```

---

## PROBLEMA: App.tsx tem bloco Scanner duplicado

Na linha ~1100 do App.tsx existe:
```tsx
{sidebarTab === 'SCANNER' && (
  <div className="flex flex-col h-full animate-fade-in relative">
    {/* ... (Scanner Config & Results same as before) ... */}
    {/* Duplicate Block Removed */}

    {sidebarTab === 'SCANNER' && (   // <-- CONDICIONAL DENTRO DE SI MESMO!
      <div className="flex flex-col h-full animate-fade-in bg-[#131722]">
```

**Fix:** Ao extrair o ScannerPanel, remover o bloco externo (wrapper desnecessário) e manter apenas o bloco interno com o conteúdo real.

---

*Última atualização: Mai/2026 — Refatoração iniciada*
