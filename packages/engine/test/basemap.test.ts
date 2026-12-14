import { describe, expect, it } from 'vitest';
import { BRAND_PRESETS, brandAssetsBase, brandAssetUrls, brandFlavor, brandStyle, cityForArea, mapCitiesUrl, type MapCity } from '../src/basemap.js';
import { OWN_MAP_STYLE, ownMap } from '../src/types.js';
import { gameStyleUrl, mapStyleFor, mapStyleKey } from '../src/own-map.js';
import type { BrandStyle } from '../src/basemap.js';

const TILES = 'https://abc.supabase.co/storage/v1/object/public/kaarten/steden/leeuwarden-20261214.pmtiles';

describe('eigen kaart', () => {
  it('zet letters en pictogrammen naast het kaartbestand', () => {
    expect(brandAssetsBase(TILES)).toBe('https://abc.supabase.co/storage/v1/object/public/kaarten/assets/');
    expect(brandAssetsBase(`pmtiles://${TILES}`)).toBe('https://abc.supabase.co/storage/v1/object/public/kaarten/assets/');
  });

  it('maakt een MapLibre-stijl met het kaartbestand als bron', () => {
    const style = brandStyle({ flavor: 'light' }, TILES);
    expect(style.version).toBe(8);
    expect(style.sources.protomaps!.url).toBe(`pmtiles://${TILES}`);
    expect(style.glyphs).toBe('https://abc.supabase.co/storage/v1/object/public/kaarten/assets/fonts/{fontstack}/{range}.pbf');
    expect(style.sprite).toBeUndefined();
    expect(style.layers.some((l) => l.id === 'buildings')).toBe(true);
    expect(style.layers.some((l) => l.type === 'symbol')).toBe(true);
  });

  it('werkt met een bestand op de telefoon', () => {
    const style = brandStyle({ flavor: 'dark', pois: true }, 'pmtiles://file:///data/kaarten/leeuwarden.pmtiles', { assets: 'file:///data/kaarten/assets/' });
    expect(style.sources.protomaps!.url).toBe('pmtiles://file:///data/kaarten/leeuwarden.pmtiles');
    expect(style.sprite).toBe('file:///data/kaarten/assets/sprites/v4/dark');
    expect(style.layers.some((l) => l.id === 'pois')).toBe(true);
  });

  it('zet eigen kleuren op alle onderdelen van een groep', () => {
    const f = brandFlavor({ flavor: 'light', colors: { water: '#123456', roads: '#ff0000' }, advanced: { highway: '#00ff00' } });
    expect(f.water).toBe('#123456');
    expect(f.minor_a).toBe('#ff0000');
    expect(f.bridges_major).toBe('#ff0000');
    expect(f.highway).toBe('#00ff00');
  });

  it('negeert ongeldige kleuren', () => {
    const f = brandFlavor({ flavor: 'light', colors: { water: 'rood' } });
    expect(f.water).toBe(brandFlavor({ flavor: 'light' }).water);
  });

  it('laat namen en gebouwen weg als dat gekozen is', () => {
    const style = brandStyle({ flavor: 'light', labels: false, buildings: false }, TILES);
    expect(style.layers.some((l) => l.type === 'symbol')).toBe(false);
    expect(style.layers.some((l) => l.id === 'buildings')).toBe(false);
  });

  it('heeft werkende huisstijlen klaarstaan', () => {
    for (const p of BRAND_PRESETS) {
      expect(brandStyle(p.brand, TILES).layers.length).toBeGreaterThan(10);
      if (p.brand.inside) expect(brandStyle(p.brand.inside, TILES).layers.length).toBeGreaterThan(10);
    }
  });

  it('kiest de kleinste stad waar het speelveld in past', () => {
    const cities: MapCity[] = [
      { id: 'nl', name: 'Nederland', bbox: [3, 50, 8, 54], url: 'a', built: '20261214' },
      { id: 'lwd', name: 'Leeuwarden', bbox: [5.7, 53.15, 5.9, 53.25], url: 'b', built: '20261214' },
    ];
    expect(cityForArea(cities, [5.78, 53.19, 5.82, 53.21])?.id).toBe('lwd');
    expect(cityForArea(cities, [5.0, 52.3, 5.1, 52.4])?.id).toBe('nl');
    expect(cityForArea(cities, [10, 40, 11, 41])).toBeUndefined();
  });

  it('herkent een spel met eigen kaart', () => {
    expect(ownMap(undefined)).toBeNull();
    expect(ownMap({ styleUrl: 'x' })).toBeNull();
    expect(ownMap({ styleUrl: 'x', brand: { flavor: 'light' } })).toBeNull();
    expect(ownMap({ styleUrl: 'x', brand: { flavor: 'light' }, tiles: TILES })).toEqual({ brand: { flavor: 'light' }, tiles: TILES });
  });

  it('kent het adres van de lijst met steden', () => {
    expect(mapCitiesUrl('https://abc.supabase.co/')).toBe('https://abc.supabase.co/storage/v1/object/public/kaarten/steden.json');
  });
});

