import React, { useState } from 'react';
import { InfoIcon } from './Tooltip';
import ExchangeSelector from './ExchangeSelector'; // Assumindo que pode ser reutilizado ou adaptado
import { ExchangeType } from '../services/exchangeManager';

// Tipos duplicados temporariamente para independência (ou mover para types.ts depois)
export type ScannerMode = 'SINGLE' | 'MATRIX' | 'PATTERNS';
export type ScannerView = 'CONFIG' | 'RESULTS' | 'ANALYSIS';

interface ScannerConfig {
    didi: boolean;
    trix: boolean;
    rsi: boolean;
    adx: boolean;
    bb: boolean;
    vol: boolean;
    hammer?: boolean;
    engulf?: boolean;
    fibo?: boolean;
    vol3x?: boolean;
    trendUp?: boolean;
    trendDown?: boolean;
    volAboveAvg?: boolean;
    setup?: boolean;
}

interface MobileScannerListProps {
    scannerMode: ScannerMode;
    setScannerMode: (m: ScannerMode) => void;
    scannerView: ScannerView;
    setScannerView: (v: ScannerView) => void;
    scanConfig: ScannerConfig;
    setScanConfig: React.Dispatch<React.SetStateAction<ScannerConfig>>;
    isScanning: boolean;
    startScan: () => void;
    stopScan: () => void; // Assumindo que runVolumeScanner ou similar pode ser parado
    scanProgress: number;
    results: any[]; // Tipar melhor depois
    matrixResults: any[];
    onResultClick: (symbol: string, interval: string) => void;
    scanInterval: string;
    setScanInterval: (i: string) => void;
    selectedExchange: ExchangeType;
    setSelectedExchange: (e: ExchangeType) => void;
    activeMatrixCards: Record<string, any>;
}

