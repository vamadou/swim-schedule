import type { Heat, Meet, Stroke, SwimEvent } from '../parser/types';

/** A start time the user observed at the pool: "this heat started at 10:42". */
export interface Anchor {
  eventId: string;
  heat: number;
  /** Seconds after midnight. */
  seconds: number;
}

export interface HeatTiming {
  date?: string;
  /** Seconds after midnight. When `relative` is set, seconds after the first start of the day. */
  start: number;
  /** Estimated duration of the heat including the turnover before the next start. */
  duration: number;
  /**
   * scheduled: printed in the document; estimated: computed from entry times;
   * manual: set by the user.
   */
  source: 'scheduled' | 'estimated' | 'manual';
  /** No clock time is known for this day yet (the document gives none). */
  relative?: boolean;
  /** Shift applied on top of the printed schedule, from the user's anchors. */
  delay: number;
  /** Free time the printed schedule leaves after this heat, before the next event: a break. */
  slackAfter?: number;
}

export interface EstimateOptions {
  /** Seconds between the end of a heat and the next start. */
  turnover?: number;
  /** Lanes per heat, used to guess the number of heats of an entry list. */
  lanes?: number;
}

export const DEFAULT_TURNOVER = 60;

/** Conservative seconds per 100 m, used only when an event has no entry time at all. */
const PACE: Record<Stroke, number> = { free: 100, back: 110, breast: 120, fly: 110, medley: 110 };

export function heatKey(eventId: string, heat: number): string {
  return `${eventId}#${heat}`;
}

function fallbackSwimTime(event: SwimEvent): number {
  const metres = (event.distance ?? 100) * (event.relayLegs ?? 1);
  return (PACE[event.stroke ?? 'free'] * metres) / 100;
}

/** Slowest entry time of the event, the reference for swimmers entered without a time. */
function slowestInEvent(event: SwimEvent): number | undefined {
  const times = event.heats.flatMap((h) => h.entries.map((e) => e.entryTime)).filter((t): t is number => t !== undefined);
  return times.length ? Math.max(...times) : undefined;
}

function swimTime(heat: Heat, event: SwimEvent, eventSlowest: number | undefined): number {
  const times = heat.entries.map((e) => e.entryTime).filter((t): t is number => t !== undefined);
  const hasUntimed = heat.entries.some((e) => e.entryTime === undefined);
  const known = times.length ? Math.max(...times) : undefined;
  // Swimmers without an entry time are usually the slowest of the event.
  const untimed = hasUntimed || known === undefined ? (eventSlowest ?? fallbackSwimTime(event)) * 1.05 : 0;
  return Math.max(known ?? 0, untimed);
}

/** Durations (swim + turnover) of the heats of an event, in start order. */
export function heatDurations(event: SwimEvent, options: EstimateOptions = {}): { heat: number; duration: number }[] {
  const turnover = options.turnover ?? DEFAULT_TURNOVER;
  const slowest = slowestInEvent(event);
  const real = event.heats.filter((h) => h.number > 0);
  if (real.length > 0) {
    return real.map((h) => ({ heat: h.number, duration: swimTime(h, event, slowest) + turnover }));
  }
  const pseudo = event.heats.find((h) => h.number === 0);
  if (!pseudo || pseudo.entries.length === 0) return [];
  // Entry list: heats are not drawn yet. Seed them slowest first to size the event.
  const lanes = options.lanes ?? 8;
  const fallback = (slowest ?? fallbackSwimTime(event)) * 1.05;
  const times = pseudo.entries.map((e) => e.entryTime ?? fallback).sort((a, b) => b - a);
  let total = 0;
  for (let i = 0; i < times.length; i += lanes) total += times[i] + turnover;
  return [{ heat: 0, duration: total }];
}

/** Largest lane number seen in the meet: a good guess of the pool's lane count. */
export function guessLanes(meet: Meet): number {
  let max = 0;
  for (const e of meet.events) for (const h of e.heats) for (const x of h.entries) if (x.lane && x.lane > max) max = x.lane;
  return max >= 4 ? max : 8;
}

