import React, { useMemo, useState, useEffect, useRef } from 'react';
import type { PairAnalysis } from '../config/leadLagConfig';
import { CONFIDENCE_COLOR, REGIME_COLOR } from '../config/leadLagConfig';
import { fetchOHLCV } from '../services/binanceOHLCV';

interface Props {
    pair: PairAnalysis;
    intervalMinutes: number;
    onClose: () => void;
}

// Desenha SVG sparkline de correlação rolante
function RollingCorrChart({ data }: { data: number[] }) {
    if (data.length < 2) return null;
    const W = 320, H = 56;
    const pad = 4;
    const iW = W - pad * 2, iH = H - pad * 2;
    const minV = Math.max(-1, Math.min(...data) - 0.05);
    const maxV = Math.min(1,  Math.max(...data) + 0.05);
    const range = maxV - minV || 1;
    const points = data.map((v, i) => {
        const x = pad + (i / (data.length - 1)) * iW;
        const y = pad + (1 - (v - minV) / range) * iH;
        return `${x.toFixed(1)},${y.toFixed(1)}`;
    }).join(' ');
    const zeroY = pad + (1 - (0 - minV) / range) * iH;
    return (
        <svg width={W} height={H} className="w-full">
            <line x1={pad} y1={zeroY} x2={W - pad} y2={zeroY} stroke="#2a2e39" strokeWidth="1" strokeDasharray="3 2" />
            <polyline points={points} fill="none" stroke="#C6FF00" strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round" />
            {/* banda -1 / +1 labels */}
            <text x={2} y={pad + 6} fill="#555e6e" fontSize="8">1.0</text>
            <text x={2} y={H - pad} fill="#555e6e" fontSize="8">-1</text>
        </svg>
    );
}

