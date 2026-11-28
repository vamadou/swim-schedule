import { describe, expect, it } from 'vitest';
import type { Entry, Meet, SwimEvent } from '../src/parser/types';
import { delayOutlook, estimateSchedule, heatDurations, heatKey, listPauses } from '../src/timing/estimate';

const swimmer = (lane: number, entryTime?: number): Entry => ({ lane, name: `Swimmer ${lane}`, entryTime });

function event(number: number, time: number | undefined, heatTimes: (number | undefined)[][], extra: Partial<SwimEvent> = {}): SwimEvent {
  return {
    id: String(number),
    number,
    title: `Event ${number}`,
    distance: 100,
    stroke: 'free',
    listType: 'heats',
    date: '2026-11-14',
    time,
    heats: heatTimes.map((times, i) => ({ number: i + 1, total: heatTimes.length, entries: times.map((t, lane) => swimmer(lane + 1, t)) })),
    ...extra,
  };
}

const meetOf = (...events: SwimEvent[]): Meet => ({ id: 'm', title: 'Test', sourceFiles: [], importedAt: 0, events, warnings: [] });
const at = (h: number, m: number, s = 0) => h * 3600 + m * 60 + s;

describe('heat durations', () => {
  it('uses the slowest entry time of each heat plus the turnover', () => {
    const e = event(1, 600, [[90, 100], [80, 70]]);
    expect(heatDurations(e, { turnover: 60 })).toEqual([
      { heat: 1, duration: 160 },
      { heat: 2, duration: 140 },
    ]);
  });

  it('assumes swimmers without a time are a little slower than the slowest entry', () => {
    const e = event(1, 600, [[undefined, undefined], [100, 80]]);
    expect(heatDurations(e, { turnover: 0 })[0].duration).toBeCloseTo(105);
  });

  it('sizes an entry list by seeding heats of the pool width', () => {
    const e = event(1, 600, [], { listType: 'entries', heats: [{ number: 0, entries: [60, 70, 80, 90, 100].map((t, i) => swimmer(i, t)) }] });
    // 4 lanes: heats led by 100 s and 60 s.
    expect(heatDurations(e, { turnover: 60, lanes: 4 })).toEqual([{ heat: 0, duration: 280 }]);
  });
});

