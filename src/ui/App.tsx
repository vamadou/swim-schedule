import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { BRAND_LOGO, brand } from '../brand';
import { clock, dayLabel, secondsOfDay, todayIso } from '../format';
import { LANGS, detectLang, translator, type Lang, type Translate } from '../i18n';
import { importFiles } from '../import';
import { mergeMeets } from '../parser/parse';
import type { Entry, Heat, Meet, SwimEvent } from '../parser/types';
import { allStarts, listClubs, matchesFavorite, normalize, personKey, searchStarts, type Favorite, type Start } from '../search';
import { loadPrefs, meetStore, savePrefs, type Prefs } from '../store';
import { delayOutlook, estimateSchedule, heatDurations, heatKey, listPauses, timingFor, type Anchor, type HeatTiming, type Pause } from '../timing/estimate';
import { download, parseShareLink, unseal, type ShareRef } from '../share';
import { Guide } from './Guide';
import { OpenShare, SharePanel, shareErrorMessage } from './Share';
import { EntryRow, EventTitle, HeatCard, TimeBadge, YearBestTable, eventDetails, heatLabel } from './HeatCard';

type Tab = 'followed' | 'search' | 'programme';
interface Notice {
  kind: 'ok' | 'error';
  lines: string[];
}
interface HeatGroup {
  event: SwimEvent;
  heat: Heat;
  entries: Entry[];
}

const NO_ANCHORS: Anchor[] = [];

/** Fired on window when a newer version of the app has been downloaded. */
export const UPDATE_EVENT = 'swim-schedule:update';

/** "0.2.0 · 28 Nov 2026, 09:17 · a1b2c3d": enough to tell two builds apart. */
function versionLabel(lang: Lang): string {
  const built = new Intl.DateTimeFormat(lang, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(__APP_BUILT__));
  return [__APP_VERSION__, built, __APP_COMMIT__].filter(Boolean).join(' · ');
}

/** Groups chronological starts by heat, so that club mates in the same heat share a card. */
function groupByHeat(starts: Start[]): HeatGroup[] {
  const groups: HeatGroup[] = [];
  for (const s of starts) {
    const last = groups[groups.length - 1];
    if (last && last.event === s.event && last.heat === s.heat) last.entries.push(s.entry);
    else groups.push({ event: s.event, heat: s.heat, entries: [s.entry] });
  }
  return groups;
}

function useNow(intervalMs: number): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}

function toSeconds(value: string): number | undefined {
  const m = /^(\d{1,2}):(\d{2})$/.exec(value);
  return m ? Number(m[1]) * 3600 + Number(m[2]) * 60 : undefined;
}

function toInputValue(seconds: number): string {
  const [h, m] = clock(seconds).split(':');
  return `${h.padStart(2, '0')}:${m}`;
}

