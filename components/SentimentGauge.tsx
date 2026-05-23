import React from 'react';

interface SentimentGaugeProps {
    value: number;
}

const SentimentGauge: React.FC<SentimentGaugeProps> = ({ value }) => {
    const getColor = (v: number) => {
        if (v < 25) return '#F23645'; // Medo Extremo
        if (v < 47) return '#FF9800'; // Medo
        if (v < 53) return '#E0E0E0'; // Neutro
        if (v < 75) return '#C6FF00'; // Ganância
        return '#089981'; // Ganância Extrema
    };

    const color = getColor(value);

    return (
        <div className="relative flex flex-col items-center justify-end -mb-1">
            <svg width="64" height="36" viewBox="0 0 64 36" className="overflow-visible">
                {/* Background Track (Cinza) */}
                <path d="M 4 32 A 28 28 0 0 1 60 32" fill="none" stroke="#2a2e39" strokeWidth="6" strokeLinecap="round" />

                {/* Value Track (Colorido) */}
                {/* Circumferência do semi-círculo r=28 é PI*28 ≈ 88 */}
                <path
                    d="M 4 32 A 28 28 0 0 1 60 32"
                    fill="none"
                    stroke={color}
                    strokeWidth="6"
                    strokeLinecap="round"
                    strokeDasharray="88"
                    strokeDashoffset={88 - (value / 100) * 88}
                    className="transition-all duration-1000 ease-out shadow-[0_0_10px_currentColor]"
                />
            </svg>
            <div className="absolute bottom-0 flex flex-col items-center">
                <span className="text-[14px] font-black leading-none text-white drop-shadow-md">{value}</span>
            </div>
        </div>
    );
};

export default SentimentGauge;
