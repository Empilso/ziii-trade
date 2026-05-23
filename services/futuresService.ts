// Binance Futures API — dados institucionais gratuitos
// Endpoint base: fapi.binance.com (perpétuos USDT)

const FAPI = 'https://fapi.binance.com';

// ─── TIPOS ───────────────────────────────────────────────────────────────────

export interface FundingRate {
    symbol: string;
    fundingRate: number;       // taxa atual (ex: 0.001 = 0.1%)
    fundingRateAnn: number;    // anualizado (× 3 × 365)
    nextFundingTime: number;   // timestamp ms da próxima cobrança
    history: { time: number; rate: number }[];
    percentile90d: number;     // onde a taxa atual está no histórico de 90d
    signal: 'EXTREME_LONG' | 'HIGH_LONG' | 'NEUTRAL' | 'SHORT_BIAS' | 'EXTREME_SHORT';
}

export interface OpenInterest {
    symbol: string;
    oiUSD: number;             // OI atual em USD
    oiChange24h: number;       // variação % em 24h
    history: { time: number; oi: number }[];
    signal: 'BULLISH_CONFIRMED' | 'SHORT_SQUEEZE' | 'BEARISH_BUILDUP' | 'LONG_LIQUIDATION' | 'NEUTRAL';
}

export interface LongShortRatio {
    symbol: string;
    longPct: number;           // % de contas long (top traders)
    shortPct: number;
    ratio: number;             // long/short
    history: { time: number; long: number; short: number }[];
    signal: 'OVERCROWDED_LONG' | 'OVERCROWDED_SHORT' | 'BALANCED';
}

export interface TakerRatio {
    symbol: string;
    buyRatio: number;          // % de volume de compra agressiva
    sellRatio: number;
    history: { time: number; buy: number; sell: number }[];
}

export interface LiquidationEvent {
    symbol: string;
    side: 'BUY' | 'SELL';     // BUY = short liquidado, SELL = long liquidado
    price: number;
    qty: number;
    usdValue: number;
    time: number;
}

export interface FuturesSnapshot {
    symbol: string;
    fundingRate: FundingRate;
    openInterest: OpenInterest;
    longShort: LongShortRatio;
    takerRatio: TakerRatio;
    markPrice: number;
    indexPrice: number;
    lastUpdated: number;
}

// ─── HELPERS ─────────────────────────────────────────────────────────────────

const fetchJson = async (url: string): Promise<any> => {
    const r = await fetch(url, { headers: { 'Accept': 'application/json' } });
    if (!r.ok) throw new Error(`Futures API error: ${r.status}`);
    return r.json();
};

const fundingSignal = (current: number, history: number[]): FundingRate['signal'] => {
    if (history.length < 10) return 'NEUTRAL';
    const sorted = [...history].sort((a, b) => a - b);
    const pct = sorted.filter(v => v <= current).length / sorted.length;
    if (pct > 0.93) return 'EXTREME_LONG';
    if (pct > 0.75) return 'HIGH_LONG';
    if (pct < 0.07) return 'EXTREME_SHORT';
    if (pct < 0.25) return 'SHORT_BIAS';
    return 'NEUTRAL';
};

const oiSignal = (oiChange: number, priceChange: number): OpenInterest['signal'] => {
    const oiUp = oiChange > 0.5;
    const oiDown = oiChange < -0.5;
    const priceUp = priceChange > 0.3;
    const priceDown = priceChange < -0.3;
    if (oiUp && priceUp) return 'BULLISH_CONFIRMED';
    if (oiDown && priceUp) return 'SHORT_SQUEEZE';
    if (oiUp && priceDown) return 'BEARISH_BUILDUP';
    if (oiDown && priceDown) return 'LONG_LIQUIDATION';
    return 'NEUTRAL';
};

const lsSignal = (ratio: number): LongShortRatio['signal'] => {
    if (ratio > 1.8) return 'OVERCROWDED_LONG';
    if (ratio < 0.6) return 'OVERCROWDED_SHORT';
    return 'BALANCED';
};

// ─── API CALLS ───────────────────────────────────────────────────────────────

export const fetchFundingRate = async (symbol: string): Promise<FundingRate> => {
    const [premiumRaw, histRaw] = await Promise.all([
        fetchJson(`${FAPI}/fapi/v1/premiumIndex?symbol=${symbol}`),
        fetchJson(`${FAPI}/fapi/v1/fundingRate?symbol=${symbol}&limit=270`), // ~90 dias (3/dia)
    ]);

    const current = parseFloat(premiumRaw.lastFundingRate ?? '0');
    const nextFundingTime = parseInt(premiumRaw.nextFundingTime ?? '0');

    const history = (histRaw as any[]).map((h: any) => ({
        time: parseInt(h.fundingTime),
        rate: parseFloat(h.fundingRate),
    }));

    const rates = history.map(h => h.rate);
    const sorted = [...rates].sort((a, b) => a - b);
    const percentile90d = sorted.filter(v => v <= current).length / sorted.length;

    return {
        symbol,
        fundingRate: current,
        fundingRateAnn: current * 3 * 365 * 100, // % ao ano (3 pagamentos/dia)
        nextFundingTime,
        history: history.slice(-90),
        percentile90d,
        signal: fundingSignal(current, rates),
    };
};

