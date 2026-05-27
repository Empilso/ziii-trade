import React from 'react';

interface MobileNavProps {
    activeTab: 'CHART' | 'LIST' | 'SCANNER' | 'SETTINGS';
    onTabChange: (tab: 'CHART' | 'LIST' | 'SCANNER' | 'SETTINGS') => void;
    onMenuToggle: () => void;
    hasAlerts?: boolean;
}

const MobileNav: React.FC<MobileNavProps> = ({
    activeTab,
    onTabChange,
    onMenuToggle,
    hasAlerts = false
}) => {
    // Função auxiliar para classes de estilo neutro
    const getTabClass = (isActive: boolean) =>
        `flex flex-col items-center gap-1 px-2 py-2 rounded-lg transition-colors ${isActive ? 'text-[#EAECEF]' : 'text-[#848E9C]'
        }`;

    return (
        <nav className="mobile-bottom-nav flex justify-between items-center py-2 px-6 md:hidden safe-area-bottom bg-[#1E2329] border-t border-[#2B3139]">
            {/* Chart */}
            <button
                onClick={() => onTabChange('CHART')}
                className={getTabClass(activeTab === 'CHART')}
            >
                <svg className="w-6 h-6" fill="currentColor" viewBox="0 0 24 24">
                    <path d="M7 12l3-3 3 3 4-4M8 21l4-4 4 4M3 4h18M4 4h16v12a1 1 0 01-1 1H5a1 1 0 01-1-1V4z" />
                </svg>
                <span className="text-[12px] font-medium tracking-wide mt-1">Gráfico</span>
            </button>

            {/* Lista/Watchlist */}
            <button
                onClick={() => onTabChange('LIST')}
                className={getTabClass(activeTab === 'LIST')}
            >
                <svg className="w-6 h-6" fill="currentColor" viewBox="0 0 24 24">
                    <path d="M4 6h16M4 10h16M4 14h16M4 18h16" />
                </svg>
                <span className="text-[12px] font-medium tracking-wide mt-1">Mercados</span>
            </button>

            {/* Scanner */}
            <button
                onClick={() => onTabChange('SCANNER')}
                className={`relative ${getTabClass(activeTab === 'SCANNER')}`}
            >
                {hasAlerts && (
                    <span className="absolute top-1 right-1 w-2 h-2 bg-[#F0B90B] rounded-full border border-[#1E2329]"></span>
                )}
                <svg className="w-6 h-6" fill="currentColor" viewBox="0 0 24 24">
                    <path d="M9.663 17h4.673M12 3v1m6.364 1.636l-.707.707M21 12h-1M4 12H3m3.343-5.657l-.707-.707m2.828 9.9a5 5 0 117.072 0l-.548.547A3.374 3.374 0 0014 18.469V19a2 2 0 11-4 0v-.531c0-.895-.356-1.754-.988-2.386l-.548-.547z" />
                </svg>
                <span className="text-[12px] font-medium tracking-wide mt-1">Scanner</span>
            </button>

            {/* Menu/Settings */}
            <button
                onClick={onMenuToggle}
                className={getTabClass(activeTab === 'SETTINGS')}
            >
                <svg className="w-6 h-6" fill="currentColor" viewBox="0 0 24 24">
                    <path d="M4 6h16M4 12h16M4 18h7" />
                </svg>
                <span className="text-[12px] font-medium tracking-wide mt-1">Menu</span>
            </button>
        </nav>
    );
};

// Mobile Header Component
interface MobileHeaderProps {
    symbol: string;
    interval: string;
    price?: number;
    change?: number;
    onSymbolClick: () => void;
    onMenuClick: () => void;
}

export const MobileHeader: React.FC<MobileHeaderProps> = ({
    symbol,
    interval,
    price,
    change,
    onSymbolClick,
    onMenuClick
}) => {
    const isPositive = (change || 0) >= 0;
    const priceColor = isPositive ? 'text-[#0ECB81]' : 'text-[#F6465D]';

    return (
        <header className="flex flex-col bg-[#1E2329] border-b border-[#2B3139] md:hidden safe-area-top">
            {/* Top Row: Symbol & Menu */}
            <div className="flex items-center justify-between px-4 py-2">
                <button
                    onClick={onSymbolClick}
                    className="flex items-center gap-2 active:opacity-70"
                >
                    <div className="flex items-center gap-2">
                        <span className="text-xl font-bold text-[#EAECEF]">{symbol}</span>
                        <div className="px-1.5 py-0.5 rounded bg-[#2B3139] text-[#848E9C] text-xs font-medium">
                            {interval}
                        </div>
                    </div>
                    <svg className="w-4 h-4 text-[#848E9C]" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                    </svg>
                </button>

                <button
                    onClick={onMenuClick}
                    className="p-1 text-[#848E9C]"
                >
                    <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h16" />
                    </svg>
                </button>
            </div>

            {/* Bottom Row: BIG Price & 24h Change */}
            <div className="flex items-end justify-between px-4 pb-3">
                <div className={`text-4xl font-bold tracking-tight ${priceColor}`}>
                    {price ? price.toFixed(2) : '---'}
                </div>
                <div className={`text-sm font-medium mb-1.5 ${isPositive ? 'text-[#0ECB81]' : 'text-[#F6465D]'}`}>
                    {isPositive ? '+' : ''}{change?.toFixed(2) || '0.00'}%
                </div>
            </div>
        </header>
    );
};

// Mobile Sidebar Overlay
interface MobileSidebarProps {
    isOpen: boolean;
    onClose: () => void;
    children: React.ReactNode;
}

export const MobileSidebar: React.FC<MobileSidebarProps> = ({
    isOpen,
    onClose,
    children
}) => {
    if (!isOpen) return null;

    return (
        <>
            {/* Backdrop */}
            <div
                className="mobile-nav-overlay active"
                onClick={onClose}
            />

            {/* Sidebar */}
            <div className="mobile-sidebar-active bg-bg-panel border-l border-border flex flex-col">
                {/* Close Button */}
                <div className="flex justify-between items-center p-4 border-b border-border">
                    <span className="text-sm font-bold text-text-bright">Menu</span>
                    <button
                        onClick={onClose}
                        className="p-2 rounded-lg hover:bg-bg-active transition-colors"
                    >
                        <svg className="w-5 h-5 text-text-bright" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                        </svg>
                    </button>
                </div>

                {/* Content */}
                <div className="flex-1 overflow-y-auto">
                    {children}
                </div>
            </div>
        </>
    );
};

// Quick Action Button (FAB style)
interface QuickActionButtonProps {
    onClick: () => void;
    icon: 'scan' | 'search' | 'add';
}

export const QuickActionButton: React.FC<QuickActionButtonProps> = ({ onClick, icon }) => {
    const icons = {
        scan: (
            <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
            </svg>
        ),
        search: (
            <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
            </svg>
        ),
        add: (
            <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
            </svg>
        )
    };

    return (
        <button
            onClick={onClick}
            className="fixed bottom-20 right-4 z-40 w-14 h-14 bg-[#C6FF00] text-black rounded-full shadow-lg shadow-[#C6FF0040] flex items-center justify-center transition-transform active:scale-95 md:hidden"
        >
            {icons[icon]}
        </button>
    );
};

export default MobileNav;
