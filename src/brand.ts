import type { Lang } from './i18n';
import type { Favorite } from './search';

/**
 * A club's own dress of the app, served from its own folder (/klsvz/).
 * Same app and same data as the plain version; only the look and the starting point differ.
 */
export interface Brand {
  id: string;
  /** Short name, shown next to the app's name. */
  name: string;
  fullName: string;
  /** Interface language when the device asks for none of ours. */
  lang: Lang;
  /** The club followed from the first launch. */
  club: Favorite;
  /** Until the club makes the app its own, say that it is not the club's. */
  official: boolean;
}

const BRANDS: Record<string, Brand> = {
  klsvz: {
    id: 'klsvz',
    name: 'KLSVZ',
    fullName: 'Koninklijke Landense Sportvereniging Zwemmen',
    lang: 'nl',
    club: { kind: 'club', key: 'klsvz', label: 'KLSVZ' },
    official: false,
  },
};

/** The brand of the page being shown, set by the page itself (<html data-brand="…">). */
export const brand: Brand | undefined = BRANDS[document.documentElement.dataset.brand ?? ''];

/** Address of the app's root folder: a branded page lives one folder below it. */
export const APP_ROOT = new URL(brand ? '../' : './', document.baseURI).href;
