// useSwingScanner — Matrix de Topos & Fundos multi-timeframe
// Detecta pivots via Williams Fractal (5-candles), conta toques no nível
// e verifica divergência RSI. Produz uma grade: símbolo × TF → SwingCell.

import { useState, useCallback, useRef } from 'react'
import { fetchMultipleOHLCV } from '../services/binanceOHLCV'
import type { OHLCVPoint } from '../config/leadLagConfig'
import { DEFAULT_DB_SYMBOLS } from '../config/doubleBreakConfig'
import type { ScannerMarket } from '../services/exchangeTypes'

// ── Public types ──────────────────────────────────────────────────────────────

export const SWING_TFS = ['5m', '15m', '1h', '4h', '1d'] as const
export type SwingTF = typeof SWING_TFS[number]

export interface SwingCell {
    type: 'TOP' | 'BOTTOM' | 'NEUTRAL'
    score: number       // 0-100
    touches: number     // toques no nível
    pivotPrice: number
    proximity: number   // % distância do preço atual ao pivot
    rsiDiv: boolean     // divergência RSI confirmada
}

export interface SwingRow {
    symbol: string
    cells: Partial<Record<SwingTF, SwingCell>>
    confluenceScore: number
    topCount: number
    bottomCount: number
}

export type SwingPhase = 'IDLE' | 'FETCHING' | 'ANALYZING' | 'DONE' | 'ERROR'

// ── RSI-14 (Wilder smoothing) ─────────────────────────────────────────────────

function calcRSI(closes: number[], period = 14): number[] {
    const rsi = new Array(closes.length).fill(50)
    if (closes.length < period + 1) return rsi
    let avgGain = 0, avgLoss = 0
    for (let i = 1; i <= period; i++) {
        const d = closes[i] - closes[i - 1]
        if (d > 0) avgGain += d; else avgLoss -= d
    }
    avgGain /= period
    avgLoss /= period
    for (let i = period; i < closes.length; i++) {
        if (i > period) {
            const d = closes[i] - closes[i - 1]
            const g = d > 0 ? d : 0
            const l = d < 0 ? -d : 0
            avgGain = (avgGain * (period - 1) + g) / period
            avgLoss = (avgLoss * (period - 1) + l) / period
        }
        rsi[i] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss)
    }
    return rsi
}

// ── Williams Fractal (5-candle) ───────────────────────────────────────────────

function findFractals(candles: OHLCVPoint[]): {
    tops: { index: number; price: number }[]
    bottoms: { index: number; price: number }[]
} {
    const tops: { index: number; price: number }[] = []
    const bottoms: { index: number; price: number }[] = []
    for (let i = 2; i < candles.length - 2; i++) {
        const c = candles[i]
        const p2 = candles[i - 2], p1 = candles[i - 1]
        const n1 = candles[i + 1], n2 = candles[i + 2]
        if (c.high > p1.high && c.high > p2.high && c.high > n1.high && c.high > n2.high)
            tops.push({ index: i, price: c.high })
        if (c.low < p1.low && c.low < p2.low && c.low < n1.low && c.low < n2.low)
            bottoms.push({ index: i, price: c.low })
    }
    return { tops, bottoms }
}

// ── Contagem de toques em um nível ────────────────────────────────────────────

function countTouches(candles: OHLCVPoint[], level: number, zonePct = 0.6): number {
    const lo = level * (1 - zonePct / 100)
    const hi = level * (1 + zonePct / 100)
    let touches = 0
    let inZone = false
    for (const c of candles) {
        const enters = c.low <= hi && c.high >= lo
        if (enters && !inZone) { touches++; inZone = true }
        else if (!enters) inZone = false
    }
    return touches
}

// ── Análise de um par símbolo×TF ──────────────────────────────────────────────

// Mostra sinal até 5% de distância — valores além ficam em NEUTRAL
const PROXIMITY_THRESHOLD = 5.0 // %

function analyzeCell(candles: OHLCVPoint[]): SwingCell {
    const neutral: SwingCell = { type: 'NEUTRAL', score: 0, touches: 0, pivotPrice: 0, proximity: 0, rsiDiv: false }
    if (candles.length < 20) return neutral

    const { tops, bottoms } = findFractals(candles)
    if (tops.length === 0 && bottoms.length === 0) return neutral

    const lastTop    = tops[tops.length - 1]
    const lastBottom = bottoms[bottoms.length - 1]
    const currentPrice = candles[candles.length - 1].close
    const rsi = calcRSI(candles.map(c => c.close))

    const topProx = lastTop
        ? Math.abs(currentPrice - lastTop.price) / lastTop.price * 100
        : Infinity
    const botProx = lastBottom
        ? Math.abs(currentPrice - lastBottom.price) / lastBottom.price * 100
        : Infinity

    // Escolhe o pivot mais próximo dentro do threshold
    const isTopActive = topProx <= PROXIMITY_THRESHOLD
    const isBotActive = botProx <= PROXIMITY_THRESHOLD

    if (!isTopActive && !isBotActive) return neutral

    let pivot: { index: number; price: number }
    let type: 'TOP' | 'BOTTOM'

    if (isTopActive && isBotActive) {
        if (topProx <= botProx) { pivot = lastTop!; type = 'TOP' }
        else { pivot = lastBottom!; type = 'BOTTOM' }
    } else if (isTopActive) {
        pivot = lastTop!; type = 'TOP'
    } else {
        pivot = lastBottom!; type = 'BOTTOM'
    }

    const proximity = type === 'TOP' ? topProx : botProx
    const touches = countTouches(candles, pivot.price)

    // Divergência RSI: pivot atual mais extremo mas RSI diverge
    let rsiDiv = false
    if (type === 'TOP' && tops.length >= 2) {
        const prev = tops[tops.length - 2]
        if (pivot.price > prev.price && rsi[pivot.index] < rsi[prev.index]) rsiDiv = true
    }
    if (type === 'BOTTOM' && bottoms.length >= 2) {
        const prev = bottoms[bottoms.length - 2]
        if (pivot.price < prev.price && rsi[pivot.index] > rsi[prev.index]) rsiDiv = true
    }

    // Score: fractal(40) + proximidade(5-25) + toques(0-35) + RSI div(20)
    let score = 40
    if (proximity <= 0.3) score += 25
    else if (proximity <= 0.8) score += 15
    else score += 5
    if (touches >= 6) score += 35
    else if (touches >= 4) score += 25
    else if (touches >= 2) score += 15
    if (rsiDiv) score += 20
    score = Math.min(100, score)

    return { type, score, touches, pivotPrice: pivot.price, proximity, rsiDiv }
}

