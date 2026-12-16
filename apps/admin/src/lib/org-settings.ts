// Algemene instellingen van een organisatie (menu Instellingen): bedrijf en
// logo, standaard voor nieuwe tickets, standaard voor de spellen, per land de
// taal en tijdzone, en het fotoboek. Ze gelden voor alles van de organisatie.
// Zonder browser of database, zodat het met gewone tests te controleren is.
import {
  DEFAULT_BOUNDARY_COLOR,
  DEFAULT_MAP_SOURCE,
  DEFAULT_MEETING_RADIUS,
  DEFAULT_OUTSIDE_COLOR,
  DEFAULT_OUTSIDE_OPACITY,
  MAP_STYLES,
  DEFAULT_NEWS_AUTO,
  NEWS_BODY_MAX,
  NEWS_TITLE_MAX,
  type GamePackage,
  type MapSource,
  type NewsAuto,
  type NewsPreset,
  type Text,
} from '@hunt/engine';
import { GAME_LANGUAGES } from './game-languages';
import { BOOK_LANGUAGES, type BookLanguage } from './book-languages';
import { DEFAULT_BRAND, EDITABLE_BOOK_TEXTS, type BookBrand, type BookClosing, type BookLinks, type BookTextKey } from './photobook';

export interface CompanySettings {
  /** Naam van het spel/merk, zoals op het fotoboek: "Escape Game The Hunt". */
  name: string;
  /** Naam van de groep met de andere spellen: "Badass Games". */
  group: string;
  /** Logo (licht, voor een donkere achtergrond) in de bucket photobooks, onder huisstijl/<organisatie>/. */
  logo_path: string | null;
  website: string;
  email: string;
  phone: string;
}

export interface TicketSettings {
  timezone: string;
  track_count: number;
  team_chat: boolean;
  test_mode: boolean;
}

export interface GameSettings {
  /** GPS-metingen die onnauwkeuriger zijn dan dit (meters) tellen niet mee. */
  max_accuracy: number;
  /** Seconden na "Nee" op een bevestigingsvraag voordat de vraag terugkomt. */
  decline_seconds: number;
  /** Cirkel om het verzamelpunt (meters), als het spel zelf niets kiest. */
  meeting_radius: number;
  /** Kaartstijl (id uit MAP_STYLES), als het spel zelf niets kiest. */
  map_style: string;
  boundary_color: string;
  outside_color: string;
  /** 0 tot 1. */
  outside_opacity: number;
}

export interface CountrySettings {
  /** Landcode, bijvoorbeeld ES. */
  country: string;
  /** Taal van de spellen in dat land (code uit GAME_LANGUAGES). */
  language: string;
  timezone: string;
}

export type BookTexts = Partial<Record<BookLanguage, Partial<Record<BookTextKey, string>>>>;

/** Slotpagina van een partner (zie BookClosing): aan of uit, en de link naar de eigen activiteiten. */
export interface ClosingSettings {
  enabled: boolean;
  url: string;
}

export interface PhotobookExtraSettings {
  /** Hoe lang de klant het fotoboek kan bekijken na het delen. */
  share_days: number;
  /** Hebben de spelers minder foto's, dan vullen de vaste foto's aan tot dit aantal. */
  min_photos: number;
  /** Eigen teksten per taal; leeg = de standaardtekst. */
  texts: BookTexts;
  /**
   * Standaard voor hunts die zelf niets kiezen: een fotoboek per team (losse
   * boekingen, zoals gezinnen via TripAdvisor) in plaats van één voor de groep.
   */
  per_team: boolean;
  closing: ClosingSettings;
}

export interface NewsSettings {
  /** Snelknoppen van de spelleider; null = de startset uit de app (DEFAULT_NEWS_PRESETS). */
  presets: NewsPreset[] | null;
  /** Welke automatische nieuwsflitsen de teams krijgen. */
  auto: NewsAuto;
}

/** Zoveel snelknoppen hooguit. */
export const MAX_NEWS_PRESETS = 20;

