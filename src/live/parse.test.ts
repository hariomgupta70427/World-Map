import { describe, expect, it } from 'vitest';
import { bboxParams, parseBooks, parseEvents, parseHolidays, parseQuakes, parseRates, parseStations, parseWeather } from './feeds';
import { cleanText, safeUrl } from './text';
import {
  type Binding,
  buildCountryFacts,
  buildRegionFacts,
  commonsFileName,
  currentHolders,
  entityName,
  formatDate,
  parseCities,
  parseCommonsFiles,
  parseHeritage,
  replaceStale,
  toStatements,
} from './wikidata';
import { buildImages, isDecorativeImage, parseSections, parseSummary, pickMedia } from './wikipedia';
import { latestOf, parseRows, realCountries } from './worldbank';

const b = (fields: Record<string, string>): Binding =>
  Object.fromEntries(Object.entries(fields).map(([k, value]) => [k, { value }]));
const rank = (r: 'Preferred' | 'Normal' | 'Deprecated') => `http://wikiba.se/ontology#${r}Rank`;
const holder = (prop: string, v: string, label: string, extra: Record<string, string> = {}, r: 'Preferred' | 'Normal' | 'Deprecated' = 'Normal') =>
  b({ prop, v, vLabel: label, rank: rank(r), ...extra });
const noFile = (url: string | undefined) => url ?? null;

describe('text', () => {
  it('reduces untrusted strings to plain text', () => {
    expect(cleanText('<b>Ta&amp;j</b><script>alert(1)</script>\n Mahal')).toBe('Ta&j Mahal');
    expect(cleanText(42)).toBe('');
  });
  it('allows only https, upgrading known hosts', () => {
    expect(safeUrl('//upload.wikimedia.org/a.jpg')).toBe('https://upload.wikimedia.org/a.jpg');
    expect(safeUrl('http://commons.wikimedia.org/x')).toBe('https://commons.wikimedia.org/x');
    expect(safeUrl('http://example.com/x')).toBeNull();
    expect(safeUrl('javascript:alert(1)')).toBeNull();
    expect(safeUrl('https://user:pw@example.com/')).toBeNull();
  });
});

