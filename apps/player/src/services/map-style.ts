import { mapStyleFor, type MapSource, type ResolvedMapStyle } from '@hunt/engine';
import { localOwnMap } from './map-download';

export type ResolvedStyle = ResolvedMapStyle;

/**
 * Wat de kaart moet tekenen (zie mapStyleFor in de engine). Staat het
 * kaartbestand van de eigen kaart al op de telefoon (na het downloaden bij het
 * aanmelden), dan leest de kaart het daaruit, ook zonder bereik. Zie docs/kaart.md.
 */
export function resolveMapStyle(styleUrl: string, map: MapSource | undefined): { style: ResolvedStyle; inside?: ResolvedStyle } {
  return mapStyleFor(styleUrl, map, { local: map?.tiles ? localOwnMap(map.tiles) : null });
}
