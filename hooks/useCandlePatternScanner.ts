// useCandlePatternScanner — detecta padrões de candle com contexto de nível e volume
// Padrões: Engulfing, Hammer/Shooting Star, Morning/Evening Star, Inside Bar, Doji+Squeeze
// Score = qualidade do padrão + confluência com nível + RVOL + RSI

import { useState, useCallback, useRef } from 'react'
import { fetchMultipleOHLCV } from '../services/binanceOHLCV'
import type { OHLCVPoint } from '../config/leadLagConfig'
import { DEFAULT_DB_SYMBOLS } from '../config/doubleBreakConfig'
import type { ScannerMarket } from '../services/exchangeTypes'

// ── Tipos públicos ────────────────────────────────────────────────────────────

export type CandlePattern =
    | 'ENGULFING_BULL'
    | 'ENGULFING_BEAR'
    | 'HAMMER'
    | 'SHOOTING_STAR'
    | 'MORNING_STAR'
    | 'EVENING_STAR'
    | 'INSIDE_BAR'
    | 'DOJI_SQUEEZE'

export const PATTERN_LABELS: Record<CandlePattern, string> = {
    ENGULFING_BULL: 'Engulfing Alta',
    ENGULFING_BEAR: 'Engulfing Baixa',
    HAMMER:         'Martelo',
    SHOOTING_STAR:  'Shooting Star',
    MORNING_STAR:   'Morning Star',
    EVENING_STAR:   'Evening Star',
    INSIDE_BAR:     'Inside Bar',
    DOJI_SQUEEZE:   'Doji + Squeeze',
}

export const PATTERN_DIRECTION: Record<CandlePattern, 'BUY' | 'SELL' | 'WATCH'> = {
    ENGULFING_BULL: 'BUY',
    ENGULFING_BEAR: 'SELL',
    HAMMER:         'BUY',
    SHOOTING_STAR:  'SELL',
    MORNING_STAR:   'BUY',
    EVENING_STAR:   'SELL',
    INSIDE_BAR:     'WATCH',
    DOJI_SQUEEZE:   'WATCH',
}

export type TrendBias = 'BULL' | 'BEAR' | 'NEUTRAL'

export interface CandleSignal {
    symbol:          string
    tf:              string
    pattern:         CandlePattern
    direction:       'BUY' | 'SELL' | 'WATCH'
    price:           number   // preço de fechamento do último candle do padrão
    score:           number   // 0-100
    rvol:            number   // volume relativo (1.0 = média)
    rsi:             number
    nearLevel:       boolean  // próximo de suporte/resistência detectado
    nearLevelPrice?: number
    nearLevelType?:  'TOP' | 'BOTTOM'
    rangeBottom?:    number   // suporte mais próximo abaixo (fundo do range)
    rangeTop?:       number   // resistência mais próxima acima (topo do range)
    rangeWidthPct?:  number   // % de largura do range (RR potencial)
    rangePct?:       number   // 0-100: posição no range (0=fundo real, 100=topo real)
    htfBias?:        TrendBias  // tendência do timeframe superior (EMA 21/50 + slope)
    htfTf?:          string     // qual TF foi usado para o bias (ex: '4h')
}

export const CANDLE_SCAN_TFS = ['15m', '1h', '4h', '1d'] as const
export type CandleScanTF = typeof CANDLE_SCAN_TFS[number]

export type CandleScanPhase = 'IDLE' | 'FETCHING' | 'ANALYZING' | 'DONE' | 'ERROR'

const TF_LIMIT: Record<CandleScanTF, number> = {
    '15m': 120,
    '1h':  100,
    '4h':   80,
    '1d':   60,
}

const LS_CANDLE_SYMS = 'ziii_candle_symbols'
const LS_CANDLE_TFS  = 'ziii_candle_tfs'
const DEFAULT_SYMBOLS = ['BTCUSDT', ...DEFAULT_DB_SYMBOLS]
const DEFAULT_ACTIVE_TFS: CandleScanTF[] = ['1h', '4h']