export function App() {
  const [prefs, setPrefsState] = useState<Prefs>(loadPrefs);
  const [meets, setMeets] = useState<Meet[] | null>(null);
  const [tab, setTab] = useState<Tab>(() => (loadPrefs().favorites.length ? 'followed' : 'search'));
  const [query, setQuery] = useState('');
  const [day, setDay] = useState<string | null>(null);
  const [sheet, setSheet] = useState<{ eventId: string; heat: number } | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [updateReady, setUpdateReady] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const now = useNow(20_000);

  useEffect(() => {
    if (notice?.kind !== 'ok') return;
    const id = setTimeout(() => setNotice(null), 6000);
    return () => clearTimeout(id);
  }, [notice]);

  const lang: Lang = prefs.lang ?? detectLang(brand?.lang);
  const tr = useMemo(() => translator(lang), [lang]);
  const setPrefs = (patch: Partial<Prefs>) =>
    setPrefsState((p) => {
      const next = { ...p, ...patch };
      savePrefs(next);
      return next;
    });

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  useEffect(() => {
    const onUpdate = () => setUpdateReady(true);
    window.addEventListener(UPDATE_EVENT, onUpdate);
    return () => window.removeEventListener(UPDATE_EVENT, onUpdate);
  }, []);

  useEffect(() => {
    meetStore
      .all()
      .then(setMeets)
      .catch(() => setMeets([]));
  }, []);

  const meet = useMemo(() => {
    if (!meets?.length) return undefined;
    return meets.find((m) => m.id === prefs.currentMeet) ?? [...meets].sort((a, b) => b.importedAt - a.importedAt)[0];
  }, [meets, prefs.currentMeet]);

  const anchors: Anchor[] = (meet && prefs.anchors[meet.id]) || NO_ANCHORS;
  const starts = useMemo(() => (meet ? allStarts(meet) : []), [meet]);
  const clubs = useMemo(() => listClubs(starts), [starts]);
  const timings = useMemo(
    () => (meet ? estimateSchedule(meet, anchors, { turnover: prefs.turnover }) : new Map<string, HeatTiming>()),
    [meet, anchors, prefs.turnover],
  );
  const days = useMemo(() => [...new Set(meet?.events.map((e) => e.date).filter((d): d is string => !!d))].sort(), [meet]);
  /** Breaks of the programme, by the event they follow. */
  const pauses = useMemo(() => new Map((meet ? listPauses(meet, timings) : []).map((p) => [p.afterEventId, p])), [meet, timings]);

  // Open on today's programme when the meet is under way.
  useEffect(() => {
    const today = todayIso();
    setDay(days.includes(today) ? today : null);
    setSheet(null);
  }, [meet?.id]);

  const inDay = (e: SwimEvent) => day === null || e.date === day;

  const handleFiles = async (list: FileList | File[] | null | undefined) => {
    const files = [...(list ?? [])].filter((f) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name));
    if (files.length === 0 || !meets) return;
    setNotice(null);
    try {
      const outcome = await importFiles(files, meets, (file) => setBusy(tr('importing', { file })));
      const lines: string[] = [];
      for (const m of outcome.meets) {
        await meetStore.save(m);
        lines.push(`${m.title} — ${tr('imported', { events: m.events.length, starts: allStarts(m).length })}`);
        const unparsed = m.warnings.find((w) => w.startsWith('unparsed-rows:'));
        if (unparsed) lines.push(tr('unparsedRows', { n: unparsed.split(':')[1] }));
      }
      for (const file of outcome.unrecognised) lines.push(tr('importFailed', { file }));
      for (const e of outcome.errors) lines.push(tr('importError', e));
      if (outcome.meets.length) {
        const ids = new Set(outcome.meets.map((m) => m.id));
        setMeets([...meets.filter((m) => !ids.has(m.id)), ...outcome.meets]);
        setPrefs({ currentMeet: outcome.meets[outcome.meets.length - 1].id });
      }
      setNotice({ kind: outcome.meets.length && !outcome.errors.length && !outcome.unrecognised.length ? 'ok' : 'error', lines });
    } catch (error) {
      setNotice({ kind: 'error', lines: [error instanceof Error ? error.message : String(error)] });
    } finally {
      setBusy(null);
      if (fileInput.current) fileInput.current.value = '';
    }
  };

  // Creating share links is for the person who runs the app, not for every user: the section
  // stays out of sight until the version line is tapped five times in a row.
  const versionTaps = useRef({ count: 0, last: 0 });
  const tapVersion = () => {
    const taps = versionTaps.current;
    const time = Date.now();
    taps.count = time - taps.last < 1500 ? taps.count + 1 : 1;
    taps.last = time;
    if (taps.count < 5) return;
    taps.count = 0;
    setPrefs({ shareUnlocked: !prefs.shareUnlocked });
  };

  /** Loads a meet someone shared through a link. */
  const openShared = async (ref: ShareRef) => {
    if (!meets) return;
    setNotice(null);
    setBusy(tr('shareLoading'));
    try {
      const shared = await unseal(await download(ref.id), ref.key);
      const stored = meets.find((m) => m.id === shared.id);
      const merged = { ...(stored ? mergeMeets([stored, shared]) : shared), importedAt: Date.now() };
      await meetStore.save(merged);
      setMeets([...meets.filter((m) => m.id !== merged.id), merged]);
      setPrefs({ currentMeet: merged.id });
      setSettingsOpen(false);
      setNotice({ kind: 'ok', lines: [tr('shareLoaded', { title: merged.title })] });
    } catch (error) {
      setNotice({ kind: 'error', lines: [shareErrorMessage(error, tr)] });
    } finally {
      setBusy(null);
    }
  };

  // A share link opened in the browser: the reference is in the fragment, which no server sees.
  const openSharedRef = useRef(openShared);
  openSharedRef.current = openShared;
  useEffect(() => {
    if (!meets) return;
    const fromHash = () => {
      const ref = parseShareLink(location.hash);
      if (!ref) return;
      history.replaceState(null, '', location.pathname + location.search);
      void openSharedRef.current(ref);
    };
    fromHash();
    window.addEventListener('hashchange', fromHash);
    return () => window.removeEventListener('hashchange', fromHash);
  }, [meets !== null]);

  // Files handed over by the system: "Share" on Android, "Open with" on desktop.
  const handleFilesRef = useRef(handleFiles);
  handleFilesRef.current = handleFiles;
  useEffect(() => {
    if (!meets) return;
    void (async () => {
      if (!('caches' in window) || !new URLSearchParams(location.search).has('shared')) return;
      history.replaceState(null, '', location.pathname);
      const cache = await caches.open('shared-files');
      const files: File[] = [];
      for (const request of await cache.keys()) {
        const response = await cache.match(request);
        if (response) files.push(new File([await response.blob()], decodeURIComponent(request.url.split('/').pop() ?? 'shared.pdf'), { type: 'application/pdf' }));
        await cache.delete(request);
      }
      await handleFilesRef.current(files);
    })();
    const queue = (window as unknown as { launchQueue?: { setConsumer(cb: (p: { files: { getFile(): Promise<File> }[] }) => void): void } }).launchQueue;
    queue?.setConsumer(async (params) => {
      const files = await Promise.all(params.files.map((h) => h.getFile()));
      await handleFilesRef.current(files);
    });
  }, [meets !== null]);

  const toggleSwimmer = (entry: Entry) => {
    const key = personKey(entry.name);
    const exists = prefs.favorites.some((f) => f.kind === 'swimmer' && f.key === key);
    setPrefs({
      favorites: exists
        ? prefs.favorites.filter((f) => !(f.kind === 'swimmer' && f.key === key))
        : [...prefs.favorites, { kind: 'swimmer', key, label: entry.name }],
    });
  };
  const toggleClub = (key: string, label: string) => {
    const exists = prefs.favorites.some((f) => f.kind === 'club' && f.key === key);
    setPrefs({
      favorites: exists ? prefs.favorites.filter((f) => !(f.kind === 'club' && f.key === key)) : [...prefs.favorites, { kind: 'club', key, label }],
    });
  };
  const removeFavorite = (fav: Favorite) => setPrefs({ favorites: prefs.favorites.filter((f) => f !== fav) });
  const pauseFavorite = (fav: Favorite) => setPrefs({ favorites: prefs.favorites.map((f) => (f === fav ? { ...f, paused: !f.paused } : f)) });

  const setAnchors = (next: Anchor[]) => meet && setPrefs({ anchors: { ...prefs.anchors, [meet.id]: next } });
  const anchorHeat = (eventId: string, heat: number, seconds: number | null) => {
    const others = anchors.filter((a) => !(a.eventId === eventId && a.heat === heat));
    setAnchors(seconds === null ? others : [...others, { eventId, heat, seconds }]);
  };

  const deleteMeet = async () => {
    if (!meet || !meets) return;
    await meetStore.remove(meet.id);
    const { [meet.id]: _removed, ...restAnchors } = prefs.anchors;
    setMeets(meets.filter((m) => m.id !== meet.id));
    setPrefs({ anchors: restAnchors, currentMeet: undefined });
    setConfirmingDelete(false);
    setSettingsOpen(false);
  };

  const dropProps = {
    onDragOver: (e: DragEvent) => {
      e.preventDefault();
      setDragging(true);
    },
    onDragLeave: () => setDragging(false),
    onDrop: (e: DragEvent) => {
      e.preventDefault();
      setDragging(false);
      void handleFiles(e.dataTransfer?.files);
    },
  };

  const fileInputEl = (
    <input ref={fileInput} type="file" accept="application/pdf,.pdf" multiple hidden onChange={(e) => void handleFiles((e.target as HTMLInputElement).files)} />
  );
  const updateEl = updateReady && (
    <div class="banner update" role="status">
      <p>{tr('updateReady')}</p>
      <button type="button" class="primary" onClick={() => location.reload()}>
        {tr('reload')}
      </button>
    </div>
  );
  const noticeEl = (busy || notice) && (
    <div class={`notice ${busy ? 'busy' : notice!.kind}`} role="status">
      {busy ? <p>{busy}</p> : notice!.lines.map((l) => <p>{l}</p>)}
      {!busy && (
        <button type="button" class="icon-button" aria-label={tr('close')} onClick={() => setNotice(null)}>
          ✕
        </button>
      )}
    </div>
  );

  if (meets === null) return <div class="app" />;

  if (!meet) {
    return (
      <div class={`app welcome${dragging ? ' dragging' : ''}`} {...dropProps}>
        {fileInputEl}
        <header class="hero">
          {BRAND_LOGO ? (
            <img class="brand-logo" src={BRAND_LOGO} alt={brand!.name} width="140" height="140" />
          ) : (
            <div class="logo" aria-hidden="true">
              <Waves />
            </div>
          )}
          {brand && !BRAND_LOGO && (
            <p class="brand-mark" title={brand.fullName}>
              {brand.name}
            </p>
          )}
          <h1>{tr('appName')}</h1>
          <p class="tagline">{tr('tagline')}</p>
          {brand && <p class="brand-full">{brand.fullName}</p>}
          {brand && !brand.official && <p class="brand-note">{tr('unofficial')}</p>}
        </header>
        {updateEl}
        {noticeEl}
        <button type="button" class="primary big" onClick={() => fileInput.current?.click()}>
          {tr('importPdf')}
        </button>
        <p class="hint">{tr('dropHint')}</p>
        <p class="hint">{tr('supported')}</p>
        <p class="hint privacy">{tr('privacy')}</p>
        <button type="button" class="secondary" onClick={() => setGuideOpen(true)}>
          <PlayIcon /> {tr('guideOpen')}
        </button>
        <OpenShare tr={tr} onOpen={(ref) => void openShared(ref)} />
        <ImportHelp tr={tr} button={tr('importPdf')} open={detectPlatform() === 'ios'} />
        <LangSwitch lang={lang} onChange={(l) => setPrefs({ lang: l })} />
        {guideOpen && (
          <Modal title={tr('guideTitle')} tr={tr} onClose={() => setGuideOpen(false)}>
            <Guide lang={lang} tr={tr} />
          </Modal>
        )}
      </div>
    );
  }

  const shownFavorites = prefs.favorites.filter((f) => !f.paused);
  const followedStarts = starts.filter((s) => inDay(s.event) && shownFavorites.some((f) => matchesFavorite(s.entry, f)));
  const found = query.trim() ? searchStarts(starts, query).filter((s) => inDay(s.event)) : [];
  const foundSwimmers = new Set(found.filter((s) => !s.entry.relay).map((s) => personKey(s.entry.name))).size;
  const words = normalize(query).split(' ').filter(Boolean);
  const matchedClubs = words.length ? clubs.filter((c) => words.every((w) => ` ${c.key} `.includes(` ${w}`))).slice(0, 4) : [];
  const isClubFollowed = (key: string) => prefs.favorites.some((f) => f.kind === 'club' && f.key === key);

  const renderGroups = (list: Start[], markNext: boolean) => {
    const groups = groupByHeat(list);
    const today = todayIso(now);
    const nextIndex = markNext
      ? groups.findIndex((g) => {
          const t = timingFor(timings, g.event.id, g.heat.number);
          return !!t && !t.relative && t.date === today && t.start + Math.max(t.duration, 60) >= secondsOfDay(now);
        })
      : -1;
    let lastDate: string | undefined;
    return groups.map((g, i) => {
      const header = g.event.date && g.event.date !== lastDate && day === null ? <h2 class="day-title">{dayLabel(g.event.date, lang, true)}</h2> : null;
      lastDate = g.event.date;
      // A break of the programme falling between this card and the previous one.
      const previous = groups[i - 1];
      const between =
        previous && previous.event !== g.event && previous.event.date === g.event.date
          ? meet.events.slice(meet.events.indexOf(previous.event), meet.events.indexOf(g.event)).flatMap((e) => pauses.get(e.id) ?? [])
          : [];
      return (
        <>
          {header}
          {between.map((pause) => (
            <PauseRow pause={pause} tr={tr} />
          ))}
          <HeatCard
            event={g.event}
            heat={g.heat}
            entries={g.entries}
            timing={timingFor(timings, g.event.id, g.heat.number)}
            now={now}
            tr={tr}
            favorites={prefs.favorites}
            next={i === nextIndex}
            onToggle={toggleSwimmer}
            onOpen={() => setSheet({ eventId: g.event.id, heat: g.heat.number })}
          />
        </>
      );
    });
  };

  const sheetEvent = sheet && meet.events.find((e) => e.id === sheet.eventId);
  const sheetHeat = sheetEvent?.heats.find((h) => h.number === sheet!.heat);

  return (
    <div class={`app${dragging ? ' dragging' : ''}`} {...dropProps}>
      {fileInputEl}
      <header class="topbar">
        {BRAND_LOGO && <img class="brand-logo small" src={BRAND_LOGO} alt={brand!.name} title={brand!.fullName} width="44" height="44" />}
        <div class="meet">
          {brand && !BRAND_LOGO && (
            <p class="brand-eyebrow" title={brand.fullName}>
              {brand.name}
            </p>
          )}
          {meets.length > 1 ? (
            <select class="meet-select" aria-label={tr('meets')} value={meet.id} onChange={(e) => setPrefs({ currentMeet: (e.target as HTMLSelectElement).value })}>
              {meets.map((m) => (
                <option value={m.id}>{m.title}</option>
              ))}
            </select>
          ) : (
            <h1>{meet.title}</h1>
          )}
          {meet.place && <p class="place">{meet.place}</p>}
        </div>
        <button type="button" class="icon-button" aria-label={tr('addPdf')} title={tr('addPdf')} onClick={() => fileInput.current?.click()}>
          <PlusIcon />
        </button>
        <button type="button" class="icon-button" aria-label={tr('settings')} title={tr('settings')} onClick={() => setSettingsOpen(true)}>
          <GearIcon />
        </button>
      </header>

      {updateEl}
      {noticeEl}

      {days.length > 1 && (
        <nav class="days" aria-label={tr('allDays')}>
          <button type="button" class={day === null ? 'on' : ''} onClick={() => setDay(null)}>
            {tr('allDays')}
          </button>
          {days.map((d) => (
            <button type="button" class={day === d ? 'on' : ''} onClick={() => setDay(d)}>
              {dayLabel(d, lang)}
            </button>
          ))}
        </nav>
      )}

      <nav class="tabs" role="tablist">
        {(['followed', 'search', 'programme'] as Tab[]).map((t) => (
          <button type="button" role="tab" aria-selected={tab === t} class={tab === t ? 'on' : ''} onClick={() => setTab(t)}>
            {tr(t === 'followed' ? 'tabFollowed' : t === 'search' ? 'tabSearch' : 'tabProgramme')}
            {t === 'followed' && prefs.favorites.length > 0 && (
              <span class="count">{shownFavorites.length === prefs.favorites.length ? prefs.favorites.length : `${shownFavorites.length}/${prefs.favorites.length}`}</span>
            )}
          </button>
        ))}
      </nav>

      <DayBanners
        meet={meet}
        days={day === null ? days : [day]}
        timings={timings}
        anchors={anchors}
        lang={lang}
        tr={tr}
        turnover={prefs.turnover}
        onAnchor={anchorHeat}
        onReset={(date) => setAnchors(anchors.filter((a) => meet.events.find((e) => e.id === a.eventId)?.date !== date))}
      />

      <main>
        {tab === 'followed' && (
          <section>
            {prefs.favorites.length === 0 ? (
              <div class="empty">
                <h2>{tr('noFollowed')}</h2>
                <p>{tr('noFollowedHint')}</p>
                <button type="button" class="primary" onClick={() => setTab('search')}>
                  {tr('goSearch')}
                </button>
              </div>
            ) : (
              <>
                <ul class="chips">
                  {prefs.favorites.map((f) => (
                    <li class={`chip${f.paused ? ' paused' : ''}${starts.some((s) => matchesFavorite(s.entry, f)) ? '' : ' absent'}`}>
                      <button
                        type="button"
                        class="chip-toggle"
                        aria-pressed={!f.paused}
                        title={tr(f.paused ? 'resumeFollow' : 'pauseFollow', { name: f.label })}
                        onClick={() => pauseFavorite(f)}
                      >
                        <span class="chip-kind" aria-hidden="true">{f.kind === 'club' ? '⚑' : f.paused ? '☆' : '★'}</span>
                        {f.label}
                      </button>
                      <button type="button" class="chip-remove" aria-label={`${tr('unfollow')} ${f.label}`} onClick={() => removeFavorite(f)}>
                        ✕
                      </button>
                    </li>
                  ))}
                </ul>
                {prefs.favorites.length > 1 && <p class="chips-hint">{tr('followHint')}</p>}
                {shownFavorites.length === 0 ? (
                  <p class="empty">{tr('allPaused')}</p>
                ) : followedStarts.length === 0 ? (
                  <p class="empty">{tr('followedNotHere')}</p>
                ) : (
                  renderGroups(followedStarts, true)
                )}
              </>
            )}
          </section>
        )}

        {tab === 'search' && (
          <section>
            <div class="search">
              <input
                type="search"
                value={query}
                placeholder={tr('searchPlaceholder')}
                aria-label={tr('searchPlaceholder')}
                autocomplete="off"
                autocapitalize="off"
                spellcheck={false}
                onInput={(e) => setQuery((e.target as HTMLInputElement).value)}
              />
              {query && (
                <button type="button" class="icon-button" aria-label={tr('clear')} onClick={() => setQuery('')}>
                  ✕
                </button>
              )}
            </div>
            {query.trim() === '' ? (
              <>
                <h2 class="section-title">
                  {tr('clubs')} <span class="muted">· {tr('clubsHint')}</span>
                </h2>
                <ul class="club-list">
                  {clubs.map((c) => (
                    <li>
                      <button type="button" class="club-row" onClick={() => setQuery(c.label)}>
                        <span>{c.label}</span>
                        <span class="muted">{tr('swimmersCount', { n: c.swimmers })}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <>
                {matchedClubs.length > 0 && (
                  <ul class="chips">
                    {matchedClubs.map((c) => (
                      <li>
                        <button type="button" class={`chip follow${isClubFollowed(c.key) ? ' on' : ''}`} aria-pressed={isClubFollowed(c.key)} onClick={() => toggleClub(c.key, c.label)}>
                          {isClubFollowed(c.key) ? '★' : '☆'} {tr('followClub', { club: c.label })}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                {found.length === 0 ? (
                  <p class="empty">{tr('noResults', { query: query.trim() })}</p>
                ) : (
                  <>
                    <p class="result-count">
                      {[tr('startsCount', { n: found.length }), foundSwimmers > 0 && tr('swimmersCount', { n: foundSwimmers })].filter(Boolean).join(' · ')}
                    </p>
                    {renderGroups(found, false)}
                  </>
                )}
              </>
            )}
          </section>
        )}

        {tab === 'programme' && (
          <section>
            {meet.events.filter(inDay).map((event, i, list) => (
              <>
                {day === null && event.date && event.date !== list[i - 1]?.date && <h2 class="day-title">{dayLabel(event.date, lang, true)}</h2>}
                <EventRow
                  key={event.id}
                  event={event}
                  timings={timings}
                  now={now}
                  tr={tr}
                  favorites={prefs.favorites}
                  onToggle={toggleSwimmer}
                  onOpen={(heat) => setSheet({ eventId: event.id, heat })}
                />
                {pauses.has(event.id) && <PauseRow pause={pauses.get(event.id)!} tr={tr} />}
              </>
            ))}
          </section>
        )}
        <p class="legend">{tr('legend')}</p>
      </main>

      {sheetEvent && sheetHeat && (
        <HeatSheet
          event={sheetEvent}
          heat={sheetHeat}
          timing={timingFor(timings, sheetEvent.id, sheetHeat.number)}
          anchored={anchors.some((a) => a.eventId === sheetEvent.id && a.heat === sheetHeat.number)}
          now={now}
          tr={tr}
          favorites={prefs.favorites}
          highlight={(entry) => prefs.favorites.some((f) => matchesFavorite(entry, f))}
          onToggle={toggleSwimmer}
          onAnchor={(seconds) => anchorHeat(sheetEvent.id, sheetHeat.number, seconds)}
          onClose={() => setSheet(null)}
        />
      )}

      {guideOpen && (
        <Modal title={tr('guideTitle')} tr={tr} onClose={() => setGuideOpen(false)}>
          <Guide lang={lang} tr={tr} />
        </Modal>
      )}

      {settingsOpen && (
        <Modal
          title={tr('settings')}
          tr={tr}
          onClose={() => {
            setSettingsOpen(false);
            setConfirmingDelete(false);
          }}
        >
          <div class="field">
            <span class="field-label">{tr('language')}</span>
            <LangSwitch lang={lang} onChange={(l) => setPrefs({ lang: l })} />
          </div>
          <div class="field">
            <label class="field-label" for="turnover">
              {tr('turnover')}
            </label>
            <select id="turnover" value={String(prefs.turnover)} onChange={(e) => setPrefs({ turnover: Number((e.target as HTMLSelectElement).value) })}>
              {[30, 45, 60, 75, 90, 120].map((n) => (
                <option value={String(n)}>{tr('seconds', { n })}</option>
              ))}
            </select>
            <p class="muted small">{tr('turnoverHelp')}</p>
          </div>
          <button
            type="button"
            class="secondary"
            onClick={() => {
              setSettingsOpen(false);
              setGuideOpen(true);
            }}
          >
            <PlayIcon /> {tr('guideOpen')}
          </button>
          {prefs.shareUnlocked && <SharePanel meet={meet} prefs={prefs} setPrefs={setPrefs} tr={tr} />}
          <OpenShare tr={tr} onOpen={(ref) => void openShared(ref)} />
          <ImportHelp tr={tr} button={tr('addPdf')} />
          <p class="muted small">{tr(prefs.shareUnlocked ? 'privacyShare' : 'privacy')}</p>
          {brand && !brand.official && <p class="muted small">{tr('unofficial')}</p>}
          <p class="muted small version" onClick={tapVersion}>
            {tr('version', { version: versionLabel(lang) })}
          </p>
          {confirmingDelete ? (
            <div class="confirm" role="alertdialog" aria-label={tr('deleteMeet')}>
              <p>{tr('confirmDelete', { title: meet.title })}</p>
              <div class="confirm-actions">
                <button type="button" class="danger solid" onClick={() => void deleteMeet()}>
                  {tr('deleteConfirm')}
                </button>
                <button type="button" class="secondary" onClick={() => setConfirmingDelete(false)}>
                  {tr('cancel')}
                </button>
              </div>
            </div>
          ) : (
            <button type="button" class="danger" onClick={() => setConfirmingDelete(true)}>
              {tr('deleteMeet')}
            </button>
          )}
        </Modal>
      )}
    </div>
  );
}

type Platform = 'ios' | 'android' | 'other';

function detectPlatform(): Platform {
  const ua = navigator.userAgent;
  // iPadOS presents itself as a Mac, but a Mac has no touch screen.
  if (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return 'ios';
  return /Android/.test(ua) ? 'android' : 'other';
}

/** Installing only makes sense from a browser tab: not when installed already, nor inside another page. */
function canInstall(): boolean {
  const standalone = window.matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
  return !standalone && window.self === window.top;
}

/** A translated sentence with the iOS share glyph in place of "{share}". */
function WithShareIcon({ text }: { text: string }) {
  const [before, after] = text.split('{share}');
  if (after === undefined) return <>{before}</>;
  // Keep the punctuation that follows the icon on the same line as the icon.
  const glued = /^[,.;:]?/.exec(after)![0];
  return (
    <>
      {before}
      <span class="nowrap">
        <ShareIcon />
        {glued}
      </span>
      {after.slice(glued.length)}
    </>
  );
}

/** How to get a PDF received in a mail or messaging app into this app, per platform. */
function ImportHelp({ tr, button, open }: { tr: Translate; button: string; open?: boolean }) {
  const platform = detectPlatform();
  const both = platform === 'other';
  const embedded = window.self !== window.top;
  return (
    <details class="help" open={open}>
      <summary>{tr('helpTitle')}</summary>
      {platform !== 'android' && (
        <>
          {both && <h3>{tr('helpIosTitle')}</h3>}
          <ol>
            <li>
              <WithShareIcon text={tr('helpIos1')} />
            </li>
            <li>{tr('helpIos2', { button })}</li>
            <li>{tr('helpIos3')}</li>
          </ol>
          {canInstall() && (
            <p class="muted small">
              <WithShareIcon text={tr('helpIosInstall')} />
            </p>
          )}
        </>
      )}
      {platform !== 'ios' && (
        <>
          {both && <h3>{tr('helpAndroidTitle')}</h3>}
          <ol>
            {canInstall() && <li>{tr('helpAndroid1')}</li>}
            {!embedded && <li>{tr('helpAndroid2')}</li>}
            <li>{tr('helpAndroidPick', { button })}</li>
          </ol>
        </>
      )}
    </details>
  );
}

function LangSwitch({ lang, onChange }: { lang: Lang; onChange: (l: Lang) => void }) {
  return (
    <div class="segmented" role="group">
      {LANGS.map((l) => (
        <button type="button" class={l === lang ? 'on' : ''} aria-pressed={l === lang} onClick={() => onChange(l)}>
          {l.toUpperCase()}
        </button>
      ))}
    </div>
  );
}

interface DayBannersProps {
  meet: Meet;
  days: string[];
  timings: Map<string, HeatTiming>;
  anchors: Anchor[];
  lang: Lang;
  tr: Translate;
  turnover: number;
  onAnchor: (eventId: string, heat: number, seconds: number | null) => void;
  onReset: (date: string) => void;
}

/** Per day: asks for the first start when the document has no times, or reports the applied delay. */
function DayBanners({ meet, days, timings, anchors, lang, tr, turnover, onAnchor, onReset }: DayBannersProps) {
  return (
    <>
      {days.map((date) => {
        const events = meet.events.filter((e) => e.date === date);
        const first = events.map((e) => ({ e, d: heatDurations(e, { turnover })[0] })).find((x) => x.d);
        if (!first) return null;
        const firstTiming = timings.get(heatKey(first.e.id, first.d.heat));
        if (firstTiming?.relative) {
          return <FirstStartForm label={tr('noClock', { day: dayLabel(date, lang, true) })} tr={tr} onSubmit={(s) => onAnchor(first.e.id, first.d.heat, s)} />;
        }
        const dayAnchors = anchors.filter((a) => events.some((e) => e.id === a.eventId));
        if (dayAnchors.length === 0) return null;
        // The delay in force is the one of the latest anchored heat of the day.
        const latest = dayAnchors
          .map((a) => ({ a, t: timings.get(heatKey(a.eventId, a.heat)) }))
          .filter((x): x is { a: Anchor; t: HeatTiming } => !!x.t)
          .sort((x, y) => y.t.start - x.t.start)[0];
        const outlook = latest && delayOutlook(meet, timings, latest.a.eventId, latest.a.heat);
        return (
          <div class="banner">
            <p>
              {days.length > 1 && <strong>{dayLabel(date, lang)} · </strong>}
              {delayMessage(outlook, tr)}
            </p>
            <button type="button" class="link" onClick={() => onReset(date)}>
              {tr('resetAnchors')}
            </button>
          </div>
        );
      })}
    </>
  );
}

/** Says how far the observed delay carries: to the end of the day, or to a break that absorbs it. */
function delayMessage(outlook: ReturnType<typeof delayOutlook>, tr: Translate): string {
  const minutes = Math.round((outlook?.delay ?? 0) / 60);
  if (!outlook || minutes === 0) return tr('delayNone');
  const { pause } = outlook;
  const rest = pause ? Math.round(pause.rest / 60) : 0;
  const times: Record<string, string> = pause ? { pause: clock(pause.start), resume: clock(pause.end) } : {};
  if (minutes > 0) {
    if (!pause) return tr('delayLateEnd', { n: minutes });
    return rest > 0 ? tr('delayLatePartial', { n: minutes, rest, ...times }) : tr('delayLateBreak', { n: minutes, ...times });
  }
  return pause && rest === 0 ? tr('delayEarlyBreak', { n: -minutes, ...times }) : tr('delayEarlyEnd', { n: -minutes });
}

function PauseRow({ pause, tr }: { pause: Pause; tr: Translate }) {
  return <p class="pause-row">{tr('pause', { from: clock(pause.start), to: clock(pause.end) })}</p>;
}

function FirstStartForm({ label, tr, onSubmit }: { label: string; tr: Translate; onSubmit: (seconds: number) => void }) {
  const [value, setValue] = useState('09:00');
  return (
    <form
      class="banner ask"
      onSubmit={(e) => {
        e.preventDefault();
        const s = toSeconds(value);
        if (s !== undefined) onSubmit(s);
      }}
    >
      <p>{label}</p>
      <label>
        <span class="visually-hidden">{tr('firstStart')}</span>
        <input type="time" value={value} required onInput={(e) => setValue((e.target as HTMLInputElement).value)} />
      </label>
      <button type="submit" class="primary">
        {tr('setTime')}
      </button>
    </form>
  );
}

interface EventRowProps {
  event: SwimEvent;
  timings: Map<string, HeatTiming>;
  now: Date;
  tr: Translate;
  favorites: Favorite[];
  onToggle: (entry: Entry) => void;
  onOpen: (heat: number) => void;
}

function EventRow({ event, timings, now, tr, favorites, onToggle, onOpen }: EventRowProps) {
  const [open, setOpen] = useState(false);
  const heats = event.heats.filter((h) => h.entries.length > 0);
  const entries = heats.reduce((n, h) => n + h.entries.length, 0);
  const timing = timingFor(timings, event.id, heats[0]?.number ?? 1);
  const drawn = heats.filter((h) => h.number > 0).length;
  return (
    <article class={`card event-row${open ? ' open' : ''}`}>
      <button type="button" class="heat-head" aria-expanded={open} disabled={heats.length === 0} onClick={() => setOpen(!open)}>
        <TimeBadge timing={timing} now={now} tr={tr} />
        <span class="what">
          <EventTitle event={event} />
          <span class="heat-label">
            {[
              eventDetails(event),
              ...(heats.length === 0 ? [tr('noEntries')] : [drawn > 0 ? tr('heatsCount', { n: drawn }) : tr('heatTbd'), tr('entriesCount', { n: entries })]),
            ]
              .filter(Boolean)
              .join(' · ')}
          </span>
        </span>
        {heats.length > 0 && <span class={`chevron${open ? ' down' : ''}`} aria-hidden="true">›</span>}
      </button>
      {open && <YearBestTable event={event} tr={tr} highlight={(entry) => favorites.some((f) => matchesFavorite(entry, f))} />}
      {open &&
        heats.map((heat) => (
          <div class="sub-heat">
            <button type="button" class="sub-heat-head" onClick={() => onOpen(heat.number)}>
              <TimeBadge timing={timingFor(timings, event.id, heat.number)} now={now} tr={tr} />
              <span class="heat-label">{heatLabel(heat, tr)}</span>
              <span class="chevron" aria-hidden="true">›</span>
            </button>
            <ul class="entries">
              {heat.entries.map((entry) => (
                <EntryRow entry={entry} tr={tr} favorites={favorites} highlighted={favorites.some((f) => matchesFavorite(entry, f))} onToggle={onToggle} />
              ))}
            </ul>
          </div>
        ))}
    </article>
  );
}

interface HeatSheetProps {
  event: SwimEvent;
  heat: Heat;
  timing: HeatTiming | undefined;
  anchored: boolean;
  now: Date;
  tr: Translate;
  favorites: Favorite[];
  highlight: (entry: Entry) => boolean;
  onToggle: (entry: Entry) => void;
  onAnchor: (seconds: number | null) => void;
  onClose: () => void;
}

function HeatSheet({ event, heat, timing, anchored, now, tr, favorites, highlight, onToggle, onAnchor, onClose }: HeatSheetProps) {
  const [value, setValue] = useState(() => (timing && !timing.relative ? toInputValue(timing.start) : toInputValue(secondsOfDay(new Date()))));
  return (
    <Modal title={`${event.number} · ${event.title}`} tr={tr} onClose={onClose}>
      <div class="sheet-head">
        <TimeBadge timing={timing} now={now} tr={tr} />
        <span class="heat-label">{[heatLabel(heat, tr), eventDetails(event)].filter(Boolean).join(' · ')}</span>
      </div>
      <ul class="entries">
        {heat.entries.map((entry) => (
          <EntryRow entry={entry} tr={tr} favorites={favorites} highlighted={highlight(entry)} onToggle={onToggle} />
        ))}
      </ul>
      <YearBestTable event={event} tr={tr} highlight={highlight} />
      <div class="sync">
        <h3>{tr('syncTitle')}</h3>
        <p class="muted small">{tr('syncHelp')}</p>
        <div class="sync-actions">
          <button type="button" class="primary" onClick={() => onAnchor(secondsOfDay(new Date()))}>
            {tr('startsNow')}
          </button>
          <form
            class="inline"
            onSubmit={(e) => {
              e.preventDefault();
              const s = toSeconds(value);
              if (s !== undefined) onAnchor(s);
            }}
          >
            <input type="time" value={value} required aria-label={tr('syncTitle')} onInput={(e) => setValue((e.target as HTMLInputElement).value)} />
            <button type="submit">{tr('setTime')}</button>
          </form>
        </div>
        {anchored && (
          <button type="button" class="link" onClick={() => onAnchor(null)}>
            {tr('removeAnchor')}
          </button>
        )}
      </div>
    </Modal>
  );
}

function Modal({ title, tr, onClose, children }: { title: string; tr: Translate; onClose: () => void; children: preact.ComponentChildren }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div class="overlay" onClick={onClose}>
      <div class="modal" role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <header class="modal-head">
          <h2>{title}</h2>
          <button type="button" class="icon-button" aria-label={tr('close')} onClick={onClose}>
            ✕
          </button>
        </header>
        <div class="modal-body">{children}</div>
      </div>
    </div>
  );
}

const iconProps = { width: 22, height: 22, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': true } as const;

function PlusIcon() {
  return (
    <svg {...iconProps}>
      <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
      <path d="M14 3v5h5M12 11v6M9 14h6" />
    </svg>
  );
}

function PlayIcon() {
  return (
    <svg class="inline-icon" {...iconProps} width={18} height={18}>
      <circle cx="12" cy="12" r="9" />
      <path d="M10 8.5v7l6-3.5z" fill="currentColor" />
    </svg>
  );
}

function ShareIcon() {
  return (
    <svg class="inline-icon" {...iconProps} width={16} height={16}>
      <path d="M12 15V3M8 7l4-4 4 4M6 11H5a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-8a1 1 0 0 0-1-1h-1" />
    </svg>
  );
}

function GearIcon() {
  return (
    <svg {...iconProps}>
      <path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0" />
      <circle cx="16" cy="6" r="2" />
      <circle cx="10" cy="12" r="2" />
      <circle cx="18" cy="18" r="2" />
    </svg>
  );
}

function Waves() {
  return (
    <svg width="64" height="64" viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round">
      <path d="M8 24c6-6 10-6 16 0s10 6 16 0 10-6 16 0" />
      <path d="M8 38c6-6 10-6 16 0s10 6 16 0 10-6 16 0" opacity="0.6" />
      <path d="M8 52c6-6 10-6 16 0s10 6 16 0 10-6 16 0" opacity="0.3" />
    </svg>
  );
}
