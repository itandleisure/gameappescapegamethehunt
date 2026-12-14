import { brandStyle, type BrandStyle } from './basemap.js';
import { DEFAULT_MAP_SOURCE, insideStyleUrl, OWN_MAP_STYLE, ownMap, type MapSource } from './types.js';

export type ResolvedMapStyle = string | BrandStyle;

/**
 * Wat een kaart moet tekenen bij deze gekozen stijl: een stijladres zoals
 * altijd, of voor de eigen kaart (OWN_MAP_STYLE) een stijl gemaakt uit de
 * huisstijl en het kaartbestand van de stad. `local` = kaartbestand en letters
 * op het apparaat zelf (na downloaden), zodat de kaart ook zonder bereik werkt.
 * `inside` = andere stijl binnen het speelveld (alleen in de webkaart).
 */
export function mapStyleFor(
  styleUrl: string,
  map: MapSource | undefined | null,
  options: { local?: { tiles: string; assets: string } | null; lang?: string } = {},
): { style: ResolvedMapStyle; inside?: ResolvedMapStyle } {
  if (styleUrl !== OWN_MAP_STYLE) {
    const inside = insideStyleUrl(styleUrl);
    return inside ? { style: styleUrl, inside } : { style: styleUrl };
  }
  const own = ownMap(map);
  if (!own) return { style: map?.styleUrl ?? DEFAULT_MAP_SOURCE.styleUrl };
  const tiles = options.local?.tiles ?? own.tiles;
  const opts = { ...(options.local ? { assets: options.local.assets } : {}), ...(options.lang ? { lang: options.lang } : {}) };
  const style = brandStyle(own.brand, tiles, opts);
  return own.brand.inside ? { style, inside: brandStyle(own.brand.inside, tiles, opts) } : { style };
}

/** De stijl die een spel zelf kiest: de eigen kaart als die er is, anders het stijladres. */
export function gameStyleUrl(map: MapSource | undefined | null): string {
  return ownMap(map) ? OWN_MAP_STYLE : (map?.styleUrl ?? DEFAULT_MAP_SOURCE.styleUrl);
}

/** Vaste tekst die verandert zodra de getekende kaart verandert (voor vergelijken en bestandsnamen). */
export function mapStyleKey(styleUrl: string, map: MapSource | undefined | null): string {
  const own = styleUrl === OWN_MAP_STYLE ? ownMap(map) : null;
  return own ? `${OWN_MAP_STYLE}:${JSON.stringify([own.brand, own.tiles])}` : styleUrl;
}
