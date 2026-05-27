import React from 'react';
import type { MacroContext, GlobalRegime } from '../hooks/useMacroContext';

interface Props {
  macro: MacroContext;
  compact?: boolean;
}

const REGIME_CONFIG: Record<GlobalRegime, { color: string; bg: string; icon: string; pulse: boolean }> = {
  STRONG_BULL: { color: 'text-accent', bg: 'bg-[#C6FF00]/10 border-[#C6FF00]/30', icon: '🚀', pulse: true },
  BULL:        { color: 'text-green', bg: 'bg-[#089981]/10 border-[#089981]/30', icon: '↗', pulse: false },
  NEUTRAL:     { color: 'text-text-muted', bg: 'bg-bg-active/60 border-border', icon: '→', pulse: false },
  BEAR:        { color: 'text-amber',  bg: 'bg-[#FF9800]/10 border-[#FF9800]/30', icon: '↘', pulse: false },
  CRASH:       { color: 'text-red',  bg: 'bg-[#F23645]/10 border-[#F23645]/30', icon: '⚠', pulse: true },
};

const fmt = (v: number) => {
  if (v >= 1e12) return '$' + (v / 1e12).toFixed(2) + 'T';
  if (v >= 1e9)  return '$' + (v / 1e9).toFixed(1) + 'B';
  if (v >= 1e6)  return '$' + (v / 1e6).toFixed(0) + 'M';
  return '$' + v.toFixed(0);
};

export const MacroContextBadge: React.FC<Props> = ({ macro, compact = false }) => {
  if (macro.loading) {
    return (
      <div className="flex items-center gap-1.5 px-2 py-1 rounded border border-border bg-bg-surface animate-pulse">
        <span className="w-2 h-2 rounded-full bg-tvTextMuted"></span>
        <span className="text-[11px] font-black text-text-muted uppercase tracking-widest">Macro...</span>
      </div>
    );
  }

  const cfg = REGIME_CONFIG[macro.regime];

  if (compact) {
    return (
      <div
        className={`flex items-center gap-1 px-2 py-1 rounded border ${cfg.bg} cursor-default`}
        title={macro.regimeLabel}
      >
        <span className={`text-[11px] leading-none ${cfg.pulse ? 'animate-pulse' : ''}`}>{cfg.icon}</span>
        <span className={`text-[11px] font-black uppercase tracking-widest ${cfg.color}`}>
          {macro.regime.replace('_', ' ')}
        </span>
      </div>
    );
  }

  return (
    <div className={`flex flex-col gap-1.5 p-3 rounded border ${cfg.bg} animate-fade-in`}>
      {/* Header */}
      <div className="flex items-center justify-between">
        <span className="text-[11px] font-black uppercase tracking-widest text-text-muted">MACRO GLOBAL</span>
        <span className={`text-[11px] font-black uppercase tracking-wider px-1.5 py-0.5 rounded ${cfg.bg} ${cfg.color} border ${cfg.bg.split(' ')[1] ?? ''} ${cfg.pulse ? 'animate-pulse' : ''}`}>
          {cfg.icon} {macro.regime.replace('_', ' ')}
        </span>
      </div>

      {/* Score bar */}
      <div className="flex items-center gap-2">
        <div className="flex-1 h-1.5 bg-bg-surface rounded-full overflow-hidden">
          <div
            className={`h-full rounded-full transition-all duration-1000 ${
              macro.regimeScore >= 75 ? 'bg-[#C6FF00]' :
              macro.regimeScore >= 58 ? 'bg-[#089981]' :
              macro.regimeScore >= 42 ? 'bg-tvTextMuted' :
              macro.regimeScore >= 25 ? 'bg-[#FF9800]' : 'bg-[#F23645]'
            }`}
            style={{ width: `${macro.regimeScore}%` }}
          />
        </div>
        <span className={`text-[11px] font-mono font-bold ${cfg.color}`}>{macro.regimeScore}</span>
      </div>

      {/* Metrics */}
      <div className="flex justify-between gap-2">
        {/* BTC Dominance */}
        <div className="flex flex-col">
          <span className="text-[11px] text-text-muted uppercase tracking-wider">BTC DOM</span>
          <div className="flex items-baseline gap-1">
            <span className="text-[12px] font-mono font-black text-text-bright">{macro.btcDominance.toFixed(1)}%</span>
            {macro.btcDominanceDelta !== 0 && (
              <span className={`text-[11px] font-bold ${
                macro.btcDominanceDelta > 0 ? 'text-amber' : 'text-accent'
              }`}>
                {macro.btcDominanceDelta > 0 ? '+' : ''}{macro.btcDominanceDelta.toFixed(2)}pp
              </span>
            )}
          </div>
        </div>

        {/* DeFi TVL */}
        <div className="flex flex-col items-end">
          <span className="text-[11px] text-text-muted uppercase tracking-wider">DeFi TVL</span>
          <div className="flex items-baseline gap-1">
            <span className="text-[12px] font-mono font-black text-text-bright">{fmt(macro.defiTvl)}</span>
            {macro.defiTvlChange24h !== 0 && (
              <span className={`text-[11px] font-bold ${
                macro.defiTvlChange24h > 0 ? 'text-green' : 'text-red'
              }`}>
                {macro.defiTvlChange24h > 0 ? '+' : ''}{macro.defiTvlChange24h.toFixed(1)}%
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Regime label */}
      <p className={`text-[11px] leading-snug ${cfg.color} opacity-80`}>{macro.regimeLabel}</p>
    </div>
  );
};

export default MacroContextBadge;
