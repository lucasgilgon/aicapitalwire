/**
 * What ACW://TERMINAL covers, by desk. Names are written out by hand: Yahoo's
 * own are cut at 31 characters ("Taiwan Semiconductor Manufactur") and name
 * futures by contract month, which goes stale every few weeks.
 */
export const groups = {
  INDICES: ['^GSPC', '^IXIC', '^DJI', '^STOXX50E', '^N225', '^HSI'],
  AI_SEMIS: ['NVDA', 'AMD', 'TSM', 'AVGO', 'ASML', 'MSFT', 'GOOGL', 'MU', 'INTC', 'QCOM'],
  DEFENSE: ['LMT', 'RTX', 'NOC', 'GD', 'PLTR', 'HII', 'BA', 'TDG'],
  ENERGY_MACRO: ['CL=F', 'BZ=F', 'GC=F', '^VIX', '^TNX', 'DX-Y.NYB', 'EURUSD=X', 'BTC-USD', 'XOM'],
} as const;

export type GroupKey = keyof typeof groups;

export const names: Record<string, string> = {
  '^GSPC': 'S&P 500',
  '^IXIC': 'Nasdaq Composite',
  '^DJI': 'Dow Jones Industrial Average',
  '^STOXX50E': 'Euro Stoxx 50',
  '^N225': 'Nikkei 225',
  '^HSI': 'Hang Seng',
  NVDA: 'Nvidia',
  AMD: 'Advanced Micro Devices',
  TSM: 'Taiwan Semiconductor (TSMC)',
  AVGO: 'Broadcom',
  ASML: 'ASML Holding',
  MSFT: 'Microsoft',
  GOOGL: 'Alphabet',
  MU: 'Micron Technology',
  INTC: 'Intel',
  QCOM: 'Qualcomm',
  LMT: 'Lockheed Martin',
  RTX: 'RTX',
  NOC: 'Northrop Grumman',
  GD: 'General Dynamics',
  PLTR: 'Palantir Technologies',
  HII: 'Huntington Ingalls',
  BA: 'Boeing',
  TDG: 'TransDigm',
  'CL=F': 'WTI crude (front month)',
  'BZ=F': 'Brent crude (front month)',
  'GC=F': 'Gold (front month)',
  '^VIX': 'CBOE Volatility Index',
  '^TNX': 'US 10-year Treasury yield',
  'DX-Y.NYB': 'US Dollar Index',
  'EURUSD=X': 'EUR/USD',
  'BTC-USD': 'Bitcoin',
  XOM: 'ExxonMobil',
};

/** Every instrument with a row on the terminal, in desk order. */
export const universe: string[] = Object.values(groups).flat();

/** Fetched for the GPR gauge only: the defense ETF, read against the S&P 500. */
export const GPR_EXTRA = ['ITA'];

/** The symbols the 1M/1Y chart can switch between, and the market wire's tickers. */
export const NEWS_TICKERS = ['NVDA', 'MSFT', 'PLTR', 'LMT', 'TSM', 'XOM'];