function loadSymbols(): string[] {
    try { const r = localStorage.getItem(LS_CANDLE_SYMS); return r ? JSON.parse(r) : DEFAULT_SYMBOLS } catch { return DEFAULT_SYMBOLS }
}
function loadActiveTFs(): CandleScanTF[] {
    try { const r = localStorage.getItem(LS_CANDLE_TFS); return r ? JSON.parse(r) : DEFAULT_ACTIVE_TFS } catch { return DEFAULT_ACTIVE_TFS }
}

// ── RSI simples (Wilder) ──────────────────────────────────────────────────────

function rsiAt(closes: number[], idx: number, period = 14): number {
    const slice = closes.slice(Math.max(0, idx - period * 3), idx + 1)
    if (slice.length < period + 1) return 50
    let avgGain = 0, avgLoss = 0
    for (let i = 1; i <= period; i++) {
        const d = slice[i] - slice[i - 1]
        if (d > 0) avgGain += d; else avgLoss -= d
    }
    avgGain /= period; avgLoss /= period
    for (let i = period + 1; i < slice.length; i++) {
        const d = slice[i] - slice[i - 1]
        avgGain = (avgGain * (period - 1) + Math.max(d, 0)) / period
        avgLoss = (avgLoss * (period - 1) + Math.max(-d, 0)) / period
    }
    return avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss)
}

// ── EMA simples (exponential) ─────────────────────────────────────────────────

function calcEmaArr(closes: number[], period: number): number[] {
    const k = 2 / (period + 1)
    const out: number[] = new Array(closes.length).fill(0)
    out[0] = closes[0]
    for (let i = 1; i < closes.length; i++) {
        out[i] = closes[i] * k + out[i - 1] * (1 - k)
    }
    return out
}

// ── Trend Bias via EMA 21/50 stack + slope (Elder Triple Screen adaptado) ─────
// Pesquisa: EMA21 > EMA50 + slope > 0.05% em 5 candles = BULL confirmado
// ADX implícito via slope — se EMA não inclina, não tem tendência (é lateral)
// TF mapping: 15m→1H+4H, 1H→4H+1D, 4H→1D (HTF define o "tide" — maré do mercado)

const HTF_MAP: Record<string, string[]> = {
    '15m': ['1h', '4h'],
    '1h':  ['4h', '1d'],
    '4h':  ['1d'],
    '1d':  ['1d'],
}

function calcTrendBias(candles: OHLCVPoint[]): TrendBias {
    if (candles.length < 55) return 'NEUTRAL'
    const closes = candles.map(c => c.close)
    const e21 = calcEmaArr(closes, 21)
    const e50 = calcEmaArr(closes, 50)
    const last = closes.length - 1
    const price = closes[last]

    // Slope da EMA21 sobre os últimos 5 candles (confirma direção com intensidade)
    // Threshold 0.05%: baixo o suficiente para capturar tendência suave, alto o suficiente para ignorar lateral
    const slope21 = (e21[last] - e21[last - 5]) / e21[last - 5] * 100

    const bullStack = price > e21[last] && e21[last] > e50[last] && slope21 > 0.05
    const bearStack = price < e21[last] && e21[last] < e50[last] && slope21 < -0.05

    if (bullStack) return 'BULL'
    if (bearStack) return 'BEAR'
    return 'NEUTRAL'
}

// ── RVOL (volume atual / média últimos N candles) ─────────────────────────────

function calcRVOL(candles: OHLCVPoint[], idx: number, period = 20): number {
    if (idx < 1) return 1
    const start = Math.max(0, idx - period)
    const avg = candles.slice(start, idx).reduce((s, c) => s + c.volume, 0) / (idx - start)
    return avg > 0 ? candles[idx].volume / avg : 1
}

// ── Níveis de suporte/resistência rápidos (últimos fractals) ─────────────────

interface Level { price: number; type: 'TOP' | 'BOTTOM' }

