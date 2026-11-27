import type { Entry, Heat, Meet, PageText, SwimEvent, TextItem } from './types';
import {
  DATE_RE,
  EVENT_RE,
  FINAL_RE,
  FOOTER_RE,
  HEAT_RE,
  NATIONS,
  NO_TIME_RE,
  SESSION_RE,
  STATUS_RE,
  SWIM_TIME_RE,
  parseEventTitle,
  parseListType,
  parseSwimTime,
} from './vocab';

interface Line {
  y: number;
  items: TextItem[];
}

interface RawDate {
  a: number;
  b: number;
  year: number;
  sep: string;
}

type DraftEvent = SwimEvent & { rawDate?: RawDate };

const LINE_TOLERANCE = 2.5;

/**
 * Wide kerning makes pdf.js report some abbreviations letter by letter ("V Z V" for "VZV").
 * A cell made only of single capitals is such an abbreviation.
 */
function cleanCell(text: string): string {
  const cell = text.replace(/\s+/g, ' ').trim();
  return /^\p{Lu}(?: \p{Lu})+$/u.test(cell) ? cell.replace(/ /g, '') : cell;
}

/** Groups the items of a page into lines, top to bottom, each sorted left to right. */
export function toLines(page: PageText): Line[] {
  const items = page.items
    .map((it) => ({ ...it, str: cleanCell(it.str) }))
    .filter((it) => it.str !== '')
    .sort((p, q) => q.y - p.y || p.x - q.x);
  const lines: Line[] = [];
  for (const it of items) {
    const last = lines[lines.length - 1];
    if (last && Math.abs(last.y - it.y) <= LINE_TOLERANCE) last.items.push(it);
    else lines.push({ y: it.y, items: [it] });
  }
  for (const line of lines) line.items.sort((p, q) => p.x - q.x);
  return lines;
}

/**
 * Relay start lists are printed in two columns of heats. Returns the x that separates
 * them, or Infinity for the usual single column layout.
 */
function findColumnSplit(lines: Line[]): number {
  const xs: number[] = [];
  for (const line of lines) {
    for (const it of line.items) if (HEAT_RE.test(it.str) || FINAL_RE.test(it.str)) xs.push(it.x);
  }
  if (xs.length === 0) return Infinity;
  const left = Math.min(...xs);
  const right = xs.filter((x) => x > left + 150);
  return right.length ? Math.min(...right) - 5 : Infinity;
}

function isTimeCell(s: string): boolean {
  return NO_TIME_RE.test(s) || SWIM_TIME_RE.test(s);
}

