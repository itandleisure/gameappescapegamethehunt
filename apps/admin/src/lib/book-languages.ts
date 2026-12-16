// Talen van het fotoboek: dezelfde 25 talen als het spel. Dat staat los van de
// taal van de beheerapp zelf (6 talen, zie i18n.ts): een fotoboek voor een
// Pools gezin moet in het Pools, ook als de beheerder in het Nederlands werkt.
//
// De vaste teksten van het fotoboek zijn Nederlands in de code (BOOK_TEXT in
// photobook.ts). Voor de talen van de beheerapp staat de vertaling in de
// woordenboeken van de beheerapp (src/i18n/en.ts enz.), voor de andere talen
// in src/i18n/book/<taal>.ts. Ontbreekt een tekst, dan Engels.
import { bg } from '../i18n/book/bg';
import { cs } from '../i18n/book/cs';
import { da } from '../i18n/book/da';
import { el } from '../i18n/book/el';
import { et } from '../i18n/book/et';
import { fi } from '../i18n/book/fi';
import { fr } from '../i18n/book/fr';
import { ga } from '../i18n/book/ga';
import { hr } from '../i18n/book/hr';
import { hu } from '../i18n/book/hu';
import { lt } from '../i18n/book/lt';
import { lv } from '../i18n/book/lv';
import { mt } from '../i18n/book/mt';
import { no } from '../i18n/book/no';
import { pl } from '../i18n/book/pl';
import { ro } from '../i18n/book/ro';
import { sk } from '../i18n/book/sk';
import { sl } from '../i18n/book/sl';
import { sv } from '../i18n/book/sv';
import { GAME_LANGUAGES, GAME_LANGUAGE_NAMES, type GameLanguage } from './game-languages';
import { isAdminLanguage, translate, type Vars } from './i18n';

export const BOOK_LANGUAGES = GAME_LANGUAGES;
export type BookLanguage = GameLanguage;

/** Naam van elke taal in die taal zelf, voor de taalkeuze. */
export const BOOK_LANGUAGE_NAMES: Record<BookLanguage, string> = GAME_LANGUAGE_NAMES;

/** Talen met een eigen woordenboek voor het fotoboek (de rest staat in de woordenboeken van de beheerapp). */
export type ExtraBookLanguage = Exclude<BookLanguage, 'nl' | 'en' | 'de' | 'es' | 'pt' | 'it'>;

export const BOOK_DICTIONARIES: Record<ExtraBookLanguage, Record<string, string>> = {
  fr, da, sv, no, fi, pl, cs, sk, hu, ro, bg, el, hr, sl, et, lv, lt, ga, mt,
};

/** Locale voor datums en getallen per taal. */
export const BOOK_LOCALES: Record<BookLanguage, string> = {
  nl: 'nl-NL',
  en: 'en-GB',
  de: 'de-DE',
  fr: 'fr-FR',
  es: 'es-ES',
  it: 'it-IT',
  pt: 'pt-PT',
  da: 'da-DK',
  sv: 'sv-SE',
  no: 'nb-NO',
  fi: 'fi-FI',
  pl: 'pl-PL',
  cs: 'cs-CZ',
  sk: 'sk-SK',
  hu: 'hu-HU',
  ro: 'ro-RO',
  bg: 'bg-BG',
  el: 'el-GR',
  hr: 'hr-HR',
  sl: 'sl-SI',
  et: 'et-EE',
  lv: 'lv-LV',
  lt: 'lt-LT',
  ga: 'ga-IE',
  mt: 'mt-MT',
};

export function isBookLanguage(value: unknown): value is BookLanguage {
  return typeof value === 'string' && (BOOK_LANGUAGES as readonly string[]).includes(value);
}

/** Een bekende taal van het fotoboek, anders de terugval. */
export function bookLanguage(value: unknown, fallback: BookLanguage = 'nl'): BookLanguage {
  return isBookLanguage(value) ? value : fallback;
}

/** Eerste taal van het fotoboek uit een lijst zoals navigator.languages (nb en nn worden Noors), anders null. */
export function pickBookLanguage(tags: readonly string[]): BookLanguage | null {
  for (const tag of tags) {
    let code = tag.toLowerCase().split(/[-_]/)[0] ?? '';
    if (code === 'nb' || code === 'nn') code = 'no';
    if (isBookLanguage(code)) return code;
  }
  return null;
}

/**
 * Vertaalt een vaste Nederlandse tekst van het fotoboek naar `lang` en vult
 * {naam}-plekken in. Talen van de beheerapp gebruiken die woordenboeken, de
 * andere talen het woordenboek van het fotoboek; ontbreekt daar een tekst,
 * dan Engels.
 */
export function bookTranslate(lang: string, nl: string, vars: Vars = {}): string {
  const l = bookLanguage(lang);
  if (isAdminLanguage(l)) return translate(l, nl, vars);
  const own = BOOK_DICTIONARIES[l as ExtraBookLanguage]?.[nl];
  if (own === undefined) return translate('en', nl, vars);
  return own.replace(/\{(\w+)\}/g, (all, name: string) => (name in vars ? String(vars[name]) : all));
}

/**
 * De taal die het meest voorkomt bij de teams van een hunt (de taal die ze in
 * de app kozen), anders de terugval. Bij gelijkspel wint de eerste in de lijst.
 */
export function commonLanguage(languages: readonly string[], fallback: BookLanguage): BookLanguage {
  const count = new Map<BookLanguage, number>();
  for (const l of languages) if (isBookLanguage(l)) count.set(l, (count.get(l) ?? 0) + 1);
  let best: BookLanguage | null = null;
  for (const [l, n] of count) if (best === null || n > count.get(best)!) best = l;
  return best ?? fallback;
}