function detectLevels(candles: OHLCVPoint[], lookback = 50): Level[] {
    const levels: Level[] = []
    const start = Math.max(2, candles.length - lookback)
    for (let i = start; i < candles.length - 2; i++) {
        const c = candles[i]
        const p1 = candles[i - 1], p2 = candles[i - 2]
        const n1 = candles[i + 1], n2 = candles[i + 2]
        if (c.high > p1.high && c.high > p2.high && c.high > n1.high && c.high > n2.high)
            levels.push({ price: c.high, type: 'TOP' })
        if (c.low < p1.low && c.low < p2.low && c.low < n1.low && c.low < n2.low)
            levels.push({ price: c.low, type: 'BOTTOM' })
    }
    return levels
}

function nearestLevel(price: number, levels: Level[], thresholdPct = 0.75): { price: number; type: 'TOP' | 'BOTTOM' } | null {
    let best: Level | null = null
    let bestDist = Infinity
    for (const lvl of levels) {
        const dist = Math.abs(price - lvl.price) / lvl.price * 100
        if (dist <= thresholdPct && dist < bestDist) { best = lvl; bestDist = dist }
    }
    return best
}

// ── Detecção de padrões ───────────────────────────────────────────────────────

function bodySize(c: OHLCVPoint): number  { return Math.abs(c.close - c.open) }
function range(c: OHLCVPoint): number     { return c.high - c.low || 0.0001 }
function isBullish(c: OHLCVPoint): boolean { return c.close >= c.open }
function isBearish(c: OHLCVPoint): boolean { return c.close < c.open }

function detectPattern(candles: OHLCVPoint[], i: number): CandlePattern | null {
    if (i < 2) return null
    const c0 = candles[i]      // candle atual
    const c1 = candles[i - 1]  // anterior
    const c2 = candles[i - 2]  // 2 atrás

    const body0  = bodySize(c0)
    const range0 = range(c0)
    const body1  = bodySize(c1)
    const range1 = range(c1)

    // ── Engulfing ─────────────────────────────────────────────────────────────
    if (isBullish(c0) && isBearish(c1) && c0.open <= c1.close && c0.close >= c1.open)
        return 'ENGULFING_BULL'
    if (isBearish(c0) && isBullish(c1) && c0.open >= c1.close && c0.close <= c1.open)
        return 'ENGULFING_BEAR'

    // ── Hammer / Shooting Star ────────────────────────────────────────────────
    const lowerShadow0 = Math.min(c0.open, c0.close) - c0.low
    const upperShadow0 = c0.high - Math.max(c0.open, c0.close)
    const bodyRatio0   = body0 / range0

    if (bodyRatio0 < 0.35 && lowerShadow0 >= body0 * 2 && upperShadow0 < body0 * 0.5)
        return 'HAMMER'
    if (bodyRatio0 < 0.35 && upperShadow0 >= body0 * 2 && lowerShadow0 < body0 * 0.5)
        return 'SHOOTING_STAR'

    // ── Morning Star (3-candle bull reversal) ─────────────────────────────────
    if (
        isBearish(c2) && body2Big(c2) &&
        bodySize(c1) < range1 * 0.35 &&    // small middle candle
        isBullish(c0) && body0Big(c0) &&
        c0.close > (c2.open + c2.close) / 2 // closes above midpoint of c2
    ) return 'MORNING_STAR'

    // ── Evening Star (3-candle bear reversal) ─────────────────────────────────
    if (
        isBullish(c2) && body2Big(c2) &&
        bodySize(c1) < range1 * 0.35 &&
        isBearish(c0) && body0Big(c0) &&
        c0.close < (c2.open + c2.close) / 2
    ) return 'EVENING_STAR'

    // ── Inside Bar ────────────────────────────────────────────────────────────
    if (c0.high < c1.high && c0.low > c1.low && body1 > range1 * 0.5)
        return 'INSIDE_BAR'

    // ── Doji + BB Squeeze ─────────────────────────────────────────────────────
    // Doji: corpo muito pequeno, squeeze: range atual < 60% da média recente
    const avgRange = candles.slice(Math.max(0, i - 14), i).reduce((s, c) => s + range(c), 0) / 14
    if (bodyRatio0 < 0.10 && range0 < avgRange * 0.6)
        return 'DOJI_SQUEEZE'

    return null
}

function body2Big(c: OHLCVPoint): boolean { return bodySize(c) > range(c) * 0.55 }
function body0Big(c: OHLCVPoint): boolean { return bodySize(c) > range(c) * 0.55 }

