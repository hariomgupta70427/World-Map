import { compact, full } from './util';

export interface Indicator {
  code: string;
  label: string;
  /** Short name for the map lens buttons. */
  short: string;
  format: (v: number) => string;
  /** Spread values are compared on a log scale. */
  log?: boolean;
}

const money = (v: number) => `$${compact(v)}`;
const pct = (v: number) => `${full(v, 1)}%`;

export const INDICATORS: Indicator[] = [
  { code: 'SP.POP.TOTL', label: 'Population', short: 'People', format: (v) => compact(v, 2), log: true },
  { code: 'NY.GDP.PCAP.CD', label: 'GDP per person (US$)', short: 'Income per person', format: money, log: true },
  { code: 'NY.GDP.MKTP.CD', label: 'Size of the economy (GDP, US$)', short: 'Economy', format: money, log: true },
  { code: 'SP.DYN.LE00.IN', label: 'Life expectancy at birth', short: 'Life expectancy', format: (v) => `${full(v, 1)} yrs` },
  { code: 'IT.NET.USER.ZS', label: 'People using the internet', short: 'Internet', format: pct },
  { code: 'EN.GHG.CO2.PC.CE.AR5', label: 'CO₂ per person (tonnes)', short: 'CO₂ per person', format: (v) => `${full(v, 1)} t` },
  { code: 'AG.LND.FRST.ZS', label: 'Land covered by forest', short: 'Forest', format: pct },
  { code: 'SE.ADT.LITR.ZS', label: 'Adults who can read and write', short: 'Literacy', format: pct },
  { code: 'SL.UEM.TOTL.ZS', label: 'Unemployment', short: 'Unemployment', format: pct },
  { code: 'SP.URB.TOTL.IN.ZS', label: 'People living in cities', short: 'Urban', format: pct },
  { code: 'FP.CPI.TOTL.ZG', label: 'Inflation, consumer prices', short: 'Inflation', format: pct },
  { code: 'MS.MIL.XPND.GD.ZS', label: 'Military spending, share of GDP', short: 'Military', format: pct },
];

export const WMO: Record<number, string> = {
  0: 'Clear sky',
  1: 'Mostly clear',
  2: 'Partly cloudy',
  3: 'Overcast',
  45: 'Fog',
  48: 'Freezing fog',
  51: 'Light drizzle',
  53: 'Drizzle',
  55: 'Heavy drizzle',
  56: 'Freezing drizzle',
  57: 'Freezing drizzle',
  61: 'Light rain',
  63: 'Rain',
  65: 'Heavy rain',
  66: 'Freezing rain',
  67: 'Freezing rain',
  71: 'Light snow',
  73: 'Snow',
  75: 'Heavy snow',
  77: 'Snow grains',
  80: 'Showers',
  81: 'Showers',
  82: 'Violent showers',
  85: 'Snow showers',
  86: 'Heavy snow showers',
  95: 'Thunderstorm',
  96: 'Thunderstorm with hail',
  99: 'Severe thunderstorm with hail',
};
