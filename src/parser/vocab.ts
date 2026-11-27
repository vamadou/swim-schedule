import type { Gender, Stroke } from './types';

/** Words that introduce an event header in Splash Meet Manager exports (FR / NL / EN / DE). */
const EVENT_WORD = '(?:Programmanr\\.?|Programmanummer|Epreuve|Épreuve|Event|Wedstrijd|Wettkampf)';
export const EVENT_RE = new RegExp(`^${EVENT_WORD}(?:\\s*/\\s*${EVENT_WORD})*\\s*(\\d+)\\b\\s*(.*)$`, 'i');

const HEAT_WORD = '(?:Série|Serie|Reeks|Heat|Lauf)';
export const HEAT_RE = new RegExp(
  `^${HEAT_WORD}(?:\\s*/\\s*${HEAT_WORD})*\\s+(\\d+)(?:\\s*(?:de|van|of|von|sur|/)\\s*(\\d+))?$`,
  'i',
);
/** Finals are printed with a label instead of "Heat x of y". */
export const FINAL_RE = /^(?:Finales?|Final|Swim-?off|Barrage|Afzwemmen)(?:\s+[A-D])?$/i;

export const DATE_RE = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})(?:\s*-\s*(\d{1,2})[:hu.](\d{2}))?$/;
/** "1 - Day 1 Heats", "2 - Session 2"... */
export const SESSION_RE = /^(\d{1,2})\s+-\s+(\S.*)$/;
export const FOOTER_RE = /Splash Meet Manager|^Registered to\b|\b(?:Page|pagina|Seite)\s+\d+$/i;

export const NO_TIME_RE = /^(?:NT|N\.T\.|ST|GT|-)$/i;
export const SWIM_TIME_RE = /^(?:\d{1,2}:)?(?:\d{1,2}:)?\d{1,2}[.,]\d{1,2}$/;

/** Flags Splash prints in place of the lane / rank number. */
export const STATUS_RE = /^(AFGEM|FORF|FORFAIT|WDR|WD|DNS|RJC|EXH|HC|BM|SCR|DSQ)\b\.?\s+(\S.*)$/;

const LIST_TYPES: [RegExp, 'heats' | 'entries'][] = [
  [/liste des s[ée]ries|startlijst|start ?list|liste de d[ée]part|meldeergebnis|startliste/i, 'heats'],
  [/inschrijflijst|entry ?list|liste des (?:engag[ée]s|inscriptions|inscrits)|deelnemerslijst|meldeliste/i, 'entries'],
];

export function parseListType(text: string): { listType?: 'heats' | 'entries'; round?: string } {
  for (const [re, listType] of LIST_TYPES) {
    const m = re.exec(text);
    if (m) {
      const round = (text.slice(0, m.index) + ' ' + text.slice(m.index + m[0].length)).trim();
      return { listType, round: round || undefined };
    }
  }
  return {};
}

const GENDERS: [RegExp, Gender][] = [
  [/^(?:messieurs|hommes|gar[cç]ons|heren|jongens|mannen|men|boys|herren|m[äa]nner)$/i, 'M'],
  [/^(?:dames|femmes|filles|meisjes|vrouwen|women|girls|ladies|damen|frauen)$/i, 'F'],
  [/^(?:mixte|mixed|gemengd|mix|tous|open)$/i, 'X'],
];

const STROKES: [RegExp, Stroke][] = [
  // Medley first: "4 nages" must not be read as a relay, "wisselslag" contains "slag".
  [/4\s*nages|quatre nages|wisselslag|medley|lagen/i, 'medley'],
  [/dos|rugslag|rugcrawl|backstroke|back|r[üu]cken/i, 'back'],
  [/brasse|schoolslag|breaststroke|breast|brust/i, 'breast'],
  [/papillon|vlinderslag|vlinder|butterfly|fly|schmetterling/i, 'fly'],
  [/libre|vrije slag|vrij|freestyle|free|crawl|freistil/i, 'free'],
];

export interface EventTitle {
  gender?: Gender;
  distance?: number;
  relayLegs?: number;
  stroke?: Stroke;
}

/** Extracts gender / distance / stroke from "Heren/Messieurs, 4 x 100m wisselslag/4 nages". */
export function parseEventTitle(title: string): EventTitle {
  const out: EventTitle = {};
  const comma = title.indexOf(',');
  if (comma > 0) {
    for (const word of title.slice(0, comma).split('/')) {
      const g = GENDERS.find(([re]) => re.test(word.trim()));
      if (g) {
        out.gender = g[1];
        break;
      }
    }
  }
  const body = comma > 0 ? title.slice(comma + 1) : title;
  const dist = /(?:(\d{1,2})\s*[x×*]\s*)?(\d{2,4})\s*m\b/i.exec(body);
  if (dist) {
    if (dist[1]) out.relayLegs = Number(dist[1]);
    out.distance = Number(dist[2]);
  }
  const s = STROKES.find(([re]) => re.test(body));
  if (s) out.stroke = s[1];
  return out;
}

/** Parses "1:02.34", "32.5", "18:00.00" or "1:02:03.45" into seconds. */
export function parseSwimTime(text: string): number | undefined {
  const t = text.trim();
  if (!SWIM_TIME_RE.test(t)) return undefined;
  const parts = t.replace(',', '.').split(':').map(Number);
  let seconds = 0;
  for (const p of parts) seconds = seconds * 60 + p;
  return Math.round(seconds * 100) / 100;
}

/** IOC country codes likely to show up in a Belgian / Dutch / French start list. */
export const NATIONS = new Set(
  (
    'BEL NED FRA GER LUX GBR IRL ESP POR ITA SUI AUT DEN SWE NOR FIN ISL POL CZE SVK HUN ROU BUL GRE TUR CRO SLO SRB ' +
    'BIH MNE MKD ALB KOS UKR BLR LTU LAT EST MDA GEO ARM AZE RUS ISR CYP MLT MON AND LIE USA CAN MEX BRA ARG AUS NZL ' +
    'RSA EGY MAR ALG TUN SEN CMR COD CGO RWA BDI NGR KEN JPN CHN KOR IND QAT UAE KSA ANG LBN SYR IRI IRQ AFG PAK'
  ).split(' '),
);
