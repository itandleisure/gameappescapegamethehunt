/**
 * Eigen kaart: kaartbestanden per stad (PMTiles, uit de open wereldkaart van
 * Protomaps) met een huisstijl per spel of merk. Zie docs/kaart.md.
 *
 * Dit bestand hangt nergens anders in de engine van af, zodat andere spellen
 * en merken (Nest Mundo, World of City Escapes) het één op één kunnen
 * gebruiken: kaartbestand + huisstijl in, MapLibre-stijl uit.
 */

import { layers, namedFlavor, type Flavor } from '@protomaps/basemaps';

/** Basisstijlen van Protomaps waar een huisstijl op voortbouwt. */
export const BRAND_FLAVORS = ['light', 'dark', 'white', 'grayscale', 'black'] as const;
export type BrandFlavor = (typeof BRAND_FLAVORS)[number];

/**
 * Kleuren die je in de beheeromgeving zelf kiest. Elke kleur zet een groep
 * onderdelen van de kaart tegelijk (zie BRAND_COLOR_KEYS).
 */
export const BRAND_COLORS = ['land', 'water', 'green', 'buildings', 'roads', 'roadEdges', 'railway', 'labels', 'labelHalo'] as const;
export type BrandColor = (typeof BRAND_COLORS)[number];

export interface MapBrand {
  /** Basisstijl van Protomaps. */
  flavor: BrandFlavor;
  /** Eigen kleuren (#rrggbb); ontbreekt = kleur van de basisstijl. */
  colors?: Partial<Record<BrandColor, string>>;
  /** Straatnamen en plaatsnamen tonen (standaard aan). */
  labels?: boolean;
  /** Pictogrammen van winkels, musea en dergelijke tonen (standaard uit). */
  pois?: boolean;
  /** Gebouwen tonen (standaard aan). */
  buildings?: boolean;
  /**
   * Andere stijl binnen het speelveld (zoals kleur binnen, zwart-wit buiten).
   * Alleen in de webkaart (webapp, Expo Go en beheer); elders de gewone stijl.
   */
  inside?: Omit<MapBrand, 'inside'>;
  /** Losse Protomaps-kleuren voor wie verder wil dan de groepen hierboven. */
  advanced?: Partial<Record<keyof Flavor, string>>;
}

/** Welke Protomaps-kleuren bij welke kleurgroep horen. */
export const BRAND_COLOR_KEYS: Record<BrandColor, (keyof Flavor)[]> = {
  land: ['background', 'earth', 'pedestrian', 'pier', 'industrial', 'school', 'hospital', 'military', 'aerodrome', 'sand', 'beach'],
  water: ['water'],
  green: ['park_a', 'park_b', 'wood_a', 'wood_b', 'scrub_a', 'scrub_b', 'zoo'],
  buildings: ['buildings'],
  roads: [
    'other',
    'minor_service',
    'minor_a',
    'minor_b',
    'link',
    'major',
    'highway',
    'bridges_other',
    'bridges_minor',
    'bridges_link',
    'bridges_major',
    'bridges_highway',
    'tunnel_other',
    'tunnel_minor',
    'tunnel_link',
    'tunnel_major',
    'tunnel_highway',
    'runway',
  ],
  roadEdges: [
    'minor_service_casing',
    'minor_casing',
    'link_casing',
    'major_casing_late',
    'major_casing_early',
    'highway_casing_late',
    'highway_casing_early',
    'bridges_other_casing',
    'bridges_minor_casing',
    'bridges_link_casing',
    'bridges_major_casing',
    'bridges_highway_casing',
    'tunnel_other_casing',
    'tunnel_minor_casing',
    'tunnel_link_casing',
    'tunnel_major_casing',
    'tunnel_highway_casing',
  ],
  railway: ['railway', 'boundaries'],
  labels: ['roads_label_minor', 'roads_label_major', 'subplace_label', 'city_label', 'state_label', 'country_label', 'address_label', 'ocean_label'],
  labelHalo: ['roads_label_minor_halo', 'roads_label_major_halo', 'subplace_label_halo', 'city_label_halo', 'state_label_halo', 'address_label_halo'],
};

