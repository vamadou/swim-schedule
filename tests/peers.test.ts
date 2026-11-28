import { describe, expect, it } from 'vitest';
import type { Entry, SwimEvent } from '../src/parser/types';
import { bestByBirthYear, peerStanding } from '../src/peers';

const swimmer = (name: string, yob: string | undefined, entryTime?: number, extra: Partial<Entry> = {}): Entry => ({ lane: 1, name, yob, entryTime, ...extra });

const anna = swimmer('Anna', '10', 80);
const bea = swimmer('Bea', '10', 75);
const cleo = swimmer('Cleo', '10');
const dora = swimmer('Dora', '11', 90);
const emma = swimmer('Emma', '98', 70);
const fien = swimmer('Fien', '10', 75);
const gone = swimmer('Gone', '10', 60, { status: 'AFGEM' });
const team = swimmer('Relay 1', '15', 50, { relay: true });
const nora = swimmer('Nora', '12');

const event: SwimEvent = {
  id: '1',
  number: 1,
  title: 'Dames, 100m vrije slag',
  listType: 'heats',
  heats: [
    { number: 1, entries: [anna, cleo, dora, nora] },
    { number: 2, entries: [bea, emma, fien, gone, team] },
  ],
};
const now = new Date(2026, 10, 28);

describe('best entry time by year of birth', () => {
  it('lists each year with its fastest swimmer, youngest first', () => {
    expect(bestByBirthYear(event, now).map((y) => [y.yob, y.best, y.holder.name, y.count])).toEqual([
      ['11', 90, 'Dora', 1],
      ['10', 75, 'Bea', 4],
      ['98', 70, 'Emma', 1],
    ]);
  });

  it('leaves out relays, withdrawn swimmers and years without any entry time', () => {
    const years = bestByBirthYear(event, now).map((y) => y.yob);
    expect(years).not.toContain('15');
    expect(years).not.toContain('12');
    expect(bestByBirthYear(event, now).find((y) => y.yob === '10')!.best).toBe(75);
  });

  it('ranks a swimmer among those born the same year', () => {
    expect(peerStanding(event, bea)).toMatchObject({ rank: 1 });
    expect(peerStanding(event, fien)).toMatchObject({ rank: 1 });
    expect(peerStanding(event, anna)).toMatchObject({ rank: 3 });
    expect(peerStanding(event, anna)!.year).toMatchObject({ best: 75, count: 4 });
  });

  it('gives the reference time but no rank to a swimmer without an entry time', () => {
    const standing = peerStanding(event, cleo)!;
    expect(standing.rank).toBeUndefined();
    expect(standing.year.best).toBe(75);
  });

  it('has nothing to say for relays or unknown years', () => {
    expect(peerStanding(event, team)).toBeUndefined();
    expect(peerStanding(event, nora)).toBeUndefined();
    expect(peerStanding(event, swimmer('Zoe', undefined, 60))).toBeUndefined();
  });
});
