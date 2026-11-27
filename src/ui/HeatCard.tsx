import { birthYear, countdown, timingLabel } from '../format';
import type { Translate } from '../i18n';
import type { Entry, Heat, SwimEvent } from '../parser/types';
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

interface EntryRowProps {
  entry: Entry;
  tr: Translate;
  favorites: Favorite[];
  highlighted?: boolean;
  onToggle: (entry: Entry) => void;
}

export function EntryRow({ entry, tr, favorites, highlighted, onToggle }: EntryRowProps) {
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
          <EntryRow entry={entry} tr={tr} favorites={favorites} onToggle={onToggle} />
        ))}
      </ul>
    </article>
  );
}