export const fetchOpenInterest = async (symbol: string): Promise<OpenInterest> => {
    const [currentRaw, histRaw] = await Promise.all([
        fetchJson(`${FAPI}/fapi/v1/openInterest?symbol=${symbol}`),
        fetchJson(`${FAPI}/futures/data/openInterestHist?symbol=${symbol}&period=1h&limit=168`), // 7 dias
    ]);

    const currentOI = parseFloat(currentRaw.openInterest ?? '0');

    const history = (histRaw as any[]).map((h: any) => ({
        time: parseInt(h.timestamp),
        oi: parseFloat(h.sumOpenInterestValue),
    }));

    const prev24h = history[history.length - 25]?.oi ?? currentOI;
    const oiChange24h = prev24h > 0 ? ((currentOI - prev24h) / prev24h) * 100 : 0;

    // Precisamos do preço para calcular sinal de OI
    // Será calculado externamente combinando com dados de preço
    return {
        symbol,
        oiUSD: currentOI,
        oiChange24h,
        history: history.slice(-72),
        signal: 'NEUTRAL', // atualizado ao combinar com variação de preço
    };
};

export const fetchLongShortRatio = async (symbol: string): Promise<LongShortRatio> => {
    const data = await fetchJson(
        `${FAPI}/futures/data/topLongShortAccountRatio?symbol=${symbol}&period=1h&limit=48`
    );

    const history = (data as any[]).map((h: any) => ({
        time: parseInt(h.timestamp),
        long: parseFloat(h.longAccount) * 100,
        short: parseFloat(h.shortAccount) * 100,
    }));

    const latest = history[history.length - 1] ?? { long: 50, short: 50 };
    const ratio = latest.short > 0 ? latest.long / latest.short : 1;

    return {
        symbol,
        longPct: latest.long,
        shortPct: latest.short,
        ratio,
        history,
        signal: lsSignal(ratio),
    };
};

export const fetchTakerRatio = async (symbol: string): Promise<TakerRatio> => {
    const data = await fetchJson(
        `${FAPI}/futures/data/takerlongshortRatio?symbol=${symbol}&period=15m&limit=96`
    );

    const history = (data as any[]).map((h: any) => ({
        time: parseInt(h.timestamp),
        buy: parseFloat(h.buyVol) / (parseFloat(h.buyVol) + parseFloat(h.sellVol)) * 100,
        sell: 100 - (parseFloat(h.buyVol) / (parseFloat(h.buyVol) + parseFloat(h.sellVol)) * 100),
    }));

    const latest = history[history.length - 1] ?? { buy: 50, sell: 50 };
    return { symbol, buyRatio: latest.buy, sellRatio: latest.sell, history };
};

export const fetchMarkPrice = async (symbol: string): Promise<{ mark: number; index: number }> => {
    const data = await fetchJson(`${FAPI}/fapi/v1/premiumIndex?symbol=${symbol}`);
    return {
        mark: parseFloat(data.markPrice ?? '0'),
        index: parseFloat(data.indexPrice ?? '0'),
    };
};

// Snapshot completo — uma chamada que agrega tudo
export const fetchFuturesSnapshot = async (symbol: string): Promise<FuturesSnapshot> => {
    const [funding, oi, longShort, taker, markData] = await Promise.allSettled([
        fetchFundingRate(symbol),
        fetchOpenInterest(symbol),
        fetchLongShortRatio(symbol),
        fetchTakerRatio(symbol),
        fetchMarkPrice(symbol),
    ]);

    const f = funding.status === 'fulfilled' ? funding.value : null;
    const o = oi.status === 'fulfilled' ? oi.value : null;
    const ls = longShort.status === 'fulfilled' ? longShort.value : null;
    const t = taker.status === 'fulfilled' ? taker.value : null;
    const m = markData.status === 'fulfilled' ? markData.value : { mark: 0, index: 0 };

    return {
        symbol,
        fundingRate: f ?? { symbol, fundingRate: 0, fundingRateAnn: 0, nextFundingTime: 0, history: [], percentile90d: 0.5, signal: 'NEUTRAL' },
        openInterest: o ?? { symbol, oiUSD: 0, oiChange24h: 0, history: [], signal: 'NEUTRAL' },
        longShort: ls ?? { symbol, longPct: 50, shortPct: 50, ratio: 1, history: [], signal: 'BALANCED' },
        takerRatio: t ?? { symbol, buyRatio: 50, sellRatio: 50, history: [] },
        markPrice: m.mark,
        indexPrice: m.index,
        lastUpdated: Date.now(),
    };
};

// WebSocket de liquidações (retorna função de cleanup)
export const connectLiquidationStream = (
    symbols: string[],
    onLiquidation: (event: LiquidationEvent) => void
): (() => void) => {
    const streams = symbols.map(s => `${s.toLowerCase()}@forceOrder`).join('/');
    const url = `wss://fstream.binance.com/stream?streams=${streams}`;

    let closed = false;
    let ws: WebSocket;

    const connect = () => {
        if (closed) return;
        ws = new WebSocket(url);

        ws.onmessage = (e) => {
            try {
                const msg = JSON.parse(e.data);
                const o = msg?.data?.o;
                if (!o) return;
                onLiquidation({
                    symbol: o.s,
                    side: o.S as 'BUY' | 'SELL',
                    price: parseFloat(o.p),
                    qty: parseFloat(o.q),
                    usdValue: parseFloat(o.p) * parseFloat(o.q),
                    time: parseInt(o.T),
                });
            } catch { /* ignorar */ }
        };

        ws.onclose = () => { if (!closed) setTimeout(connect, 3000); };
        ws.onerror = () => ws.close();
    };

    connect();
    return () => { closed = true; ws?.close(); };
};
