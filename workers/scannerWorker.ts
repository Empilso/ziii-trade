// Web Worker: roda as mesmas estratégias do Lab em tempo real (arquitetura unificada)
// O que é backtestado no Lab é exatamente o que este worker detecta no scanner.
import { STRATEGIES, StrategyType, buildIndicatorSnapshot, IndicatorSnapshot } from '../utils/strategies';
import { calculateADX } from '../utils/indicators';
import { calculateRealATR, detectRegime, adaptiveSLTP, MarketRegime, ATRResult } from '../utils/riskEngine';

export interface WorkerScanInput {
    symbol: string;
    candles: any[];
    volume: any[];
    strategies: StrategyType[];  // mesmas IDs do Lab
    comboMode: boolean;          // true = todas devem concordar; false = basta uma
}

export interface WorkerScanOutput {
    symbol: string;
    primaryType: 'BUY' | 'SELL' | null;
    signalName: string;
    confluence: string[];
    score: number;
    price: number;
    regime: MarketRegime;
    regimeConfidence: number;
    slPct: number;
    tpPct: number;
    atrPct: number;
    volTier: ATRResult['volTier'];
    indicatorSnapshot?: IndicatorSnapshot;
}

function computeSLTP(direction: 'BUY' | 'SELL', price: number, atr: ATRResult): { slPct: number; tpPct: number } {
    if (atr.current <= 0 || price <= 0) return { slPct: 1.5, tpPct: 3.0 };
    const { sl, tp } = adaptiveSLTP(direction, price, atr.current, atr.volTier);
    return {
        slPct: Math.abs(sl - price) / price * 100,
        tpPct: Math.abs(tp - price) / price * 100,
    };
}

// QI220 — modulação suave de score por regime de mercado
function applyRegimeModulation(
    score: number,
    regime: MarketRegime,
    confidence: number,
    isMomentumCombo: boolean
): number | null {
    if (!isMomentumCombo) return score;
    if (regime === 'RANGING') {
        if (confidence > 0.65) return null; // descarta — alta certeza de lateral
        if (confidence > 0.3)  return Math.round(score * (1 - confidence * 0.6));
    } else if (regime === 'STRONG_TREND' && confidence > 0.6) {
        return Math.min(Math.round(score * (1 + confidence * 0.25)), 100);
    }
    return score;
}

// Estratégias que operam EM TENDÊNCIA (PRESIDENTE com tendência) — sujeitas à modulação de regime
const TREND_STRATEGIES: StrategyType[] = ['AGULHADA_FULL', 'MOMENTUM', 'BREAKOUT', 'BB_EXPANSION'];

