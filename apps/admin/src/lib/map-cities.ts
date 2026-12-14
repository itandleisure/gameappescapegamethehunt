import { mapCitiesUrl, type MapCity } from '@hunt/engine';
import { SUPABASE_URL } from './supabase-config';

let loading: Promise<MapCity[]> | null = null;

/**
 * Steden met een eigen kaartbestand (kaarten/steden.json in de Supabase-
 * opslag, bijgewerkt door GitHub › Actions › Kaart per stad). Leeg als er nog
 * niets is of de lijst niet te laden is.
 */
export function loadMapCities(): Promise<MapCity[]> {
  loading ??= fetch(mapCitiesUrl(SUPABASE_URL), { cache: 'no-store' })
    .then((res) => (res.ok ? (res.json() as Promise<{ cities?: MapCity[] }>) : { cities: [] }))
    .then((data) => (Array.isArray(data.cities) ? data.cities : []))
    .catch(() => {
      loading = null;
      return [];
    });
  return loading;
}