// ── Score ─────────────────────────────────────────────────────────────────────
// Filosofia: nearLevel é o fator #1. Sem nível relevante, padrão de candle
// é apenas ruído visual. RVOL confirma interesse real. RSI filtra esgotamento.

function scoreSignal(
    pattern: CandlePattern,
    rvol: number,
    rsi: number,
    nearLevel: boolean,
    levelType: 'TOP' | 'BOTTOM' | null,
    direction: 'BUY' | 'SELL' | 'WATCH',
): number {
    // Base calibrada: padrões de 3 candles têm maior confiabilidade
    const base: Record<CandlePattern, number> = {
        MORNING_STAR:   60,  // 3-candle FUNDO — comprador assume controle
        EVENING_STAR:   60,  // 3-candle TOPO — vendedor assume controle
        ENGULFING_BULL: 52,  // FUNDO: vela de compra engole todo o body anterior
        ENGULFING_BEAR: 52,  // TOPO: vela de venda engole todo o body anterior
        HAMMER:         44,  // FUNDO: pavio longo rejeita mínimas (deve estar em S)
        SHOOTING_STAR:  44,  // TOPO: pavio longo rejeita máximas (deve estar em R)
        INSIDE_BAR:     22,  // compressão — WATCH, aguarda rompimento
        DOJI_SQUEEZE:   18,  // indecisão — WATCH, aguarda definição
    }
    let s = base[pattern]

    // ── Fator #1: ALINHAMENTO PADRÃO × NÍVEL (o mais importante) ──────────────
    // Setup ouro = padrão de FUNDO em SUPORTE ou padrão de TOPO em RESISTÊNCIA.
    // Sinal contraditório (BUY em resistência, SELL em suporte) é ruído perigoso.
    if (nearLevel && levelType) {
        const aligned =
            (direction === 'BUY'  && levelType === 'BOTTOM') ||  // FUNDO em SUPORTE ✓
            (direction === 'SELL' && levelType === 'TOP')         // TOPO em RESISTÊNCIA ✓
        if (aligned) s += 35          // confluência perfeita: o setup que buscamos
        else if (direction === 'WATCH') s += 15
        else s -= 20                  // contradição: elimina da prática
    } else if (nearLevel) {
        s += 15  // tem nível mas sem info do tipo — bônus parcial
    }

    // ── Fator #2: volume ───────────────────────────────────────────────────────
    if (rvol >= 2.5) s += 18
    else if (rvol >= 2.0) s += 14
    else if (rvol >= 1.5) s += 9
    else if (rvol >= 1.2) s += 4
    else if (rvol < 0.8) s -= 8

    // ── Fator #3: RSI — confirma esgotamento na direção correta ───────────────
    // FUNDO: RSI oversold = preço esgotado na queda, mais espaço para subir
    // TOPO: RSI overbought = preço esgotado na alta, mais espaço para cair
    if (direction === 'BUY') {
        if (rsi < 25) s += 15
        else if (rsi < 35) s += 10
        else if (rsi < 45) s += 4
        else if (rsi > 65) s -= 10  // comprando em topo de RSI = contraditório
    }
    if (direction === 'SELL') {
        if (rsi > 75) s += 15
        else if (rsi > 65) s += 10
        else if (rsi > 55) s += 4
        else if (rsi < 35) s -= 10  // vendendo em fundo de RSI = contraditório
    }

    return Math.min(100, Math.max(0, s))
}

// ── Hook ──────────────────────────────────────────────────────────────────────