/** Kant-en-klare huisstijlen; startpunt om zelf aan te passen in de beheeromgeving. */
export const BRAND_PRESETS: readonly { id: string; name: string; brand: MapBrand }[] = [
  {
    id: 'the-hunt',
    name: 'The Hunt (zwart-wit, kleur in het speelveld)',
    brand: {
      flavor: 'white',
      colors: { land: '#ffffff', water: '#111111', green: '#e4e4e4', buildings: '#e3e3e3', roads: '#111111', roadEdges: '#111111', railway: '#111111', labels: '#111111', labelHalo: '#ffffff' },
      inside: {
        flavor: 'light',
        colors: { land: '#fbf8f1', water: '#7cc0ea', green: '#a8d48a', buildings: '#ead9c0', roads: '#111111', roadEdges: '#111111', railway: '#111111', labels: '#111111', labelHalo: '#fbf8f1' },
        pois: true,
      },
    },
  },
  {
    id: 'zwart-wit',
    name: 'Zwart-wit',
    brand: {
      flavor: 'white',
      colors: { land: '#ffffff', water: '#111111', green: '#e4e4e4', buildings: '#e3e3e3', roads: '#111111', roadEdges: '#111111', railway: '#111111', labels: '#111111', labelHalo: '#ffffff' },
    },
  },
  {
    id: 'nacht',
    name: 'Nacht',
    brand: {
      flavor: 'dark',
      colors: { land: '#14171b', water: '#0d2533', green: '#1b2024', buildings: '#262b31', roads: '#b7b1a3', roadEdges: '#14171b', railway: '#e9e4d6', labels: '#e9e4d6', labelHalo: '#14171b' },
    },
  },
  {
    id: 'schatkaart',
    name: 'Schatkaart',
    brand: {
      flavor: 'light',
      colors: { land: '#ead8b1', water: '#9fbcb4', green: '#dcc79a', buildings: '#d2b885', roads: '#4e321a', roadEdges: '#ead8b1', railway: '#3b2412', labels: '#3b2412', labelHalo: '#ead8b1' },
    },
  },
  {
    id: 'nest-mundo',
    name: 'Nest Mundo (licht en vriendelijk)',
    brand: {
      flavor: 'light',
      colors: { land: '#f7f4ec', water: '#9fd3e8', green: '#bfe3a5', buildings: '#e8e0d0', roads: '#ffffff', roadEdges: '#d8cfbd', labels: '#4a4a4a', labelHalo: '#f7f4ec' },
      pois: true,
    },
  },
  {
    id: 'world-of-city-escapes',
    name: 'World of City Escapes (donker met goud)',
    brand: {
      flavor: 'black',
      colors: { land: '#101114', water: '#1c2a38', green: '#17201a', buildings: '#22242a', roads: '#c9a24a', roadEdges: '#101114', railway: '#7a6630', labels: '#e8d9a8', labelHalo: '#101114' },
    },
  },
  { id: 'licht', name: 'Gewone kleurenkaart', brand: { flavor: 'light', pois: true } },
];

/** Kleuren van de basisstijl met de eigen kleuren eroverheen. */
export function brandFlavor(brand: Omit<MapBrand, 'inside'>): Flavor {
  const base = namedFlavor(BRAND_FLAVORS.includes(brand.flavor) ? brand.flavor : 'light');
  const out: Flavor = { ...base };
  const set = out as unknown as Record<string, string>;
  for (const group of BRAND_COLORS) {
    const color = brand.colors?.[group];
    if (!isColor(color)) continue;
    for (const key of BRAND_COLOR_KEYS[group]) set[key] = color;
  }
  for (const [key, color] of Object.entries(brand.advanced ?? {})) if (isColor(color)) set[key] = color;
  if (!brand.pois) delete out.pois;
  else if (!out.pois) out.pois = namedFlavor('light').pois!;
  return out;
}

function isColor(v: unknown): v is string {
  return typeof v === 'string' && /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(v);
}

/** Een MapLibre-stijl (los getypt: de engine kent MapLibre zelf niet). */
export interface BrandStyle {
  version: 8;
  name?: string;
  glyphs: string;
  sprite?: string;
  sources: Record<string, { type: 'vector'; url: string; attribution: string }>;
  layers: { id: string; type: string; [key: string]: unknown }[];
}

export const PROTOMAPS_ATTRIBUTION = '<a href="https://protomaps.com">Protomaps</a> © <a href="https://openstreetmap.org/copyright">OpenStreetMap</a>';

/**
 * Map met letters en pictogrammen naast de kaartbestanden: kaarten/steden/x.pmtiles
 * → kaarten/assets/. Zo hoort bij elk kaartbestand vanzelf de juiste map.
 */
