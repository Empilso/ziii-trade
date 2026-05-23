# ZIII TRADING — CONTEXTO TÉCNICO MASTER

> Documento vivo. Atualizar sempre que novas features forem implementadas.
> Stack: React 19 + TypeScript 5.8 + Vite + Tailwind (CDN dev) · Binance API (spot + futures)

---

## 1. ARQUITETURA GERAL

```
App.tsx (orquestrador principal)
├── hooks/           ← estado e lógica de negócio
├── components/      ← UI pura, sem lógica de busca
├── utils/           ← cálculos puros (sem React)
├── services/        ← fetch/WebSocket externos
└── types.ts         ← interfaces globais (CandleData, VolumeData, etc.)
```

---

## 2. MAPA DE HOOKS

| Hook | Responsabilidade | Deps externas |
|------|-----------------|--------------| 
| `useWatchlist` | Lista de pares + filtros + tendência | Binance REST 24h |
| `useScanner` | Varredura multi-TF de sinais (Web Workers futuro) | `useBacktest`, `useAlerts` |
| `useMarketData` | Fear & Greed, indicadores do ativo ativo | CoinGecko |
| `useAlerts` | Toast + som de alerta | — |
| `useTrackedTrades` | Monitor de até 100 trades simultâneos via WS | Binance miniTicker WS |
| `useBacktest` | Motor de backtesting com ranking/sort | `utils/signals.ts` |
| `useCoinDNA` | Perfil completo de cada moeda (24h cache) | `useLongHistory`, CoinGecko |
| `useLongHistory` | Fetch paginado de dados históricos longos | Binance REST paginado |
| `useSignalDatabase` | Loop de Lapidação: log → outcome → performance | `idbCache` |
| `useLocalStorage` | Persistência de settings | localStorage |
| `useMacroContext` | Dominância BTC + TVL DeFi Llama + regime global | CoinGecko /global, DeFi Llama /v2/historicalChainTvl |

---

## 3. MAPA DE UTILS

| Arquivo | O que contém |
|---------|-------------|
| `indicators.ts` | SMA, EMA, RSI, BB, ADX, Didi, TRIX, StochRSI, MACD, OBV, CVD |
| `strategies.ts` | 10 estratégias backtestáveis (ver Seção 5) |
| `signals.ts` | `runBacktest`, `checkAgulhadaSignal`, `calculateIndicatorStates`, `analyzeSignals` |
| `riskEngine.ts` | ATR real (Wilder), Kelly, Portfolio Heat, VaR, Monte Carlo, Sharpe/Sortino/Calmar, detectRegime, adaptiveSLTP |
| `coinDna.ts` | `CoinDNA` interface, `calculateCoinDNA`, `dnaInterpretation` |

---

## 4. MAPA DE SERVICES

| Arquivo | Endpoints | TTL cache |
|---------|-----------|-----------| 
| `binanceService.ts` | Spot REST: klines, 24h ticker, orderbook | 5 min |
| `futuresService.ts` | Futures REST: funding, OI, L/S ratio, taker ratio, liquidações WS | 10 min |
| `idbCache.ts` | IndexedDB multi-store: candles (5m), dna (24h), signals (∞), macro (10m) | — |
| `exchangeManager.ts` | Abstração multi-exchange | — |

---

## 5. ESTRATÉGIAS IMPLEMENTADAS (10 total)

### Grupo A — Tendência

| ID | Nome | Lógica Principal | Melhor TF | Status |
|----|------|-----------------|-----------|--------|
| `MOMENTUM` | Agulhada de Momentum | Didi crossover perto do zero + ADX > 20 crescendo + volume ≥ média · ATR real p/ SL/TP | 1h, 4h | ✅ Corrigida v2 |
| `PULLBACK` | Pullback de Tendência | EMA20 > EMA50 > EMA200 + toque na EMA20 + RSI 38-62 + volume decrescente no pullback | 1h, 4h | ✅ Corrigida v2 |
| `BREAKOUT` | Breakout Real | ATR comprimido + rompimento com vol ≥ 1.5× + ADX crescendo | 4h, 1d | ✅ Nova |

### Grupo B — Reversão

