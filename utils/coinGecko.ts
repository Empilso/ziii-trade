// Mapeamento símbolo → CoinGecko ID + fetch com cache em memória (TTL 10min)

export const SYMBOL_TO_CG: Record<string, string> = {
    BTC:'bitcoin',ETH:'ethereum',BNB:'binancecoin',SOL:'solana',XRP:'ripple',
    ADA:'cardano',AVAX:'avalanche-2',DOT:'polkadot',MATIC:'matic-network',
    LINK:'chainlink',UNI:'uniswap',LTC:'litecoin',DOGE:'dogecoin',SHIB:'shiba-inu',
    ATOM:'cosmos',NEAR:'near',FTM:'fantom',SAND:'the-sandbox',MANA:'decentraland',
    AXS:'axie-infinity',CRV:'curve-dao-token',AAVE:'aave',MKR:'maker',SNX:'havven',
    COMP:'compound-governance-token',LDO:'lido-dao',ARB:'arbitrum',OP:'optimism',
    IMX:'immutable-x',APT:'aptos',SUI:'sui',SEI:'sei-network',TIA:'celestia',
    INJ:'injective-protocol',RENDER:'render-token',FET:'fetch-ai',GRT:'the-graph',
    RNDR:'render-token',TON:'the-open-network',PEPE:'pepe',WIF:'dogwifcoin',
    BONK:'bonk',JUP:'jupiter-exchange-solana',W:'wormhole',ENA:'ethena',
    ORDI:'ordi',SATS:'1000sats-ordinals',PAXG:'pax-gold',
    DYM:'dymension',JTO:'jito-governance-token',
    BTG:'bitcoin-gold',ETC:'ethereum-classic',
};

export const symbolToBase = (symbol: string) =>
    symbol.replace('USDT','').replace('BUSD','').replace('USDC','');

// Cache em memória: id → { marketCap, ts }
const _cache = new Map<string, { marketCap: number; ts: number }>();
const TTL = 10 * 60 * 1000; // 10 minutos

export async function fetchMarketCaps(symbols: string[]): Promise<Record<string, number>> {
    const now = Date.now();
    const needed: string[] = [];
    const result: Record<string, number> = {};

    for (const sym of symbols) {
        const base = symbolToBase(sym);
        const cgId = SYMBOL_TO_CG[base];
        if (!cgId) continue;
        const cached = _cache.get(cgId);
        if (cached && now - cached.ts < TTL) {
            result[sym] = cached.marketCap;
        } else {
            needed.push(cgId);
        }
    }

    if (needed.length === 0) return result;

    try {
        const url = `https://api.coingecko.com/api/v3/simple/price?ids=${[...new Set(needed)].join(',')}&vs_currencies=usd&include_market_cap=true`;
        const data: Record<string, { usd_market_cap?: number }> = await fetch(url).then(r => r.json());

        for (const sym of symbols) {
            const base = symbolToBase(sym);
            const cgId = SYMBOL_TO_CG[base];
            if (!cgId) continue;
            const cap = data[cgId]?.usd_market_cap;
            if (cap) {
                _cache.set(cgId, { marketCap: cap, ts: now });
                result[sym] = cap;
            }
        }
    } catch { /* silencia — market caps são opcionais */ }

    return result;
}
