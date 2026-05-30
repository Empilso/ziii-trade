import React, { useState } from 'react';
import LeadLagScannerPanel from './LeadLagScannerPanel';
import DoubleBreakPanel from './DoubleBreakPanel';
import CorrIntelligencePanel from './CorrIntelligencePanel';
import SwingMatrixPanel from './SwingMatrixPanel';

type SubTab = 'LEADLAG' | 'DOUBLEBREAK' | 'CORRINTEL' | 'SWING';

export default function ScannerHubPanel() {
    const [subTab, setSubTab] = useState<SubTab>('LEADLAG');

    return (
        <div className="flex flex-col h-full min-h-0">
            {/* Sub-tab selector */}
            <div className="flex shrink-0 border-b border-border-strong bg-bg">
                <button
                    onClick={() => setSubTab('LEADLAG')}
                    className={`flex-1 py-1.5 text-[11px] font-black uppercase tracking-wide border-b-2 transition-all ${subTab === 'LEADLAG' ? 'border-[#C6FF00] text-accent bg-[#C6FF00]/5' : 'border-transparent text-text-dim hover:text-text-bright hover:bg-white/5'}`}
                >
                    Lead-Lag
                </button>
                <button
                    onClick={() => setSubTab('DOUBLEBREAK')}
                    className={`flex-1 py-1.5 text-[11px] font-black uppercase tracking-wide border-b-2 transition-all ${subTab === 'DOUBLEBREAK' ? 'border-[#FF4444] text-[#FF4444] bg-[#FF4444]/5' : 'border-transparent text-text-dim hover:text-text-bright hover:bg-white/5'}`}
                >
                    Dbl Break
                </button>
                <button
                    onClick={() => setSubTab('CORRINTEL')}
                    className={`flex-1 py-1.5 text-[11px] font-black uppercase tracking-wide border-b-2 transition-all ${subTab === 'CORRINTEL' ? 'border-[#C6FF00] text-accent bg-[#C6FF00]/5' : 'border-transparent text-text-dim hover:text-text-bright hover:bg-white/5'}`}
                >
                    Corr Intel
                </button>
                <button
                    onClick={() => setSubTab('SWING')}
                    className={`flex-1 py-1.5 text-[11px] font-black uppercase tracking-wide border-b-2 transition-all ${subTab === 'SWING' ? 'border-[#FF9800] text-[#FF9800] bg-[#FF9800]/5' : 'border-transparent text-text-dim hover:text-text-bright hover:bg-white/5'}`}
                >
                    Swing ⊞
                </button>
            </div>

            {/* Content — keep all mounted to preserve state */}
            <div className={`flex-1 min-h-0 ${subTab === 'LEADLAG' ? 'flex flex-col' : 'hidden'}`}>
                <LeadLagScannerPanel />
            </div>
            <div className={`flex-1 min-h-0 ${subTab === 'DOUBLEBREAK' ? 'flex flex-col' : 'hidden'}`}>
                <DoubleBreakPanel />
            </div>
            <div className={`flex-1 min-h-0 ${subTab === 'CORRINTEL' ? 'flex flex-col' : 'hidden'}`}>
                <CorrIntelligencePanel />
            </div>
            <div className={`flex-1 min-h-0 ${subTab === 'SWING' ? 'flex flex-col' : 'hidden'}`}>
                <SwingMatrixPanel />
            </div>
        </div>
    );
}