export interface OrgSettings {
  company: CompanySettings;
  tickets: TicketSettings;
  games: GameSettings;
  /** Landen met hun taal en tijdzone, in de volgorde van de lijst. */
  countries: CountrySettings[];
  photobook: PhotobookExtraSettings;
  news: NewsSettings;
}

export const DEFAULT_COMPANY: CompanySettings = {
  name: 'Escape Game The Hunt',
  group: 'Badass Games',
  logo_path: null,
  website: '',
  email: '',
  phone: '',
};

export const DEFAULT_SETTINGS: OrgSettings = {
  company: DEFAULT_COMPANY,
  tickets: { timezone: 'Europe/Amsterdam', track_count: 5, team_chat: false, test_mode: false },
  games: {
    max_accuracy: 30,
    decline_seconds: 20,
    meeting_radius: DEFAULT_MEETING_RADIUS,
    map_style: MAP_STYLES[0]!.id,
    boundary_color: DEFAULT_BOUNDARY_COLOR,
    outside_color: DEFAULT_OUTSIDE_COLOR,
    outside_opacity: DEFAULT_OUTSIDE_OPACITY,
  },
  countries: [{ country: 'NL', language: 'nl', timezone: 'Europe/Amsterdam' }],
  photobook: { share_days: 28, min_photos: 8, texts: {}, per_team: false, closing: { enabled: false, url: '' } },
  news: { presets: null, auto: DEFAULT_NEWS_AUTO },
};

/** Grenzen van de getallen, ook voor de invoervelden. */
export const LIMITS = {
  track_count: [1, 50],
  max_accuracy: [10, 100],
  decline_seconds: [5, 300],
  meeting_radius: [5, 200],
  share_days: [1, 365],
  min_photos: [0, 40],
} as const satisfies Record<string, readonly [number, number]>;

/** Per land de voor de hand liggende taal en tijdzone (voorstel bij "Land toevoegen"). */
export const COUNTRY_DEFAULTS: Record<string, { language: string; timezone: string }> = {
  AD: { language: 'es', timezone: 'Europe/Andorra' },
  AL: { language: 'en', timezone: 'Europe/Tirane' },
  AT: { language: 'de', timezone: 'Europe/Vienna' },
  BA: { language: 'hr', timezone: 'Europe/Sarajevo' },
  BE: { language: 'nl', timezone: 'Europe/Brussels' },
  BG: { language: 'bg', timezone: 'Europe/Sofia' },
  BY: { language: 'en', timezone: 'Europe/Minsk' },
  CH: { language: 'de', timezone: 'Europe/Zurich' },
  CY: { language: 'el', timezone: 'Asia/Nicosia' },
  CZ: { language: 'cs', timezone: 'Europe/Prague' },
  DE: { language: 'de', timezone: 'Europe/Berlin' },
  DK: { language: 'da', timezone: 'Europe/Copenhagen' },
  EE: { language: 'et', timezone: 'Europe/Tallinn' },
  ES: { language: 'es', timezone: 'Europe/Madrid' },
  FI: { language: 'fi', timezone: 'Europe/Helsinki' },
  FR: { language: 'fr', timezone: 'Europe/Paris' },
  GB: { language: 'en', timezone: 'Europe/London' },
  GR: { language: 'el', timezone: 'Europe/Athens' },
  HR: { language: 'hr', timezone: 'Europe/Zagreb' },
  HU: { language: 'hu', timezone: 'Europe/Budapest' },
  IE: { language: 'en', timezone: 'Europe/Dublin' },
  IS: { language: 'en', timezone: 'Atlantic/Reykjavik' },
  IT: { language: 'it', timezone: 'Europe/Rome' },
  LI: { language: 'de', timezone: 'Europe/Vaduz' },
  LT: { language: 'lt', timezone: 'Europe/Vilnius' },
  LU: { language: 'fr', timezone: 'Europe/Luxembourg' },
  LV: { language: 'lv', timezone: 'Europe/Riga' },
  MC: { language: 'fr', timezone: 'Europe/Monaco' },
  MD: { language: 'ro', timezone: 'Europe/Chisinau' },
  ME: { language: 'hr', timezone: 'Europe/Podgorica' },
  MK: { language: 'en', timezone: 'Europe/Skopje' },
  MT: { language: 'en', timezone: 'Europe/Malta' },
  NL: { language: 'nl', timezone: 'Europe/Amsterdam' },
  NO: { language: 'no', timezone: 'Europe/Oslo' },
  PL: { language: 'pl', timezone: 'Europe/Warsaw' },
  PT: { language: 'pt', timezone: 'Europe/Lisbon' },
  RO: { language: 'ro', timezone: 'Europe/Bucharest' },
  RS: { language: 'en', timezone: 'Europe/Belgrade' },
  RU: { language: 'en', timezone: 'Europe/Moscow' },
  SE: { language: 'sv', timezone: 'Europe/Stockholm' },
  SI: { language: 'sl', timezone: 'Europe/Ljubljana' },
  SK: { language: 'sk', timezone: 'Europe/Bratislava' },
  SM: { language: 'it', timezone: 'Europe/San_Marino' },
  UA: { language: 'en', timezone: 'Europe/Kyiv' },
  VA: { language: 'it', timezone: 'Europe/Vatican' },
  XK: { language: 'en', timezone: 'Europe/Belgrade' },
};