export function useCandlePatternScanner() {
    const [signals,       setSignals]       = useState<CandleSignal[]>([])
    const [phase,         setPhase]         = useState<CandleScanPhase>('IDLE')
    const [progress,      setProgress]      = useState(0)
    const [progressLabel, setProgressLabel] = useState('')
    const [lastScan,      setLastScan]      = useState<Date | null>(null)
    const [error,         setError]         = useState<string | null>(null)
    const [symbols,       setSymbolsState]  = useState<string[]>(loadSymbols)
    const [activeTFs,     setActiveTFsState]= useState<CandleScanTF[]>(loadActiveTFs)
    const abortRef = useRef(false)

    const updateSymbols = useCallback((syms: string[]) => {
        setSymbolsState(syms)
        try { localStorage.setItem(LS_CANDLE_SYMS, JSON.stringify(syms)) } catch {}
    }, [])

    const updateActiveTFs = useCallback((tfs: CandleScanTF[]) => {
        setActiveTFsState(tfs)
        try { localStorage.setItem(LS_CANDLE_TFS, JSON.stringify(tfs)) } catch {}
    }, [])

    const scan = useCallback(async (market: ScannerMarket = { exchange: 'BINANCE', marketType: 'SPOT' }) => {
        abortRef.current = false
        setError(null)
        setPhase('FETCHING')
        setProgress(0)
        setProgressLabel('Buscando candles...')

        const mkt = market.marketType
        const syms = symbols.slice()
        const tfs  = activeTFs.slice()
        const totalRequests = tfs.length * syms.length
        let done = 0

        try {
            const found: CandleSignal[] = []

            // ── PRÉ-SCAN: busca HTF para calcular bias de tendência ───────────────────
            // Elder Triple Screen: HTF define a maré (tide). Só operar a favor da maré.
            // Fetch cacheado — se já buscamos esse TF no main scan, não custa nada extra.
            setProgressLabel('Calculando tendência HTF...')
            const biasTFs = new Set<string>()
            for (const tf of tfs) {
                for (const htf of (HTF_MAP[tf] ?? [])) biasTFs.add(htf)
            }
            const htfMaps = new Map<string, Map<string, OHLCVPoint[]>>()
            for (const htf of biasTFs) {
                if (abortRef.current) break
                const m = await fetchMultipleOHLCV(syms, htf as CandleScanTF, 100, {
                    market: mkt, useCache: true,
                })
                htfMaps.set(htf, m)
            }
            // Bias por símbolo × HTF (precomputado)
            const htfBiasCache = new Map<string, Map<string, TrendBias>>()
            for (const [htf, m] of htfMaps) {
                const bmap = new Map<string, TrendBias>()
                for (const sym of syms) {
                    const c = m.get(sym)
                    bmap.set(sym, c ? calcTrendBias(c) : 'NEUTRAL')
                }
                htfBiasCache.set(htf, bmap)
            }

            // ── MAIN SCAN ─────────────────────────────────────────────────────────────
            for (const tf of tfs) {
                if (abortRef.current) break
                const map = await fetchMultipleOHLCV(syms, tf, TF_LIMIT[tf] ?? 100, {
                    market: mkt,
                    useCache: true,
                    onProgress: (_d, _t, sym) => {
                        done++
                        setProgress(Math.round((done / totalRequests) * 70))
                        setProgressLabel(`${tf} • ${sym.replace('USDT', '')}`)
                    },
                })

                if (abortRef.current) break
                setPhase('ANALYZING')
                setProgressLabel(`Analisando padrões ${tf}...`)

                // HTF bias a usar para este TF de scan (mais autoritativo primeiro)
                const htfKeysForTf = HTF_MAP[tf] ?? []

                for (const sym of syms) {
                    if (abortRef.current) break
                    const candles = map.get(sym)
                    if (!candles || candles.length < 10) continue

                    const levels  = detectLevels(candles)
                    const closes  = candles.map(c => c.close)
                    const lastIdx = candles.length - 1

                    // HTF bias deste símbolo — usa o primeiro HTF com opinião definida
                    let htfBiasDir: TrendBias = 'NEUTRAL'
                    let htfBiasFor = ''
                    for (const htf of htfKeysForTf) {
                        const b = htfBiasCache.get(htf)?.get(sym)
                        if (b && b !== 'NEUTRAL') { htfBiasDir = b; htfBiasFor = htf; break }
                    }

                    // Verifica os últimos 2 candles fechados — sinal velho (offset 3) já perdeu timing
                    for (let offset = 1; offset <= 2; offset++) {
                        const i = lastIdx - offset
                        if (i < 2) continue
                        const pattern = detectPattern(candles, i)
                        if (!pattern) continue

                        const rvol      = calcRVOL(candles, i)
                        const rsi       = rsiAt(closes, i)
                        const price     = candles[i].close
                        const lvl       = nearestLevel(price, levels)
                        const direction = PATTERN_DIRECTION[pattern]
                        let score       = scoreSignal(pattern, rvol, rsi, !!lvl, lvl?.type ?? null, direction)

                        // ── Ajuste #1: POSIÇÃO NO RANGE ──────────────────────────────────────
                        // Problema real: FUNDO em 64% do range não é fundo — é meio do range.
                        // O fundo verdadeiro é quando o preço toca a base do range (< 30%).
                        const supportBelow = levels
                            .filter(l => l.type === 'BOTTOM' && l.price <= price)
                            .sort((a, b) => b.price - a.price)[0]
                        const resistAbove = levels
                            .filter(l => l.type === 'TOP' && l.price >= price)
                            .sort((a, b) => a.price - b.price)[0]

                        const rangePct = supportBelow && resistAbove
                            ? (price - supportBelow.price) / (resistAbove.price - supportBelow.price) * 100
                            : null

                        if (rangePct !== null) {
                            if (direction === 'BUY') {
                                if (rangePct > 65) score -= 35      // "fundo" mas no topo do range — ruído perigoso
                                else if (rangePct > 45) score -= 18 // meio do range — incerto
                                else if (rangePct < 25) score += 12 // fundo real na base do range — bônus
                            }
                            if (direction === 'SELL') {
                                if (rangePct < 35) score -= 35      // "topo" mas no fundo do range — ruído perigoso
                                else if (rangePct < 55) score -= 18 // meio do range — incerto
                                else if (rangePct > 75) score += 12 // topo real no topo do range — bônus
                            }
                            score = Math.min(100, Math.max(0, score))
                        }

                        // ── Ajuste #2: BIAS MTF (Elder Triple Screen) ─────────────────────────
                        // Só operar a favor da maré (HTF). Contra a maré = penalidade forte.
                        if (htfBiasDir !== 'NEUTRAL') {
                            const aligned =
                                (direction === 'BUY'  && htfBiasDir === 'BULL') ||
                                (direction === 'SELL' && htfBiasDir === 'BEAR')
                            if (aligned)              score += 20  // com a tendência: bônus
                            else if (direction !== 'WATCH') score -= 30  // contra a tendência: elimina
                            score = Math.min(100, Math.max(0, score))
                        }

                        // Threshold final: só setups com alta qualidade
                        if (score < 60) continue

                        const rangeWidthPct = supportBelow && resistAbove
                            ? +((resistAbove.price - supportBelow.price) / supportBelow.price * 100).toFixed(1)
                            : undefined

                        found.push({
                            symbol: sym, tf, pattern, direction, price, score, rvol, rsi,
                            nearLevel:      !!lvl,
                            nearLevelPrice: lvl?.price,
                            nearLevelType:  lvl?.type,
                            rangeBottom:    supportBelow?.price,
                            rangeTop:       resistAbove?.price,
                            rangeWidthPct,
                            rangePct:       rangePct !== null ? +rangePct.toFixed(0) : undefined,
                            htfBias:        htfBiasDir,
                            htfTf:          htfBiasFor || undefined,
                        })
                        break // um padrão por símbolo×TF (o mais recente)
                    }
                }

                setProgress(70 + Math.round((tfs.indexOf(tf) + 1) / tfs.length * 30))
            }

            if (!abortRef.current) {
                found.sort((a, b) => b.score - a.score)
                setSignals(found)
                setLastScan(new Date())
                setPhase('DONE')
                setProgress(100)
                setProgressLabel('Concluído')
            } else {
                setPhase('IDLE')
            }
        } catch (e: unknown) {
            const msg = e instanceof Error ? e.message : String(e)
            setError(msg)
            setPhase('ERROR')
        }
    }, [symbols, activeTFs])

    const stop = useCallback(() => {
        abortRef.current = true
        setPhase('IDLE')
    }, [])

    return {
        signals, phase, progress, progressLabel, lastScan, error,
        symbols, activeTFs,
        updateSymbols, updateActiveTFs,
        scan, stop,
    }
}
