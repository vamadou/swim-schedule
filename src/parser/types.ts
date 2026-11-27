/** A positioned run of text, as produced by pdf.js (origin bottom-left, y grows upwards). */
export interface TextItem {
  str: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface PageText {
  width: number;
  height: number;
  items: TextItem[];
}

export type Stroke = 'free' | 'back' | 'breast' | 'fly' | 'medley';
export type Gender = 'M' | 'F' | 'X';

export interface Entry {
  /** Lane number, or null when the document does not give one (entry lists, withdrawn swimmers). */
  lane: number | null;
  /** Swimmer name, or team name for relays, as printed. */
  name: string;
  /** Year of birth (or age group for relays) as printed, e.g. "12". */
  yob?: string;
  club?: string;
  clubCode?: string;
  nation?: string;
  /** Entry time in seconds; undefined when "NT" or absent. */
  entryTime?: number;
  entryTimeText?: string;
  /** Relay members line, as printed. */
  members?: string;
  /** Status flag printed instead of the lane (withdrawn, ...). */
  status?: string;
  relay?: boolean;
}

export interface Heat {
  /** 1-based heat number; 0 for the pseudo-heat of an entry list (no heats assigned yet). */
  number: number;
  total?: number;
  label?: string;
  entries: Entry[];
}

export interface SwimEvent {
  id: string;
  number: number;
  /** Event title as printed, e.g. "Dames, 100m Libre". */
  title: string;
  gender?: Gender;
  /** Distance in metres of one leg. */
  distance?: number;
  /** Number of legs for relays (4 for 4 x 100m). */
  relayLegs?: number;
  stroke?: Stroke;
  ageGroup?: string;
  /** Round as printed (Eliminatoires, Voorronde, Prelim, Finale...). */
  round?: string;
  /** 'heats' when the document lists heats and lanes, 'entries' for a plain entry list. */
  listType: 'heats' | 'entries';
  /** ISO date yyyy-mm-dd. */
  date?: string;
  /** Scheduled start, minutes after midnight. */
  time?: number;
  session?: string;
  heats: Heat[];
}

export interface Meet {
  id: string;
  title: string;
  place?: string;
  sourceFiles: string[];
  importedAt: number;
  events: SwimEvent[];
  warnings: string[];
}