/**
 * Zet alle landen in de lijst: de landen die er al staan houden hun eigen taal
 * en tijdzone, de rest komt erachter met het voorstel, in de volgorde van `order`.
 */
export function withAllCountries(countries: CountrySettings[], order: readonly string[] = Object.keys(COUNTRY_DEFAULTS)): CountrySettings[] {
  const used = new Set(countries.map((c) => c.country));
  const extra = order.flatMap((code): CountrySettings[] => {
    const d = COUNTRY_DEFAULTS[code];
    if (!d || used.has(code)) return [];
    used.add(code);
    return [{ country: code, ...d }];
  });
  return [...countries, ...extra];
}

/** Taal en tijdzone voor een land: uit de lijst van de organisatie, anders het voorstel. */
export function countrySettings(settings: OrgSettings, country: string): CountrySettings {
  const own = settings.countries.find((c) => c.country === country);
  if (own) return own;
  const d = COUNTRY_DEFAULTS[country];
  return { country, language: d?.language ?? 'en', timezone: d?.timezone ?? settings.tickets.timezone };
}

// -----------------------------------------------------------------------------
// Inlezen (alles wat ontbreekt of niet klopt wordt de standaard)
// -----------------------------------------------------------------------------

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const str = (v: unknown, fallback: string, max = 300): string => (typeof v === 'string' ? v.trim().slice(0, max) : fallback);
const bool = (v: unknown, fallback: boolean): boolean => (typeof v === 'boolean' ? v : fallback);
const num = (v: unknown, fallback: number, [min, max]: readonly [number, number], whole = true): number => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : NaN;
  if (!Number.isFinite(n)) return fallback;
  const c = Math.min(max, Math.max(min, n));
  return whole ? Math.round(c) : c;
};
const color = (v: unknown, fallback: string): string => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v.trim()) ? v.trim().toLowerCase() : fallback);

/** Is dit een tijdzone die de browser (en dus de database) kent? */
export function isTimezone(zone: string): boolean {
  try {
    new Intl.DateTimeFormat('en', { timeZone: zone });
    return !!zone;
  } catch {
    return false;
  }
}
const zone = (v: unknown, fallback: string): string => (typeof v === 'string' && isTimezone(v.trim()) ? v.trim() : fallback);

/** Tekst per taal: alleen bekende talen met een niet-lege tekst. */
function text(v: unknown, max: number): Text {
  const o = obj(v);
  const out: Record<string, string> = {};
  for (const lang of GAME_LANGUAGES) {
    const x = o[lang];
    if (typeof x === 'string' && x.trim()) out[lang] = x.trim().slice(0, max);
  }
  return out as Text;
}