describe('wikidata', () => {
  const rows = [
    holder('P35', 'http://www.wikidata.org/entity/Q1', 'Old President', { start: '2017-07-25T00:00:00Z', end: '2022-07-25T00:00:00Z' }),
    holder('P35', 'http://www.wikidata.org/entity/Q2', 'Droupadi Murmu', { start: '2022-07-25T00:00:00Z' }, 'Preferred'),
    holder('P1906', 'http://www.wikidata.org/entity/Q3', 'President of India'),
    holder('P6', 'http://www.wikidata.org/entity/Q4', 'Former PM', { start: '2004-01-01T00:00:00Z', end: '2014-05-26T00:00:00Z' }),
    holder('P6', 'http://www.wikidata.org/entity/Q5', 'Narendra Modi', { start: '2014-05-26T00:00:00Z' }, 'Preferred'),
    holder('P1313', 'http://www.wikidata.org/entity/Q6', 'Prime Minister of India'),
    holder('P1081', '0.633', '0.633', { time: '2021-01-01T00:00:00Z' }, 'Preferred'),
    holder('P1081', '0.685', '0.685', { time: '2023-01-01T00:00:00Z' }),
    holder('P1451', 'Endless discovery', 'Endless discovery'),
    holder('P1451', 'Nothing like it', 'Nothing like it', { role: 'tourism slogan' }, 'Preferred'),
    holder('P571', '1947-08-15T00:00:00Z', '', { prec: '11' }),
    holder('P610', 'http://www.wikidata.org/entity/Q7', 'Kangchenjunga', { elev: '8586.2' }),
  ];

  it('returns only current leaders with their office titles', () => {
    const facts = buildCountryFacts(toStatements(rows), noFile);
    expect(facts.leaders.map((l) => [l.name, l.role])).toEqual([
      ['Droupadi Murmu', 'President of India'],
      ['Narendra Modi', 'Prime Minister of India'],
    ]);
  });

  it('takes the latest dated HDI, ignores slogans, formats dates and elevation', () => {
    const facts = buildCountryFacts(toStatements(rows), noFile);
    expect(facts.hdi).toEqual({ value: 0.685, year: 2023 });
    expect(facts.motto).toBeNull();
    expect(facts.inception).toBe('15 August 1947');
    expect(facts.highestPoint).toEqual({ name: 'Kangchenjunga', elevation: 8586 });
  });

  it('prefers the newest start when nothing is preferred, and skips deprecated and future ones', () => {
    const st = toStatements([
      holder('P6', 'a', 'Stale', { start: '2010-01-01T00:00:00Z' }),
      holder('P6', 'b', 'New', { start: '2024-01-01T00:00:00Z' }),
      holder('P6', 'c', 'Elect', { start: '2999-01-01T00:00:00Z' }),
      holder('P6', 'd', 'Wrong', {}, 'Deprecated'),
    ]);
    expect(currentHolders(st, 'P6').map((s) => s.label)).toEqual(['New']);
  });

  it('builds region facts in km2 with the governor first', () => {
    const facts = buildRegionFacts(
      toStatements([
        holder('P6', 'http://www.wikidata.org/entity/Q10', 'Gavin Newsom', { start: '2019-01-07T00:00:00Z' }),
        holder('P1313', 'o', 'Governor of California'),
        holder('P1082', '37000000', '', { time: '2010-04-01T00:00:00Z' }, 'Preferred'),
        holder('P1082', '39538223', '', { time: '2020-04-01T00:00:00Z' }),
        holder('P2046', '163696', '', { qty: '423967000000' }),
        holder('P158', 'seal.svg', ''),
      ]),
      noFile,
    );
    expect(facts.leaders[0]).toMatchObject({ name: 'Gavin Newsom', role: 'Governor of California' });
    expect(facts.population).toEqual({ value: 39538223, year: 2020 });
    expect(facts.area).toBe(423967);
    expect(facts.coatOfArms).toBe('seal.svg');
  });

  it('replaces a holder whose own record shows they have left', () => {
    const base = 'http://www.wikidata.org/entity/';
    const st = toStatements([
      holder('P35', `${base}Q1`, 'Ramesh Bais', { start: '2023-02-18T00:00:00Z' }, 'Preferred'),
      holder('P1906', `${base}Q9`, 'Governor of Maharashtra'),
    ]);
    const left = b({ office: `${base}Q9`, p: `${base}Q1`, start: '2023-02-18T00:00:00Z', end: '2024-07-30T00:00:00Z' });
    const next = b({ office: `${base}Q9`, p: `${base}Q2`, pLabel: 'Jishnu Dev Varma', start: '2026-03-10T00:00:00Z' });
    const elect = b({ office: `${base}Q9`, p: `${base}Q3`, pLabel: 'Elect', start: '2999-01-01T00:00:00Z' });
    expect(replaceStale(st, [left, next, elect]).filter((s) => s.prop === 'P35').map((s) => s.label)).toEqual(['Jishnu Dev Varma']);
    // Without proof that the listed holder left, or without a successor, nothing changes.
    expect(replaceStale(st, [next])).toEqual(st);
    expect(replaceStale(st, [left])).toEqual(st);
  });

  it('falls back to the article title for non-Latin labels', () => {
    expect(entityName('जिष्णू देव वर्मा', 'https://en.wikipedia.org/wiki/Jishnu_Dev_Varma')).toBe('Jishnu Dev Varma');
    expect(entityName('Q123', undefined)).toBe('');
  });

  it('formats BCE and year precision', () => {
    expect(formatDate('-0659-02-04T00:00:00Z', 9)).toBe('660 BCE');
    expect(formatDate('1776-01-01T00:00:00Z', 9)).toBe('1776');
  });

  it('drops metro areas and duplicate city names', () => {
    const cities = parseCities([
      b({ cLabel: 'New York metropolitan area', pop: '19940274' }),
      b({ cLabel: 'Tokyo', pop: '14264798' }),
      b({ cLabel: 'Tokyo', pop: '9640742' }),
    ]);
    expect(cities).toEqual([{ name: 'Tokyo', population: 14264798 }]);
  });

  it('parses heritage coordinates once per site', () => {
    const row = b({
      s: 'http://www.wikidata.org/entity/Q9141',
      sLabel: 'Taj Mahal',
      coord: 'Point(78.04 27.175)',
      article: 'https://en.wikipedia.org/wiki/Taj_Mahal',
    });
    expect(parseHeritage([row, row], noFile)).toEqual([
      { name: 'Taj Mahal', url: 'https://en.wikipedia.org/wiki/Taj_Mahal', image: null, lat: 27.175, lon: 78.04 },
    ]);
  });

  it('reads Commons file names and prefers the MP3 transcode', () => {
    expect(commonsFileName('http://commons.wikimedia.org/wiki/Special:FilePath/Jana%20Gana%20Mana.ogg')).toBe('Jana Gana Mana.ogg');
    const files = parseCommonsFiles({
      query: {
        pages: [
          {
            title: 'File:Jana Gana Mana.ogg',
            videoinfo: [
              {
                url: 'https://upload.wikimedia.org/a.ogg',
                mime: 'application/ogg',
                derivatives: [{ src: 'https://upload.wikimedia.org/a.mp3', type: 'audio/mpeg' }],
              },
            ],
          },
        ],
      },
    });
    expect(files).toEqual({ 'Jana Gana Mana.ogg': 'https://upload.wikimedia.org/a.mp3' });
  });
});

