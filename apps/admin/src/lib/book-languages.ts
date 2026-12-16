// Talen van het fotoboek: dezelfde 25 talen als het spel en de beheerapp. De
// taal van een fotoboek staat los van de taal waarin de beheerder werkt: een
// fotoboek voor een Pools gezin moet in het Pools, ook als de beheerder in het
// Nederlands werkt.
//
// De vaste teksten van het fotoboek zijn Nederlands in de code (BOOK_TEXT in
// photobook.ts); de vertalingen staan in de woordenboeken van de beheerapp
// (src/i18n/<taal>.ts). Die worden pas geladen als ze nodig zijn: roep
// `loadLanguage` (of in een component `useLanguageReady`) aan voordat je een
// fotoboek in een taal opbouwt.
import { ADMIN_LANGUAGES, ADMIN_LANGUAGE_NAMES, isAdminLanguage, LOCALES, pickAdminLanguage, translate, type AdminLanguage, type Vars } from './i18n';

export const BOOK_LANGUAGES = ADMIN_LANGUAGES;
export type BookLanguage = AdminLanguage;

/** Naam van elke taal in die taal zelf, voor de taalkeuze. */
export const BOOK_LANGUAGE_NAMES: Record<BookLanguage, string> = ADMIN_LANGUAGE_NAMES;

/** Locale voor datums en getallen per taal. */
export const BOOK_LOCALES: Record<BookLanguage, string> = LOCALES;

export const isBookLanguage = isAdminLanguage;

/** Een bekende taal van het fotoboek, anders de terugval. */
export function bookLanguage(value: unknown, fallback: BookLanguage = 'nl'): BookLanguage {
  return isBookLanguage(value) ? value : fallback;
}

/** Eerste taal van het fotoboek uit een lijst zoals navigator.languages (nb en nn worden Noors), anders null. */
export function pickBookLanguage(tags: readonly string[]): BookLanguage | null {
  const lang = pickAdminLanguage(tags);
  // pickAdminLanguage valt terug op Nederlands; dat telt hier alleen als het er echt in staat
  if (lang !== 'nl') return lang;
  return tags.some((t) => t.toLowerCase().split(/[-_]/)[0] === 'nl') ? 'nl' : null;
}

/** Vertaalt een vaste Nederlandse tekst van het fotoboek naar `lang` en vult {naam}-plekken in. */
export function bookTranslate(lang: string, nl: string, vars: Vars = {}): string {
  return translate(bookLanguage(lang), nl, vars);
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
