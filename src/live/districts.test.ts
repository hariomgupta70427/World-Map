import { describe, expect, it } from 'vitest';
import { parseDistricts } from './districts';

const row = (id: string, label: string, article?: string) => ({
  d: { value: `http://www.wikidata.org/entity/${id}` },
  dLabel: { value: label },
  ...(article ? { article: { value: article } } : {}),
});

describe('parseDistricts', () => {
  it('trims the word district, sorts, and links the article when there is one', () => {
    const list = parseDistricts([row('Q2', 'Kollam district'), row('Q1', 'Alappuzha district', 'https://en.wikipedia.org/wiki/Alappuzha_district')]);
    expect(list.map((d) => d.name)).toEqual(['Alappuzha', 'Kollam']);
    expect(list[0].url).toBe('https://en.wikipedia.org/wiki/Alappuzha_district');
    expect(list[1].url).toBe('https://www.wikidata.org/wiki/Q2');
  });

  it('drops unnamed items, repeats and unexpected links', () => {
    const list = parseDistricts([row('Q3', 'Q3'), row('Q4', 'Baksa', 'javascript:alert(1)'), row('Q4', 'Baksa')]);
    expect(list).toHaveLength(1);
    expect(list[0].url).toBe('https://www.wikidata.org/wiki/Q4');
  });
});
