import React, { useState } from 'react';
import LeadLagScannerPanel from './LeadLagScannerPanel';
import DoubleBreakPanel from './DoubleBreakPanel';

type SubTab = 'LEADLAG' | 'DOUBLEBREAK';

export default function ScannerHubPanel() {
    const [subTab, setSubTab] = useState<SubTab>('LEADLAG');

    return (
        <div className="flex flex-col h-full min-h-0">
            {/* Sub-tab selector */}
            <div className="flex shrink-0 border-b border-[#2a2e39] bg-[#0d1117]">
                <button
                    onClick={() => setSubTab('LEADLAG')}
                    className={`flex-1 py-1.5 text-[8px] font-black uppercase tracking-wide border-b-2 transition-all ${subTab === 'LEADLAG' ? 'border-[#C6FF00] text-[#C6FF00] bg-[#C6FF00]/5' : 'border-transparent text-[#555e6e] hover:text-white hover:bg-white/5'}`}
                >
                    Lead-Lag
                </button>
                <button
                    onClick={() => setSubTab('DOUBLEBREAK')}
                    className={`flex-1 py-1.5 text-[8px] font-black uppercase tracking-wide border-b-2 transition-all ${subTab === 'DOUBLEBREAK' ? 'border-[#FF4444] text-[#FF4444] bg-[#FF4444]/5' : 'border-transparent text-[#555e6e] hover:text-white hover:bg-white/5'}`}
                >
                    Double Break
                </button>
            </div>

            {/* Content — keep both mounted to preserve state */}
            <div className={`flex-1 min-h-0 ${subTab === 'LEADLAG' ? 'flex flex-col' : 'hidden'}`}>
                <LeadLagScannerPanel />
            </div>
            <div className={`flex-1 min-h-0 ${subTab === 'DOUBLEBREAK' ? 'flex flex-col' : 'hidden'}`}>
                <DoubleBreakPanel />
            </div>
        </div>
    );
}
