import { birthYear, countdown, swimTime, timingLabel } from '../format';
import type { Translate } from '../i18n';
import type { Entry, Heat, SwimEvent } from '../parser/types';
import { bestByBirthYear, peerStanding, type PeerStanding } from '../peers';
import { personKey, type Favorite } from '../search';
import type { HeatTiming } from '../timing/estimate';

export function heatLabel(heat: Heat, tr: Translate): string {
  if (heat.number === 0) return tr('heatTbd');
  if (heat.label) return heat.label;
  return heat.total ? tr('heatOf', { n: heat.number, total: heat.total }) : tr('heatN', { n: heat.number });
}

/** "11 ans et plus · Eliminatoires": what narrows down the event title. */
export function eventDetails(event: SwimEvent): string {
  return [event.ageGroup, event.round].filter(Boolean).join(' · ');
}

export function EventTitle({ event }: { event: SwimEvent }) {
  return (
    <span class="event-title">
      <span class="event-number">{event.number}</span> {event.title}
    </span>
  );
}

const SOURCE_KEY = { scheduled: 'scheduled', estimated: 'estimated', manual: 'manual' } as const;

export function TimeBadge({ timing, now, tr }: { timing: HeatTiming | undefined; now: Date; tr: Translate }) {
  if (!timing) return <div class="time" />;
  const cd = countdown(timing, now, tr);
  return (
    <div class={`time ${cd?.state ?? ''}`} title={timing.relative ? tr('afterStart') : tr(SOURCE_KEY[timing.source])}>
      <span class="clock">{timingLabel(timing)}</span>
      {timing.source === 'manual' && <span class="pin" aria-hidden="true">●</span>}
      {cd && <span class="countdown">{cd.text}</span>}
    </div>
  );
}

/** "2nd of 14 born in 2010 · best 2:50.27", comparing entry times within a year of birth. */
function standingLabel(standing: PeerStanding, tr: Translate): string | undefined {
  const { year, rank } = standing;
  const params = { year: birthYear(year.yob) ?? year.yob, n: year.times.length, best: swimTime(year.best) };
  if (rank === undefined) return tr('yearOnly', params);
  // Alone in the year: there is nobody to compare with.
  if (year.times.length < 2) return undefined;
  return rank === 1 ? tr('yearFirst', params) : tr('yearRank', { ...params, rank });
}

/** Best entry time of an event for each year of birth. */
export function YearBestTable({ event, tr, highlight }: { event: SwimEvent; tr: Translate; highlight?: (entry: Entry) => boolean }) {
  const years = bestByBirthYear(event);
  if (years.length === 0) return null;
  return (
    <details class="year-best">
      <summary>{tr('yearBestTitle')}</summary>
      <table>
        <thead>
          <tr>
            <th scope="col">{tr('yearColumn')}</th>
            <th scope="col">{tr('bestColumn')}</th>
            <th scope="col">{tr('swimmerColumn')}</th>
            <th scope="col" class="num">n</th>
          </tr>
        </thead>
        <tbody>
          {years.map((y) => (
            <tr class={highlight?.(y.holder) ? 'highlighted' : ''}>
              <th scope="row">{birthYear(y.yob) ?? y.yob}</th>
              <td class="num">{swimTime(y.best)}</td>
              <td>
                {y.holder.name}
                {y.holder.club && <span class="muted"> · {y.holder.club}</span>}
              </td>
              <td class="num">{y.count}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p class="muted small">{tr('yearBestNote')}</p>
    </details>
  );
}

interface EntryRowProps {
  entry: Entry;
  tr: Translate;
  favorites: Favorite[];
  highlighted?: boolean;
  /** How the entry time compares with the swimmers of the event born the same year. */
  standing?: PeerStanding;
  onToggle: (entry: Entry) => void;
}

export function EntryRow({ entry, tr, favorites, highlighted, standing, onToggle }: EntryRowProps) {
  const standingText = standing && standingLabel(standing, tr);
  const followed = !entry.relay && favorites.some((f) => f.kind === 'swimmer' && f.key === personKey(entry.name));
  const year = birthYear(entry.yob);
  return (
    <li class={`entry${highlighted ? ' highlighted' : ''}${entry.status ? ' withdrawn' : ''}`}>
      {entry.lane !== null && (
        <span class="lane" title={tr('lane')}>
          {entry.lane}
        </span>
      )}
      <span class="who">
        <span class="name">
          {entry.name}
          {year && !entry.relay && <span class="yob"> {year}</span>}
          {entry.status && <span class="status"> {entry.status}</span>}
        </span>
        <span class="club">{entry.relay ? (entry.members ?? tr('relayTeam')) : [entry.club, entry.nation].filter(Boolean).join(' · ')}</span>
        {standingText && (
          <span class="standing">
            {standingText.split(' · ').map((part, i, parts) => (
              <span class="nowrap">{i < parts.length - 1 ? `${part} · ` : part}</span>
            ))}
          </span>
        )}
      </span>
      <span class="entry-time" title={tr('entryTime')}>
        {entry.entryTimeText ?? ''}
      </span>
      {entry.relay ? (
        <span class="star-spacer" />
      ) : (
        <button
          type="button"
          class={`star${followed ? ' on' : ''}`}
          aria-pressed={followed}
          aria-label={`${followed ? tr('unfollow') : tr('follow')} ${entry.name}`}
          onClick={(e) => {
            e.stopPropagation();
            onToggle(entry);
          }}
        >
          {followed ? '★' : '☆'}
        </button>
      )}
    </li>
  );
}

interface HeatCardProps {
  event: SwimEvent;
  heat: Heat;
  /** Entries to show: the matches of a search, or the whole heat. */
  entries: Entry[];
  timing: HeatTiming | undefined;
  now: Date;
  tr: Translate;
  favorites: Favorite[];
  next?: boolean;
  onToggle: (entry: Entry) => void;
  onOpen: () => void;
}

export function HeatCard({ event, heat, entries, timing, now, tr, favorites, next, onToggle, onOpen }: HeatCardProps) {
  const state = timing ? countdown(timing, now, tr)?.state : undefined;
  return (
    <article class={`card heat-card${state === 'past' ? ' past' : ''}${next ? ' next' : ''}`}>
      {next && <div class="next-flag">{tr('nextStart')}</div>}
      <button type="button" class="heat-head" onClick={onOpen}>
        <TimeBadge timing={timing} now={now} tr={tr} />
        <span class="what">
          <EventTitle event={event} />
          <span class="heat-label">{[heatLabel(heat, tr), eventDetails(event)].filter(Boolean).join(' · ')}</span>
        </span>
        <span class="chevron" aria-hidden="true">›</span>
      </button>
      <ul class="entries">
        {entries.map((entry) => (
          <EntryRow entry={entry} tr={tr} favorites={favorites} standing={peerStanding(event, entry)} onToggle={onToggle} />
        ))}
      </ul>
    </article>
  );
}
