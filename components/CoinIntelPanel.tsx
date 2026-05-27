// Painel de Inteligência Enterprise por Moeda
// DNA + Futures Data (Funding, OI, L/S Ratio) + CVD + Risk Metrics

import React, { useState, useEffect, useCallback } from 'react';
import { CoinDNA, dnaInterpretation } from '../utils/coinDna';
import { FuturesSnapshot, fetchFuturesSnapshot } from '../services/futuresService';
import { idb } from '../services/idbCache';

interface Props {
    symbol: string;
    dna: CoinDNA | null;
    isDnaLoading: boolean;
    dnaProgress?: { pct: number; msg: string };
    onBuildDNA: (symbol: string) => void;
}

const fmt = (n: number, d = 2) => isNaN(n) ? '—' : n.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
const fmtPct = (n: number) => `${n >= 0 ? '+' : ''}${fmt(n)}%`;

// ── Gauge circular simples ─────────────────────────────────────────────────────
const Gauge = ({ value, max, label, color }: { value: number; max: number; label: string; color: string }) => {
    const pct = Math.min(value / max, 1);
    const r = 14; const circ = 2 * Math.PI * r;
    const dash = pct * circ;
    return (
        <div className="flex flex-col items-center gap-0.5">
            <svg width="36" height="36" viewBox="0 0 36 36">
                <circle cx="18" cy="18" r={r} fill="none" stroke="#2a2e39" strokeWidth="3" />
                <circle cx="18" cy="18" r={r} fill="none" stroke={color} strokeWidth="3"
                    strokeDasharray={`${dash} ${circ}`} strokeLinecap="round"
                    transform="rotate(-90 18 18)" />
                <text x="18" y="22" textAnchor="middle" fontSize="7" fill="white" fontWeight="bold">
                    {Math.round(pct * 100)}
                </text>
            </svg>
            <span className="text-[11px] text-text-muted text-center leading-tight">{label}</span>
        </div>
    );
};

// ── Metric row ─────────────────────────────────────────────────────────────────
const Row = ({ label, value, color = 'text-text-bright', tooltip }: { label: string; value: string; color?: string; tooltip?: string }) => (
    <div className="flex items-center justify-between py-0.5 border-b border-border" title={tooltip}>
        <span className="text-[11px] text-text-muted">{label}</span>
        <span className={`text-[11px] font-bold ${color}`}>{value}</span>
    </div>
);

// ── Funding signal badge ────────────────────────────────────────────────────────
const FundingBadge = ({ signal, rate }: { signal: string; rate: number }) => {
    const cfg: Record<string, { color: string; bg: string; label: string; tooltip: string }> = {
        EXTREME_LONG:  { color: 'text-red',  bg: 'bg-[#F23645]/15 border-[#F23645]/40', label: '🔥 Extremo Long', tooltip: 'Mercado muito overleveraged long. Alto risco de liquidação em cascata. Evitar novas posições long.' },
        HIGH_LONG:     { color: 'text-amber',  bg: 'bg-[#FF9800]/15 border-[#FF9800]/40', label: '⚠ Alto Long',    tooltip: 'Funding elevado. Longs pagando muito. Favorece vendedores (shorts) estruturalmente.' },
        NEUTRAL:       { color: 'text-text-muted',  bg: 'bg-bg-active border-border-strong',       label: 'Neutro',         tooltip: 'Funding equilibrado. Sem viés estrutural de funding.' },
        SHORT_BIAS:    { color: 'text-green',  bg: 'bg-[#089981]/15 border-[#089981]/40', label: '↑ Short Bias',   tooltip: 'Shorts pagando longs. Sinal estrutural bullish — longs recebem taxa.' },
        EXTREME_SHORT: { color: 'text-green',  bg: 'bg-green-soft border-[#089981]/60', label: '🚀 Extremo Short', tooltip: 'Shorts pagando muito. Forte sinal de reversão bullish potencial.' },
    };
    const c = cfg[signal] ?? cfg.NEUTRAL;
    return (
        <div className={`flex items-center justify-between px-2 py-1 rounded border ${c.bg}`} title={c.tooltip}>
            <div className="flex flex-col">
                <span className={`text-[11px] font-black ${c.color}`}>{c.label}</span>
                <span className="text-[11px] text-text-muted">Funding Rate</span>
            </div>
            <div className="text-right">
                <div className={`text-[12px] font-black ${c.color}`}>{fmt(rate * 100, 4)}%</div>
                <div className="text-[11px] text-text-muted">por 8h</div>
            </div>
        </div>
    );
};

