import { beforeAll, describe, expect, it } from 'vitest';
import {
  BOOK_LANGUAGES,
  BOOK_LOCALES,
  bookTranslate,
  commonLanguage,
  pickBookLanguage,
} from '../src/lib/book-languages.js';
import { GAME_LANGUAGES } from '../src/lib/game-languages.js';
import { loadLanguage } from '../src/lib/i18n.js';
import { BOOK_TEXT, bookText, formatNumber, mailBody, pdfFileName, teamBookStats, whatsappLink, zipFileName } from '../src/lib/photobook.js';

// woordenboeken worden pas geladen als ze nodig zijn; hier alvast allemaal
beforeAll(() => Promise.all(BOOK_LANGUAGES.map(loadLanguage)));

/** De woordenboeken van de beheerapp, rechtstreeks ingelezen. */
const DICTIONARIES: Record<string, Record<string, string>> = {};
for (const lang of BOOK_LANGUAGES) {
  if (lang === 'nl') continue;
  const mod = (await import(`../src/i18n/${lang}.ts`)) as Record<string, Record<string, string>>;
  DICTIONARIES[lang] = mod[lang]!;
}

const placeholders = (s: string) => [...s.matchAll(/\{\w+\}/g)].map((m) => m[0]).sort();
const MAIL_TEXTS = [
  'Jullie fotoboek: {title}',
  'Hallo,',
  "Bedankt voor het spelen van Escape Game The Hunt! Via deze link vinden jullie de foto's van de dag en het fotoboek om te downloaden:",
  'Wachtwoord: {password}',
  "Het fotoboek en de foto's zijn te bekijken en te downloaden tot {date}.",
  'Met vriendelijke groet,',
];

describe('talen van het fotoboek', () => {
  it('zijn dezelfde 25 talen als het spel, elk met een locale', () => {
    expect(BOOK_LANGUAGES).toEqual(GAME_LANGUAGES);
    for (const l of BOOK_LANGUAGES) expect(new Intl.NumberFormat(BOOK_LOCALES[l]).format(1)).toBe('1');
  });

  const texts = [...Object.values(BOOK_TEXT), ...MAIL_TEXTS];
  for (const [lang, dict] of Object.entries(DICTIONARIES)) {
    it(`${lang}: elke vaste tekst is vertaald, met dezelfde {plekken} en merknamen`, () => {
      expect(texts.filter((k) => !(k in dict))).toEqual([]);
      expect(texts.filter((k) => placeholders(k).join() !== placeholders(dict[k]!).join())).toEqual([]);
      // De merknamen blijven staan, zodat een eigen naam van de organisatie ze kan vervangen.
      for (const k of texts) {
        if (k.includes('Escape Game The Hunt')) expect(dict[k], k).toContain('Escape Game The Hunt');
        if (k.includes('Badass Games')) expect(dict[k], k).toContain('Badass Games');
      }
    });
  }

  it('vertaalt met plekken en valt terug op Nederlands', () => {
    expect(bookTranslate('fr', 'Plaats {place} van {teams}', { place: 3, teams: 6 })).toBe('3e place sur 6');
    expect(bookTranslate('pl', BOOK_TEXT.thanks)).toBe(DICTIONARIES.pl![BOOK_TEXT.thanks]);
    expect(bookTranslate('de', BOOK_TEXT.thanks)).toBe('Danke fürs Spielen!');
    expect(bookTranslate('nl', BOOK_TEXT.thanks)).toBe('Bedankt voor het spelen!');
    expect(bookTranslate('fr', 'Een tekst die (nog) niet bestaat')).toBe('Een tekst die (nog) niet bestaat');
    expect(bookTranslate('xx', BOOK_TEXT.thanks)).toBe('Bedankt voor het spelen!');
  });

  it('eigen teksten per taal gaan voor de standaardtekst', () => {
    const brand = { name: 'Escape Game The Hunt', group: 'Badass Games', texts: { el: { thanks: 'Ευχαριστώ!' } } };
    expect(bookText('el', 'thanks', undefined, brand)).toBe('Ευχαριστώ!');
    expect(bookText('el', 'thanksText', undefined, brand)).toContain('hunt');
  });

  it('getallen, bestandsnamen en mail in de taal van het boek', () => {
    expect(formatNumber('fr', 1234.5, 1)).toMatch(/^1\s234,5$/);
    expect(formatNumber('pl', 2.94, 1)).toBe('2,9');
    expect(pdfFileName('Barcelona', 'fr')).toBe('album-photo-barcelona.pdf');
    expect(pdfFileName('Αθήνα', 'el')).toBe('photobook.pdf');
    expect(zipFileName('Uitje', 'nl')).toBe('fotos-uitje.zip');
    const mail = mailBody('cs', 'Rodina Nováků', 'https://x/fotoboek/abc', 'AAAA-BBBB-CCCC', null);
    expect(mail.subject).toBe('Vaše fotokniha: Rodina Nováků');
    expect(mail.body).toContain('Heslo: AAAA-BBBB-CCCC');
  });

  it('kiest de taal van de browser of van de meeste teams', () => {
    expect(pickBookLanguage(['nb-NO', 'en'])).toBe('no');
    expect(pickBookLanguage(['pl-PL'])).toBe('pl');
    expect(pickBookLanguage(['ja-JP'])).toBeNull();
    expect(commonLanguage(['fr', 'pl', 'fr', 'xx'], 'nl')).toBe('fr');
    expect(commonLanguage([], 'de')).toBe('de');
  });
});

describe('fotoboek per team', () => {
  it('eigen cijfers en plek, eindstand met alleen namen', () => {
    const s = teamBookStats([
      { rank: 1, name: 'Kowalscy', score: 1200, distance_m: 3000 },
      { rank: 2, name: 'Famille Dupont', score: 900, distance_m: 2000, own: true },
    ])!;
    expect(s.place).toBe(2);
    expect(s.teams).toBe(2);
    expect(s.own).toMatchObject({ name: 'Famille Dupont', km: 2, stepsPP: 2700, kcalPP: 110 });
    expect(s.rows.map((r) => [r.rank, r.name, r.own])).toEqual([
      [1, 'Kowalscy', false],
      [2, 'Famille Dupont', true],
    ]);
    expect(teamBookStats([{ rank: 1, name: 'A', score: 0, distance_m: 0 }])).toBeNull();
  });

  it('WhatsApp direct naar een internationaal nummer, anders zelf kiezen', () => {
    expect(whatsappLink('+34 612 34 56 78', 'Hola')).toBe('https://wa.me/34612345678?text=Hola');
    expect(whatsappLink('0034 612345678', 'a b')).toBe('https://wa.me/34612345678?text=a%20b');
    expect(whatsappLink('06 12345678', 'x')).toBe('https://wa.me/?text=x');
    expect(whatsappLink(null, 'x')).toBe('https://wa.me/?text=x');
  });
});