describe('wikipedia', () => {
  it('splits top-level sections and removes reference sections', () => {
    const text = 'Lead.\n\n== History ==\nOld times.[1]\n=== Modern ===\nNew times.\n== References ==\nA book.\n== Empty ==\n';
    expect(parseSections(text)).toEqual([{ title: 'History', paragraphs: ['Old times.', 'New times.'] }]);
  });

  it('skips flags and maps', () => {
    expect(isDecorativeImage('File:Flag_of_Japan.svg')).toBe(true);
    expect(isDecorativeImage('File:India_topographic_map.jpg')).toBe(true);
    expect(isDecorativeImage('File:Maple_leaves_in_Kyoto.jpg')).toBe(false);
  });

  it('gives no summary image for a flag', () => {
    const summary = parseSummary({
      title: 'Japan',
      extract: 'Japan is a country.',
      thumbnail: { source: 'https://thumb.wikimedia.org/wikipedia/en/thumb/9/9e/Flag_of_Japan.svg/330px-Flag_of_Japan.svg.png?utm_source=x' },
    });
    expect(summary).toMatchObject({ image: null, url: 'https://en.wikipedia.org/wiki/Japan' });
  });

  it('builds gallery sizes without exceeding the original', () => {
    const media = pickMedia({ items: [{ type: 'image', title: 'File:Mount_Fuji.jpg', caption: { text: 'Fuji' } }] });
    const images = buildImages(media, {
      query: {
        pages: [
          {
            title: 'File:Mount Fuji.jpg',
            imageinfo: [
              {
                url: 'https://upload.wikimedia.org/commons/a/Mount_Fuji.jpg',
                thumburl: 'https://thumb.wikimedia.org/commons/thumb/a/Mount_Fuji.jpg/500px-Mount_Fuji.jpg?utm_source=y',
                width: 4000,
                height: 3000,
                mime: 'image/jpeg',
                descriptionurl: 'https://commons.wikimedia.org/wiki/File:Mount_Fuji.jpg',
              },
            ],
          },
        ],
      },
    });
    expect(images[0]).toMatchObject({
      thumb: 'https://thumb.wikimedia.org/commons/thumb/a/Mount_Fuji.jpg/500px-Mount_Fuji.jpg',
      full: 'https://thumb.wikimedia.org/commons/thumb/a/Mount_Fuji.jpg/1280px-Mount_Fuji.jpg',
      caption: 'Fuji',
    });
  });
});

