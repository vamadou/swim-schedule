import type { Entry, Heat, Meet, SwimEvent } from './parser/types';

export interface Start {
  event: SwimEvent;
  heat: Heat;
  entry: Entry;
}

/** Lower-cased, accent-free, punctuation-free form used for matching. */
export function normalize(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/** Order-independent identity of a swimmer: "DUPONT, Léo" and "Léo Dupont" are the same person. */
export function personKey(name: string): string {
  return normalize(name).split(' ').sort().join(' ');
}

export function clubKey(club: string): string {
  return normalize(club);
}

export function allStarts(meet: Meet): Start[] {
  const out: Start[] = [];
  for (const event of meet.events) for (const heat of event.heats) for (const entry of heat.entries) out.push({ event, heat, entry });
  return out;
}

function haystack(entry: Entry): { name: string; club: string } {
  return {
    name: normalize(`${entry.name} ${entry.members ?? ''}`),
    club: normalize(`${entry.club ?? ''} ${entry.clubCode ?? ''}`),
  };
}

/**
 * Finds the starts whose swimmer or club matches every word of the query.
 * Words match at the beginning of a name part, so "van" does not match "Ivan".
 */
export function searchStarts(starts: Start[], query: string): Start[] {
  const words = normalize(query).split(' ').filter(Boolean);
  if (words.length === 0) return [];
  return starts.filter(({ entry }) => {
    const h = haystack(entry);
    const text = ` ${h.name} ${h.club} `;
    return words.every((w) => text.includes(` ${w}`));
  });
}

export interface Favorite {
  kind: 'swimmer' | 'club';
  key: string;
  label: string;
  /** Kept in the list but left out of the "Following" view for now. */
  paused?: boolean;
}

export function matchesFavorite(entry: Entry, favorite: Favorite): boolean {
  if (favorite.kind === 'swimmer') return !entry.relay && personKey(entry.name) === favorite.key;
  return (
    (!!entry.club && clubKey(entry.club) === favorite.key) || (!!entry.clubCode && clubKey(entry.clubCode) === favorite.key)
  );
}

export interface ClubSummary {
  key: string;
  label: string;
  swimmers: number;
  starts: number;
}

/** Clubs of a meet with their number of swimmers, for browsing. */
export function listClubs(starts: Start[]): ClubSummary[] {
  const clubs = new Map<string, { label: string; people: Set<string>; starts: number }>();
  for (const { entry } of starts) {
    if (!entry.club) continue;
    const key = clubKey(entry.club);
    if (!clubs.has(key)) clubs.set(key, { label: entry.club, people: new Set(), starts: 0 });
    const c = clubs.get(key)!;
    c.starts++;
    if (!entry.relay) c.people.add(personKey(entry.name));
  }
  return [...clubs.entries()]
    .map(([key, c]) => ({ key, label: c.label, swimmers: c.people.size, starts: c.starts }))
    .sort((a, b) => a.label.localeCompare(b.label));
}