| ID | Nome | Lógica Principal | Melhor TF | Status |
|----|------|-----------------|-----------|--------|
| `REVERSION` | Exaustão de Tendência | RSI > 75/< 25 + BB penetration + divergência bônus | 1h, 4h | ✅ Corrigida v2 |
| `RSI_DIVERGENCE` | Divergência RSI/Preço | Preço faz novo extremo mas RSI diverge → reversão. Win rate histórico ~65% | 1h, 4h, 1d | ✅ Nova |
| `VOLUME_SPIKE` | Spike Volume + Rejeição | Vol ≥ 2.5× + pavio > 45% range + contexto de tendência prévia | qualquer | ✅ Corrigida v2 |
| `ENGULFING` | Engulfing com Volume | Vela engole corpo anterior + vol > 1.2× + filtro RSI | 1h, 4h | ✅ Nova |

### Grupo C — Price Action

| ID | Nome | Lógica Principal | Melhor TF | Status |
|----|------|-----------------|-----------|--------|
| `FALSE_BREAK` | Armadilha de Rompimento | Falso rompimento de 20-candle H/L + vol ≥ 1.3× (smart money) | 1h, 4h | ✅ Corrigida v2 |
| `INSIDE_BAR` | Inside Bar Breakout | Vela dentro do range da mãe → breakout confirmado com vol crescente | 4h, 1d | ✅ Nova |
| `SQUEEZE` | Squeeze Momentum | BB dentro do KC = compressão → explosão quando BB expande. Momentum direcional | 1h, 4h | ✅ Nova |

---

## 6. COIN DNA — ESTRUTURA

Cada moeda tem um perfil calculado de dados históricos longos (90d+ candles):

```
CoinDNA {
  atr14_1h_pct, atr14_4h_pct, atr14_1d_pct   // volatilidade por TF
  dailyRange_pct                                // range médio diário 90d
  histVol_30d                                  // HV anualizado
  volTier: ULTRA_LOW | LOW | MEDIUM | HIGH | EXTREME
  marketCapTier: MEGA | LARGE | MID | SMALL | MICRO
  betaBTC                                      // correlação com BTC (-1 a +1)
  meanReversionScore                           // 0=trend, 100=mean reversion
  adaptiveSLTP: { '1h': {slMultiplier, tpMultiplier, atr, atrPct}, ... }
  signalPerformance: Record<strategyKey, SignalPerformanceEntry>
  lastCalculated                               // timestamp — recalcula após 24h
}
```

**Multipliers adaptativos por volTier:**
- EXTREME: SL×1.5, TP×2.5
- HIGH: SL×2.0, TP×3.0
- MEDIUM: SL×2.0, TP×3.5
- LOW: SL×2.5, TP×4.0
- ULTRA_LOW: SL×3.0, TP×5.0

---

## 7. LOOP DE LAPIDAÇÃO (Signal Database)

**Fluxo completo:**
```
Scanner dispara sinal (score ≥ 60)
    ↓
App.tsx loga via logSignal() → idb.signals
    ↓
Cada tick de preço → checkPendingOutcomes()
    ↓
Outcome: WIN / LOSS / TIMEOUT (após 20 candles)
    ↓
rebuildPerformance() → StrategyPerformance por (symbol × TF × strategy)
    ↓
getSignalQuality() → PROVEN / LEARNING / WEAK / UNTESTED
    ↓
BacktestPanel.tsx e CoinIntelPanel.tsx exibem histórico
```

**Badges de qualidade:**
- `PROVEN`: ≥20 sinais resolvidos, win rate ≥ 55%
- `LEARNING`: 5-19 sinais resolvidos
- `WEAK`: ≥20 sinais, win rate < 55%
- `UNTESTED`: < 5 sinais resolvidos

---

## 8. SIDEBAR TABS (App.tsx)

| Tab | Cor | Conteúdo |
|-----|-----|---------|
| Lista | Azul | Watchlist com filtros de setor |
| Scan | Verde lima | Scanner multi-TF + Matrix |
| Vol | Branco | Volume scanner (RVOL) |
| Trades | Verde | TradeMonitor (até 100 trades, WS) |
| Lab | Verde lima | BacktestPanel (10 estratégias × N TFs) |
| Intel | Ciano | CoinIntelPanel (DNA + Futures + Signals) |

---

## 9. MACRO CONTEXT (useMacroContext)

Hook autônomo que fornece contexto macro global para enriquecer sinais do scanner.

### Fontes de dados
| Dado | Endpoint | Frequência |
|------|----------|-----------|
| Dominância BTC (%) | `https://api.coingecko.com/api/v3/global` | A cada 10min |
| TVL Total DeFi | `https://api.llama.fi/v2/historicalChainTvl` | A cada 10min |