describe('world bank', () => {
  it('drops nulls and aggregates, oldest first', () => {
    const keep = new Set(realCountries([{ id: 'IND', region: { id: 'SAS' } }, { id: 'WLD', region: { id: 'NA' } }]));
    const out = parseRows(
      [
        { countryiso3code: 'IND', date: '2024', value: 2 },
        { countryiso3code: 'IND', date: '2023', value: 1 },
        { countryiso3code: 'IND', date: '2025', value: null },
        { countryiso3code: 'WLD', date: '2024', value: 9 },
      ],
      keep,
    );
    expect(out).toEqual({ IND: [{ year: 2023, value: 1 }, { year: 2024, value: 2 }] });
    expect(latestOf(out)).toEqual({ IND: { year: 2024, value: 2 } });
  });
});

describe('feeds', () => {
  it('parses weather and returns null without current data', () => {
    const w = parseWeather({
      timezone: 'Asia/Kolkata',
      current: { temperature_2m: 20, is_day: 1, weather_code: 2 },
      daily: {
        time: ['2026-12-25'],
        temperature_2m_max: [23],
        temperature_2m_min: [14],
        weather_code: [3],
        precipitation_probability_max: [6],
        sunrise: ['2026-12-25T07:11'],
        sunset: ['2026-12-25T17:31'],
      },
    });
    expect(w).toMatchObject({ temperature: 20, isDay: true, daily: [{ rain: 6, max: 23 }] });
    expect(parseWeather({})).toBeNull();
  });

  it('keeps only currency codes, upper-cased', () => {
    expect(parseRates({ usd: 0.01, btc: 1, '1inch': 2, eur: 0 }, new Set(['USD', 'EUR']))).toEqual({ USD: 0.01 });
  });

  it('handles holidays, including an empty body', () => {
    expect(parseHolidays(null)).toEqual([]);
    expect(parseHolidays([{ date: '2027-01-01', name: "New Year's Day", localName: '元日' }])).toHaveLength(1);
  });

  it('handles boxes across the antimeridian', () => {
    expect(bboxParams([170, -50, -170, 0])).toContain('minlongitude=170&maxlongitude=190');
    expect(bboxParams([170, -50, 190, 0])).toContain('minlongitude=170&maxlongitude=190');
    expect(bboxParams([-180, -90, 180, 90])).not.toContain('longitude');
  });

  it('wraps quake longitudes', () => {
    const [quake] = parseQuakes({
      features: [
        { id: 'x', properties: { mag: 5, place: 'Fiji', time: 1, url: 'https://earthquake.usgs.gov/e' }, geometry: { coordinates: [181, -20, 10] } },
      ],
    });
    expect(quake).toMatchObject({ lon: -179, depth: 10 });
  });

  it('keeps https stations only and dedupes', () => {
    const base = { stationuuid: '1', name: 'Radio One', url_resolved: 'https://a.example/s', hls: 0, tags: 'news,talk' };
    const list = parseStations([
      base,
      { ...base, stationuuid: '2', name: 'RADIO-ONE', url_resolved: 'https://b.example/s' },
      { ...base, stationuuid: '3', name: 'Insecure', url_resolved: 'http://c.example/s' },
    ]);
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ tags: ['news', 'talk'], homepage: '', hls: false });
  });

  it('places an event at its newest position and avoids data-file links', () => {
    const [event] = parseEvents({
      events: [
        {
          id: 'E1',
          title: 'Cyclone',
          link: 'https://eonet.gsfc.nasa.gov/api/v3/events/E1',
          categories: [{ title: 'Severe Storms' }],
          sources: [{ url: 'https://example.mil/sh.tcw' }],
          geometry: [
            { date: '2026-12-23T00:00:00Z', type: 'Point', coordinates: [-146, -11] },
            { date: '2026-12-22T00:00:00Z', type: 'Point', coordinates: [-147, -10] },
          ],
        },
      ],
    });
    expect(event).toMatchObject({ lat: -11, lon: -146, url: 'https://eonet.gsfc.nasa.gov/api/v3/events/E1' });
  });

  it('builds book links and covers', () => {
    const list = parseBooks({ docs: [{ key: '/works/OL1W', title: 'Ikigai', cover_i: 5 }, { key: 'javascript:x', title: 'Bad' }] });
    expect(list).toEqual([
      { title: 'Ikigai', year: null, author: '', cover: 'https://covers.openlibrary.org/b/id/5-M.jpg', url: 'https://openlibrary.org/works/OL1W' },
    ]);
  });
});