/**
 * Een lijst snelknoppen uit de opslag (org_settings of games.settings), opgeschoond.
 * null = geen eigen lijst.
 */
export function parseNewsPresets(value: unknown): NewsPreset[] | null {
  if (!Array.isArray(value)) return null;
  const ids = new Set<string>();
  const presets = value.flatMap((x, i): NewsPreset[] => {
    const o = obj(x);
    const title = text(o.title, NEWS_TITLE_MAX);
    if (Object.keys(title).length === 0) return [];
    let id = typeof o.id === 'string' && o.id.trim() ? o.id.trim().slice(0, 60) : `knop-${i + 1}`;
    while (ids.has(id)) id = `${id}-${i + 1}`;
    ids.add(id);
    const preset: NewsPreset = { id, icon: str(o.icon, '', 16) || '📣', title };
    const body = text(o.body, NEWS_BODY_MAX);
    if (Object.keys(body).length) preset.body = body;
    return [preset];
  });
  return presets.slice(0, MAX_NEWS_PRESETS);
}

function parseNews(value: unknown): NewsSettings {
  const n = obj(value);
  const a = obj(n.auto);
  const auto: NewsAuto = {
    escaped: bool(a.escaped, DEFAULT_NEWS_AUTO.escaped),
    puzzle: bool(a.puzzle, DEFAULT_NEWS_AUTO.puzzle),
    timeLeft: bool(a.timeLeft, DEFAULT_NEWS_AUTO.timeLeft),
  };
  return { presets: parseNewsPresets(n.presets), auto };
}

export function parseSettings(value: unknown): OrgSettings {
  const d = DEFAULT_SETTINGS;
  const root = obj(value);
  const c = obj(root.company);
  const tk = obj(root.tickets);
  const g = obj(root.games);
  const pb = obj(root.photobook);
  const languages: readonly string[] = GAME_LANGUAGES;

  const seen = new Set<string>();
  const countries = Array.isArray(root.countries)
    ? root.countries.flatMap((x): CountrySettings[] => {
        const o = obj(x);
        const code = typeof o.country === 'string' ? o.country.trim().toUpperCase() : '';
        if (!COUNTRY_DEFAULTS[code] || seen.has(code)) return [];
        seen.add(code);
        const fallback = COUNTRY_DEFAULTS[code]!;
        return [
          {
            country: code,
            language: typeof o.language === 'string' && languages.includes(o.language) ? o.language : fallback.language,
            timezone: zone(o.timezone, fallback.timezone),
          },
        ];
      })
    : d.countries;

  const texts: BookTexts = {};
  const rawTexts = obj(pb.texts);
  for (const lang of BOOK_LANGUAGES) {
    const per = obj(rawTexts[lang]);
    const out: Partial<Record<BookTextKey, string>> = {};
    for (const key of EDITABLE_BOOK_TEXTS) {
      const v = per[key];
      if (typeof v === 'string' && v.trim()) out[key] = v.trim().slice(0, 1000);
    }
    if (Object.keys(out).length) texts[lang] = out;
  }

  return {
    company: {
      name: str(c.name, '', 80) || d.company.name,
      group: str(c.group, '', 80) || d.company.group,
      logo_path: typeof c.logo_path === 'string' && c.logo_path ? c.logo_path : null,
      website: str(c.website, ''),
      email: str(c.email, ''),
      phone: str(c.phone, '', 40),
    },
    tickets: {
      timezone: zone(tk.timezone, d.tickets.timezone),
      track_count: num(tk.track_count, d.tickets.track_count, LIMITS.track_count),
      team_chat: bool(tk.team_chat, d.tickets.team_chat),
      test_mode: bool(tk.test_mode, d.tickets.test_mode),
    },
    games: {
      max_accuracy: num(g.max_accuracy, d.games.max_accuracy, LIMITS.max_accuracy),
      decline_seconds: num(g.decline_seconds, d.games.decline_seconds, LIMITS.decline_seconds),
      meeting_radius: num(g.meeting_radius, d.games.meeting_radius, LIMITS.meeting_radius),
      map_style: typeof g.map_style === 'string' && MAP_STYLES.some((s) => s.id === g.map_style) ? g.map_style : d.games.map_style,
      boundary_color: color(g.boundary_color, d.games.boundary_color),
      outside_color: color(g.outside_color, d.games.outside_color),
      outside_opacity: num(g.outside_opacity, d.games.outside_opacity, [0, 1], false),
    },
    countries,
    photobook: {
      share_days: num(pb.share_days, d.photobook.share_days, LIMITS.share_days),
      min_photos: num(pb.min_photos, d.photobook.min_photos, LIMITS.min_photos),
      texts,
      per_team: bool(pb.per_team, d.photobook.per_team),
      closing: { enabled: bool(obj(pb.closing).enabled, false), url: str(obj(pb.closing).url, '') },
    },
    news: parseNews(root.news),
  };
}