interface Slot {
  event: SwimEvent;
  heat: number;
  baseline: number;
  duration: number;
  scheduled: boolean;
  /** Free time after this heat before the next event (a break), in seconds. */
  slackAfter: number;
}

const MAX_STRETCH = 1.75;
const MIN_STRETCH = 0.5;
const BREAK_SECONDS = 20 * 60;

function buildDay(events: SwimEvent[], options: EstimateOptions): { slots: Slot[]; relative: boolean } {
  const slots: Slot[] = [];
  let cursor: number | undefined;
  /** Index of the first slot whose baseline is known as a clock time. */
  let firstAbsolute = -1;
  let pending = 0;

  events.forEach((event, i) => {
    const durations = heatDurations(event, options);
    const natural = durations.reduce((sum, d) => sum + d.duration, 0);
    const scheduled = event.time !== undefined ? event.time * 60 : undefined;
    // An event cannot start before the previous one is over, whatever the programme says.
    const overrun = scheduled !== undefined && cursor !== undefined && cursor > scheduled + 1;
    const start = scheduled !== undefined ? (overrun ? cursor! : scheduled) : (cursor ?? pending);
    let scale = 1;
    let slack = 0;
    const next = events[i + 1];
    if (scheduled !== undefined && next?.time !== undefined && natural > 0) {
      const gap = next.time * 60 - start;
      const ratio = gap / natural;
      // The organiser's schedule is the reference: fit the heats between two printed times,
      // unless the gap is implausible (a break, or a slot too short for the heats).
      if (ratio > MAX_STRETCH || gap - natural > BREAK_SECONDS) slack = gap - natural;
      else scale = Math.max(ratio, MIN_STRETCH);
    }
    if (scheduled !== undefined && firstAbsolute < 0) firstAbsolute = slots.length;

    let offset = 0;
    durations.forEach((d, n) => {
      slots.push({
        event,
        heat: d.heat,
        baseline: start + offset * scale,
        duration: d.duration * scale,
        scheduled: scheduled !== undefined && !overrun && n === 0,
        slackAfter: n === durations.length - 1 ? slack : 0,
      });
      offset += d.duration;
    });
    const end = start + natural * scale;
    if (scheduled !== undefined || cursor !== undefined) cursor = end;
    else pending = end;
  });

  if (firstAbsolute < 0) return { slots, relative: true };
  // Events printed before the first scheduled one: count back from it.
  if (firstAbsolute > 0) {
    const shift = slots[firstAbsolute].baseline - (slots[firstAbsolute - 1].baseline + slots[firstAbsolute - 1].duration);
    for (let i = 0; i < firstAbsolute; i++) slots[i].baseline += shift;
  }
  return { slots, relative: false };
}

/**
 * Estimates the start time of every heat of a meet.
 *
 * The printed event times anchor the schedule; heats inside an event are spread using
 * the slowest entry time of each heat. Times observed by the user shift everything that
 * follows on the same day, and breaks absorb the delay.
 */