describe('schedule estimation', () => {
  it('fits the heats of an event between two printed times', () => {
    // Natural length: 2 x (90 + 60) = 300 s, printed gap: 360 s.
    const meet = meetOf(event(1, 600, [[90], [90]]), event(2, 606, [[60]]));
    const t = estimateSchedule(meet);
    expect(t.get(heatKey('1', 1))).toMatchObject({ start: at(10, 0), source: 'scheduled', date: '2026-11-14' });
    expect(t.get(heatKey('1', 2))).toMatchObject({ start: at(10, 3), source: 'estimated' });
    expect(t.get(heatKey('2', 1))!.start).toBe(at(10, 6));
  });

  it('does not stretch heats across a break', () => {
    const meet = meetOf(event(1, 600, [[90], [90]]), event(2, 720, [[60]]));
    const t = estimateSchedule(meet);
    expect(t.get(heatKey('1', 2))!.start).toBe(at(10, 2, 30));
    expect(t.get(heatKey('2', 1))!.start).toBe(at(12, 0));
  });

  it('never starts an event before the previous one can be over', () => {
    // 4 heats of 150 s cannot fit in the 5 printed minutes, even swum back to back.
    const meet = meetOf(event(1, 600, [[90], [90], [90], [90]]), event(2, 605, [[60]]), event(3, 620, [[60]]));
    const t = estimateSchedule(meet);
    expect(t.get(heatKey('1', 4))!.start).toBe(at(10, 3, 45));
    expect(t.get(heatKey('2', 1))).toMatchObject({ start: at(10, 5), source: 'scheduled' });
    const tight = estimateSchedule(meetOf(event(1, 600, [[90], [90], [90], [90]]), event(2, 603, [[60]]), event(3, 620, [[60]])));
    expect(tight.get(heatKey('2', 1))).toMatchObject({ start: at(10, 5), source: 'estimated' });
    expect(tight.get(heatKey('3', 1))).toMatchObject({ start: at(10, 20), source: 'scheduled' });
  });

  it('chains events that have no printed time', () => {
    const meet = meetOf(event(1, 600, [[90], [90]]), event(2, undefined, [[60]]), event(3, undefined, [[30]]));
    const t = estimateSchedule(meet);
    expect(t.get(heatKey('2', 1))!.start).toBe(at(10, 5));
    expect(t.get(heatKey('3', 1))!.start).toBe(at(10, 7));
  });

  it('counts back from the first printed time', () => {
    const meet = meetOf(event(1, undefined, [[60]]), event(2, 600, [[60]]));
    expect(estimateSchedule(meet).get(heatKey('1', 1))!.start).toBe(at(9, 58));
  });

  it('reports offsets from the start when the document has no clock time', () => {
    const meet = meetOf(event(1, undefined, [[90], [90]]), event(2, undefined, [[60]]));
    const t = estimateSchedule(meet);
    expect(t.get(heatKey('1', 1))).toMatchObject({ start: 0, relative: true });
    expect(t.get(heatKey('2', 1))).toMatchObject({ start: 300, relative: true });
  });

  it('turns offsets into clock times once the user gives a start', () => {
    const meet = meetOf(event(1, undefined, [[90], [90]]), event(2, undefined, [[60]]));
    const t = estimateSchedule(meet, [{ eventId: '1', heat: 2, seconds: at(9, 10) }]);
    expect(t.get(heatKey('1', 1))).toMatchObject({ start: at(9, 7, 30), delay: 0 });
    expect(t.get(heatKey('1', 1))!.relative).toBeUndefined();
    expect(t.get(heatKey('1', 2))).toMatchObject({ start: at(9, 10), source: 'manual' });
    expect(t.get(heatKey('2', 1))!.start).toBe(at(9, 12, 30));
  });

  it('propagates an observed delay to the following heats', () => {
    const meet = meetOf(event(1, 600, [[90], [90]]), event(2, 605, [[60], [60]]));
    const t = estimateSchedule(meet, [{ eventId: '1', heat: 2, seconds: at(10, 12, 30) }]);
    expect(t.get(heatKey('1', 1))).toMatchObject({ start: at(10, 0), delay: 0 });
    expect(t.get(heatKey('1', 2))).toMatchObject({ start: at(10, 12, 30), delay: 600, source: 'manual' });
    expect(t.get(heatKey('2', 1))).toMatchObject({ start: at(10, 15), delay: 600, source: 'estimated' });
    expect(t.get(heatKey('2', 2))!.start).toBe(at(10, 17));
  });

  it('lets a break absorb the delay', () => {
    const meet = meetOf(event(1, 600, [[90], [90]]), event(2, 720, [[60]]), event(3, 722, [[60]]));
    const late = estimateSchedule(meet, [{ eventId: '1', heat: 1, seconds: at(10, 30) }]);
    expect(late.get(heatKey('2', 1))).toMatchObject({ start: at(12, 0), delay: 0 });
    const veryLate = estimateSchedule(meet, [{ eventId: '1', heat: 1, seconds: at(12, 30) }]);
    // 150 min late, the 115 min break absorbs most of it.
    expect(veryLate.get(heatKey('2', 1))).toMatchObject({ start: at(12, 35), delay: 35 * 60 });
  });

  it('lists the breaks of the programme', () => {
    const meet = meetOf(event(1, 600, [[90], [90]]), event(2, 720, [[60]]), event(3, 722, [[60]]));
    expect(listPauses(meet, estimateSchedule(meet))).toEqual([{ date: '2026-11-14', afterEventId: '1', start: at(10, 5), end: at(12, 0) }]);
    // Half an hour late: the break is that much shorter.
    const late = estimateSchedule(meet, [{ eventId: '1', heat: 1, seconds: at(10, 30) }]);
    expect(listPauses(meet, late)).toEqual([{ date: '2026-11-14', afterEventId: '1', start: at(10, 35), end: at(12, 0) }]);
    // Later than the whole break: no break is left.
    const veryLate = estimateSchedule(meet, [{ eventId: '1', heat: 1, seconds: at(12, 30) }]);
    expect(listPauses(meet, veryLate)).toEqual([]);
  });

  it('tells how far an observed delay carries', () => {
    const meet = meetOf(event(1, 600, [[90], [90]]), event(2, 720, [[60]]), event(3, 722, [[60]]));
    const late = estimateSchedule(meet, [{ eventId: '1', heat: 1, seconds: at(10, 30) }]);
    expect(delayOutlook(meet, late, '1', 1)).toEqual({ delay: 1800, pause: { start: at(10, 35), end: at(12, 0), rest: 0 } });
    const veryLate = estimateSchedule(meet, [{ eventId: '1', heat: 1, seconds: at(12, 30) }]);
    expect(delayOutlook(meet, veryLate, '1', 1)).toEqual({ delay: 9000, pause: { start: at(12, 35), end: at(12, 35), rest: 35 * 60 } });
    // After the break nothing absorbs a delay any more.
    const afternoon = estimateSchedule(meet, [{ eventId: '2', heat: 1, seconds: at(12, 10) }]);
    expect(delayOutlook(meet, afternoon, '2', 1)).toEqual({ delay: 600 });
  });

  it('keeps days independent', () => {
    const meet = meetOf(event(1, 600, [[90]]), event(2, 600, [[90]], { date: '2026-11-15' }));
    const t = estimateSchedule(meet, [{ eventId: '1', heat: 1, seconds: at(10, 30) }]);
    expect(t.get(heatKey('2', 1))).toMatchObject({ start: at(10, 0), delay: 0, date: '2026-11-15' });
  });
});
