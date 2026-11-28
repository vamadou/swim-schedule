/**
 * An entirely invented swimming meet, laid out like a Splash Meet Manager start list.
 * Used to record the help video: no real swimmer, club or result appears in it.
 */
const GIRLS = ['Inès', 'Lola', 'Zoé', 'Jade', 'Lina', 'Nora', 'Elsa', 'Maya', 'Romy', 'Anaïs', 'Clara', 'Lucie', 'Margot', 'Salomé', 'Iris', 'Alix', 'Louna', 'Éva', 'Manon', 'Chloé', 'Léna', 'Yasmine', 'Ambre', 'Capucine', 'Élise', 'Flore', 'Jeanne', 'Mila', 'Nina', 'Olivia', 'Rose', 'Sarah', 'Thaïs', 'Victoire', 'Agathe', 'Céleste'];
const BOYS = ['Léo', 'Hugo', 'Tom', 'Noah', 'Sacha', 'Malo', 'Nathan', 'Théo', 'Arthur', 'Jules', 'Louis', 'Gabin', 'Milan', 'Oscar', 'Paul', 'Robin', 'Simon', 'Timéo', 'Victor', 'Yanis', 'Axel', 'Basile', 'Côme', 'Émile'];
const SURNAMES = ['DUPONT', 'MARTINET', 'PETITJEAN', 'LEROYER', 'MOREAUX', 'COLLINET', 'LAMBERTY', 'DUBOISSON', 'RENARDIER', 'MARCHALLE', 'GERARDIN', 'LEJEUNET', 'HUBERTY', 'NOELLET', 'BODARTE', 'FONTAINIER', 'CHARLIERS', 'DETHIERRY', 'PIRARDEL', 'GREGOIRET', 'WAUTERSON', 'CLAESSENET', 'HENRARDY', 'JACQUETTE', 'LEMAIRET', 'MATHIEUX', 'DELVAUXEL', 'ROUSSELET', 'BERTRANDY', 'VINCENTEL'];
const CLUBS = ['Castors Natation', 'Les Otaries', 'Club des Tritons', 'Aqua Vesdre', 'Nageurs du Condroz', 'Dauphins du Lac'];

/** Small deterministic generator: the same meet every time. */
function random(seed) {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}

/** Seconds per 50 m for a 12-year-old, by stroke. */
const PACE = { Libre: 37, Dos: 42, Brasse: 47, '4 nages': 44 };
const EVENTS = [
  { day: 0, gender: 'F', title: 'Dames, 200m Brasse', distance: 200, stroke: 'Brasse', entrants: 16 },
  { day: 0, gender: 'M', title: 'Messieurs, 200m Brasse', distance: 200, stroke: 'Brasse', entrants: 11 },
  { day: 0, gender: 'F', title: 'Dames, 50m Libre', distance: 50, stroke: 'Libre', entrants: 23 },
  { day: 0, gender: 'M', title: 'Messieurs, 50m Libre', distance: 50, stroke: 'Libre', entrants: 17 },
  { day: 0, gender: 'F', title: 'Dames, 100m Dos', distance: 100, stroke: 'Dos', entrants: 17, pauseBefore: 30 },
  { day: 0, gender: 'M', title: 'Messieurs, 100m Dos', distance: 100, stroke: 'Dos', entrants: 12 },
  { day: 1, gender: 'F', title: 'Dames, 100m Brasse', distance: 100, stroke: 'Brasse', entrants: 18 },
  { day: 1, gender: 'M', title: 'Messieurs, 100m Libre', distance: 100, stroke: 'Libre', entrants: 16 },
  { day: 1, gender: 'F', title: 'Dames, 200m 4 nages', distance: 200, stroke: '4 nages', entrants: 12 },
  { day: 1, gender: 'F', title: 'Dames, 100m Libre', distance: 100, stroke: 'Libre', entrants: 22 },
];
const LANES = 6;
const LANE_ORDER = [3, 4, 2, 5, 1, 6];
const DAYS = ['12-12-26', '13-12-26'];
const START = [9 * 60, 9 * 60 + 30];

/** The swimmer the video follows: always entered, with a middling time. */
const HERO = { name: 'VAN DEN BERG, Inès', yob: 12, club: CLUBS[0], gender: 'F', level: 0.97 };

function formatTime(seconds) {
  const h = Math.round(seconds * 100);
  const m = Math.floor(h / 6000);
  const rest = ((h % 6000) / 100).toFixed(2);
  return m ? `${m}:${rest.padStart(5, '0')}` : rest;
}