### Regimes calculados
| Regime | Condição | Score |
|--------|----------|-------|
| `STRONG_BULL` | BTC dom caindo + TVL crescendo forte | 75-100 |
| `BULL` | BTC dom estável/caindo + TVL positivo | 58-74 |
| `NEUTRAL` | Sem tendência clara | 42-57 |
| `BEAR` | BTC dom subindo + TVL negativo | 25-41 |
| `CRASH` | BTC dom disparando + TVL despencando | 0-24 |

### Como usar no App.tsx
```typescript
import { useMacroContext } from './hooks/useMacroContext';
import MacroContextBadge from './components/MacroContextBadge';

// No componente:
const macro = useMacroContext();

// Na sidebar (acima do Fear & Greed):
<MacroContextBadge macro={macro} />

// Badge compacto na toolbar:
<MacroContextBadge macro={macro} compact />
```

### Cache
- Armazenado no IndexedDB store `macro` com key `macro_context_v1`
- TTL: 10 minutos (mesmo que `idb.macro`)
- Fallback gracioso: se ambas as APIs falharem, mantém último estado cacheado

---

## 10. PENDING — PRÓXIMAS IMPLEMENTAÇÕES PRIORIZADAS

### P0 — Crítico (impacta qualidade dos sinais)
- [x] `useTrackedTrades`: WS onmessage unificado — elimina cálculo duplo de PnL e side-effects dentro do setState
- [x] Deduplicação de sinais no Loop de Lapidação: hash por preço (4 sig figs) em vez de janela de 1 minuto
- [x] `App.tsx`: `SYMBOL_TO_CG` movido para `utils/coinGecko.ts` com `fetchMarketCaps` cacheado (TTL 10min)

### P1 — Alta prioridade
- [x] Portfolio Heat no TradeMonitor — já implementado em `useTrackedTrades` + `riskEngine`
- [x] `useBacktest`: fee de 0.2% round-trip + Sharpe Ratio — já implementado
- [x] `BacktestPanel`: curvas Monte Carlo (p5/p50/p95) — já implementado e exibido no card expandido

### P2 — Média prioridade
- [x] `useFuturesData` hook reativo: polling a cada 5min de funding/OI para watchlist (hooks/useFuturesData.ts)
- [x] Stream de liquidações no gráfico: `useLiquidations` + overlay no ProChart (botão LIQ na toolbar)
- [x] **Macro context**: `useMacroContext` — dominância BTC (CoinGecko) + TVL DeFi (DeFi Llama) → regime global STRONG_BULL/BULL/NEUTRAL/BEAR/CRASH com score 0-100. Componente `MacroContextBadge` para exibição na sidebar e toolbar.

### P3 — Futura (Agentes Python)
- [ ] **Signal Validator Agent**: modelo ML que classifica qualidade de sinais em tempo real
- [ ] **Regime Detector Agent**: identifica mercado (TRENDING/RANGING/HIGH_VOL/CRASH) com ML
- [ ] **Portfolio Guard Agent**: monitora correlação entre posições abertas, alerta concentração
- [ ] WebSocket bridge: Python agents ↔ frontend via ws://localhost:8765
- [ ] **Integrar `macro.regime` no score do scanner**: sinal BUY em regime BEAR recebe penalidade de -15pts; sinal em STRONG_BULL recebe bônus de +10pts

---

## 11. REGRAS DE ENGENHARIA

### React 19 + TypeScript 5.8
- `key` prop NÃO pode ser passada para componentes customizados → usar `<React.Fragment key={...}><Comp /></React.Fragment>`
- `Object.values(Record<string, T>)` pode inferir `unknown` → cast explícito: `(Object.values(x) as T[])`

### API Limits
- Binance spot REST: 1200 req/min (peso). Usar cache IndexedDB agressivamente.
- Binance futures REST: mesmo limite. `fetchFuturesSnapshot` usa `Promise.allSettled` para não travar.
- CoinGecko free tier: 10-30 req/min. Usar apenas no `buildDNA` (24h cache) e `useMacroContext` (10min cache).
- DeFi Llama: sem rate limit documentado. Usar TTL 10min para não abusar.
- Paginação histórica: BATCH_SIZE=1000, sleep 300ms entre batches.