self.onmessage = (e: MessageEvent<WorkerScanInput>) => {
    const { symbol, candles, volume, strategies, comboMode } = e.data;

    try {
        if (candles.length < 50) {
            self.postMessage({ symbol, primaryType: null, signalName: '', confluence: [], score: 0, price: 0, regime: 'UNKNOWN', regimeConfidence: 0, slPct: 0, tpPct: 0, atrPct: 0, volTier: 'MEDIUM' });
            return;
        }

        const idx = candles.length - 1;
        const close = candles[idx].close;

        // ── Regime (QI220) — ADX 8 períodos para consistência com as estratégias ──
        const adxData = calculateADX(candles, 8);
        const atrResult = calculateRealATR(candles);
        const adxValues = adxData.rawAdx.filter((v: number) => !isNaN(v));
        const atrPctValues = (atrResult.atr14Pct as number[]).filter((v: number) => !isNaN(v));
        const { regime, confidence: regimeConfidence } = detectRegime(adxValues, atrPctValues);

        // ── Rodar cada estratégia selecionada (mesma lógica do Lab) ──────────
        const fired: Array<{ name: string; type: 'BUY' | 'SELL'; id: StrategyType }> = [];

        for (const id of strategies) {
            const strat = STRATEGIES[id];
            if (!strat) continue;
            try {
                const indicators = strat.prepareIndicators(candles, volume);
                const signal = strat.checkSignal(idx, candles, indicators);
                if (signal) {
                    fired.push({ name: strat.name, type: signal.type, id });
                }
            } catch {
                // estratégia sem dados suficientes — ignora
            }
        }

        if (fired.length === 0) {
            self.postMessage({ symbol, primaryType: null, signalName: '', confluence: [], score: 0, price: close, regime, regimeConfidence, slPct: 0, tpPct: 0, atrPct: atrResult.currentPct, volTier: atrResult.volTier });
            return;
        }

        // Verifica se alguma estratégia disparada é de tendência (sujeita à modulação)
        const hasTrendStrategy = fired.some(f => TREND_STRATEGIES.includes(f.id));

        // ── Modo CONFLUÊNCIA: TODAS as estratégias selecionadas devem concordar ─
        if (comboMode) {
            // Em confluência, exige que TODAS as estratégias selecionadas (não só as disparadas) concordem
            if (fired.length < strategies.length) {
                // Nem todas dispararam — sem sinal
                self.postMessage({ symbol, primaryType: null, signalName: '', confluence: [], score: 0, price: close, regime, regimeConfidence, slPct: 0, tpPct: 0, atrPct: atrResult.currentPct, volTier: atrResult.volTier });
                return;
            }

            const buys  = fired.filter(f => f.type === 'BUY');
            const sells = fired.filter(f => f.type === 'SELL');

            let primaryType: 'BUY' | 'SELL' | null = null;
            if (buys.length === fired.length) primaryType = 'BUY';
            else if (sells.length === fired.length) primaryType = 'SELL';

            if (!primaryType) {
                // Conflito de direção
                self.postMessage({ symbol, primaryType: null, signalName: '', confluence: [], score: 0, price: close, regime, regimeConfidence, slPct: 0, tpPct: 0, atrPct: atrResult.currentPct, volTier: atrResult.volTier });
                return;
            }

            // Score: base 50 + 15 por estratégia confirmada (máx 100)
            const rawScore = Math.min(50 + fired.length * 15, 100);
            const finalScore = applyRegimeModulation(rawScore, regime, regimeConfidence, hasTrendStrategy);
            if (finalScore === null) {
                self.postMessage({ symbol, primaryType: null, signalName: '', confluence: [], score: 0, price: close, regime, regimeConfidence, slPct: 0, tpPct: 0, atrPct: atrResult.currentPct, volTier: atrResult.volTier });
                return;
            }

            const confluence = fired.map(f => `✓ ${f.name}`);
            if (regime === 'STRONG_TREND' && regimeConfidence > 0.6)
                confluence.push(`Regime Favorável (${Math.round(regimeConfidence * 100)}%)`);

            const { slPct: slPctC, tpPct: tpPctC } = computeSLTP(primaryType, close, atrResult);
            const indicatorSnapshotC = buildIndicatorSnapshot(candles, volume, primaryType);
            self.postMessage({
                symbol, primaryType,
                signalName: fired.map(f => f.name).join(' + '),
                confluence, score: finalScore, price: close, regime, regimeConfidence,
                slPct: slPctC, tpPct: tpPctC, atrPct: atrResult.currentPct, volTier: atrResult.volTier,
                indicatorSnapshot: indicatorSnapshotC,
            });
            return;
        }

        // ── Modo INDIVIDUAL: basta uma estratégia disparar ────────────────────
        const buys  = fired.filter(f => f.type === 'BUY');
        const sells = fired.filter(f => f.type === 'SELL');
        const primaryType: 'BUY' | 'SELL' = buys.length >= sells.length ? 'BUY' : 'SELL';
        const primaryFired = primaryType === 'BUY' ? buys : sells;

        // Score: 40 base + 20 por cada confirmação adicional
        const rawScore = Math.min(40 + primaryFired.length * 20, 100);
        const finalScore = applyRegimeModulation(rawScore, regime, regimeConfidence, hasTrendStrategy);
        if (finalScore === null) {
            self.postMessage({ symbol, primaryType: null, signalName: '', confluence: [], score: 0, price: close, regime, regimeConfidence, slPct: 0, tpPct: 0, atrPct: atrResult.currentPct, volTier: atrResult.volTier });
            return;
        }

        const { slPct, tpPct } = computeSLTP(primaryType, close, atrResult);
        const indicatorSnapshot = buildIndicatorSnapshot(candles, volume, primaryType);
        self.postMessage({
            symbol, primaryType,
            signalName: primaryFired[0]?.name ?? '',
            confluence: primaryFired.map(f => `✓ ${f.name}`),
            score: finalScore, price: close, regime, regimeConfidence,
            slPct, tpPct, atrPct: atrResult.currentPct, volTier: atrResult.volTier,
            indicatorSnapshot,
        });

    } catch {
        self.postMessage({ symbol, primaryType: null, signalName: '', confluence: [], score: 0, price: 0, regime: 'UNKNOWN', regimeConfidence: 0, slPct: 0, tpPct: 0, atrPct: 0, volTier: 'MEDIUM' });
    }
};
