import { useState, useCallback } from 'react';

export interface AlertNotification {
    id: number;
    symbol: string;
    message: string;
    score: number;
    timeframe: string;
    type: 'BUY' | 'SELL';
    timestamp: number;
}

// Tocar som de alerta
const playAlertSound = () => {
    try {
        const AudioContext = window.AudioContext || (window as any).webkitAudioContext;
        if (!AudioContext) return;
        const ctx = new AudioContext();
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.type = 'sine';
        osc.frequency.setValueAtTime(880, ctx.currentTime); // Pitch alto A5
        osc.frequency.exponentialRampToValueAtTime(440, ctx.currentTime + 0.1); // Cai para A4
        gain.gain.setValueAtTime(0.1, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.1);
        osc.start();
        osc.stop(ctx.currentTime + 0.1);
    } catch (e) {
        console.error("Erro no áudio", e);
    }
};

export const useAlerts = (maxAlerts: number = 50) => {
    const [alerts, setAlerts] = useState<AlertNotification[]>([]);
    const [soundEnabled, setSoundEnabled] = useState(true);
    const [showToast, setShowToast] = useState(false);

    const triggerAlert = useCallback((
        symbol: string,
        message: string,
        score: number,
        timeframe: string,
        type: 'BUY' | 'SELL'
    ) => {
        const newAlert: AlertNotification = {
            id: Date.now(),
            symbol,
            message,
            score,
            timeframe,
            type,
            timestamp: Date.now()
        };

        setAlerts(prev => [newAlert, ...prev].slice(0, maxAlerts));
        setShowToast(true);

        if (soundEnabled) {
            playAlertSound();
        }
    }, [soundEnabled, maxAlerts]);

    const dismissToast = useCallback(() => {
        setShowToast(false);
    }, []);

    const toggleSound = useCallback(() => {
        setSoundEnabled(prev => !prev);
    }, []);

    return {
        alerts,
        showToast,
        soundEnabled,
        triggerAlert,
        dismissToast,
        toggleSound,
        setShowToast
    };
};

export default useAlerts;
