
export interface CandleData {
  time: number; // Unix timestamp in seconds
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number; // Total volume
  buyVolume?: number; // Taker buy base asset volume (Buying Pressure)
  // Optional overrides for coloring specific candles
  color?: string;
  borderColor?: string;
  wickColor?: string;
}

export interface VolumeData {
  time: number;
  value: number;
  color: string;
}

export interface BinanceKline {
  t: number; // Open time
  T: number; // Close time
  s: string; // Symbol
  i: string; // Interval
  o: string; // Open
  c: string; // Close
  h: string; // High
  l: string; // Low
  v: string; // Volume
  n: number; // Number of trades
  x: boolean; // Is this kline closed?
  q: string; // Quote asset volume
  V: string; // Taker buy base asset volume
  Q: string; // Taker buy quote asset volume
  B: string; // Ignore
}

export interface BinanceWssMessage {
  e: string; // Event type
  E: number; // Event time
  s: string; // Symbol
  k: BinanceKline;
}

export interface PriceAlert {
  id: string;
  symbol: string;
  targetPrice: number;
  initialPrice: number; // Used to determine if we are crossing UP or DOWN
  createdInfo: string;
}