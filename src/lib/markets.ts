/**
 * The instruments on the market tape, in the order they scroll.
 *
 * `symbol` is Yahoo Finance's ticker, which is also the key the tape and the
 * ACW://TERMINAL use for each quote. `label` is what the reader sees: an index
 * called "^GSPC" means nothing to most people, "S&P 500" does.
 */
export type Instrument = { symbol: string; label: string };

export const instruments: Instrument[] = [
  { symbol: '^GSPC', label: 'S&P 500' },
  { symbol: '^IXIC', label: 'Nasdaq' },
  { symbol: '^DJI', label: 'Dow' },
  { symbol: '^STOXX50E', label: 'Euro Stoxx 50' },
  { symbol: '^N225', label: 'Nikkei' },
  { symbol: '^HSI', label: 'Hang Seng' },
  { symbol: 'NVDA', label: 'NVDA' },
  { symbol: 'AMD', label: 'AMD' },
  { symbol: 'TSM', label: 'TSM' },
  { symbol: 'AVGO', label: 'AVGO' },
  { symbol: 'ASML', label: 'ASML' },
  { symbol: 'MSFT', label: 'MSFT' },
  { symbol: 'GOOGL', label: 'GOOGL' },
  { symbol: 'MU', label: 'MU' },
  { symbol: 'INTC', label: 'INTC' },
  { symbol: 'QCOM', label: 'QCOM' },
  { symbol: 'LMT', label: 'LMT' },
  { symbol: 'RTX', label: 'RTX' },
  { symbol: 'NOC', label: 'NOC' },
  { symbol: 'GD', label: 'GD' },
  { symbol: 'PLTR', label: 'PLTR' },
  { symbol: 'HII', label: 'HII' },
  { symbol: 'BA', label: 'BA' },
  { symbol: 'TDG', label: 'TDG' },
  { symbol: 'XOM', label: 'XOM' },
  { symbol: 'CL=F', label: 'WTI' },
  { symbol: 'BZ=F', label: 'Brent' },
  { symbol: 'GC=F', label: 'Gold' },
  { symbol: 'DX-Y.NYB', label: 'DXY' },
  { symbol: 'EURUSD=X', label: 'EUR/USD' },
  { symbol: 'BTC-USD', label: 'Bitcoin' },
];

export type Quote = {
  price: number;
  chgPct: number | null;
  currency: string | null;
};

/** The shape /api/quotes/ returns. The ACW://TERMINAL reads the same one. */
export type QuotesPayload = {
  asOf: string;
  quotes: Record<string, Quote>;
};
