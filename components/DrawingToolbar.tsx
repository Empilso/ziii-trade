import React from 'react';

// --- ÍCONES PARA TOOLBAR ---
const Icons: Record<string, () => React.ReactElement> = {
    Cursor: () => <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M3 3l7.07 16.97 2.51-7.39 7.39-2.51L3 3z" /><path d="M13 13l6 6" /></svg>,
    Line: () => <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><line x1="5" y1="19" x2="19" y2="5" /></svg>,
    Fib: () => <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M4 4h16M4 8h16M4 12h16M4 16h16M4 20h16" /></svg>,
    Brush: () => <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" /><path d="M15 3a3 3 0 0 1 4.24 2.83l-7.07 7.07L9 14l1.1-3.17 7.07-7.07z" /></svg>,
    Text: () => <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M4 7V4h16v3M9 20h6M12 4v16" /></svg>,
    Pattern: () => <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M3 21l4-12 4 8 4-10 6 14" /></svg>,
    Ruler: () => <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M2 12h20M4 12v3M8 12v3M12 12v5M16 12v3M20 12v3" /></svg>,
    Trash: () => <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polyline points="3 6 5 6 21 6" /><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" /></svg>
};

interface DrawingToolbarProps {
    activeTool: string;
    onToolChange: (tool: string) => void;
    isTradePanelOpen: boolean;
    onToggleTradePanel: () => void;
}

const DrawingToolbar: React.FC<DrawingToolbarProps> = ({
    activeTool,
    onToolChange,
    isTradePanelOpen,
    onToggleTradePanel
}) => {
    return (
        <aside className="w-12 bg-[#1e222d] border-r border-tvBorder flex flex-col items-center py-2 gap-4 shrink-0 z-20">
            {Object.keys(Icons).map(tool => (
                <button
                    key={tool}
                    onClick={() => onToolChange(tool)}
                    className={`p-2 rounded transition-colors ${activeTool === tool ? 'text-[#C6FF00] bg-[#2a2e39]' : 'text-tvTextMuted hover:text-white hover:bg-[#2a2e39]'}`}
                    title={tool}
                >
                    {Icons[tool]()}
                </button>
            ))}
            <div className="h-px w-6 bg-tvBorder my-2"></div>
            <button
                onClick={onToggleTradePanel}
                className={`p-2 rounded transition-colors ${isTradePanelOpen ? 'text-[#00E5FF]' : 'text-tvTextMuted hover:text-white'}`}
                title="Toggle Trade Panel"
            >
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M12 1v22M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6" /></svg>
            </button>
        </aside>
    );
};

export default DrawingToolbar;