// ── OI signal ──────────────────────────────────────────────────────────────────
const OIBadge = ({ signal, oiUSD, change24h }: { signal: string; oiUSD: number; change24h: number }) => {
    const cfg: Record<string, { color: string; label: string; tooltip: string }> = {
        BULLISH_CONFIRMED: { color: 'text-green', label: '✓ Tendência Real',    tooltip: 'OI sobe + preço sobe = dinheiro novo entrando long. Tendência genuína.' },
        SHORT_SQUEEZE:     { color: 'text-amber', label: '⚡ Short Squeeze',    tooltip: 'OI cai + preço sobe = shorts sendo liquidados. Movimento frágil, pode reverter.' },
        BEARISH_BUILDUP:   { color: 'text-red', label: '↓ Pressão Vendedora', tooltip: 'OI sobe + preço cai = novos shorts entrando. Pressão de venda crescente.' },
        LONG_LIQUIDATION:  { color: 'text-amber', label: '💥 Liquidação Long',   tooltip: 'OI cai + preço cai = longs sendo liquidados. Possível exaustão de queda.' },
        NEUTRAL:           { color: 'text-text-muted', label: 'OI Estável',           tooltip: 'Sem mudança significativa de posicionamento.' },
    };
    const c = cfg[signal] ?? cfg.NEUTRAL;
    const oiB = (oiUSD / 1e9).toFixed(2);
    return (
        <div className="flex items-center justify-between px-2 py-1 rounded border border-border-strong bg-bg-surface">
            <div>
                <span className={`text-[11px] font-black ${c.color}`} title={c.tooltip}>{c.label}</span>
                <div className="text-[11px] text-text-muted">Open Interest</div>
            </div>
            <div className="text-right">
                <div className="text-[11px] font-bold text-text-bright">${oiB}B</div>
                <div className={`text-[11px] font-bold ${change24h >= 0 ? 'text-green' : 'text-red'}`}>
                    {fmtPct(change24h)} 24h
                </div>
            </div>
        </div>
    );
};

