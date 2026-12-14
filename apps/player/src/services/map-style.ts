import { brandStyle, DEFAULT_MAP_SOURCE, insideStyleUrl, OWN_MAP_STYLE, ownMap, type BrandStyle, type MapSource } from '@hunt/engine';
import { localOwnMap } from './map-download';

export type ResolvedStyle = string | BrandStyle;

/**
 * Wat de kaart moet tekenen: een stijladres zoals altijd, of voor de eigen
 * kaart een stijl die we hier maken uit de huisstijl en het kaartbestand van
 * de stad. Staat het kaartbestand al op de telefoon (na het downloaden bij
 * het aanmelden), dan leest de kaart het daaruit, ook zonder bereik.
 * Zie docs/kaart.md.
 */
export function resolveMapStyle(styleUrl: string, map: MapSource | undefined, lang = 'nl'): { style: ResolvedStyle; inside?: ResolvedStyle } {
  if (styleUrl !== OWN_MAP_STYLE) {
    const inside = insideStyleUrl(styleUrl);
    return inside ? { style: styleUrl, inside } : { style: styleUrl };
  }
  const own = ownMap(map);
  if (!own) return { style: map?.styleUrl ?? DEFAULT_MAP_SOURCE.styleUrl };
  const local = localOwnMap(own.tiles);
  const tiles = local?.tiles ?? own.tiles;
  const options = local ? { assets: local.assets, lang } : { lang };
  const style = brandStyle(own.brand, tiles, options);
  return own.brand.inside ? { style, inside: brandStyle(own.brand.inside, tiles, options) } : { style };
}
