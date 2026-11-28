import type { Lang, Translate } from './i18n';
import type { HeatTiming } from './timing/estimate';

/** "10:42" from seconds after midnight. */
export function clock(seconds: number): string {
  const total = Math.round(seconds / 60);
  const h = Math.floor(total / 60) % 24;
  const m = ((total % 60) + 60) % 60;
  return `${h}:${String(m).padStart(2, '0')}`;
}

/** "2:50.27" or "37.26" from a swim time in seconds. */
export function swimTime(seconds: number): string {
  const hundredths = Math.round(seconds * 100);
  const minutes = Math.floor(hundredths / 6000);
  const rest = (hundredths % 6000) / 100;
  return minutes > 0 ? `${minutes}:${rest.toFixed(2).padStart(5, '0')}` : rest.toFixed(2);
}

/** "+1:05" for a day without clock times. */
export function offset(seconds: number): string {
  const total = Math.round(seconds / 60);
  return `+${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

export function timingLabel(t: HeatTiming): string {
  if (t.relative) return offset(t.start);
  return (t.source === 'estimated' ? '≈ ' : '') + clock(t.start);
}

export function todayIso(now: Date = new Date()): string {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

export function secondsOfDay(now: Date = new Date()): number {
  return now.getHours() * 3600 + now.getMinutes() * 60 + now.getSeconds();
}

export function dayLabel(iso: string, lang: Lang, long = false): string {
  const [y, m, d] = iso.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  return new Intl.DateTimeFormat(lang, long ? { weekday: 'long', day: 'numeric', month: 'long' } : { weekday: 'short', day: 'numeric', month: 'short' }).format(date);
}

/** "in 25 min", "now", "done" — only meaningful for a heat taking place today. */
export function countdown(t: HeatTiming, now: Date, tr: Translate): { text: string; state: 'past' | 'now' | 'soon' | 'later' } | undefined {
  if (t.relative || t.date !== todayIso(now)) return undefined;
  const delta = t.start - secondsOfDay(now);
  if (delta < -Math.max(t.duration, 60)) return { text: tr('done'), state: 'past' };
  if (delta < 60) return { text: tr('now'), state: 'now' };
  const minutes = Math.round(delta / 60);
  if (minutes < 60) return { text: tr('inMinutes', { n: minutes }), state: minutes <= 15 ? 'soon' : 'later' };
  return { text: tr('inHours', { h: Math.floor(minutes / 60), m: String(minutes % 60).padStart(2, '0') }), state: 'later' };
}

/** Year of birth as printed ("12") shown as "2012". */
export function birthYear(yob: string | undefined, now: Date = new Date()): string | undefined {
  if (!yob) return undefined;
  if (yob.length === 4) return yob;
  const yy = Number(yob);
  const century = yy <= now.getFullYear() % 100 ? 2000 : 1900;
  return String(century + yy);
}