// Desenha o gráfico de performance relativa normalizada (ambos começam em 100)
function NormalizedChart({
    closesA, closesB, labelA, labelB, lag,
}: { closesA: number[]; closesB: number[]; labelA: string; labelB: string; lag: number }) {
    const W = 640, H = 140;
    const pad = 24;
    const iW = W - pad * 2, iH = H - pad * 2;

    const pointsA = useMemo(() => {
        if (closesA.length < 2) return '';
        const base = closesA[0];
        return closesA.map((v, i) => {
            const x = pad + (i / (closesA.length - 1)) * iW;
            const y = pad + (1 - ((v / base - 0.9) / 0.2)) * iH;
            return `${x.toFixed(1)},${Math.max(pad, Math.min(H - pad, y)).toFixed(1)}`;
        }).join(' ');
    }, [closesA]);

    const shiftedB = useMemo(() => {
        if (closesB.length < 2) return [];
        const absLag = Math.abs(lag);
        if (lag > 0) return closesB.slice(0, closesB.length - absLag);      // B avançado
        if (lag < 0) return closesB.slice(absLag);                           // B atrasado
        return closesB;
    }, [closesB, lag]);

    const pointsB = useMemo(() => {
        if (shiftedB.length < 2) return '';
        const base = shiftedB[0];
        return shiftedB.map((v, i) => {
            const x = pad + (i / (closesB.length - 1)) * iW;
            const y = pad + (1 - ((v / base - 0.9) / 0.2)) * iH;
            return `${x.toFixed(1)},${Math.max(pad, Math.min(H - pad, y)).toFixed(1)}`;
        }).join(' ');
    }, [shiftedB, closesB.length]);

    return (
        <svg width={W} height={H} className="w-full" viewBox={`0 0 ${W} ${H}`}>
            {/* zero line (100%) */}
            <line x1={pad} y1={pad + iH / 2} x2={W - pad} y2={pad + iH / 2}
                stroke="#2a2e39" strokeWidth="1" strokeDasharray="4 3" />
            {pointsA && <polyline points={pointsA} fill="none" stroke="#ffffff" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />}
            {pointsB && <polyline points={pointsB} fill="none" stroke="#C6FF00" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" opacity="0.9" />}
            <text x={pad + 4} y={14} fill="#ffffff" fontSize="9" fontWeight="bold">{labelA}</text>
            <text x={pad + 60} y={14} fill="#C6FF00" fontSize="9" fontWeight="bold">{labelB}{lag !== 0 ? ` (shift ${lag > 0 ? '+' : ''}${lag})` : ''}</text>
        </svg>
    );
}

export default function LeadLagPairModal({ pair, intervalMinutes, onClose }: Props) {
    const [lagOffset, setLagOffset] = useState(pair.bestLag);
    const [closesA, setClosesA] = useState<number[]>([]);
    const [closesB, setClosesB] = useState<number[]>([]);
    const [loadingChart, setLoadingChart] = useState(true);

    // Detecta corr ao lag customizado
    const customCorr = useMemo(() => {
        const r = pair.lagResults.find(l => l.lag === lagOffset);
        return r?.correlation ?? pair.peakCorrelation;
    }, [lagOffset, pair]);

    // Busca closes para o chart normalizado
    useEffect(() => {
        let cancelled = false;
        setLoadingChart(true);
        const interval = Object.entries({ '1m':1,'15m':15,'1h':60,'4h':240,'1d':1440 })
            .find(([, m]) => m === intervalMinutes)?.[0] ?? '1h';
        Promise.all([
            fetchOHLCV(pair.symbolA, interval, 200),
            fetchOHLCV(pair.symbolB, interval, 200),
        ]).then(([a, b]) => {
            if (cancelled) return;
            setClosesA(a.map(p => p.close));
            setClosesB(b.map(p => p.close));
            setLoadingChart(false);
        }).catch(() => setLoadingChart(false));
        return () => { cancelled = true; };
    }, [pair.symbolA, pair.symbolB, intervalMinutes]);

    const lagHours = (lagOffset * intervalMinutes / 60).toFixed(1);
    const symA = pair.symbolA.replace('USDT', '');
    const symB = pair.symbolB.replace('USDT', '');
    const dirText = pair.lagDirection === 'B_LEADS'
        ? `${symB} lidera ${symA} em ~${Math.abs(pair.bestLagHours).toFixed(1)}h`
        : pair.lagDirection === 'A_LEADS'
        ? `${symA} lidera ${symB} em ~${Math.abs(pair.bestLagHours).toFixed(1)}h`
        : `${symA} e ${symB} movem simultaneamente`;

    return (
        <div className="fixed inset-0 z-[200] flex items-center justify-center">
            <div className="fixed inset-0 bg-black/70 backdrop-blur-sm" onClick={onClose} />
            <div className="relative z-10 bg-bg-panel border border-border-strong rounded-lg shadow-2xl w-full max-w-2xl mx-4 overflow-hidden">
                {/* Header */}
                <div className="flex items-center justify-between px-5 py-3 border-b border-border-strong bg-bg-surface">
                    <div>
                        <div className="flex items-center gap-2">
                            <span className="text-text-bright font-black text-sm">{symB}</span>
                            <span className="text-text-muted text-xs">vs</span>
                            <span className="text-text-muted font-bold text-xs">{symA}</span>
                            <span className="text-[11px] font-black px-1.5 py-0.5 rounded-full"
                                style={{ backgroundColor: CONFIDENCE_COLOR[pair.confidence] + '20', color: CONFIDENCE_COLOR[pair.confidence] }}>
                                {pair.confidence}
                            </span>
                            <span className="text-[11px] font-black px-1.5 py-0.5 rounded-full"
                                style={{ backgroundColor: REGIME_COLOR[pair.regime] + '20', color: REGIME_COLOR[pair.regime] }}>
                                {pair.regime}
                            </span>
                        </div>
                        <p className="text-[12px] text-accent mt-0.5">{dirText}</p>
                    </div>
                    <button onClick={onClose} className="text-text-muted hover:text-text-bright p-1.5 rounded-lg hover:bg-bg-active transition-all">
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
                    </button>
                </div>

                <div className="p-5 space-y-5 max-h-[80vh] overflow-y-auto custom-scrollbar">
                    {/* Stats row */}
                    <div className="grid grid-cols-4 gap-3">
                        {[
                            { label: 'Melhor Lag', value: `${pair.bestLag > 0 ? '+' : ''}${pair.bestLag}c`, sub: `${pair.bestLagHours.toFixed(1)}h` },
                            { label: 'Correlação', value: `${(pair.peakCorrelation * 100).toFixed(0)}%`, sub: pair.peakCorrelation >= 0 ? 'positiva' : 'negativa', color: pair.peakCorrelation >= 0 ? '#C6FF00' : '#F23645' },
                            { label: 'Beta', value: pair.beta.toFixed(2), sub: pair.beta > 1 ? 'mais volátil' : pair.beta < 1 ? 'menos volátil' : 'neutro' },
                            { label: 'Direção', value: pair.lagDirection === 'B_LEADS' ? `${symB} lidera` : pair.lagDirection === 'A_LEADS' ? `${symA} lidera` : 'Simultâneo', sub: '', color: '#00E5FF' },
                        ].map((s, i) => (
                            <div key={i} className="bg-bg-surface rounded-lg p-3 text-center">
                                <div className="text-[11px] text-text-muted font-black uppercase tracking-widest mb-1">{s.label}</div>
                                <div className="text-sm font-black" style={{ color: s.color ?? '#fff' }}>{s.value}</div>
                                {s.sub && <div className="text-[11px] text-text-dim mt-0.5">{s.sub}</div>}
                            </div>
                        ))}
                    </div>

                    {/* Normalized chart */}
                    <div className="bg-bg-surface rounded-lg p-3">
                        <div className="text-[11px] text-text-muted font-black uppercase tracking-widest mb-2">Performance Relativa Normalizada</div>
                        {loadingChart ? (
                            <div className="h-[140px] flex items-center justify-center text-text-dim text-xs">Carregando...</div>
                        ) : (
                            <NormalizedChart closesA={closesA} closesB={closesB} labelA={symA} labelB={symB} lag={lagOffset} />
                        )}
                    </div>

                    {/* Lag slider */}
                    <div className="bg-bg-surface rounded-lg p-3">
                        <div className="flex items-center justify-between mb-2">
                            <span className="text-[11px] text-text-muted font-black uppercase tracking-widest">Ajuste Manual de Lag</span>
                            <span className="text-[12px] font-black text-accent">
                                lag {lagOffset > 0 ? '+' : ''}{lagOffset}c = {lagHours}h  ·  corr {(customCorr * 100).toFixed(0)}%
                            </span>
                        </div>
                        <input type="range"
                            min={-pair.lagResults.reduce((m, r) => Math.max(m, Math.abs(r.lag)), 1)}
                            max={pair.lagResults.reduce((m, r) => Math.max(m, Math.abs(r.lag)), 1)}
                            value={lagOffset}
                            onChange={e => setLagOffset(parseInt(e.target.value))}
                            className="w-full accent-[#C6FF00] h-1"
                        />
                        <div className="flex justify-between text-[11px] text-text-dim mt-1">
                            <span>{symB} lidera ←</span>
                            <span>Simultâneo</span>
                            <span>→ {symA} lidera</span>
                        </div>
                    </div>

                    {/* Rolling correlation chart */}
                    <div className="bg-bg-surface rounded-lg p-3">
                        <div className="flex items-center justify-between mb-2">
                            <span className="text-[11px] text-text-muted font-black uppercase tracking-widest">Correlação Rolante (estabilidade)</span>
                            <span className="text-[11px] font-black" style={{ color: REGIME_COLOR[pair.regime] }}>{pair.regime}</span>
                        </div>
                        <RollingCorrChart data={pair.rollingCorr} />
                    </div>

                    {/* Lag sweep mini chart */}
                    <div className="bg-bg-surface rounded-lg p-3">
                        <div className="text-[11px] text-text-muted font-black uppercase tracking-widest mb-2">Varredura de Lag (Pearson por defasagem)</div>
                        <svg width="100%" height="48" viewBox={`0 ${-1} ${pair.lagResults.length} 2`} preserveAspectRatio="none" className="w-full">
                            <line x1="0" y1="0" x2={pair.lagResults.length} y2="0" stroke="#2a2e39" strokeWidth="0.05" />
                            {pair.lagResults.map((r, i) => (
                                <rect key={i} x={i} y={r.correlation < 0 ? 0 : -r.correlation}
                                    width="0.85" height={Math.abs(r.correlation)}
                                    fill={r.lag === lagOffset ? '#C6FF00' : r.correlation >= 0 ? '#00E5FF44' : '#F2364544'}
                                />
                            ))}
                        </svg>
                        <div className="flex justify-between text-[11px] text-text-dim mt-1">
                            <span>← B lidera</span>
                            <span>lag = 0</span>
                            <span>A lidera →</span>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
}