// -----------------------------------------------------------------------------
// Toepassen op een spel bij het publiceren
// -----------------------------------------------------------------------------

/** De kaartstijl die een spel zonder eigen keuze krijgt. */
export function defaultMapSource(games: GameSettings): MapSource {
  return MAP_STYLES.find((s) => s.id === games.map_style)?.source ?? DEFAULT_MAP_SOURCE;
}

/**
 * Zet de algemene spelinstellingen in het spelpakket. GPS-nauwkeurigheid en de
 * wachttijd na "Nee" gelden voor elk spel; kaartstijl, kleuren van het
 * speelveld en de cirkel om het verzamelpunt alleen als het spel daar zelf niets voor gekozen heeft.
 */
export function applyGameSettings(pkg: GamePackage, games: GameSettings): GamePackage {
  const out: GamePackage = {
    ...pkg,
    gps: { ...pkg.gps, maxAccuracy: games.max_accuracy, declineSeconds: games.decline_seconds },
  };
  if (!pkg.map && games.map_style !== DEFAULT_SETTINGS.games.map_style) out.map = defaultMapSource(games);
  if (pkg.meetingPoint && pkg.meetingPoint.radius === undefined) out.meetingPoint = { ...pkg.meetingPoint, radius: games.meeting_radius };
  if (pkg.boundary) {
    out.boundary = {
      ...pkg.boundary,
      color: pkg.boundary.color ?? games.boundary_color,
      outsideColor: pkg.boundary.outsideColor ?? games.outside_color,
      outsideOpacity: pkg.boundary.outsideOpacity ?? games.outside_opacity,
    };
  }
  return out;
}

// -----------------------------------------------------------------------------
// Fotoboek
// -----------------------------------------------------------------------------

/**
 * Naam, groep en eigen teksten voor het fotoboek. Met een slotpagina van de
 * partner blijft het fotoboek op naam van Escape Game The Hunt; de naam van de
 * partner staat dan op de slotpagina.
 */
export function bookBrand(settings: OrgSettings): BookBrand {
  if (settings.photobook.closing.enabled) return { ...DEFAULT_BRAND, texts: settings.photobook.texts };
  return { name: settings.company.name, group: settings.company.group, texts: settings.photobook.texts };
}

/** De slotpagina van de partner, als die aan staat (met een link). */
export function bookClosing(settings: OrgSettings, logoUrl: string | null = null): BookClosing | null {
  const { enabled, url } = settings.photobook.closing;
  if (!enabled || !url.trim()) return null;
  return { name: settings.company.name, url: url.trim(), logoUrl };
}

/** De links van het fotoboek met de contactgegevens van het bedrijf erbij (die gaan voor). */
export function withContact(links: BookLinks, company: CompanySettings): BookLinks {
  const out: BookLinks = { ...links };
  if (company.website) out.website = company.website;
  if (company.email) out.email = company.email;
  if (company.phone) out.phone = company.phone;
  return out;
}
