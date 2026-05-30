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

function nearestLevel(price: number, levels: Level[], thresholdPct = 1.0): { price: number; type: 'TOP' | 'BOTTOM' } | null {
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

function scoreSignal(
    pattern: CandlePattern,
    rvol: number,
    rsi: number,
    nearLevel: boolean,
    direction: 'BUY' | 'SELL' | 'WATCH',
): number {
    // Base por tipo de padrão
    const base: Record<CandlePattern, number> = {
        MORNING_STAR:   55,
        EVENING_STAR:   55,
        ENGULFING_BULL: 50,
        ENGULFING_BEAR: 50,
        HAMMER:         40,
        SHOOTING_STAR:  40,
        INSIDE_BAR:     30,
        DOJI_SQUEEZE:   25,
    }
    let s = base[pattern]

    // Confluência com nível de suporte/resistência
    if (nearLevel) s += 20

    // Volume alto confirma
    if (rvol >= 2.0) s += 15
    else if (rvol >= 1.5) s += 10
    else if (rvol >= 1.2) s += 5

    // RSI contexto
    if (direction === 'BUY'  && rsi < 35) s += 10
    if (direction === 'SELL' && rsi > 65) s += 10
    if (direction === 'BUY'  && rsi < 25) s += 5   // extremo — bônus extra
    if (direction === 'SELL' && rsi > 75) s += 5

    return Math.min(100, s)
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

                for (const sym of syms) {
                    if (abortRef.current) break
                    const candles = map.get(sym)
                    if (!candles || candles.length < 10) continue

                    const levels  = detectLevels(candles)
                    const closes  = candles.map(c => c.close)
                    const lastIdx = candles.length - 1

                    // Verifica os últimos 3 candles fechados (exclui o candle atual aberto)
                    for (let offset = 1; offset <= 3; offset++) {
                        const i = lastIdx - offset
                        if (i < 2) continue
                        const pattern = detectPattern(candles, i)
                        if (!pattern) continue

                        const rvol      = calcRVOL(candles, i)
                        const rsi       = rsiAt(closes, i)
                        const price     = candles[i].close
                        const lvl       = nearestLevel(price, levels)
                        const direction = PATTERN_DIRECTION[pattern]
                        const score     = scoreSignal(pattern, rvol, rsi, !!lvl, direction)

                        // Só inclui se score mínimo razoável
                        if (score < 40) continue

                        found.push({
                            symbol: sym, tf, pattern, direction, price, score, rvol, rsi,
                            nearLevel: !!lvl,
                            nearLevelPrice: lvl?.price,
                            nearLevelType:  lvl?.type,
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