/** Interprets one row of cells as a swimmer / relay team, or returns null. */
function parseEntryRow(cells: string[], event: DraftEvent): Entry | null {
  let first = cells[0];
  let rest = cells.slice(1);
  let lane: number | null = null;
  let status: string | undefined;
  let name: string | undefined;

  const maxDigits = event.listType === 'entries' ? 3 : 2;
  const laneMatch = new RegExp(`^(\\d{1,${maxDigits}})(?:\\s+(\\S.*))?$`).exec(first);
  const statusMatch = STATUS_RE.exec(first);
  if (laneMatch) {
    lane = Number(laneMatch[1]);
    name = laneMatch[2];
    if (name === undefined) {
      // Lane number printed in its own cell: the name is the next cell (or the lane is empty).
      if (rest.length === 0 || isTimeCell(rest[0]) || /^\d+$/.test(rest[0])) return null;
      name = rest[0];
      rest = rest.slice(1);
    }
  } else if (statusMatch) {
    status = statusMatch[1].toUpperCase();
    name = statusMatch[2];
  } else {
    return null;
  }
  if (!/\p{L}/u.test(name)) return null;

  const entry: Entry = { lane: event.listType === 'entries' ? null : lane, name };
  if (status) entry.status = status;
  const texts: string[] = [];
  for (const cell of rest) {
    const combined = /^([^/]*)\/([^/]*)\/(\d{2,4})$/.exec(cell);
    if (NO_TIME_RE.test(cell)) {
      entry.entryTimeText = 'NT';
    } else if (SWIM_TIME_RE.test(cell)) {
      entry.entryTime = parseSwimTime(cell);
      entry.entryTimeText = cell;
    } else if (/^(?:\d{2}|(?:19|20)\d{2})$/.test(cell)) {
      entry.yob = cell;
    } else if (combined) {
      // "CLUB/licence/yob" as a single column.
      if (combined[1].trim()) entry.club = combined[1].trim();
      entry.yob = combined[3];
    } else {
      texts.push(cell);
    }
  }

  if (event.relayLegs) {
    entry.relay = true;
    // Long team names overflow into the next column: "Zwemclub Voorbeeld 2 BEL".
    const tail = /^(.*\S)\s+([A-Z]{3})$/.exec(entry.name);
    if (tail && NATIONS.has(tail[2]) && !texts.some((t) => NATIONS.has(t))) {
      entry.name = tail[1];
      entry.nation = tail[2];
    }
  }

  const nationIdx = texts.length > 1 ? texts.findIndex((t) => NATIONS.has(t)) : -1;
  if (nationIdx >= 0) entry.nation = texts.splice(nationIdx, 1)[0];
  if (entry.relay && texts.length === 1) {
    // Team "Otters 3" with either the club abbreviation or its full name in the next column.
    const base = entry.name.replace(/\s+\d{1,2}$/, '');
    const [long, short] = texts[0].length > base.length ? [texts[0], base] : [base, texts[0]];
    entry.club = long;
    if (short.toLowerCase() !== long.toLowerCase()) entry.clubCode = short;
  } else if (texts.length === 1) {
    entry.club ??= texts[0];
  } else if (texts.length > 1) {
    // Full club name plus its abbreviation: the longer one is the name.
    const sorted = [...texts].sort((p, q) => q.length - p.length);
    entry.club ??= sorted[0];
    entry.clubCode = sorted[1];
  }
  if (entry.relay) entry.club ??= entry.name.replace(/\s+\d{1,2}$/, '');
  return entry;
}

