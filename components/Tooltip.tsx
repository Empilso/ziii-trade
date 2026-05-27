import React, { useState } from 'react';

interface TooltipProps {
    text: string;
    children: React.ReactNode;
    position?: 'top' | 'bottom' | 'left' | 'right';
}

const Tooltip: React.FC<TooltipProps> = ({ text, children, position = 'top' }) => {
    const [show, setShow] = useState(false);

    const positionClasses = {
        top: 'bottom-full left-1/2 -translate-x-1/2 mb-2',
        bottom: 'top-full left-1/2 -translate-x-1/2 mt-2',
        left: 'right-full top-1/2 -translate-y-1/2 mr-2',
        right: 'left-full top-1/2 -translate-y-1/2 ml-2'
    };

    const arrowClasses = {
        top: 'top-full left-1/2 -translate-x-1/2 border-t-[#2a2e39] border-l-transparent border-r-transparent border-b-transparent',
        bottom: 'bottom-full left-1/2 -translate-x-1/2 border-b-[#2a2e39] border-l-transparent border-r-transparent border-t-transparent',
        left: 'left-full top-1/2 -translate-y-1/2 border-l-[#2a2e39] border-t-transparent border-b-transparent border-r-transparent',
        right: 'right-full top-1/2 -translate-y-1/2 border-r-[#2a2e39] border-t-transparent border-b-transparent border-l-transparent'
    };

    return (
        <div
            className="relative inline-flex"
            onMouseEnter={() => setShow(true)}
            onMouseLeave={() => setShow(false)}
        >
            {children}
            {show && (
                <div className={`absolute z-50 ${positionClasses[position]} pointer-events-none`}>
                    <div className="bg-bg-active border border-border rounded-lg px-3 py-2 shadow-xl max-w-[200px] text-center">
                        <p className="text-[12px] text-text-bright leading-relaxed whitespace-normal">{text}</p>
                    </div>
                    <div className={`absolute w-0 h-0 border-4 ${arrowClasses[position]}`}></div>
                </div>
            )}
        </div>
    );
};

// Ícone de informação
interface InfoIconProps {
    tooltip: string;
}

export const InfoIcon: React.FC<InfoIconProps> = ({ tooltip }) => {
    return (
        <Tooltip text={tooltip} position="top">
            <span className="inline-flex items-center justify-center w-3.5 h-3.5 rounded-full bg-bg-active border border-border text-[11px] text-text-muted hover:text-text-bright hover:border-[#C6FF00] cursor-help transition-colors ml-1">
                i
            </span>
        </Tooltip>
    );
};

export default Tooltip;