// ── Configurações padrão ──────────────────────────────────────────────────────

const LS_SWING_SYMS = 'ziii_swing_symbols'
const LS_SWING_TFS  = 'ziii_swing_tfs'

const DEFAULT_SYMBOLS = ['BTCUSDT', ...DEFAULT_DB_SYMBOLS]
const DEFAULT_ACTIVE_TFS: SwingTF[] = ['15m', '1h', '4h', '1d']

const TF_CANDLE_LIMIT: Record<SwingTF, number> = {
    '5m': 200, '15m': 200, '1h': 200, '4h': 150, '1d': 100,
}

function loadSymbols(): string[] {
    try {
        const raw = localStorage.getItem(LS_SWING_SYMS)
        return raw ? JSON.parse(raw) : DEFAULT_SYMBOLS
    } catch { return DEFAULT_SYMBOLS }
}

function loadActiveTFs(): SwingTF[] {
    try {
        const raw = localStorage.getItem(LS_SWING_TFS)
        return raw ? JSON.parse(raw) : DEFAULT_ACTIVE_TFS
    } catch { return DEFAULT_ACTIVE_TFS }
}

// ── Hook ──────────────────────────────────────────────────────────────────────

export function useSwingScanner() {
    const [rows,          setRows]          = useState<SwingRow[]>([])
    const [phase,         setPhase]         = useState<SwingPhase>('IDLE')
    const [progress,      setProgress]      = useState(0)
    const [progressLabel, setProgressLabel] = useState('')
    const [lastScan,      setLastScan]      = useState<Date | null>(null)
    const [error,         setError]         = useState<string | null>(null)
    const [symbols,       setSymbolsState]  = useState<string[]>(loadSymbols)
    const [activeTFs,     setActiveTFsState]= useState<SwingTF[]>(loadActiveTFs)
    const abortRef = useRef(false)

    const updateSymbols = useCallback((syms: string[]) => {
        setSymbolsState(syms)
        try { localStorage.setItem(LS_SWING_SYMS, JSON.stringify(syms)) } catch {}
    }, [])

    const updateActiveTFs = useCallback((tfs: SwingTF[]) => {
        setActiveTFsState(tfs)
        try { localStorage.setItem(LS_SWING_TFS, JSON.stringify(tfs)) } catch {}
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
            const tfMaps: { tf: SwingTF; map: Map<string, OHLCVPoint[]> }[] = []

            for (const tf of tfs) {
                if (abortRef.current) break
                const map = await fetchMultipleOHLCV(syms, tf, TF_CANDLE_LIMIT[tf] ?? 200, {
                    market: mkt,
                    useCache: true,
                    onProgress: (_d, _t, sym) => {
                        done++
                        setProgress(Math.round((done / totalRequests) * 70))
                        setProgressLabel(`${tf} • ${sym.replace('USDT', '')}`)
                    },
                })
                tfMaps.push({ tf, map })
            }

            if (abortRef.current) { setPhase('IDLE'); return }

            setPhase('ANALYZING')
            setProgressLabel('Analisando pivots...')

            const newRows: SwingRow[] = []

            for (let si = 0; si < syms.length; si++) {
                if (abortRef.current) break
                const sym = syms[si]
                const cells: Partial<Record<SwingTF, SwingCell>> = {}

                for (const { tf, map } of tfMaps) {
                    const candles = map.get(sym)
                    if (candles && candles.length >= 20)
                        cells[tf] = analyzeCell(candles)
                }

                const activeCells = Object.values(cells)
                const topCount    = activeCells.filter(c => c?.type === 'TOP').length
                const bottomCount = activeCells.filter(c => c?.type === 'BOTTOM').length
                const confluenceScore = activeCells.reduce((s, c) => s + (c?.score ?? 0), 0)

                newRows.push({ symbol: sym, cells, confluenceScore, topCount, bottomCount })
                setProgress(70 + Math.round(((si + 1) / syms.length) * 30))
            }

            if (!abortRef.current) {
                newRows.sort((a, b) => b.confluenceScore - a.confluenceScore)
                setRows(newRows)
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
        rows, phase, progress, progressLabel, lastScan, error,
        symbols, activeTFs,
        updateSymbols, updateActiveTFs,
        scan, stop,
    }
}
