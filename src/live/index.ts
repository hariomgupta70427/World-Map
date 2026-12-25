/** The live data layer: keyless open APIs, called straight from the browser. */
import type { LiveApi } from '../lib/types';
import { districts } from './districts';
import { airQuality, books, exchangeRates, holidays, issPosition, naturalEvents, quakes, radioStations, weather } from './feeds';
import { countryFacts, heritageSites, regionFacts } from './wikidata';
import { wikiTitle } from './sitelink';
import { wikiImages, wikiSections, wikiSummary } from './wikipedia';
import { indicatorAll, indicatorLatest, indicatorSeries } from './worldbank';

export { isAbort, LiveError } from './http';

export const live: LiveApi = {
  districts,
  wikiTitle,
  wikiSummary,
  wikiSections,
  wikiImages,
  countryFacts,
  regionFacts,
  heritageSites,
  indicatorSeries,
  indicatorAll,
  indicatorLatest,
  weather,
  airQuality,
  exchangeRates,
  holidays,
  quakes,
  radioStations,
  naturalEvents,
  issPosition,
  books,
};
