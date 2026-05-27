import { useState, useCallback, useRef, useMemo, useEffect } from 'react'
import { fetchMultipleOHLCV } from '../services/binanceOHLCV'
import {
    DEFAULT_DB_CONFIG, DEFAULT_DB_SYMBOLS,
    type DoubleBreakConfig, type DoubleBreakPattern,
    type DBWorkerOutMsg, type DBWorkerInMsg,
} from '../config/doubleBreakConfig'
import type { OHLCVPoint } from '../config/leadLagConfig'

const LS_KEY = 'ziii_doublebreak_config'

function loadConfig(): DoubleBreakConfig {
    try {
        const raw = localStorage.getItem(LS_KEY)
        if (!raw) return { ...DEFAULT_DB_CONFIG }
        return { ...DEFAULT_DB_CONFIG, ...JSON.parse(raw) }
    } catch { return { ...DEFAULT_DB_CONFIG } }
}

function saveConfig(cfg: DoubleBreakConfig): void {
    try { localStorage.setItem(LS_KEY, JSON.stringify(cfg)) } catch { /* silencioso */ }
}

export interface ScanStats {
    totalScanned: number
    patternsFound: number
    highConfidence: number
    mediumConfidence: number
    avgCorrectionPct: number
    mostActiveSymbol: string
}

export type DBScanPhase = 'IDLE' | 'FETCHING' | 'ANALYZING' | 'DONE' | 'ERROR'