describe('letters en pictogrammen vooraf ophalen', () => {
  it('noemt de lettertypen en pictogrammen van de stijl', () => {
    const urls = brandAssetUrls(brandStyle({ flavor: 'light', pois: true }, TILES));
    const base = 'https://abc.supabase.co/storage/v1/object/public/kaarten/assets/';
    expect(urls).toContain(`${base}fonts/Noto%20Sans%20Regular/0-255.pbf`);
    expect(urls).toContain(`${base}fonts/Noto%20Sans%20Italic/256-511.pbf`);
    expect(urls).toContain(`${base}sprites/v4/light@2x.png`);
    expect(urls.every((u) => u.startsWith(base))).toBe(true);
  });
});

describe('stijl kiezen voor de kaart', () => {
  const map = { styleUrl: 'https://example.org/oud.json', brand: BRAND_PRESETS[0]!.brand, tiles: TILES };

  it('maakt de eigen kaart, met binnenstijl', () => {
    expect(gameStyleUrl(map)).toBe(OWN_MAP_STYLE);
    const r = mapStyleFor(OWN_MAP_STYLE, map);
    expect(typeof r.style).toBe('object');
    expect(typeof r.inside).toBe('object');
  });

  it('leest het bestand op het apparaat als dat er is', () => {
    const r = mapStyleFor(OWN_MAP_STYLE, map, { local: { tiles: 'pmtiles://file:///k/a.pmtiles', assets: 'file:///k/assets/' } });
    expect((r.style as BrandStyle).sources.protomaps!.url).toBe('pmtiles://file:///k/a.pmtiles');
    expect((r.style as BrandStyle).glyphs).toBe('file:///k/assets/fonts/{fontstack}/{range}.pbf');
  });

  it('valt terug op het stijladres zonder kaartbestand', () => {
    const { tiles: _t, ...withoutTiles } = map;
    expect(gameStyleUrl(withoutTiles)).toBe('https://example.org/oud.json');
    expect(mapStyleFor(OWN_MAP_STYLE, withoutTiles).style).toBe('https://example.org/oud.json');
    expect(mapStyleFor('https://example.org/x.json', map).style).toBe('https://example.org/x.json');
  });

  it('geeft een vaste sleutel die meeverandert met de huisstijl', () => {
    const a = mapStyleKey(OWN_MAP_STYLE, map);
    expect(a).toBe(mapStyleKey(OWN_MAP_STYLE, { ...map }));
    expect(a).not.toBe(mapStyleKey(OWN_MAP_STYLE, { ...map, brand: { flavor: 'dark' } }));
    expect(mapStyleKey('https://example.org/x.json', map)).toBe('https://example.org/x.json');
  });
});