function buildMeet() {
  const rnd = random(20261212);
  const swimmers = [HERO];
  const used = new Set();
  for (const [gender, names] of [['F', GIRLS], ['M', BOYS]]) {
    for (const first of names) {
      if (first === 'Inès') continue;
      let surname;
      do surname = SURNAMES[Math.floor(rnd() * SURNAMES.length)];
      while (used.has(surname + first));
      used.add(surname + first);
      const yob = 10 + Math.floor(rnd() * 4);
      // Older swimmers are a little faster; everyone has their own level.
      const level = 0.86 + (yob - 10) * 0.045 + rnd() * 0.16;
      swimmers.push({ name: `${surname}, ${first}`, yob, club: CLUBS[Math.floor(rnd() * CLUBS.length)], gender, level });
    }
  }

  const clock = [...START];
  return {
    title: 'Meeting des Castors 2026',
    place: 'Namur, 12- - 13-12-2026',
    events: EVENTS.map((e, i) => {
      const pool = swimmers.filter((s) => s.gender === e.gender && s !== HERO).sort(() => rnd() - 0.5);
      const entrants = (e.gender === HERO.gender ? [HERO] : []).concat(pool).slice(0, e.entrants);
      const entries = entrants.map((s) => {
        const noTime = s !== HERO && rnd() < 0.08;
        const seconds = (PACE[e.stroke] * e.distance) / 50 * s.level * (0.97 + rnd() * 0.06) * (e.distance >= 200 ? 1.06 : 1);
        return { ...s, seconds: noTime ? Infinity : Math.round(seconds * 100) / 100 };
      });
      // Slowest heat first; the fastest swimmers of a heat in the middle lanes.
      entries.sort((a, b) => b.seconds - a.seconds);
      const heatCount = Math.ceil(entries.length / LANES);
      const first = entries.length - (heatCount - 1) * LANES;
      const heats = [];
      for (let h = 0, at = 0; h < heatCount; h++) {
        const size = h === 0 ? first : LANES;
        const group = entries.slice(at, at + size).sort((a, b) => a.seconds - b.seconds);
        at += size;
        heats.push(group.map((s, k) => ({ ...s, lane: LANE_ORDER[k], time: s.seconds === Infinity ? 'NT' : formatTime(s.seconds) })).sort((a, b) => a.lane - b.lane));
      }
      // A break in the programme: the next event starts later than the previous one ends.
      clock[e.day] += e.pauseBefore || 0;
      const time = clock[e.day];
      const duration = heats.reduce((sum, heat) => sum + Math.max(...heat.map((s) => (s.seconds === Infinity ? 0 : s.seconds))) + 55, 0);
      clock[e.day] = Math.ceil((time + duration / 60) / 5) * 5;
      return { number: i + 1, title: e.title, age: '10 ans et plus', date: DAYS[e.day], time: `${Math.floor(time / 60)}:${String(time % 60).padStart(2, '0')}`, heats };
    }),
  };
}

/** The meet as HTML pages that print to a PDF with one positioned text run per cell. */
function toHtml(meet) {
  const PAGE_HEIGHT = 842;
  const pages = [];
  let lines = [];
  let y = 0;
  const cell = (text, style) => `<span style="top:${y}pt;${style}">${text.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</span>`;
  const newPage = (page) => {
    if (lines.length) pages.push(lines.join(''));
    lines = [];
    y = 50;
    lines.push(cell(meet.title, 'left:0;width:595pt;text-align:center'));
    y += 12;
    lines.push(cell(meet.place, 'left:0;width:595pt;text-align:center'));
    y += 30;
    const footerY = y;
    y = PAGE_HEIGHT - 45;
    lines.push(cell('Splash Meet Manager, 11.00000', 'left:43pt;font-size:7pt'), cell('Registered to Castors Natation', 'left:250pt;font-size:7pt'), cell(`10-12-26 20:00 - Page ${page}`, 'left:470pt;font-size:7pt'));
    y = footerY;
  };
  let page = 1;
  newPage(page);
  for (const event of meet.events) {
    const height = 44 + event.heats.reduce((sum, heat) => sum + 26 + heat.length * 13, 0);
    if (y + height > PAGE_HEIGHT - 60) newPage(++page);
    lines.push(cell(`Epreuve ${event.number}`, 'left:43pt'), cell(event.title, 'left:200pt;width:200pt;text-align:center'), cell(event.age, 'right:43pt'));
    y += 12;
    lines.push(cell(`${event.date} - ${event.time}`, 'left:43pt'), cell('Liste des séries', 'right:43pt'));
    y += 22;
    lines.push(cell('AN', 'left:242pt;font-size:8pt'));
    y += 14;
    event.heats.forEach((heat, h) => {
      lines.push(cell(`Série ${h + 1} de ${event.heats.length}`, 'left:43pt'));
      y += 15;
      for (const s of heat) {
        lines.push(cell(`${s.lane} ${s.name}`, 'left:58pt'), cell(String(s.yob), 'left:242pt'), cell(s.club, 'left:267pt'), cell(s.time, 'right:47pt'));
        y += 13;
      }
      y += 11;
    });
    y += 10;
  }
  pages.push(lines.join(''));
  return `<!doctype html><meta charset="utf-8"><style>
    @page { size: 595pt 842pt; margin: 0 }
    body { margin: 0; font: 10pt Helvetica, Arial, sans-serif }
    .page { position: relative; width: 595pt; height: 836pt; overflow: hidden; page-break-after: always }
    .page:last-child { page-break-after: auto }
    span { position: absolute; white-space: nowrap }
  </style>${pages.map((p) => `<div class="page">${p}</div>`).join('')}`;
}

module.exports = { buildMeet, toHtml, HERO };