export function useDoubleBreakScanner() {
    const [config, setConfigState] = useState<DoubleBreakConfig>(loadConfig)
    const [patterns, setPatterns] = useState<DoubleBreakPattern[]>([])
    const [freshPatterns, setFreshPatterns] = useState<DoubleBreakPattern[]>([])
    const [phase, setPhase] = useState<DBScanPhase>('IDLE')
    const [progress, setProgress] = useState(0)
    const [progressLabel, setProgressLabel] = useState('')
    const [lastScan, setLastScan] = useState<Date | null>(null)
    const [error, setError] = useState<string | null>(null)

    const activeWorkerRef = useRef<Worker | null>(null)
    const abortRef = useRef(false)
    const autoScanTimerRef = useRef<ReturnType<typeof setInterval> | null>(null)
    const phaseRef = useRef<DBScanPhase>('IDLE')
    const marketRef = useRef<'SPOT' | 'PERP'>('SPOT')

    // ── Phase setter (keeps ref in sync) ─────────────────────────────────────
    const updatePhase = useCallback((p: DBScanPhase) => {
        phaseRef.current = p
        setPhase(p)
    }, [])

    // ── Config helpers ────────────────────────────────────────────────────────
    const updateConfig = useCallback((partial: Partial<DoubleBreakConfig>) => {
        setConfigState(prev => {
            const next = { ...prev, ...partial }
            saveConfig(next)
            return next
        })
    }, [])

    const resetConfig = useCallback(() => {
        const d = { ...DEFAULT_DB_CONFIG }
        saveConfig(d)
        setConfigState(d)
    }, [])

    // ── Stop scan ─────────────────────────────────────────────────────────────
    const stopScan = useCallback(() => {
        abortRef.current = true
        activeWorkerRef.current?.terminate()
        activeWorkerRef.current = null
        updatePhase(phaseRef.current === 'IDLE' ? 'IDLE' : 'DONE')
    }, [updatePhase])

    // ── Start scan ────────────────────────────────────────────────────────────
    const startScan = useCallback(async (market?: 'SPOT' | 'PERP') => {
        const mkt = market ?? marketRef.current;
        if (abortRef.current === false && activeWorkerRef.current !== null) return
        abortRef.current = false
        setError(null)
        updatePhase('FETCHING')
        setProgress(0)
        setProgressLabel('Carregando candles...')

        const cfg = loadConfig()

        // ── FASE 1: busca OHLCV ───────────────────────────────────────────────
        let ohlcvMap: Map<string, OHLCVPoint[]>
        try {
            ohlcvMap = await fetchMultipleOHLCV(
                cfg.symbols,
                cfg.interval,
                cfg.candleLimit,
                {
                    market: mkt,
                    onProgress: (done, total, sym) => {
                        if (abortRef.current) return
                        setProgress(Math.round((done / total) * 45))
                        setProgressLabel(`Carregando ${sym}...`)
                    },
                },
            )
        } catch (e: unknown) {
            const msg = e instanceof Error ? e.message : String(e)
            updatePhase('ERROR')
            setError(`Falha ao buscar candles: ${msg}`)
            return
        }

        if (abortRef.current) { updatePhase('IDLE'); return }

        // ── FASE 2: analisa cada símbolo com um Worker ────────────────────────
        updatePhase('ANALYZING')
        setProgressLabel('Detectando padrões...')

        const symbols = [...ohlcvMap.keys()]
        const fresh: DoubleBreakPattern[] = []

        for (let i = 0; i < symbols.length; i++) {
            if (abortRef.current) break

            const sym = symbols[i]
            const candles = ohlcvMap.get(sym)
            if (!candles || candles.length < 20) {
                setProgress(45 + Math.round(((i + 1) / symbols.length) * 55))
                continue
            }

            const workerPatterns = await new Promise<DoubleBreakPattern[]>((resolve) => {
                const worker = new Worker(
                    new URL('../workers/doubleBreakWorker.ts', import.meta.url),
                    { type: 'module' },
                )
                activeWorkerRef.current = worker

                worker.onmessage = (evt: MessageEvent<DBWorkerOutMsg>) => {
                    const msg = evt.data
                    if (msg.type === 'RESULT') {
                        worker.terminate()
                        activeWorkerRef.current = null
                        resolve(msg.patterns)
                    } else if (msg.type === 'DONE') {
                        // Worker sent DONE without RESULT — treat as empty
                        worker.terminate()
                        activeWorkerRef.current = null
                        resolve([])
                    }
                }

                worker.onerror = (e) => {
                    console.error('[doubleBreakWorker] erro:', e)
                    worker.terminate()
                    activeWorkerRef.current = null
                    resolve([])
                }

                const msg: DBWorkerInMsg = {
                    type: 'ANALYZE',
                    symbol: sym,
                    interval: cfg.interval,
                    candles,
                    config: cfg,
                }
                worker.postMessage(msg)
            })

            fresh.push(...workerPatterns)

            const pct = 45 + Math.round(((i + 1) / symbols.length) * 55)
            setProgress(pct)
            setProgressLabel(`Analisado ${i + 1}/${symbols.length} — ${sym}`)
        }

        if (abortRef.current) { updatePhase('IDLE'); return }

        // ── Deduplicar e acumular ─────────────────────────────────────────────
        setFreshPatterns(fresh)

        setPatterns(prev => {
            const merged = new Map<string, DoubleBreakPattern>()
            prev.forEach(p => merged.set(p.id, p))
            fresh.forEach(p => {
                // Preservar flags de dismissed/pinned se já existia
                const existing = merged.get(p.id)
                if (existing) {
                    merged.set(p.id, {
                        ...p,
                        isDismissed: existing.isDismissed,
                        isPinned: existing.isPinned,
                    })
                } else {
                    merged.set(p.id, p)
                }
            })
            return [...merged.values()].sort(
                (a, b) => new Date(b.detectedAt).getTime() - new Date(a.detectedAt).getTime(),
            )
        })

        // ── Alertas ───────────────────────────────────────────────────────────
        if (cfg.alertOnDetection) {
            const confPriority: Record<string, number> = { HIGH: 2, MEDIUM: 1, LOW: 0 }
            const minPriority = confPriority[cfg.alertMinConfidence] ?? 0
            const toAlert = fresh.filter(
                p => confPriority[p.confidence] >= minPriority,
            )
            if (toAlert.length > 0 && cfg.alertSound) {
                try {
                    const ctx = new AudioContext()
                    const osc = ctx.createOscillator()
                    const gain = ctx.createGain()
                    osc.connect(gain)
                    gain.connect(ctx.destination)
                    osc.frequency.value = 880
                    gain.gain.setValueAtTime(0.1, ctx.currentTime)
                    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.3)
                    osc.start()
                    osc.stop(ctx.currentTime + 0.3)
                } catch { /* AudioContext não disponível */ }
            }
        }

        setProgress(100)
        updatePhase('DONE')
        setLastScan(new Date())
        setProgressLabel('')
    }, [updatePhase])

    // ── Auto-scan ─────────────────────────────────────────────────────────────
    useEffect(() => {
        if (autoScanTimerRef.current) {
            clearInterval(autoScanTimerRef.current)
            autoScanTimerRef.current = null
        }

        if (config.autoScanInterval <= 0) return

        const intervalMs = config.autoScanInterval * 1000
        autoScanTimerRef.current = setInterval(() => {
            if (document.visibilityState === 'hidden') return
            if (abortRef.current) return
            // Só inicia se não estiver rodando
            const currentPhase = phaseRef.current
            if (currentPhase !== 'FETCHING' && currentPhase !== 'ANALYZING') {
                startScan()
            }
        }, intervalMs)

        return () => {
            if (autoScanTimerRef.current) {
                clearInterval(autoScanTimerRef.current)
                autoScanTimerRef.current = null
            }
        }
    }, [config.autoScanInterval, startScan])

    // ── Pattern helpers ───────────────────────────────────────────────────────
    const dismissPattern = useCallback((id: string) => {
        setPatterns(prev =>
            prev.map(p => (p.id === id ? { ...p, isDismissed: true } : p)),
        )
    }, [])

    const pinPattern = useCallback((id: string) => {
        setPatterns(prev =>
            prev.map(p => (p.id === id ? { ...p, isPinned: !p.isPinned } : p)),
        )
    }, [])

    // ── Export CSV ────────────────────────────────────────────────────────────
    const exportCSV = useCallback(() => {
        const header =
            'symbol,interval,patternType,detectedAt,rangeHigh,rangeLow,' +
            'break1Price,break2Price,correctionPct,correctionCandles,' +
            'confidence,score,volumeMultiplier\n'
        const visiblePatterns = patterns.filter(p => !p.isDismissed)
        const rows = visiblePatterns
            .map(p =>
                [
                    p.symbol,
                    p.interval,
                    p.patternType,
                    p.detectedAt,
                    p.rangeHigh.toFixed(6),
                    p.rangeLow.toFixed(6),
                    p.break1Price.toFixed(6),
                    p.break2Price.toFixed(6),
                    p.correctionPct.toFixed(4),
                    p.correctionCandles,
                    p.confidence,
                    p.score.toFixed(2),
                    p.volumeMultiplier.toFixed(3),
                ].join(','),
            )
            .join('\n')

        const blob = new Blob([header + rows], { type: 'text/csv' })
        const url = URL.createObjectURL(blob)
        const a = document.createElement('a')
        a.href = url
        a.download = `doublebreak_${new Date().toISOString().slice(0, 10)}.csv`
        a.click()
        URL.revokeObjectURL(url)
    }, [patterns])

    // ── Derived: patterns visíveis, ordenados ─────────────────────────────────
    const visiblePatterns = useMemo(
        () =>
            patterns
                .filter(p => !p.isDismissed)
                .sort((a, b) => {
                    // Pinned primeiro
                    if (a.isPinned && !b.isPinned) return -1
                    if (!a.isPinned && b.isPinned) return 1
                    return new Date(b.detectedAt).getTime() - new Date(a.detectedAt).getTime()
                }),
        [patterns],
    )

    const highPatterns = useMemo(
        () => visiblePatterns.filter(p => p.confidence === 'HIGH'),
        [visiblePatterns],
    )

    // ── Stats ─────────────────────────────────────────────────────────────────
    const stats = useMemo((): ScanStats => {
        const pool = patterns.filter(p => !p.isDismissed)
        if (pool.length === 0) {
            return {
                totalScanned: config.symbols.length,
                patternsFound: 0,
                highConfidence: 0,
                mediumConfidence: 0,
                avgCorrectionPct: 0,
                mostActiveSymbol: '—',
            }
        }

        const highCount = pool.filter(p => p.confidence === 'HIGH').length
        const medCount = pool.filter(p => p.confidence === 'MEDIUM').length
        const avgCorr =
            pool.reduce((s, p) => s + Math.abs(p.correctionPct), 0) / pool.length

        // Símbolo com mais padrões
        const symCount: Record<string, number> = {}
        pool.forEach(p => {
            symCount[p.symbol] = (symCount[p.symbol] ?? 0) + 1
        })
        const mostActive = Object.entries(symCount).sort((a, b) => b[1] - a[1])[0]?.[0] ?? '—'

        return {
            totalScanned: config.symbols.length,
            patternsFound: pool.length,
            highConfidence: highCount,
            mediumConfidence: medCount,
            avgCorrectionPct: parseFloat(avgCorr.toFixed(2)),
            mostActiveSymbol: mostActive,
        }
    }, [patterns, config.symbols.length])

    const setMarket = useCallback((m: 'SPOT' | 'PERP') => { marketRef.current = m; }, []);

    return {
        config,
        updateConfig,
        resetConfig,
        patterns: visiblePatterns,
        freshPatterns,
        highPatterns,
        stats,
        phase,
        progress,
        progressLabel,
        lastScan,
        error,
        startScan,
        stopScan,
        setMarket,
        isScanning: phase === 'FETCHING' || phase === 'ANALYZING',
        dismissPattern,
        pinPattern,
        exportCSV,
    }
}
