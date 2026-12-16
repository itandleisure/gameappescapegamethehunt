/**
 * Teksten van de beheerapp, in dezelfde 25 talen als het spel (zie
 * game-languages.ts). De Nederlandse tekst is zelf de sleutel: `t('Uitloggen')`
 * geeft in het Engels "Log out". Een tekst zonder vertaling blijft Nederlands, dus nieuwe teksten werken altijd meteen.
 * Spelinhoud (opdrachten, briefing) wordt hier niet vertaald; die staat per
 * taal in het spelpakket.
 */
export const ADMIN_LANGUAGES = [
  'nl', 'en', 'de', 'fr', 'es', 'it', 'pt',
  'da', 'sv', 'no', 'fi', 'pl', 'cs', 'sk', 'hu', 'ro', 'bg', 'el', 'hr', 'sl', 'et', 'lv', 'lt', 'ga', 'mt',
] as const;
export type AdminLanguage = (typeof ADMIN_LANGUAGES)[number];

/** Naam van elke taal in die taal zelf, voor de taalkeuze. */
export const ADMIN_LANGUAGE_NAMES: Record<AdminLanguage, string> = {
  nl: 'Nederlands',
  en: 'English',
  de: 'Deutsch',
  fr: 'Français',
  es: 'Español',
  it: 'Italiano',
  pt: 'Português',
  da: 'Dansk',
  sv: 'Svenska',
  no: 'Norsk',
  fi: 'Suomi',
  pl: 'Polski',
  cs: 'Čeština',
  sk: 'Slovenčina',
  hu: 'Magyar',
  ro: 'Română',
  bg: 'Български',
  el: 'Ελληνικά',
  hr: 'Hrvatski',
  sl: 'Slovenščina',
  et: 'Eesti',
  lv: 'Latviešu',
  lt: 'Lietuvių',
  ga: 'Gaeilge',
  mt: 'Malti',
};

/** Locale voor datums en getallen per taal. */
export const LOCALES: Record<AdminLanguage, string> = {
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

type Dictionary = Record<string, string>;
type OtherLanguage = Exclude<AdminLanguage, 'nl'>;

/**
 * Woordenboeken worden pas geladen als een taal nodig is (elk ruim 100 kB),
 * zodat de beheerapp en de fotoboekpagina niet alle 24 talen tegelijk
 * binnenhalen. Zolang een taal nog laadt, blijft de tekst Nederlands.
 */
const LOADERS: Record<OtherLanguage, () => Promise<Dictionary>> = {
  en: () => import('../i18n/en').then((m) => m.en),
  de: () => import('../i18n/de').then((m) => m.de),
  fr: () => import('../i18n/fr').then((m) => m.fr),
  es: () => import('../i18n/es').then((m) => m.es),
  it: () => import('../i18n/it').then((m) => m.it),
  pt: () => import('../i18n/pt').then((m) => m.pt),
  da: () => import('../i18n/da').then((m) => m.da),
  sv: () => import('../i18n/sv').then((m) => m.sv),
  no: () => import('../i18n/no').then((m) => m.no),
  fi: () => import('../i18n/fi').then((m) => m.fi),
  pl: () => import('../i18n/pl').then((m) => m.pl),
  cs: () => import('../i18n/cs').then((m) => m.cs),
  sk: () => import('../i18n/sk').then((m) => m.sk),
  hu: () => import('../i18n/hu').then((m) => m.hu),
  ro: () => import('../i18n/ro').then((m) => m.ro),
  bg: () => import('../i18n/bg').then((m) => m.bg),
  el: () => import('../i18n/el').then((m) => m.el),
  hr: () => import('../i18n/hr').then((m) => m.hr),
  sl: () => import('../i18n/sl').then((m) => m.sl),
  et: () => import('../i18n/et').then((m) => m.et),
  lv: () => import('../i18n/lv').then((m) => m.lv),
  lt: () => import('../i18n/lt').then((m) => m.lt),
  ga: () => import('../i18n/ga').then((m) => m.ga),
  mt: () => import('../i18n/mt').then((m) => m.mt),
};

const loaded: Partial<Record<OtherLanguage, Dictionary>> = {};
const loading: Partial<Record<OtherLanguage, Promise<void>>> = {};

/** Is het woordenboek van deze taal er al (Nederlands altijd)? */
export const isLanguageLoaded = (lang: AdminLanguage): boolean => lang === 'nl' || lang in loaded;

/** Haalt het woordenboek van een taal op; daarna vertaalt `translate` in die taal. */
export function loadLanguage(lang: AdminLanguage): Promise<void> {
  if (lang === 'nl' || loaded[lang]) return Promise.resolve();
  return (loading[lang] ??= LOADERS[lang]().then(
    (dict) => {
      loaded[lang] = dict;
    },
    (err: unknown) => {
      delete loading[lang]; // later opnieuw proberen
      throw err;
    },
  ));
}

export type Vars = Record<string, string | number>;

/**
 * Markeert een vaste tekst die later met `t(...)` wordt vertaald (bijvoorbeeld
 * in een lijst met labels). Doet zelf niets; de test vindt zo alle teksten.
 */
export const tKey = <T extends string>(nl: T): T => nl;

/** Namen van de kaartstijlen uit de engine, zodat ze ook vertaald worden. */
export const MAP_STYLE_NAMES = [tKey('Toner met kleur (standaard)'), tKey('Zwart-wit'), tKey('Nacht'), tKey('Schatkaart'), tKey('Toner (MapTiler)'), tKey('Gewone kleurenkaart')];

let current: AdminLanguage = 'nl';

/** Huidige taal van de beheerapp (wordt gezet door de LanguageProvider). */
export const currentLanguage = (): AdminLanguage => current;
export const currentLocale = (): string => LOCALES[current];

export function setCurrentLanguage(lang: AdminLanguage): void {
  current = lang;
}

export function isAdminLanguage(value: unknown): value is AdminLanguage {
  return typeof value === 'string' && (ADMIN_LANGUAGES as readonly string[]).includes(value);
}

/** Eerste ondersteunde taal uit een lijst zoals navigator.languages, anders Nederlands. */
export function pickAdminLanguage(tags: readonly string[]): AdminLanguage {
  for (const tag of tags) {
    const base = tag.toLowerCase().split(/[-_]/)[0];
    // Noors Bokmål en Nynorsk melden zich als nb/nn
    const code = base === 'nb' || base === 'nn' ? 'no' : base;
    if (isAdminLanguage(code)) return code;
  }
  return 'nl';
}

/** Vertaalt een Nederlandse tekst naar `lang` en vult {naam}-plekken in. */
export function translate(lang: AdminLanguage, nl: string, vars: Vars = {}): string {
  const text = lang === 'nl' ? nl : (loaded[lang]?.[nl] ?? nl);
  return text.replace(/\{(\w+)\}/g, (all, name: string) => (name in vars ? String(vars[name]) : all));
}

/** Vertaalt naar de huidige taal. Gebruik in componenten liever `useT()`, dan wisselt het scherm direct mee. */
export function t(nl: string, vars?: Vars): string {
  return translate(current, nl, vars);
}
