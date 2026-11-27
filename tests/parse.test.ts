import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { mergeMeets, parsePages } from '../src/parser/parse';
import { parseEventTitle, parseSwimTime } from '../src/parser/vocab';
import { layout } from './layout';

const fixture = (name: string) =>
  parsePages(layout(readFileSync(new URL(`./fixtures/${name}.txt`, import.meta.url), 'utf8')), { fileName: `${name}.pdf`, now: 1 });

describe('French start list', () => {
  const meet = fixture('fr-heats');

  it('reads the meet header', () => {
    expect(meet.title).toBe('Meeting des Castors Invite');
    expect(meet.place).toBe('5000 Namur, 13- - 14-11-2026');
    expect(meet.warnings).toEqual([]);
  });

  it('reads events with date, time, age group and stroke', () => {
    expect(meet.events.map((e) => [e.number, e.title, e.date, e.time, e.ageGroup])).toEqual([
      [1, 'Messieurs, 800m Libre', '2026-11-13', 15 * 60 + 30, '11 ans et plus'],
      [2, '100m Libre', '2026-11-13', 15 * 60 + 45, '8 - 10 ans'],
      [3, 'Dames, 50m Brasse', '2026-11-14', 9 * 60 + 30, '11 ans et plus'],
    ]);
    expect(meet.events[0]).toMatchObject({ gender: 'M', distance: 800, stroke: 'free', listType: 'heats' });
    expect(meet.events[1].gender).toBeUndefined();
    expect(meet.events[2]).toMatchObject({ gender: 'F', distance: 50, stroke: 'breast' });
  });

  it('reads heats, lanes, clubs and entry times', () => {
    const [h1, h2] = meet.events[1].heats;
    expect([h1.number, h1.total, h1.entries.length]).toEqual([1, 2, 2]);
    expect(h2.entries[1]).toEqual({
      lane: 2,
      name: 'VAN DEN BERG, Inès',
      yob: '18',
      club: 'Castors Natation',
      entryTime: 117.4,
      entryTimeText: '1:57.40',
    });
    expect(h1.entries[0]).toMatchObject({ lane: 2, name: 'PETIT, Tom', entryTimeText: 'NT' });
    expect(h1.entries[0].entryTime).toBeUndefined();
    expect(meet.events[0].heats[0].entries[2].name).toBe("D'HAENE, Sacha");
  });

  it('joins abbreviations that the PDF spreads letter by letter', () => {
    expect(meet.events[2].heats[0].entries[2]).toMatchObject({ name: 'COLLIN, Zoé', club: 'VZV' });
  });
});

describe('Dutch start list', () => {
  const meet = fixture('nl-heats');

  it('understands dates printed the US way', () => {
    expect(meet.events.map((e) => [e.date, e.time])).toEqual([
      ['2026-11-14', 570],
      ['2026-11-14', 580],
    ]);
  });

  it('splits the combined club/licence/year column', () => {
    expect(meet.events[0].round).toBe('Voorronde');
    expect(meet.events[0].heats[0].entries[1]).toEqual({
      lane: 3,
      name: 'VAN DE VELDE, Fien',
      club: 'ZCD',
      yob: '15',
      entryTime: 115.2,
      entryTimeText: '1:55.20',
    });
    expect(meet.events[1].heats[0].entries.map((e) => e.name)).toEqual(['WILLEMS, Daan', 'GOOSSENS, Stan']);
  });
});

describe('English entry list', () => {
  const meet = fixture('en-entries');

  it('keeps an event together across a page break', () => {
    expect(meet.events.map((e) => e.number)).toEqual([1, 2]);
    const [event] = meet.events;
    expect(event).toMatchObject({ listType: 'entries', round: 'Prelim', session: 'Day 1 Heats', date: '2026-05-15', time: 540 });
    expect(event.heats).toHaveLength(1);
    expect(event.heats[0].number).toBe(0);
    expect(event.heats[0].entries.map((e) => e.name)).toEqual([
      'Carter Liam',
      'Peeters Jonas',
      'Janssens Milan',
      'Dubois Arthur',
      'DOE JOHN',
    ]);
  });

  it('separates club and nation, and keeps status flags', () => {
    const entries = meet.events[0].heats[0].entries;
    expect(entries[0]).toMatchObject({ lane: null, club: 'Sharks Swim Club', nation: 'CAN', entryTime: 53.1 });
    expect(entries[4]).toMatchObject({ status: 'RJC', club: 'Georgia', nation: 'GEO' });
  });
});

describe('relay start list in two columns', () => {
  const meet = fixture('relay-two-columns');
  const [event] = meet.events;

  it('reads the bilingual header', () => {
    expect(event).toMatchObject({ number: 39, gender: 'M', relayLegs: 4, distance: 100, stroke: 'medley', time: 17 * 60 + 48 });
  });

  it('assigns teams to the heat of their column', () => {
    expect(event.heats.map((h) => [h.number, h.entries.map((e) => e.lane)])).toEqual([
      [1, [2, 3]],
      [2, [1, 2, 3, 7]],
      [3, [1, 2]],
    ]);
  });

  it('reads teams with their swimmers', () => {
    expect(event.heats[0].entries[0]).toEqual({
      lane: 2,
      name: 'Zvt 6',
      relay: true,
      nation: 'BEL',
      club: 'Zvt',
      entryTimeText: 'NT',
      members: 'ECHO, L., VAN FOXTROT, J., GOLF, K., HOTEL, S.',
    });
    expect(event.heats[1].entries[2]).toMatchObject({ name: 'Zwemclub Voorbeeld 2', nation: 'BEL', clubCode: 'ZCV', entryTime: 248.2 });
  });
});

describe('merging documents', () => {
  it('orders events chronologically and replaces duplicates', () => {
    const merged = mergeMeets([fixture('fr-heats'), fixture('fr-heats')]);
    expect(merged.events.map((e) => e.number)).toEqual([1, 2, 3]);
    expect(merged.sourceFiles).toEqual(['fr-heats.pdf']);
  });
});

describe('vocabulary', () => {
  it('parses swim times', () => {
    expect(parseSwimTime('32.50')).toBe(32.5);
    expect(parseSwimTime('1:02.34')).toBe(62.34);
    expect(parseSwimTime('18:00.00')).toBe(1080);
    expect(parseSwimTime('NT')).toBeUndefined();
  });

  it('parses event titles in three languages', () => {
    expect(parseEventTitle('Dames, 200m 4 nages')).toEqual({ gender: 'F', distance: 200, stroke: 'medley' });
    expect(parseEventTitle('Heren, 100m vlinderslag')).toEqual({ gender: 'M', distance: 100, stroke: 'fly' });
    expect(parseEventTitle('Mixed, 4 x 50m Freestyle')).toEqual({ gender: 'X', relayLegs: 4, distance: 50, stroke: 'free' });
    expect(parseEventTitle('100m Dos')).toEqual({ distance: 100, stroke: 'back' });
  });
});
