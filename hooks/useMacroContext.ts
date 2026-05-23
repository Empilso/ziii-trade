import { useState, useEffect, useRef, useCallback } from 'react';
import { idbGet, idbSet } from '../services/idbCache';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type GlobalRegime =
  | 'STRONG_BULL'   // BTC dom caindo + TVL subindo → altseason / bull confirmado
  | 'BULL'          // BTC dom estável/caindo + TVL crescendo
  | 'NEUTRAL'       // dominância e TVL sem tendência clara
  | 'BEAR'          // BTC dom subindo + TVL caindo → fuga para BTC / risco off
  | 'CRASH';        // queda brusca de TVL + dominância disparando

export interface MacroContext {
  /** Dominância do BTC (%) — fonte CoinGecko /global */
  btcDominance: number;
  /** Variação de dominância em 24h (pontos percentuais) */
  btcDominanceDelta: number;
  /** TVL total DeFi em USD — fonte DeFi Llama /tvl */
  defiTvl: number;
  /** Variação do TVL em 24h (%) */
  defiTvlChange24h: number;
  /** Regime global calculado */
  regime: GlobalRegime;
  /** Score do regime: 0 (bear extremo) → 100 (bull extremo) */
  regimeScore: number;
  /** Descrição textual do regime para exibição */
  regimeLabel: string;
  /** Timestamp da última atualização */
  updatedAt: number;
  /** Flag de loading */
  loading: boolean;
  /** Mensagem de erro (se houver) */
  error: string | null;
}

const CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutos
const IDB_KEY = 'macro_context_v1';

// ---------------------------------------------------------------------------
// Helper: calcular regime global
// ---------------------------------------------------------------------------

function calcRegime(
  btcDom: number,
  btcDomDelta: number,
  tvlChange: number
): { regime: GlobalRegime; score: number; label: string } {
  // Pesos:
  // btcDomDelta negativo = capital fluindo para alts = bullish
  // tvlChange positivo  = dinheiro entrando em DeFi = bullish

  let score = 50; // neutro

  // Impacto da dominância BTC (peso 60%)
  // Dom < 40% → altseason extremo; Dom > 60% → fuga para BTC
  if (btcDomDelta < -1.5) score += 20;
  else if (btcDomDelta < -0.5) score += 10;
  else if (btcDomDelta > 1.5) score -= 20;
  else if (btcDomDelta > 0.5) score -= 10;

  if (btcDom < 42) score += 15;
  else if (btcDom < 48) score += 5;
  else if (btcDom > 58) score -= 15;
  else if (btcDom > 52) score -= 5;

  // Impacto do TVL DeFi (peso 40%)
  if (tvlChange > 3) score += 15;
  else if (tvlChange > 1) score += 7;
  else if (tvlChange < -3) score -= 15;
  else if (tvlChange < -1) score -= 7;

  score = Math.max(0, Math.min(100, score));

  let regime: GlobalRegime;
  let label: string;

  if (score >= 75) { regime = 'STRONG_BULL'; label = 'Bull Forte — Altseason ativo'; }
  else if (score >= 58) { regime = 'BULL'; label = 'Bull — Capital entrando em alts'; }
  else if (score >= 42) { regime = 'NEUTRAL'; label = 'Neutro — Sem tendência clara'; }
  else if (score >= 25) { regime = 'BEAR'; label = 'Bear — Fuga para BTC/stables'; }
  else { regime = 'CRASH'; label = 'Crash — Dominância disparando, TVL despencando'; }

  return { regime, score, label };
}

// ---------------------------------------------------------------------------
// Hook principal
// ---------------------------------------------------------------------------

export function useMacroContext(): MacroContext & { refresh: () => void } {
  const [data, setData] = useState<MacroContext>({
    btcDominance: 0,
    btcDominanceDelta: 0,
    defiTvl: 0,
    defiTvlChange24h: 0,
    regime: 'NEUTRAL',
    regimeScore: 50,
    regimeLabel: 'Neutro — carregando...',
    updatedAt: 0,
    loading: true,
    error: null,
  });

  const abortRef = useRef<AbortController | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const fetchMacro = useCallback(async (force = false) => {
    // 1. Verificar cache IDB
    if (!force) {
      try {
        const cached = await idbGet<MacroContext>(IDB_KEY, 'macro');
        if (cached && Date.now() - cached.updatedAt < CACHE_TTL_MS) {
          setData({ ...cached, loading: false, error: null });
          return;
        }
      } catch { /* cache miss — continuar */ }
    }

    // 2. Cancelar fetch anterior se houver
    if (abortRef.current) abortRef.current.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;

    setData(prev => ({ ...prev, loading: true, error: null }));

    try {
      // --- Fetch paralelo: CoinGecko global + DeFi Llama ---
      const [cgRes, llRes] = await Promise.allSettled([
        fetch(
          'https://api.coingecko.com/api/v3/global',
          { signal: ctrl.signal, headers: { Accept: 'application/json' } }
        ),
        fetch(
          'https://api.llama.fi/v2/historicalChainTvl',
          { signal: ctrl.signal, headers: { Accept: 'application/json' } }
        ),
      ]);

      // --- CoinGecko: dominância BTC ---
      let btcDominance = 0;
      let btcDominanceDelta = 0;
      if (cgRes.status === 'fulfilled' && cgRes.value.ok) {
        const cgJson = await cgRes.value.json();
        btcDominance = cgJson?.data?.market_cap_percentage?.btc ?? 0;
        // CoinGecko não fornece delta 24h direto → usamos dados anteriores do cache se disponíveis
        try {
          const prev = await idbGet<MacroContext>(IDB_KEY, 'macro');
          if (prev && prev.btcDominance > 0) {
            btcDominanceDelta = btcDominance - prev.btcDominance;
          }
        } catch { /* sem cache anterior */ }
      }

      // --- DeFi Llama: TVL total ---
      let defiTvl = 0;
      let defiTvlChange24h = 0;
      if (llRes.status === 'fulfilled' && llRes.value.ok) {
        const llJson: { date: number; tvl: number }[] = await llRes.value.json();
        if (Array.isArray(llJson) && llJson.length >= 2) {
          const latest = llJson[llJson.length - 1];
          const prev24h = llJson[llJson.length - 2];
          defiTvl = latest.tvl;
          defiTvlChange24h = prev24h.tvl > 0
            ? ((latest.tvl - prev24h.tvl) / prev24h.tvl) * 100
            : 0;
        }
      }

      const { regime, score, label } = calcRegime(btcDominance, btcDominanceDelta, defiTvlChange24h);

      const result: MacroContext = {
        btcDominance,
        btcDominanceDelta,
        defiTvl,
        defiTvlChange24h,
        regime,
        regimeScore: score,
        regimeLabel: label,
        updatedAt: Date.now(),
        loading: false,
        error: null,
      };

      setData(result);

      // Salvar no cache IDB
      try { await idbSet(IDB_KEY, result, 'macro'); } catch { /* ignore */ }

    } catch (err: unknown) {
      if (err instanceof Error && err.name === 'AbortError') return;
      const msg = err instanceof Error ? err.message : 'Erro desconhecido';
      setData(prev => ({ ...prev, loading: false, error: msg }));
    }
  }, []);

  useEffect(() => {
    fetchMacro();
    // Revalidar a cada 10 minutos
    timerRef.current = setInterval(() => fetchMacro(true), CACHE_TTL_MS);
    return () => {
      if (abortRef.current) abortRef.current.abort();
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [fetchMacro]);

  return { ...data, refresh: () => fetchMacro(true) };
}
