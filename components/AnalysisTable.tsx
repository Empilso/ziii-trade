import React, { useEffect, useState, useMemo } from 'react';
import { fetchHistoricalData } from '../services/binanceService';
import { CandleData, VolumeData } from '../types';

interface AnalysisTableProps {
    symbol: string;
    interval: string;
}

interface AnalysisRow {
    date: string;
    open: number;
    high: number;
    low: number;
    close: number;
    volume: number;
    volMM20: number;
    volAboveAvg: boolean;
    consecutiveVol: number;
    retracement: number | null;
    inFiboZone: boolean;
    bodySize: number;
    lowerWick: number;
    upperWick: number;
    isHammer: boolean;
    isEngulfing: boolean;
    alert: string | null;
}

const AnalysisTable: React.FC<AnalysisTableProps> = ({ symbol, interval }) => {
    const [data, setData] = useState<CandleData[]>([]);
    const [volData, setVolData] = useState<VolumeData[]>([]);
    const [loading, setLoading] = useState(false);

    // Manual Inputs for Fibonacci
    const [refLow, setRefLow] = useState<number | string>('');
    const [refHigh, setRefHigh] = useState<number | string>('');

    useEffect(() => {
        const load = async () => {
            setLoading(true);
            try {
                // Use 1d by default if interval is intraday? User asked for "base diária".
                // But let's respect the prop if passed, or default to 1d.
                // For now, using the passed interval to match the chart.
                const { candles, volume } = await fetchHistoricalData(symbol, interval);
                // Reverse to show newest first
                setData(candles.slice().reverse());
                setVolData(volume.slice().reverse());

                // Auto-detect recent high/low for convenience (last 30 candles)
                if (candles.length > 0) {
                    const recent = candles.slice(-50);
                    const min = Math.min(...recent.map(c => c.low));
                    const max = Math.max(...recent.map(c => c.high));
                    setRefLow(min);
                    setRefHigh(max);
                }
            } catch (e) {
                console.error(e);
            }
            setLoading(false);
        };
        load();
    }, [symbol, interval]);

    const rows = useMemo(() => {
        if (data.length === 0 || volData.length === 0) return [];

        const calculatedRows: AnalysisRow[] = [];
        const low = parseFloat(refLow.toString()) || 0;
        const high = parseFloat(refHigh.toString()) || 0;
        const range = high - low;

        // We process in chronological order for logic (SMA, Consec) then reverse back?
        // Or process the reversed arrays directly?
        // Let's process chronological (original order) then map to reversed.
        // Actually, we stored `data` reversed (`newest first`). 
        // This makes "previous row" (i+1) in a loop.

        // Let's rely on indices. data[0] is Today. data[1] is Yesterday.

        for (let i = 0; i < data.length; i++) {
            const candle = data[i];
            const vol = volData[i]?.value || 0;
            const prevCandle = data[i + 1]; // Yesterday

            // 1. Data (YYYY-MM-DD)
            const dateObj = new Date(candle.time as number * 1000);
            const dateStr = dateObj.toLocaleDateString('pt-BR');

            // 2. Volume SMA20
            // Need next 20 items (since we are reversed)
            const volSlice = volData.slice(i, i + 20);
            const volMM20 = volSlice.reduce((sum, v) => sum + v.value, 0) / volSlice.length;

            // 3. Vol > MM20
            const volAboveAvg = vol > volMM20;

            // 4. Consecutive Vol (Recursive look-ahead)
            let consecutive = 0;
            if (volAboveAvg) {
                consecutive = 1;
                // Look forward (older dates)
                let j = i + 1;
                while (j < volData.length) {
                    // Recalculate SMA for that day? Or just use simplistic "Higher than IT's SMA"?
                    // The prompt implies "Count consecutive days > THEIR respective MM20? Or current MM20?"
                    // Usually "Consecutive Volume Explosion" implies > Average. 
                    // Let's just check raw volume trend or strictly > local MM20.
                    // To do it accurately, we need MM20 for each past day. Expensive loop?
                    // Let's approximate: simple consecutive days where Volume > prev Volume? 
                    // No, implementation plan says: "SE(E21>F21; G20+1; 0)". G20 is yesterday's result.
                    // Since we iterate Newest -> Oldest, we can't easily accumulate forward.
                    // We need to calculate from Oldest -> Newest.
                    break;
                }
            }

            // 5. Fibo
            let retracement = null;
            let inFiboZone = false;
            if (range > 0) {
                // Formula: (Close - Low) / (High - Low)
                retracement = (candle.close - low) / range;
                if (retracement >= 0.618 && retracement <= 0.786) {
                    inFiboZone = true;
                }
            }

            // 6. Candle Patterns
            const body = Math.abs(candle.close - candle.open);
            const lowerWick = Math.min(candle.close, candle.open) - candle.low;
            const upperWick = candle.high - Math.max(candle.close, candle.open);

            // Hammer: LowerWick >= 2*Body AND UpperWick <= 0.25*Body
            const isHammer = lowerWick >= 2 * body && upperWick <= 0.25 * body;

            // Engulfing: Current Body engolfa Previous Body AND Direction opposite?
            // "Engolfo de Baixa": Movimento de alta anterior?
            // Simplified: Current Body fully contains Previous Body.
            // And Close < Open (Red).
            let isEngulfing = false;
            if (prevCandle) {
                const prevBodyTop = Math.max(prevCandle.open, prevCandle.close);
                const prevBodyBottom = Math.min(prevCandle.open, prevCandle.close);
                const currBodyTop = Math.max(candle.open, candle.close);
                const currBodyBottom = Math.min(candle.open, candle.close);

                if (currBodyTop > prevBodyTop && currBodyBottom < prevBodyBottom) {
                    // Check direction for specificity if needed (Bearish Engulfing)
                    if (candle.close < candle.open) isEngulfing = true;
                }
            }

            // Prepare row skeleton
            calculatedRows.push({
                date: dateStr,
                open: candle.open,
                high: candle.high,
                low: candle.low,
                close: candle.close,
                volume: vol,
                volMM20,
                volAboveAvg,
                consecutiveVol: 0, // Fill later
                retracement,
                inFiboZone,
                bodySize: body,
                lowerWick,
                upperWick,
                isHammer,
                isEngulfing,
                alert: null
            });
        }

        // Post-process for Consecutive & Alerts (Oldest -> Newest to accumulate)
        // Since calculatedRows is Newest -> Oldest (index 0 is today), we iterate backwards.
        for (let i = calculatedRows.length - 1; i >= 0; i--) {
            const row = calculatedRows[i];
            const prevRow = i < calculatedRows.length - 1 ? calculatedRows[i + 1] : null; // "Yesterday" in calculation terms

            // Consecutive Volume
            if (row.volAboveAvg) {
                row.consecutiveVol = (prevRow?.consecutiveVol || 0) + 1;
            } else {
                row.consecutiveVol = 0;
            }

            // Alerts
            const conditions = [];
            if (row.inFiboZone) conditions.push("Fibo");
            if (row.consecutiveVol >= 3) conditions.push("Vol3x");
            if (row.isHammer) conditions.push("Hammer");

            // "🔔 ATENÇÃO: Zona Fibo + Volume alto 3 dias"
            if (row.inFiboZone && row.consecutiveVol >= 3) {
                row.alert = "🔔 ATENÇÃO: Zona Fibo + Volume 3D";
                // Stronger: + Hammer
                if (row.isHammer) {
                    row.alert = "🔔 ALERTA FORTE: Fibo + Vol + Martelo";
                }
            } else if (row.isHammer && row.inFiboZone) {
                row.alert = "💡 Setup: Martelo na Fibo";
            }
        }

        return calculatedRows;
    }, [data, volData, refLow, refHigh]);

    const formatNum = (n: number, decimals = 2) => n.toLocaleString('pt-BR', { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
    const formatVol = (n: number) => {
        if (n >= 1000000) return (n / 1000000).toFixed(1) + 'M';
        if (n >= 1000) return (n / 1000).toFixed(1) + 'K';
        return n.toString();
    };

    return (
        <div className="flex flex-col h-full bg-[#131722] animate-fade-in text-[#d1d4dc] font-mono text-[10px] overflow-hidden">
            {/* CONTROLS */}
            <div className="flex flex-wrap items-center gap-2 p-2 border-b border-[#2a2e39] bg-[#1e222d]">
                <div className="flex flex-col">
                    <label className="text-[9px] text-[#787b86]">Fundo Ref (Low)</label>
                    <input
                        type="number"
                        value={refLow}
                        onChange={(e) => setRefLow(e.target.value)}
                        className="bg-[#131722] border border-[#2a2e39] rounded px-1 w-20 text-[#C6FF00] focus:border-[#C6FF00] outline-none"
                    />
                </div>
                <div className="flex flex-col">
                    <label className="text-[9px] text-[#787b86]">Topo Ref (High)</label>
                    <input
                        type="number"
                        value={refHigh}
                        onChange={(e) => setRefHigh(e.target.value)}
                        className="bg-[#131722] border border-[#2a2e39] rounded px-1 w-20 text-[#F23645] focus:border-[#F23645] outline-none"
                    />
                </div>
                <div className="flex flex-col justify-end h-8">
                    <span className="text-[9px] text-gray-500">Intervalo: {interval}</span>
                </div>
            </div>

            {/* TABLE HEADER */}
            <div className="grid grid-cols-[60px_50px_40px_1fr] bg-[#1e222d] border-b border-[#2a2e39] font-bold text-[#787b86] text-center divide-x divide-[#2a2e39]">
                <div className="p-1">DATA</div>
                <div className="p-1">CLOSE</div>
                <div className="p-1">VOL</div>
                <div className="p-1 text-left pl-2">ANÁLISE E ALERTAS</div>
            </div>

            {/* TABLE DATA */}
            <div className="flex-1 overflow-y-auto custom-scrollbar">
                {loading ? (
                    <div className="p-4 text-center text-gray-500">Calculando planilha...</div>
                ) : (
                    rows.map((row, idx) => (
                        <div key={idx} className="grid grid-cols-[60px_50px_40px_1fr] border-b border-[#1e222d] hover:bg-[#2a2e39] transition-colors divide-x divide-[#1e222d] items-center text-center">
                            {/* DATE */}
                            <div className="p-1 text-[9px] text-gray-400">{row.date}</div>

                            {/* CLOSE */}
                            <div className={`p-1 font-bold ${row.close > row.open ? 'text-[#089981]' : 'text-[#F23645]'}`}>
                                {formatNum(row.close)}
                            </div>

                            {/* VOLUME BADGE */}
                            <div className="p-1 flex justify-center">
                                <span className={`px-1 rounded ${row.volAboveAvg ? 'bg-[#00E5FF20] text-[#00E5FF] border border-[#00E5FF50]' : 'text-gray-600'}`}>
                                    {row.consecutiveVol > 0 ? `${row.consecutiveVol}d` : '-'}
                                </span>
                            </div>

                            {/* ANALYSIS */}
                            <div className="p-1 text-left pl-2 flex flex-wrap gap-1 items-center">
                                {/* FIBO */}
                                {row.retracement !== null && (
                                    <span className={`px-1 rounded text-[9px] ${row.inFiboZone ? 'bg-[#C6FF0020] text-[#C6FF00] border border-[#C6FF0050] font-bold' : 'text-gray-500'}`}>
                                        Fibo {(row.retracement * 100).toFixed(0)}%
                                    </span>
                                )}

                                {/* HAMMER */}
                                {row.isHammer && (
                                    <span className="px-1 rounded bg-yellow-500/20 text-yellow-500 border border-yellow-500/50">🔨 Martelo</span>
                                )}

                                {/* ENGULF */}
                                {row.isEngulfing && (
                                    <span className="px-1 rounded bg-red-500/20 text-red-500 border border-red-500/50">🐻 Engolfo</span>
                                )}

                                {/* ALERT MESSAGE */}
                                {row.alert && (
                                    <span className="w-full mt-0.5 text-[#C6FF00] font-black animate-pulse bg-[#C6FF0010] p-0.5 rounded border-l-2 border-[#C6FF00]">
                                        {row.alert}
                                    </span>
                                )}
                            </div>
                        </div>
                    ))
                )}
            </div>
        </div>
    );
};

export default AnalysisTable;
