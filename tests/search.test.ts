import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parsePages } from '../src/parser/parse';
import { allStarts, listClubs, matchesFavorite, personKey, searchStarts } from '../src/search';
import { layout } from './layout';

const load = (name: string) => allStarts(parsePages(layout(readFileSync(new URL(`./fixtures/${name}.txt`, import.meta.url), 'utf8'))));
const starts = load('fr-heats');
const names = (query: string) => searchStarts(starts, query).map((s) => `${s.event.number}:${s.entry.name}`);

describe('search', () => {
  it('finds a swimmer whatever the word order, case or accents', () => {
    const expected = ['2:VAN DEN BERG, Inès', '3:VAN DEN BERG, Inès'];
    expect(names('ines van den berg')).toEqual(expected);
    expect(names('BERG INÈS')).toEqual(expected);
    expect(names('van den b')).toEqual(expected);
  });

  it('finds every swimmer of a club', () => {
    expect(names('dauphins mosans')).toEqual(["1:D'HAENE, Sacha", '2:LEROY, Lina', '2:MOREAU, Capucine', '3:LEROY, Lina']);
  });

  it('matches words from their beginning only', () => {
    expect(names('eau')).toEqual([]);
    expect(names('')).toEqual([]);
  });

  it('finds relay teams by club or swimmer', () => {
    const relay = load('relay-two-columns');
    expect(searchStarts(relay, 'otters').map((s) => s.entry.name)).toEqual(['Otters 3']);
    expect(searchStarts(relay, 'juliet').map((s) => s.entry.name)).toEqual(['Otters 3']);
  });

  it('lists clubs with their swimmers', () => {
    expect(listClubs(starts)).toEqual([
      { key: 'castors natation', label: 'Castors Natation', swimmers: 4, starts: 5 },
      { key: 'dauphins mosans', label: 'Dauphins Mosans', swimmers: 3, starts: 4 },
      { key: 'swimming team vesdre', label: 'Swimming Team Vesdre', swimmers: 1, starts: 1 },
      { key: 'vzv', label: 'VZV', swimmers: 1, starts: 1 },
    ]);
  });

  it('follows a swimmer across documents that print names differently', () => {
    expect(personKey('VAN DEN BERG, Inès')).toBe(personKey('Inès van den Berg'));
    const favorite = { kind: 'swimmer' as const, key: personKey('Ines Van den Berg'), label: '' };
    expect(starts.filter((s) => matchesFavorite(s.entry, favorite))).toHaveLength(2);
  });
});