// ── MAIN COMPONENT ─────────────────────────────────────────────────────────────
const CoinIntelPanel: React.FC<Props> = ({ symbol, dna, isDnaLoading, dnaProgress, onBuildDNA }) => {
    const [futures, setFutures] = useState<FuturesSnapshot | null>(null);
    const [futuresLoading, setFuturesLoading] = useState(false);
    const [activeTab, setActiveTab] = useState<'DNA' | 'FUTURES' | 'SIGNALS'>('DNA');
    const [signalPerf, setSignalPerf] = useState<any[]>([]);

    const loadFutures = useCallback(async () => {
        if (futuresLoading) return;
        setFuturesLoading(true);
        try {
            const snap = await fetchFuturesSnapshot(symbol);
            setFutures(snap);
        } catch { /* símbolo pode não ter futuros */ }
        setFuturesLoading(false);
    }, [symbol, futuresLoading]);

    useEffect(() => {
        if (activeTab === 'FUTURES') loadFutures();
    }, [activeTab]); // eslint-disable-line

    // Carrega performance de sinais do IndexedDB
    useEffect(() => {
        if (activeTab !== 'SIGNALS') return;
        idb.signals.getAll().then((all: any[]) => {
            const forSymbol = all.filter((s: any) => s.symbol === symbol && s.outcome !== 'PENDING');
            // Agrupa por estratégia+TF
            const map: Record<string, { wins: number; total: number; pnl: number }> = {};
            for (const s of forSymbol) {
                const key = `${s.strategy}_${s.timeframe}`;
                if (!map[key]) map[key] = { wins: 0, total: 0, pnl: 0 };
                map[key].total++;
                map[key].pnl += s.pnlPct ?? 0;
                if (s.outcome === 'WIN') map[key].wins++;
            }
            setSignalPerf(Object.entries(map).map(([key, v]) => ({
                key, wins: v.wins, total: v.total,
                wr: (v.wins / v.total) * 100, avgPnl: v.pnl / v.total,
            })).sort((a: any, b: any) => b.wr - a.wr));
        });
    }, [symbol, activeTab]);

    const interp = dna ? dnaInterpretation(dna) : null;

    return (
        <div className="flex-1 min-h-0 flex flex-col bg-bg-panel text-text">
            {/* Header */}
            <div className="p-2 border-b border-border-strong bg-bg-surface shrink-0">
                <div className="flex items-center justify-between mb-1">
                    <div>
                        <span className="text-[12px] font-black text-text-bright">{symbol.replace('USDT', '')}</span>
                        <span className="text-[11px] text-text-muted ml-1">Inteligência Enterprise</span>
                    </div>
                    {dna && (
                        <div className={`text-[11px] px-1.5 py-0.5 rounded border font-bold ${
                            dna.volTier === 'EXTREME' ? 'border-[#F23645]/40 text-red bg-[#F23645]/10' :
                            dna.volTier === 'HIGH' ? 'border-[#FF9800]/40 text-amber bg-[#FF9800]/10' :
                            'border-[#089981]/40 text-green bg-[#089981]/10'
                        }`}>{interp?.volatilityLabel}</div>
                    )}
                </div>
                {/* Tabs */}
                <div className="flex rounded overflow-hidden border border-border-strong">
                    {(['DNA', 'FUTURES', 'SIGNALS'] as const).map(t => (
                        <button key={t} onClick={() => setActiveTab(t)}
                            className={`flex-1 py-1 text-[11px] font-bold uppercase transition-colors ${activeTab === t ? 'bg-[#C6FF00] text-black' : 'bg-bg-panel text-text-muted hover:text-text-bright'}`}>
                            {t}
                        </button>
                    ))}
                </div>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar p-2 flex flex-col gap-2">

                {/* ── DNA TAB ── */}
                {activeTab === 'DNA' && (
                    <>
                        {isDnaLoading && (
                            <div className="flex flex-col items-center gap-2 py-6">
                                <span className="w-6 h-6 border-2 border-[#C6FF00] border-t-transparent rounded-full animate-spin" />
                                <span className="text-[11px] text-text-muted">{dnaProgress?.msg ?? 'Calculando DNA...'}</span>
                                {dnaProgress && (
                                    <div className="w-full h-1 bg-bg-active rounded overflow-hidden">
                                        <div className="h-full bg-[#C6FF00] transition-all" style={{ width: `${dnaProgress.pct}%` }} />
                                    </div>
                                )}
                            </div>
                        )}

                        {!dna && !isDnaLoading && (
                            <div className="flex flex-col items-center gap-3 py-6 text-center">
                                <svg className="w-8 h-8 text-text-muted" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1} d="M9.663 17h4.673M12 3v1m6.364 1.636l-.707.707M21 12h-1M4 12H3m3.343-5.657l-.707-.707m2.828 9.9a5 5 0 117.072 0l-.548.547A3.374 3.374 0 0014 18.469V19a2 2 0 11-4 0v-.531c0-.895-.356-1.754-.988-2.386l-.548-.547z" />
                                </svg>
                                <div>
                                    <p className="text-[11px] text-text-bright font-bold">DNA não calculado</p>
                                    <p className="text-[11px] text-text-muted mt-0.5">Analisa 2 anos de histórico para mapear<br />volatilidade, correlações e comportamento.</p>
                                </div>
                                <button onClick={() => onBuildDNA(symbol)}
                                    className="bg-[#C6FF00] text-black text-[11px] font-black px-3 py-1.5 rounded uppercase hover:bg-[#b2e600] transition-colors">
                                    Calcular DNA
                                </button>
                            </div>
                        )}

                        {dna && !isDnaLoading && (
                            <>
                                {/* Gauges */}
                                <div className="grid grid-cols-4 gap-1 bg-bg-surface rounded p-2 border border-border-strong">
                                    <Gauge value={dna.atr14_1h_pct} max={8} label="ATR 1h" color="#C6FF00" />
                                    <Gauge value={dna.atr14_4h_pct} max={12} label="ATR 4h" color="#00E5FF" />
                                    <Gauge value={Math.abs(dna.betaBTC) * 100} max={100} label="β BTC" color="#9C27B0" />
                                    <Gauge value={dna.meanReversionScore} max={100} label="Rev%" color="#FF9800" />
                                </div>

                                {/* Métricas principais */}
                                <div className="bg-bg-surface rounded border border-border-strong px-2 py-1">
                                    <div className="text-[11px] text-text-muted uppercase font-bold mb-1">Perfil de Volatilidade</div>
                                    <Row label="ATR(14) 1h" value={`${fmt(dna.atr14_1h_pct)}% do preço`} color="text-accent"
                                        tooltip="Average True Range de 14 períodos em 1h. Quanto o preço se move em média por candle." />
                                    <Row label="Range Diário Médio" value={`${fmt(dna.dailyRange_pct)}% (90d)`}
                                        tooltip="Média do intervalo máx-mín de cada dia nos últimos 90 dias." />
                                    <Row label="Volatilidade Hist. (30d)" value={`${fmt(dna.histVol_30d)}% a.a.`}
                                        tooltip="Desvio padrão dos retornos diários anualizado. Comparar: BTC ≈ 70%, ETH ≈ 80%, PEPE ≈ 200%+" />
                                    <Row label="Tier de Volatilidade" value={interp?.volatilityLabel ?? '—'} color={
                                        dna.volTier === 'EXTREME' ? 'text-red' :
                                        dna.volTier === 'HIGH' ? 'text-amber' :
                                        dna.volTier === 'LOW' || dna.volTier === 'ULTRA_LOW' ? 'text-green' : 'text-amber'
                                    } />
                                </div>

                                <div className="bg-bg-surface rounded border border-border-strong px-2 py-1">
                                    <div className="text-[11px] text-text-muted uppercase font-bold mb-1">Perfil de Mercado</div>
                                    <Row label="Market Cap" value={
                                        dna.marketCapUSD >= 1e9 ? `$${(dna.marketCapUSD / 1e9).toFixed(1)}B` :
                                        dna.marketCapUSD >= 1e6 ? `$${(dna.marketCapUSD / 1e6).toFixed(0)}M` : '—'
                                    } />
                                    <Row label="Tier" value={dna.marketCapTier} color={
                                        dna.marketCapTier === 'MEGA' ? 'text-green' :
                                        dna.marketCapTier === 'LARGE' ? 'text-accent' :
                                        dna.marketCapTier === 'MICRO' ? 'text-red' : 'text-amber'
                                    } />
                                    <Row label="Liquidez (Vol/MktCap)" value={`${fmt(dna.liquidityRatio * 100)}%`}
                                        color={dna.liquidityRatio > 0.1 ? 'text-green' : dna.liquidityRatio < 0.03 ? 'text-red' : 'text-amber'}
                                        tooltip="Volume 24h / Market Cap. >10% = alta liquidez, fácil entrar/sair." />
                                    <Row label="Correlação BTC (β)" value={fmt(dna.betaBTC)}
                                        color={Math.abs(dna.betaBTC) > 0.8 ? 'text-purple' : 'text-text-bright'}
                                        tooltip="Correlação de Pearson com retornos do BTC. 1.0 = move igual ao BTC, 0 = independente." />
                                    <Row label={interp?.btcCouplingLabel ?? 'Acoplamento BTC'} value="" />
                                </div>

                                <div className="bg-bg-surface rounded border border-border-strong px-2 py-1">
                                    <div className="text-[11px] text-text-muted uppercase font-bold mb-1">Comportamento & Estratégia</div>
                                    <Row label="Perfil" value={interp?.behaviorLabel ?? '—'} color="text-accent"
                                        tooltip="Mean Reversion Score: >65% = prefere reverter à média. <35% = prefere seguir tendência." />
                                    <Row label="Estratégias Indicadas" value={interp?.bestStrategies.join(', ') ?? '—'} color="text-cyan" />
                                </div>

                                {/* SL/TP adaptativos */}
                                <div className="bg-bg-surface rounded border border-border-strong p-2">
                                    <div className="text-[11px] text-text-muted uppercase font-bold mb-1.5">
                                        SL/TP Adaptativos por Timeframe
                                        <span className="ml-1 normal-case text-text-muted">(baseado no ATR real)</span>
                                    </div>
                                    {(['1h', '4h', '1d'] as const).map(tf => {
                                        const sl = dna.adaptiveSLTP[tf];
                                        if (!sl) return null;
                                        return (
                                            <div key={tf} className="grid grid-cols-4 gap-1 py-0.5 border-b border-border-strong text-[11px]">
                                                <span className="text-text-muted font-bold">{tf}</span>
                                                <span className="text-red">SL {sl.slMultiplier}×ATR</span>
                                                <span className="text-green">TP {sl.tpMultiplier}×ATR</span>
                                                <span className="text-text-muted">ATR {fmt(sl.atrPct)}%</span>
                                            </div>
                                        );
                                    })}
                                    <p className="text-[11px] text-text-muted mt-1.5 leading-relaxed">
                                        Moedas mais voláteis recebem multiplicadores menores (stop mais apertado em ATRs)
                                        para compensar o risco maior por candle.
                                    </p>
                                </div>

                                <div className="text-[11px] text-text-muted text-center">
                                    Calculado em {new Date(dna.lastCalculated).toLocaleString('pt-BR')} •{' '}
                                    <button onClick={() => onBuildDNA(symbol)} className="text-accent hover:underline">Recalcular</button>
                                </div>
                            </>
                        )}
                    </>
                )}

                {/* ── FUTURES TAB ── */}
                {activeTab === 'FUTURES' && (
                    <>
                        {futuresLoading && (
                            <div className="flex items-center justify-center py-8 gap-2">
                                <span className="w-4 h-4 border-2 border-[#C6FF00] border-t-transparent rounded-full animate-spin" />
                                <span className="text-[11px] text-text-muted">Buscando dados futures...</span>
                            </div>
                        )}

                        {!futuresLoading && !futures && (
                            <div className="text-center py-8">
                                <p className="text-[11px] text-text-muted">Clique para carregar dados institucionais</p>
                                <button onClick={loadFutures} className="mt-2 bg-[#C6FF00] text-black text-[11px] font-black px-3 py-1.5 rounded">
                                    Carregar Dados Futures
                                </button>
                            </div>
                        )}

                        {futures && !futuresLoading && (
                            <>
                                <FundingBadge signal={futures.fundingRate.signal} rate={futures.fundingRate.fundingRate} />
                                <OIBadge signal={futures.openInterest.signal} oiUSD={futures.openInterest.oiUSD} change24h={futures.openInterest.oiChange24h} />

                                {/* Long/Short Ratio */}
                                <div className="bg-bg-surface rounded border border-border-strong p-2">
                                    <div className="flex justify-between mb-1.5">
                                        <span className="text-[11px] text-text-muted uppercase font-bold">L/S Ratio (Top Traders)</span>
                                        <span className={`text-[11px] font-black ${
                                            futures.longShort.signal === 'OVERCROWDED_LONG' ? 'text-red' :
                                            futures.longShort.signal === 'OVERCROWDED_SHORT' ? 'text-green' : 'text-amber'
                                        }`}>
                                            {futures.longShort.signal.replace(/_/g, ' ')}
                                        </span>
                                    </div>
                                    <div className="flex h-3 rounded overflow-hidden mb-1">
                                        <div className="bg-[#089981] flex items-center justify-center" style={{ width: `${futures.longShort.longPct}%` }}>
                                            <span className="text-[11px] text-black font-black">{fmt(futures.longShort.longPct, 0)}%</span>
                                        </div>
                                        <div className="bg-[#F23645] flex items-center justify-center flex-1">
                                            <span className="text-[11px] text-text-bright font-black">{fmt(futures.longShort.shortPct, 0)}%</span>
                                        </div>
                                    </div>
                                    <div className="flex justify-between text-[11px] text-text-muted">
                                        <span>▲ Long {fmt(futures.longShort.ratio)}:1</span>
                                        <span title="Quando >1.8, mercado está crowded long. Contrarian signal.">
                                            {futures.longShort.signal === 'OVERCROWDED_LONG' ? '⚠ Smart money vende no crowded' :
                                             futures.longShort.signal === 'OVERCROWDED_SHORT' ? '⚠ Compressão de shorts iminente' :
                                             'Posicionamento equilibrado'}
                                        </span>
                                    </div>
                                </div>

                                {/* Taker Ratio */}
                                <div className="bg-bg-surface rounded border border-border-strong p-2">
                                    <div className="text-[11px] text-text-muted uppercase font-bold mb-1.5">Taker Buy/Sell Ratio</div>
                                    <div className="flex h-2.5 rounded overflow-hidden mb-1">
                                        <div className="bg-[#089981]" style={{ width: `${futures.takerRatio.buyRatio}%` }} />
                                        <div className="bg-[#F23645] flex-1" />
                                    </div>
                                    <div className="flex justify-between text-[11px] text-text-muted">
                                        <span className="text-green">Compra {fmt(futures.takerRatio.buyRatio, 0)}%</span>
                                        <span className="text-red">Venda {fmt(futures.takerRatio.sellRatio, 0)}%</span>
                                    </div>
                                    <p className="text-[11px] text-text-muted mt-1">Volume agressivo de quem "bate o book" — indica quem está na pressão.</p>
                                </div>

                                {/* Funding anualizado */}
                                <div className="bg-bg-surface rounded border border-border-strong p-2">
                                    <Row label="Funding Anualizado" value={`${fmt(futures.fundingRate.fundingRateAnn, 0)}% a.a.`}
                                        color={futures.fundingRate.fundingRateAnn > 50 ? 'text-red' : futures.fundingRate.fundingRateAnn < -10 ? 'text-green' : 'text-text-bright'}
                                        tooltip="Funding rate × 3 pagamentos/dia × 365 dias. >100% a.a. = altamente perigoso para longs." />
                                    <Row label="Percentil (90d)" value={`${fmt(futures.fundingRate.percentile90d * 100, 0)}º`}
                                        color={futures.fundingRate.percentile90d > 0.85 ? 'text-red' : 'text-text-bright'}
                                        tooltip="Onde a taxa atual está no histórico de 90 dias. 90º percentil = taxa mais alta que 90% dos dias anteriores." />
                                    <Row label="Mark Price" value={`$${fmt(futures.markPrice)}`} />
                                    <Row label="Index Price" value={`$${fmt(futures.indexPrice)}`} />
                                    <Row label="Basis (mark-index)" value={`${fmt((futures.markPrice - futures.indexPrice) / futures.indexPrice * 100, 4)}%`}
                                        tooltip="Diferença entre preço de mark e preço spot. Basis positivo = futures premium sobre spot." />
                                </div>

                                <p className="text-[11px] text-text-muted text-center">
                                    Atualizado: {new Date(futures.lastUpdated).toLocaleTimeString('pt-BR')} •
                                    <button onClick={loadFutures} className="ml-1 text-accent hover:underline">Atualizar</button>
                                </p>
                            </>
                        )}
                    </>
                )}

                {/* ── SIGNALS TAB ── */}
                {activeTab === 'SIGNALS' && (
                    <>
                        <div className="text-[11px] text-text-muted leading-relaxed bg-bg-surface rounded p-2 border border-border-strong">
                            <strong className="text-text-bright">Loop de Lapidação</strong> — cada sinal do scanner neste ativo é registrado.
                            Após N candles, verificamos se SL ou TP foram atingidos e calculamos a performance real.
                        </div>

                        {signalPerf.length === 0 ? (
                            <div className="text-center py-6 text-[11px] text-text-muted">
                                Nenhum sinal registrado para {symbol.replace('USDT', '')} ainda.<br />
                                Use o scanner para começar a acumular dados.
                            </div>
                        ) : (
                            signalPerf.map((p: any) => (
                                <React.Fragment key={p.key}>
                                    <div className="bg-bg-surface rounded border border-border-strong p-2">
                                        <div className="flex items-center justify-between mb-1">
                                            <span className="text-[11px] font-black text-text-bright">{p.key.replace('_', ' ')}</span>
                                            <span className={`text-[12px] font-black ${p.wr >= 55 ? 'text-green' : p.wr >= 45 ? 'text-amber' : 'text-red'}`}>
                                                {fmt(p.wr, 0)}% WR
                                            </span>
                                        </div>
                                        <div className="flex h-1.5 rounded overflow-hidden">
                                            <div className="bg-[#089981]" style={{ width: `${p.wr}%` }} />
                                            <div className="bg-[#F23645] flex-1" />
                                        </div>
                                        <div className="flex justify-between text-[11px] text-text-muted mt-1">
                                            <span>{p.wins}W / {p.total - p.wins}L ({p.total} sinais)</span>
                                            <span className={p.avgPnl >= 0 ? 'text-green' : 'text-red'}>
                                                Avg {p.avgPnl >= 0 ? '+' : ''}{fmt(p.avgPnl)}%
                                            </span>
                                        </div>
                                    </div>
                                </React.Fragment>
                            ))
                        )}
                    </>
                )}
            </div>
        </div>
    );
};

export default CoinIntelPanel;