### IndexedDB — Stores e TTLs
```
idb.candles  → TTL 5min   (dados de chart ativos)
idb.dna      → TTL 24h    (perfis CoinDNA + histórico longo)
idb.signals  → TTL ∞      (Loop de Lapidação, nunca expira)
idb.macro    → TTL 10min  (funding/OI, Fear&Greed, MacroContext)
```

### Performance
- Cálculo de indicadores: 1 passagem pelo array → sem recalcular por candle
- Scanner usa batches de 5 símbolos com 100ms entre lotes
- DNA: calculatingRef previne cálculos duplicados simultâneos
- Web Workers: planejado para scanner (4 workers paralelos)

---

## 12. CONTEXTO DE AGENTES (Roadmap)

### Arquitetura Alvo

```
┌─────────────────────────────────────────────────┐
│                  Frontend React                  │
│  Scanner → Signal DB → Trade Monitor → Charts   │
│  useMacroContext → regime global em tempo real   │
└──────────────┬──────────────────────────────────┘
               │ WebSocket ws://localhost:8765
┌──────────────▼──────────────────────────────────┐
│              Agent Orchestrator (Python)         │
│  ┌──────────────┐ ┌──────────────┐ ┌──────────┐ │
│  │ SignalAgent  │ │ RegimeAgent  │ │ RiskAgent│ │
│  │ (classifica) │ │ (detecta TF) │ │ (guard)  │ │
│  └──────────────┘ └──────────────┘ └──────────┘ │
│         ↓                ↓              ↓        │
│  ┌──────────────────────────────────────────┐   │
│  │         Data Layer (PostgreSQL/DuckDB)   │   │
│  │  signals | regimes | positions | alerts  │   │
│  └──────────────────────────────────────────┘   │
└─────────────────────────────────────────────────┘
```

### Signal Validator Agent
- Input: símbolo, TF, estratégia, contexto (funding, OI, regime, Fear&Greed, **macro.regime**)
- Output: score de qualidade 0-100 + reasoning
- Modelo: Random Forest ou LightGBM treinado no histórico do Signal DB
- Treino: a cada 100 novos sinais resolvidos

### Regime Detector Agent
- Input: candles 1d dos últimos 90d + VIX crypto (via dominância BTC) + **useMacroContext.regimeScore**
- Output: STRONG_TREND / WEAK_TREND / RANGING / HIGH_VOL / CRASH
- Lógica atual (frontend): ADX + ATR percentil (ver `riskEngine.detectRegime`) + **macro.regime**
- Lógica futura: Hidden Markov Model ou k-means nos retornos diários

### Portfolio Guard Agent
- Monitora posições abertas em tempo real
- Calcula correlação entre pares (usando betaBTC do DNA)
- Alerta quando: heat > 6%, concentração > 40% num setor, 3+ posições correlacionadas ≥ 0.8

---

## 13. GLOSSÁRIO RÁPIDO

| Termo | Significado |
|-------|-------------|
| ATR | Average True Range (Wilder) — mede volatilidade em valor absoluto |
| Kelly | Kelly Criterion — fracção ótima do capital a arriscar por trade |
| Heat | Soma do risco de todas posições abertas como % do capital total |
| VaR | Value at Risk — perda máxima esperada em X% dos cenários históricos |
| CVD | Cumulative Volume Delta — acumulado de (buyVol - sellVol) |
| OI | Open Interest — contratos futuros abertos (mede alavancagem do mercado) |
| Funding | Taxa paga entre longs e shorts a cada 8h em futuros perpétuos |
| L/S Ratio | Long/Short Ratio dos top traders — mede posicionamento institucional |
| Agulhada | Setup do Didi Index: médias curta e longa se cruzam perto do zero |
| Squeeze | Bollinger Bands dentro do Keltner Channel = compressão de volatilidade |
| Inside Bar | Vela completamente dentro do range da vela anterior |
| Engulfing | Vela que engole o corpo inteiro da vela anterior |
| Divergência | Preço e indicador apontam direções opostas = sinal de reversão |
| DNA | Perfil completo de comportamento histórico de uma moeda |
| Lapidação | Loop de refinamento contínuo: log → outcome → aprendizado |
| BTC Dominance | % do market cap total que pertence ao Bitcoin — proxy de risk-off/on |
| DeFi TVL | Total Value Locked em protocolos DeFi — proxy de apetite por risco em cripto |
| Global Regime | Estado macro do mercado cripto: STRONG_BULL → BULL → NEUTRAL → BEAR → CRASH |