const MobileScannerList: React.FC<MobileScannerListProps> = ({
    scannerMode,
    setScannerMode,
    scannerView,
    setScannerView,
    scanConfig,
    setScanConfig,
    isScanning,
    startScan,
    stopScan,
    scanProgress,
    results,
    matrixResults,
    onResultClick,
    scanInterval,
    setScanInterval,
    selectedExchange,
    setSelectedExchange,
    activeMatrixCards
}) => {

    // --- RENDER CONFIG VIEW ---
    const renderConfig = () => (
        <div className="flex flex-col gap-5 p-4 pb-20 overflow-y-auto h-full bg-[#131722]">

            {/* Header / Title */}
            <div className="flex flex-col gap-1">
                <h2 className="text-xl font-black text-white uppercase tracking-tight">Scanner Pro</h2>
                <p className="text-xs text-tvTextMuted">Filtre oportunidades em tempo real.</p>
            </div>

            {/* Exchange Selector */}
            <div className="bg-[#1e222d] p-3 rounded-xl border border-tvBorder">
                <label className="text-[10px] font-bold text-tvTextMuted uppercase tracking-widest mb-2 block">Corretora</label>
                {/* Aqui simplificamos o ExchangeSelector se necessário ou usamos o mesmo */}
                <div className="flex gap-2 text-sm text-white bg-[#0a0b10] p-2 rounded">
                    <span className="font-bold">{selectedExchange}</span>
                    <span className="text-tvTextMuted border-l border-tvBorder pl-2">Crypto</span>
                </div>
            </div>

            {/* Mode Selector */}
            <div className="flex flex-col gap-2">
                <label className="text-[10px] font-bold text-tvTextMuted uppercase tracking-widest">Modo de Rastreio</label>
                <div className="grid grid-cols-3 gap-2">
                    <button
                        onClick={() => setScannerMode('SINGLE')}
                        className={`py-3 rounded-lg border flex flex-col items-center justify-center gap-1 transition-all ${scannerMode === 'SINGLE' ? 'bg-[#00E5FF20] border-[#00E5FF] text-[#00E5FF]' : 'bg-[#1e222d] border-tvBorder text-tvTextMuted'}`}
                    >
                        <span className="text-lg">🎯</span>
                        <span className="text-[10px] font-black uppercase">Simples</span>
                    </button>
                    <button
                        onClick={() => setScannerMode('MATRIX')}
                        className={`py-3 rounded-lg border flex flex-col items-center justify-center gap-1 transition-all ${scannerMode === 'MATRIX' ? 'bg-[#C6FF0020] border-[#C6FF00] text-[#C6FF00]' : 'bg-[#1e222d] border-tvBorder text-tvTextMuted'}`}
                    >
                        <span className="text-lg">🧬</span>
                        <span className="text-[10px] font-black uppercase">Matrix</span>
                    </button>
                    <button
                        onClick={() => setScannerMode('PATTERNS')}
                        className={`py-3 rounded-lg border flex flex-col items-center justify-center gap-1 transition-all ${scannerMode === 'PATTERNS' ? 'bg-[#D500F920] border-[#D500F9] text-[#D500F9]' : 'bg-[#1e222d] border-tvBorder text-tvTextMuted'}`}
                    >
                        <span className="text-lg">📐</span>
                        <span className="text-[10px] font-black uppercase">Padrões</span>
                    </button>
                </div>
            </div>

            {/* Configs based on Mode */}
            {scannerMode === 'PATTERNS' ? (
                <div className="flex flex-col gap-4">
                    {/* SETUP MASTER BUTTON */}
                    <button
                        onClick={() => setScanConfig(p => ({ ...p, setup: !p.setup }))}
                        className={`w-full py-4 rounded-xl border text-sm font-black uppercase tracking-widest flex items-center justify-center gap-3 transition-all shadow-lg ${scanConfig.setup ? 'bg-[#D500F9] border-[#D500F9] text-white shadow-[#D500F940]' : 'bg-[#1e222d] border-tvBorder text-tvTextMuted hover:border-[#D500F9]'}`}
                    >
                        <span className="text-xl">⚡</span> SETUP INSTITUCIONAL
                    </button>

                    <div className="grid grid-cols-2 gap-2">
                        <button onClick={() => setScanConfig(p => ({ ...p, hammer: !p.hammer }))} className={`p-3 rounded-lg border flex flex-col gap-1 transition-all ${scanConfig.hammer ? 'bg-[#FFD70010] border-[#FFD700] text-[#FFD700]' : 'bg-[#1e222d] border-tvBorder text-tvTextMuted'}`}>
                            <span className="text-lg">🔨</span>
                            <span className="text-[10px] font-bold uppercase">Martelo</span>
                        </button>
                        <button onClick={() => setScanConfig(p => ({ ...p, fibo: !p.fibo }))} className={`p-3 rounded-lg border flex flex-col gap-1 transition-all ${scanConfig.fibo ? 'bg-[#00E5FF10] border-[#00E5FF] text-[#00E5FF]' : 'bg-[#1e222d] border-tvBorder text-tvTextMuted'}`}>
                            <span className="text-lg">📐</span>
                            <span className="text-[10px] font-bold uppercase">Fibo Zone</span>
                        </button>
                    </div>
                </div>
            ) : (
                <div className="flex flex-col gap-3">
                    <label className="text-[10px] font-bold text-tvTextMuted uppercase tracking-widest">Indicadores</label>
                    <div className="flex flex-col gap-2">
                        <button onClick={() => setScanConfig(p => ({ ...p, didi: !p.didi }))} className={`w-full p-3 rounded-lg border-l-4 flex items-center justify-between transition-all ${scanConfig.didi ? 'bg-[#1e222d] border-l-[#C6FF00] text-white' : 'bg-[#1e222d] border-l-gray-700 text-tvTextMuted opacity-60'}`}>
                            <span className="text-xs font-bold uppercase">Agulhada Didi</span>
                            <div className={`w-3 h-3 rounded-full ${scanConfig.didi ? 'bg-[#C6FF00]' : 'bg-gray-700'}`}></div>
                        </button>
                        <button onClick={() => setScanConfig(p => ({ ...p, rsi: !p.rsi }))} className={`w-full p-3 rounded-lg border-l-4 flex items-center justify-between transition-all ${scanConfig.rsi ? 'bg-[#1e222d] border-l-[#FF9100] text-white' : 'bg-[#1e222d] border-l-gray-700 text-tvTextMuted opacity-60'}`}>
                            <span className="text-xs font-bold uppercase">RSI Extremo</span>
                            <div className={`w-3 h-3 rounded-full ${scanConfig.rsi ? 'bg-[#FF9100]' : 'bg-gray-700'}`}></div>
                        </button>
                    </div>
                </div>
            )}

            {/* Timeframe */}
            <div className="flex flex-col gap-2 mt-2">
                <label className="text-[10px] font-bold text-tvTextMuted uppercase tracking-widest">Timeframe Alvo</label>
                <div className="flex overflow-x-auto gap-2 no-scrollbar pb-1">
                    {['5m', '15m', '1h', '4h', '1d'].map(tf => (
                        <button
                            key={tf}
                            onClick={() => setScanInterval(tf)}
                            className={`px-4 py-2 rounded-lg font-bold text-xs border transition-all whitespace-nowrap ${scanInterval === tf ? 'bg-[#C6FF00] text-black border-[#C6FF00]' : 'bg-[#1e222d] text-tvTextMuted border-tvBorder'}`}
                        >
                            {tf}
                        </button>
                    ))}
                </div>
            </div>

            {/* ACTION BUTTON */}
            <button
                onClick={() => {
                    startScan();
                    setScannerView('RESULTS');
                }}
                className={`w-full py-4 rounded-xl text-sm font-black uppercase tracking-widest shadow-lg mt-4 mb-8 flex items-center justify-center gap-2 ${isScanning ? 'bg-tvRed text-white animate-pulse' : 'bg-[#C6FF00] text-black'}`}
            >
                {isScanning ? 'Parar Busca' : 'Iniciar Scanner'}
            </button>
        </div>
    );

    // --- RENDER RESULTS VIEW ---
    const renderResults = () => (
        <div className="flex flex-col h-full bg-[#131722]">
            {/* Toolbar */}
            <div className="flex items-center justify-between p-3 border-b border-tvBorder bg-[#1e222d]">
                <button
                    onClick={() => setScannerView('CONFIG')}
                    className="text-tvTextMuted hover:text-white flex items-center gap-1"
                >
                    <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" /></svg>
                    <span className="text-xs font-bold uppercase">Config</span>
                </button>
                <div className="flex flex-col items-center">
                    <span className="text-[10px] text-tvTextMuted font-bold uppercase tracking-wider">{isScanning ? 'Rastreando...' : 'Resultados'}</span>
                    <span className="text-[9px] text-[#C6FF00] font-mono">{scanProgress}%</span>
                </div>
                {/* Placeholder for filter/sort */}
                <div className="w-8"></div>
            </div>

            {/* Progress Bar */}
            {isScanning && (
                <div className="h-1 w-full bg-[#1e222d]">
                    <div className="h-full bg-[#C6FF00] transition-all duration-300" style={{ width: `${scanProgress}%` }}></div>
                </div>
            )}

            {/* Results List */}
            <div className="flex-1 overflow-y-auto p-2 pb-20 custom-scrollbar">
                {results.length === 0 && !isScanning ? (
                    <div className="flex flex-col items-center justify-center h-64 text-tvTextMuted">
                        <span className="text-4xl mb-2">🔭</span>
                        <p className="text-xs uppercase">Nenhum resultado encontrado</p>
                    </div>
                ) : (
                    <div className="flex flex-col gap-2">
                        {results.map((res, i) => (
                            <div
                                key={i}
                                onClick={() => onResultClick(res.symbol, res.interval)}
                                className="bg-[#1e222d] border border-tvBorder rounded-xl p-3 active:scale-[0.98] transition-transform"
                            >
                                <div className="flex justify-between items-start mb-2">
                                    <div className="flex flex-col">
                                        <div className="flex items-center gap-2">
                                            <span className="font-black text-white text-lg">{res.symbol}</span>
                                            <span className="text-[9px] bg-[#2a2e39] text-tvTextMuted px-1.5 py-0.5 rounded border border-gray-700">{res.interval}</span>
                                        </div>
                                        <span className={`text-[10px] font-bold uppercase mt-1 ${res.type === 'BUY' ? 'text-[#C6FF00]' : 'text-[#F23645]'}`}>
                                            {res.type === 'BUY' ? '🟢 COMPRA FORTE' : '🔴 VENDA FORTE'}
                                        </span>
                                    </div>
                                    <div className="flex flex-col items-end">
                                        <div className={`px-2 py-1 rounded text-[10px] font-black ${res.score >= 80 ? 'bg-[#C6FF00] text-black' : 'bg-gray-700 text-white'}`}>
                                            {res.score}
                                        </div>
                                        <span className="text-[8px] text-tvTextMuted mt-0.5">SCORE</span>
                                    </div>
                                </div>

                                {/* Indicators Chips */}
                                <div className="flex flex-wrap gap-1.5 pt-2 border-t border-[#2a2e39]">
                                    {res.confluence && res.confluence.map((c: string, idx: number) => (
                                        <span key={idx} className="text-[9px] font-medium text-gray-300 bg-[#131722] px-2 py-1 rounded">{c}</span>
                                    ))}
                                </div>

                                {/* Matrix Mini-Vis if available */}
                                {activeMatrixCards[res.symbol] && (
                                    <div className="mt-3 p-2 bg-[#131722] rounded flex justify-between items-center text-[10px] text-tvTextMuted">
                                        <span>Multi-TF:</span>
                                        <div className="flex gap-1">
                                            <span className={`w-2 h-2 rounded-full ${activeMatrixCards[res.symbol].timeframes['15m'].includes('BUY') ? 'bg-green-500' : 'bg-red-500'}`}></span>
                                            <span className={`w-2 h-2 rounded-full ${activeMatrixCards[res.symbol].timeframes['1h'].includes('BUY') ? 'bg-green-500' : 'bg-red-500'}`}></span>
                                            <span className={`w-2 h-2 rounded-full ${activeMatrixCards[res.symbol].timeframes['4h'].includes('BUY') ? 'bg-green-500' : 'bg-red-500'}`}></span>
                                        </div>
                                    </div>
                                )}
                            </div>
                        ))}
                    </div>
                )}
            </div>
        </div>
    );

    return scannerView === 'CONFIG' ? renderConfig() : renderResults();
};

export default MobileScannerList;
