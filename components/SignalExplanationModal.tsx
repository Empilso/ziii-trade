import React from 'react';
import { MarketRegime, ATRResult } from '../utils/riskEngine';

export interface ScanResult {
    symbol: string;
    type: 'BUY' | 'SELL';
    strength: 'STRONG' | 'MEDIUM' | 'WEAK';
    indicator: string;
    price: number;
    time: number;
    interval: string;
    confluence: string[];
    score: number;
    regime?: MarketRegime;
    regimeConfidence?: number;
    slPct?: number;
    tpPct?: number;
    atrPct?: number;
    volTier?: ATRResult['volTier'];
    kellySuggestionUSDT?: number;
}

interface SignalExplanationModalProps {
    visible: boolean;
    result: ScanResult | null;
    onClose: () => void;
}

const SignalExplanationModal: React.FC<SignalExplanationModalProps> = ({
    visible,
    result,
    onClose
}) => {
    if (!visible || !result) return null;

    const getRegimeLabel = (regime: MarketRegime) => {
        switch (regime) {
            case 'STRONG_TREND': return 'Tendência Forte';
            case 'WEAK_TREND': return 'Tendência Fraca';
            case 'RANGING': return 'Lateralização (Ranging)';
            case 'HIGH_VOL': return 'Alta Volatilidade';
            default: return 'Desconhecido';
        }
    };

    const getRegimeDescription = (regime: MarketRegime) => {
        switch (regime) {
            case 'STRONG_TREND': return 'O mercado apresenta uma direção clara e força no movimento. Ideal para seguidores de tendência e agulhadas.';
            case 'WEAK_TREND': return 'Existe uma inclinação direcional, mas sem convicção institucional clara. Risco de reversão aumentado.';
            case 'RANGING': return 'O preço está "preso" em um caixote. Indicadores de momentum podem dar sinais falsos aqui. Procure por reversões nas extremidades.';
            case 'HIGH_VOL': return 'Movimentação errática com grande amplitude. Sinais de breakout são comuns, mas o stop precisa ser mais largo.';
            default: return 'O sistema não conseguiu identificar um padrão de regime predominante.';
        }
    };

    const getVolTierLabel = (tier: ATRResult['volTier']) => {
        switch (tier) {
            case 'LOW': return 'Baixa';
            case 'MEDIUM': return 'Média';
            case 'HIGH': return 'Alta';
            case 'EXTREME': return 'Extrema (Crítica)';
            default: return 'Normal';
        }
    };

    return (
        <div 
            className="fixed inset-0 bg-black/80 z-[100] flex items-center justify-center p-4 animate-fade-in"
            onClick={onClose}
        >
            <div 
                className="bg-[#1e222d] border border-tvBorder rounded-2xl w-full max-w-2xl shadow-[0_0_50px_rgba(0,0,0,0.5)] overflow-hidden"
                onClick={(e) => e.stopPropagation()}
            >
                {/* Header */}
                <div className={`px-6 py-4 flex justify-between items-center border-b border-tvBorder ${result.type === 'BUY' ? 'bg-[#089981]/10' : 'bg-[#F23645]/10'}`}>
                    <div className="flex items-center gap-4">
                        <div className={`w-12 h-12 rounded-full flex items-center justify-center text-2xl font-black ${result.type === 'BUY' ? 'bg-[#089981] text-black' : 'bg-[#F23645] text-white'}`}>
                            {result.type === 'BUY' ? '▲' : '▼'}
                        </div>
                        <div>
                            <h2 className="text-xl font-black text-white flex items-center gap-2">
                                {result.symbol.replace('USDT', '')} <span className="text-tvTextMuted text-sm font-normal">/ USDT</span>
                            </h2>
                            <div className="flex items-center gap-2 mt-0.5">
                                <span className={`text-[10px] font-bold px-2 py-0.5 rounded border ${result.type === 'BUY' ? 'bg-[#089981]/20 text-[#089981] border-[#089981]/40' : 'bg-[#F23645]/20 text-[#F23645] border-[#F23645]/40'}`}>
                                    SINAL DE {result.type === 'BUY' ? 'COMPRA' : 'VENDA'}
                                </span>
                                <span className="text-[10px] text-tvTextMuted font-mono">{result.interval} • Preço: ${result.price.toFixed(result.price < 1 ? 4 : 2)}</span>
                            </div>
                        </div>
                    </div>
                    <button onClick={onClose} className="p-2 hover:bg-[#2a2e39] rounded-full text-tvTextMuted hover:text-white transition-colors">
                        <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" /></svg>
                    </button>
                </div>

                <div className="p-6 grid grid-cols-1 md:grid-cols-2 gap-6 max-h-[70vh] overflow-y-auto custom-scrollbar">
                    {/* Coluna 1: Análise Técnica */}
                    <div className="space-y-6">
                        <section>
                            <h3 className="text-[10px] font-black text-[#C6FF00] uppercase tracking-widest mb-3 flex items-center gap-2">
                                <span className="w-1.5 h-3 bg-[#C6FF00] rounded-sm"></span>
                                Confluências Detectadas
                            </h3>
                            <div className="flex flex-wrap gap-2">
                                {result.confluence.map((c, i) => (
                                    <div key={i} className="px-3 py-1.5 bg-[#131722] border border-tvBorder rounded-lg text-xs text-white font-bold flex items-center gap-2">
                                        <span className="text-[#C6FF00]">✓</span> {c.replace('✓ ', '')}
                                    </div>
                                ))}
                            </div>
                        </section>

                        <section>
                            <h3 className="text-[10px] font-black text-[#00E5FF] uppercase tracking-widest mb-3 flex items-center gap-2">
                                <span className="w-1.5 h-3 bg-[#00E5FF] rounded-sm"></span>
                                Score de Confiança
                            </h3>
                            <div className="bg-[#131722] p-4 rounded-xl border border-tvBorder">
                                <div className="flex justify-between items-end mb-2">
                                    <span className="text-3xl font-black text-white">{result.score}<span className="text-sm text-tvTextMuted">/100</span></span>
                                    <span className={`text-[10px] font-bold px-2 py-0.5 rounded ${result.score >= 80 ? 'bg-[#C6FF00] text-black' : result.score >= 50 ? 'bg-blue-500 text-white' : 'bg-gray-600 text-white'}`}>
                                        {result.strength === 'STRONG' ? 'ALTA PROBABILIDADE' : result.strength === 'MEDIUM' ? 'MODERADO' : 'RISCO ELEVADO'}
                                    </span>
                                </div>
                                <div className="w-full h-2 bg-[#1e222d] rounded-full overflow-hidden">
                                    <div 
                                        className={`h-full transition-all duration-1000 ${result.score >= 80 ? 'bg-[#C6FF00]' : 'bg-[#00E5FF]'}`} 
                                        style={{ width: `${result.score}%` }}
                                    ></div>
                                </div>
                                <p className="text-[10px] text-tvTextMuted mt-3 leading-relaxed">
                                    Este score combina a força do indicador principal com as confirmações de volume, tendência (ADX) e volatilidade. Sinais acima de 80 possuem alta taxa de acerto histórica.
                                </p>
                            </div>
                        </section>
                    </div>

                    {/* Coluna 2: Contexto e Risco */}
                    <div className="space-y-6">
                        <section>
                            <h3 className="text-[10px] font-black text-[#D500F9] uppercase tracking-widest mb-3 flex items-center gap-2">
                                <span className="w-1.5 h-3 bg-[#D500F9] rounded-sm"></span>
                                Regime de Mercado
                            </h3>
                            <div className="bg-[#131722] p-4 rounded-xl border border-tvBorder">
                                <div className="flex justify-between items-center mb-1">
                                    <span className="text-sm font-bold text-white">{result.regime ? getRegimeLabel(result.regime) : 'Calculando...'}</span>
                                    {result.regimeConfidence && (
                                        <span className="text-[10px] font-mono text-tvTextMuted">{Math.round(result.regimeConfidence * 100)}% de certeza</span>
                                    )}
                                </div>
                                <p className="text-[11px] text-tvTextMuted leading-relaxed">
                                    {result.regime ? getRegimeDescription(result.regime) : 'Analisando a estrutura de preço para definir a melhor estratégia.'}
                                </p>
                            </div>
                        </section>

                        <section>
                            <h3 className="text-[10px] font-black text-[#FF9800] uppercase tracking-widest mb-3 flex items-center gap-2">
                                <span className="w-1.5 h-3 bg-[#FF9800] rounded-sm"></span>
                                Gerenciamento de Risco
                            </h3>
                            <div className="grid grid-cols-2 gap-3">
                                <div className="bg-[#131722] p-3 rounded-xl border border-tvBorder">
                                    <span className="text-[8px] text-tvTextMuted uppercase font-bold block mb-1">Stop Loss Alvo</span>
                                    <span className="text-sm font-black text-red-400">-{result.slPct?.toFixed(1) || '1.5'}%</span>
                                </div>
                                <div className="bg-[#131722] p-3 rounded-xl border border-tvBorder">
                                    <span className="text-[8px] text-tvTextMuted uppercase font-bold block mb-1">Take Profit Alvo</span>
                                    <span className="text-sm font-black text-[#089981]">+{result.tpPct?.toFixed(1) || '3.0'}%</span>
                                </div>
                                <div className="bg-[#131722] p-3 rounded-xl border border-tvBorder">
                                    <span className="text-[8px] text-tvTextMuted uppercase font-bold block mb-1">Volatilidade (ATR)</span>
                                    <span className="text-sm font-black text-white">{result.volTier ? getVolTierLabel(result.volTier) : 'Normal'}</span>
                                </div>
                                <div className="bg-[#131722] p-3 rounded-xl border border-tvBorder">
                                    <span className="text-[8px] text-tvTextMuted uppercase font-bold block mb-1">Posição Sugerida</span>
                                    <span className="text-sm font-black text-yellow-400">${result.kellySuggestionUSDT || '0'}</span>
                                </div>
                            </div>
                            <p className="text-[9px] text-tvTextMuted mt-2 leading-tight">
                                * Valores baseados na volatilidade real (ATR) do ativo. O tamanho da posição visa arriscar no máximo 1% do seu capital total.
                            </p>
                        </section>
                    </div>
                </div>

                {/* Footer / CTA */}
                <div className="p-4 bg-[#131722] border-t border-tvBorder flex gap-3">
                    <button 
                        onClick={onClose}
                        className="flex-1 py-3 rounded-xl bg-[#2a2e39] text-white text-xs font-bold hover:bg-[#363a45] transition-colors uppercase tracking-wider"
                    >
                        Fechar Detalhes
                    </button>
                </div>
            </div>
        </div>
    );
};

export default SignalExplanationModal;