export function estimateSchedule(meet: Meet, anchors: Anchor[] = [], options: EstimateOptions = {}): Map<string, HeatTiming> {
  const opts: EstimateOptions = { lanes: guessLanes(meet), ...options };
  const anchorMap = new Map(anchors.map((a) => [heatKey(a.eventId, a.heat), a.seconds]));
  const result = new Map<string, HeatTiming>();

  const days = new Map<string, SwimEvent[]>();
  for (const e of meet.events) {
    const key = e.date ?? '';
    if (!days.has(key)) days.set(key, []);
    days.get(key)!.push(e);
  }

  for (const [date, events] of days) {
    const { slots, relative } = buildDay(events, opts);
    const firstAnchor = slots.find((s) => anchorMap.has(heatKey(s.event.id, s.heat)));
    const stillRelative = relative && !firstAnchor;
    // Without printed times, the first observed start gives the clock time of the whole day.
    let delay = relative && firstAnchor ? anchorMap.get(heatKey(firstAnchor.event.id, firstAnchor.heat))! - firstAnchor.baseline : 0;

    for (const slot of slots) {
      const key = heatKey(slot.event.id, slot.heat);
      const anchored = anchorMap.get(key);
      if (anchored !== undefined) delay = anchored - slot.baseline;
      result.set(key, {
        date: date || undefined,
        start: slot.baseline + delay,
        duration: slot.duration,
        source: anchored !== undefined ? 'manual' : slot.scheduled && delay === 0 ? 'scheduled' : 'estimated',
        relative: stillRelative || undefined,
        delay: relative ? 0 : delay,
        slackAfter: !relative && slot.slackAfter > 0 ? slot.slackAfter : undefined,
      });
      // A break lets the meet catch up (or wait for) the printed schedule.
      if (!relative && slot.slackAfter > 0) {
        delay = delay > 0 ? Math.max(0, delay - slot.slackAfter) : Math.min(0, delay + slot.slackAfter);
      }
    }
  }
  return result;
}

/** Every heat of the meet with its timing, in start order. */
function timeline(meet: Meet, timings: Map<string, HeatTiming>): { event: SwimEvent; heat: number; timing: HeatTiming }[] {
  const out: { event: SwimEvent; heat: number; timing: HeatTiming }[] = [];
  for (const event of meet.events) {
    for (const { heat } of heatDurations(event)) {
      const timing = timings.get(heatKey(event.id, heat));
      if (timing) out.push({ event, heat, timing });
    }
  }
  return out;
}

/** A break in the programme, as it stands once delays are taken into account. */
export interface Pause {
  date?: string;
  /** The break follows the last heat of this event. */
  afterEventId: string;
  /** Seconds after midnight. */
  start: number;
  end: number;
}

/** The breaks of at least `minimum` seconds left by the printed schedule. */
export function listPauses(meet: Meet, timings: Map<string, HeatTiming>, minimum = 10 * 60): Pause[] {
  const heats = timeline(meet, timings);
  const pauses: Pause[] = [];
  heats.forEach(({ event, timing }, i) => {
    const next = heats[i + 1];
    if (!next || next.timing.date !== timing.date || (timing.slackAfter ?? 0) < minimum) return;
    const start = timing.start + timing.duration;
    // A delay longer than the break leaves no break at all.
    if (next.timing.start - start >= 60) pauses.push({ date: timing.date, afterEventId: event.id, start, end: next.timing.start });
  });
  return pauses;
}

/** What becomes of the delay observed at a heat: how far it carries, and what a break does to it. */
export interface DelayOutlook {
  /** Delay in seconds at the observed heat; negative when ahead of the programme. */
  delay: number;
  /** The first break that changes the delay, if any before the end of the day. */
  pause?: { start: number; end: number; rest: number };
}

export function delayOutlook(meet: Meet, timings: Map<string, HeatTiming>, eventId: string, heat: number): DelayOutlook | undefined {
  const heats = timeline(meet, timings);
  const from = heats.findIndex((h) => h.event.id === eventId && h.heat === heat);
  if (from < 0) return undefined;
  const { delay, date } = heats[from].timing;
  for (let i = from + 1; i < heats.length && heats[i].timing.date === date; i++) {
    const { timing } = heats[i];
    if (timing.delay === delay) continue;
    const before = heats[i - 1].timing;
    return { delay, pause: { start: before.start + before.duration, end: timing.start, rest: timing.delay } };
  }
  return { delay };
}

/** Timing of an entry's heat, falling back to the event start for entry lists. */
export function timingFor(timings: Map<string, HeatTiming>, eventId: string, heat: number): HeatTiming | undefined {
  return timings.get(heatKey(eventId, heat)) ?? timings.get(heatKey(eventId, 0));
}
