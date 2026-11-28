import type { Entry, SwimEvent } from './parser/types';

/** The fastest entry time of an event among the swimmers born the same year. */
export interface YearBest {
  /** Year of birth as printed in the document ("12"). */
  yob: string;
  /** Fastest entry time of that year, in seconds. */
  best: number;
  holder: Entry;
  /** Swimmers of that year entered in the event, with or without an entry time. */
  count: number;
  /** Entry times of that year, fastest first. */
  times: number[];
}

const cache = new WeakMap<SwimEvent, Map<string, YearBest>>();

function byYear(event: SwimEvent): Map<string, YearBest> {
  let years = cache.get(event);
  if (years) return years;
  years = new Map();
  for (const heat of event.heats) {
    for (const entry of heat.entries) {
      // Relays have no year of birth; a withdrawn swimmer does not compete.
      if (entry.relay || entry.status || !entry.yob) continue;
      let year = years.get(entry.yob);
      if (!year) {
        year = { yob: entry.yob, best: Infinity, holder: entry, count: 0, times: [] };
        years.set(entry.yob, year);
      }
      year.count++;
      if (entry.entryTime === undefined) continue;
      year.times.push(entry.entryTime);
      if (entry.entryTime < year.best) {
        year.best = entry.entryTime;
        year.holder = entry;
      }
    }
  }
  for (const [yob, year] of years) {
    if (year.times.length === 0) years.delete(yob);
    else year.times.sort((a, b) => a - b);
  }
  cache.set(event, years);
  return years;
}

/** Four-digit year for sorting two-digit years of birth across the turn of the century. */
function fullYear(yob: string, now: Date): number {
  const n = Number(yob);
  if (yob.length === 4) return n;
  return n <= now.getFullYear() % 100 ? 2000 + n : 1900 + n;
}

/** Best entry time per year of birth for an event, youngest swimmers first. */
export function bestByBirthYear(event: SwimEvent, now: Date = new Date()): YearBest[] {
  return [...byYear(event).values()].sort((a, b) => fullYear(b.yob, now) - fullYear(a.yob, now));
}

export interface PeerStanding {
  year: YearBest;
  /** 1-based rank of the swimmer's entry time within the year; undefined without an entry time. */
  rank?: number;
}

/** Where a swimmer's entry time stands among the swimmers of the event born the same year. */
export function peerStanding(event: SwimEvent, entry: Entry): PeerStanding | undefined {
  if (entry.relay || !entry.yob) return undefined;
  const year = byYear(event).get(entry.yob);
  if (!year) return undefined;
  if (entry.entryTime === undefined) return { year };
  // Swimmers with the same time share the same rank.
  return { year, rank: year.times.filter((t) => t < entry.entryTime!).length + 1 };
}