export function brandAssetsBase(tilesUrl: string): string {
  const http = tilesUrl.replace(/^pmtiles:\/\//, '');
  return new URL('../assets/', http).toString();
}

/** Pictogrammen bij de basisstijl (Protomaps heeft een set per basisstijl). */
export function spriteUrl(assets: string, flavor: BrandFlavor): string {
  return `${assets}sprites/v4/${flavor}`;
}

/**
 * Maakt de MapLibre-stijl van een huisstijl.
 *
 * @param tiles kaartbestand: https-adres of al met pmtiles:// (zoals een
 *   bestand op de telefoon, pmtiles://file:///...).
 * @param assets map met letters en pictogrammen (eindigt op /); standaard naast het kaartbestand.
 * @param lang taal voor plaatsnamen (straatnamen blijven zoals ze zijn).
 */
export function brandStyle(brand: Omit<MapBrand, 'inside'>, tiles: string, options: { assets?: string; lang?: string } = {}): BrandStyle {
  const assets = options.assets ?? brandAssetsBase(tiles);
  const flavor = brandFlavor(brand);
  const showLabels = brand.labels !== false;
  const showBuildings = brand.buildings !== false;
  const all = layers('protomaps', flavor, { lang: options.lang ?? 'nl' }) as unknown as BrandStyle['layers'];
  const list = all.filter((l) => (showLabels || l.type !== 'symbol') && (showBuildings || l.id !== 'buildings'));
  const style: BrandStyle = {
    version: 8,
    glyphs: `${assets}fonts/{fontstack}/{range}.pbf`,
    sources: {
      protomaps: {
        type: 'vector',
        url: tiles.startsWith('pmtiles://') ? tiles : `pmtiles://${tiles}`,
        attribution: PROTOMAPS_ATTRIBUTION,
      },
    },
    layers: list,
  };
  if (brand.pois && showLabels) style.sprite = spriteUrl(assets, BRAND_FLAVORS.includes(brand.flavor) ? brand.flavor : 'light');
  return style;
}

// ---------------------------------------------------------------------------
// Kaartbestanden per stad
// ---------------------------------------------------------------------------

/** Opslagbak in Supabase met de kaartbestanden, letters en pictogrammen. */
export const MAP_BUCKET = 'kaarten';

/** Eén stad in kaarten/steden.json (gemaakt door .github/workflows/kaart-stad.yml). */
export interface MapCity {
  /** Korte naam, zoals "leeuwarden". */
  id: string;
  name: string;
  /** West, zuid, oost, noord. */
  bbox: [number, number, number, number];
  /** Adres van het kaartbestand (https, .pmtiles). */
  url: string;
  /** Datum van de wereldkaart waaruit geknipt is (JJJJMMDD). */
  built: string;
  /** Grootte in bytes. */
  size?: number;
}

/** Adres van de lijst met steden in een Supabase-project. */
export function mapCitiesUrl(supabaseUrl: string): string {
  return `${supabaseUrl.replace(/\/$/, '')}/storage/v1/object/public/${MAP_BUCKET}/steden.json`;
}

/**
 * De stad waarvan het kaartbestand dit gebied helemaal bevat; bij meer
 * steden de kleinste. Zonder passende stad undefined.
 */
export function cityForArea(cities: readonly MapCity[], area: [number, number, number, number]): MapCity | undefined {
  const [w, s, e, n] = area;
  const fits = cities.filter((c) => c.bbox[0] <= w && c.bbox[1] <= s && c.bbox[2] >= e && c.bbox[3] >= n);
  const size = (c: MapCity) => (c.bbox[2] - c.bbox[0]) * (c.bbox[3] - c.bbox[1]);
  return fits.sort((a, b) => size(a) - size(b))[0];
}

/** Tekens die we vooraf ophalen: Latijnse letters met accenten, en leestekens als ’ en –. */
export const BRAND_GLYPH_RANGES = ['0-255', '256-511', '8192-8447'];

/**
 * Letters en pictogrammen die deze stijl gebruikt, om vooraf op te halen
 * voor offline spelen. De lettertypen staan soms in een expressie, dus we
 * zoeken alle "Noto Sans ..."-namen in de lagen.
 */
export function brandAssetUrls(style: BrandStyle): string[] {
  const fonts = new Set<string>(JSON.stringify(style.layers).match(/Noto Sans [A-Za-z ]+?(?=")/g) ?? []);
  const urls: string[] = [];
  for (const font of [...fonts].sort()) {
    for (const range of BRAND_GLYPH_RANGES) urls.push(style.glyphs.replace('{fontstack}', encodeURIComponent(font)).replace('{range}', range));
  }
  if (style.sprite) for (const suffix of ['.json', '.png', '@2x.json', '@2x.png']) urls.push(style.sprite + suffix);
  return urls;
}