function slug(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

function resolveDates(events: DraftEvent[], place: string | undefined): void {
  const raw = events.map((e) => e.rawDate).filter((d): d is RawDate => !!d);
  // Splash sometimes prints event dates the US way (11/14/2026) in an otherwise European document.
  let us = false;
  if (raw.some((d) => d.b > 12)) us = true;
  else if (raw.some((d) => d.a > 12)) us = false;
  else if (place) {
    const header = /(\d{1,2})[-/.]\s?(\d{1,2})[-/.](\d{2,4})\s*$/.exec(place);
    if (header) {
      const month = Number(header[2]);
      us = raw.length > 0 && raw.every((d) => d.a === month) && !raw.every((d) => d.b === month);
    }
  }
  for (const e of events) {
    const d = e.rawDate;
    delete e.rawDate;
    if (!d) continue;
    const day = us ? d.b : d.a;
    const month = us ? d.a : d.b;
    const year = d.year < 100 ? 2000 + d.year : d.year;
    e.date = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  }
}

/** Sorts events chronologically while keeping document order when the schedule is incomplete. */
export function sortEvents(events: SwimEvent[]): SwimEvent[] {
  const indexed = events.map((e, i) => ({ e, i }));
  const byDate = new Map<string, { e: SwimEvent; i: number }[]>();
  for (const x of indexed) {
    const key = x.e.date ?? '';
    if (!byDate.has(key)) byDate.set(key, []);
    byDate.get(key)!.push(x);
  }
  const out: SwimEvent[] = [];
  for (const key of [...byDate.keys()].sort()) {
    const group = byDate.get(key)!;
    if (group.every((x) => x.e.time !== undefined)) group.sort((p, q) => p.e.time! - q.e.time! || p.i - q.i);
    out.push(...group.map((x) => x.e));
  }
  return out;
}

export interface ParseOptions {
  fileName?: string;
  now?: number;
}

/** Parses the positioned text of a Splash Meet Manager start list (or entry list) into a meet. */
export function parsePages(pages: PageText[], options: ParseOptions = {}): Meet {
  const events: DraftEvent[] = [];
  const warnings: string[] = [];
  const header: string[] = [];
  let headerDone = false;
  let session: string | undefined;
  let event: DraftEvent | undefined;
  /** Current heat and last entry, per layout column. */
  let heats: (Heat | undefined)[] = [];
  let lastEntry: (Entry | undefined)[] = [];
  let orphanRows = 0;

  const startEvent = (number: number, title: string, ageGroup?: string, round?: string): void => {
    event = {
      id: '',
      number,
      title,
      ...parseEventTitle(title),
      ageGroup,
      round,
      listType: 'heats',
      session,
      heats: [],
    };
    events.push(event);
    heats = [];
    lastEntry = [];
  };

  const heatFor = (col: number): Heat | undefined => {
    if (!event) return undefined;
    if (!heats[col]) {
      // Rows without a heat header: entry list, or a start list printed without heats.
      let pseudo = event.heats.find((h) => h.number === 0);
      if (!pseudo) {
        pseudo = { number: 0, entries: [] };
        event.heats.push(pseudo);
      }
      heats[col] = pseudo;
    }
    return heats[col];
  };

  for (const page of pages) {
    const lines = toLines(page);
    const splitX = findColumnSplit(lines);

    for (const line of lines) {
      const cells = line.items.map((it) => it.str);
      const first = cells[0];
      if (cells.some((c) => FOOTER_RE.test(c))) continue;

      const eventMatch = EVENT_RE.exec(first);
      if (eventMatch) {
        headerDone = true;
        const number = Number(eventMatch[1]);
        const inline = eventMatch[2];
        if (inline.startsWith(',')) {
          // "Event 1, Men, 100m Butterfly, Prelim": the event continues on a new page.
          if (event?.number === number) continue;
          const parts = inline.slice(1).split(',').map((s) => s.trim());
          const round = parts.length > 1 ? parts.pop() : undefined;
          startEvent(number, parts.join(', '), undefined, round);
          continue;
        }
        const others = cells.slice(1);
        const title = inline || others.shift() || '';
        startEvent(number, title, others.length ? others[others.length - 1] : undefined);
        continue;
      }

      const dateMatch = DATE_RE.exec(first);
      if (dateMatch && event && event.heats.length === 0) {
        headerDone = true;
        event.rawDate = {
          a: Number(dateMatch[1]),
          b: Number(dateMatch[2]),
          year: Number(dateMatch[3]),
          sep: first[dateMatch[1].length],
        };
        if (dateMatch[4] !== undefined) event.time = Number(dateMatch[4]) * 60 + Number(dateMatch[5]);
        const { listType, round } = parseListType(cells.slice(1).join(' '));
        if (listType) event.listType = listType;
        if (round) event.round = round;
        continue;
      }

      const sessionMatch = SESSION_RE.exec(first);
      if (sessionMatch && line.items[0].x < splitX && (cells.length === 1 || cells.slice(1).some((c) => DATE_RE.test(c)))) {
        if (cells.length > 1 || line.items[0].h >= 11) {
          headerDone = true;
          session = sessionMatch[2];
          continue;
        }
      }

      if (!headerDone) {
        header.push(cells.join(' '));
        continue;
      }
      if (header.includes(cells.join(' '))) continue;
      if (!event) continue;

      // Body rows: handle each layout column separately.
      const columns = [line.items.filter((it) => it.x < splitX), line.items.filter((it) => it.x >= splitX)];
      columns.forEach((colItems, col) => {
        if (colItems.length === 0 || !event) return;
        const colCells = colItems.map((it) => it.str);
        const head = colCells[0];

        const heatMatch = HEAT_RE.exec(head);
        if (heatMatch || FINAL_RE.test(head)) {
          const heat: Heat = heatMatch
            ? { number: Number(heatMatch[1]), entries: [] }
            : { number: event.heats.filter((h) => h.number > 0).length + 1, label: head, entries: [] };
          if (heatMatch?.[2]) heat.total = Number(heatMatch[2]);
          event.heats.push(heat);
          heats[col] = heat;
          lastEntry[col] = undefined;
          return;
        }

        const entry = parseEntryRow(colCells, event);
        if (entry) {
          const heat = heatFor(col);
          if (heat) {
            heat.entries.push(entry);
            lastEntry[col] = entry;
          }
          return;
        }

        // The swimmers of a relay team are printed on the line below the team.
        const previous = lastEntry[col];
        if (previous?.relay && !previous.members && colCells.length === 1 && head.includes(',')) {
          previous.members = head;
          return;
        }
        if (/^\d/.test(head) && colCells.length > 2) orphanRows++;
      });
    }
  }

  const title = header[0] ?? options.fileName?.replace(/\.pdf$/i, '') ?? '';
  const place = header[1];
  resolveDates(events, place);

  const seen = new Map<string, number>();
  for (const e of events) {
    e.heats = e.heats.filter((h) => h.entries.length > 0 || h.number > 0);
    e.heats.sort((p, q) => p.number - q.number);
    if (e.listType === 'heats' && e.heats.length > 0 && e.heats.every((h) => h.number === 0)) e.listType = 'entries';
    const base = `${e.number}-${slug(e.round ?? '')}`;
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    e.id = n > 1 ? `${base}-${n}` : base;
  }

  // An event without a date keeps the date of the event printed before it.
  let lastDate: string | undefined;
  for (const e of events) {
    if (e.date) lastDate = e.date;
    else if (lastDate) e.date = lastDate;
  }

  if (events.length === 0) warnings.push('no-events');
  else if (events.every((e) => e.heats.every((h) => h.entries.length === 0))) warnings.push('no-entries');
  if (orphanRows > 0) warnings.push(`unparsed-rows:${orphanRows}`);

  return {
    id: slug(`${title} ${place ?? ''}`) || `meet-${options.now ?? Date.now()}`,
    title,
    place,
    sourceFiles: options.fileName ? [options.fileName] : [],
    importedAt: options.now ?? Date.now(),
    events: sortEvents(events),
    warnings,
  };
}

/** Merges several parsed documents of the same meet (one PDF per event or per day). */
export function mergeMeets(meets: Meet[]): Meet {
  const [first, ...others] = meets;
  const merged: Meet = { ...first, events: [...first.events], sourceFiles: [...first.sourceFiles], warnings: [...first.warnings] };
  let added = false;
  for (const m of others) {
    for (const e of m.events) {
      const idx = merged.events.findIndex((x) => x.id === e.id);
      // A start list replaces an older version or the entry list of the same event.
      if (idx < 0) {
        merged.events.push(e);
        added = true;
      } else if (!(e.listType === 'entries' && merged.events[idx].listType === 'heats')) merged.events[idx] = e;
    }
    for (const f of m.sourceFiles) if (!merged.sourceFiles.includes(f)) merged.sourceFiles.push(f);
    for (const w of m.warnings) if (!merged.warnings.includes(w)) merged.warnings.push(w);
    merged.importedAt = Math.max(merged.importedAt, m.importedAt);
  }
  if (merged.events.length > 0) merged.warnings = merged.warnings.filter((w) => w !== 'no-events');
  // Events coming from separate files have no common document order: fall back on their number.
  if (added) merged.events.sort((p, q) => p.number - q.number);
  merged.events = sortEvents(merged.events);
  return merged;
}
