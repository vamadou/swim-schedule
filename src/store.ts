import { brand } from './brand';
import type { Lang } from './i18n';
import type { Meet } from './parser/types';
import type { Favorite } from './search';
import type { Anchor } from './timing/estimate';

const DB_NAME = 'swim-schedule';
const STORE = 'meets';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: 'id' });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function run<T>(mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDb();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const request = action(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(request.result);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

export const meetStore = {
  all: () => run<Meet[]>('readonly', (s) => s.getAll()),
  save: (meet: Meet) => run('readwrite', (s) => s.put(meet)),
  remove: (id: string) => run('readwrite', (s) => s.delete(id)),
};

export interface Prefs {
  lang?: Lang;
  turnover: number;
  favorites: Favorite[];
  /** Observed start times, per meet id. */
  anchors: Record<string, Anchor[]>;
  currentMeet?: string;
  /** Branded pages whose club has already been added to the favourites on this device. */
  brandSeeded?: string[];
  /** The sharing section of the settings has been revealed on this device. */
  shareUnlocked?: boolean;
  /** GitHub token of the person who shares meets. Stays on this device. */
  shareToken?: string;
  /** Share links already created, per meet id. */
  shares?: Record<string, { id: string; key: string; at: number }>;
}

const PREFS_KEY = 'swim-schedule:prefs';
const DEFAULT_PREFS: Prefs = { turnover: 60, favorites: [], anchors: {} };

function readPrefs(): Prefs {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    return raw ? { ...DEFAULT_PREFS, ...JSON.parse(raw) } : DEFAULT_PREFS;
  } catch {
    return DEFAULT_PREFS;
  }
}

export function loadPrefs(): Prefs {
  const prefs = readPrefs();
  // First visit of a club's page on this device: its club is followed from the start.
  // Done once, so that removing the club afterwards is respected.
  if (!brand || prefs.brandSeeded?.includes(brand.id)) return prefs;
  const { club, id } = brand;
  const known = prefs.favorites.some((f) => f.kind === 'club' && f.key === club.key);
  const seeded = { ...prefs, favorites: known ? prefs.favorites : [...prefs.favorites, club], brandSeeded: [...(prefs.brandSeeded ?? []), id] };
  savePrefs(seeded);
  return seeded;
}

export function savePrefs(prefs: Prefs): void {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // Private browsing or full storage: preferences just do not persist.
  }
}
