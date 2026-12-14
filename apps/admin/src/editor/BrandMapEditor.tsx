'use client';
import { BRAND_COLORS, BRAND_FLAVORS, brandFlavor, type BrandColor, type BrandFlavor, type MapBrand, type MapCity, type MapSource } from '@hunt/engine';
import { useState } from 'react';
import { tKey } from '@/lib/i18n';
import { useT } from '@/lib/language';

/** Namen van de kleurgroepen in de beheeromgeving. */
const COLOR_LABELS: Record<BrandColor, string> = {
  land: tKey('Land'),
  water: tKey('Water'),
  green: tKey('Groen'),
  buildings: tKey('Gebouwen'),
  roads: tKey('Straten'),
  roadEdges: tKey('Straatranden'),
  railway: tKey('Spoor'),
  labels: tKey('Namen'),
  labelHalo: tKey('Rand om namen'),
};

const FLAVOR_LABELS: Record<BrandFlavor, string> = {
  light: tKey('Licht'),
  dark: tKey('Donker'),
  white: tKey('Wit'),
  grayscale: tKey('Grijs'),
  black: tKey('Zwart'),
};

/** Kleur zoals een kleurkiezer hem wil (#rrggbb). */
function pickerColor(brand: Omit<MapBrand, 'inside'>, group: BrandColor): string {
  const own = brand.colors?.[group];
  if (own && /^#[0-9a-f]{6}$/i.test(own)) return own;
  const key = { land: 'earth', water: 'water', green: 'park_a', buildings: 'buildings', roads: 'minor_a', roadEdges: 'minor_casing', railway: 'railway', labels: 'roads_label_minor', labelHalo: 'roads_label_minor_halo' }[group];
  const c = (brandFlavor(brand) as unknown as Record<string, string>)[key] ?? '#888888';
  return /^#[0-9a-f]{6}$/i.test(c) ? c : /^#[0-9a-f]{3}$/i.test(c) ? `#${[...c.slice(1)].map((x) => x + x).join('')}` : '#888888';
}

/** Gebied met ongeveer 1 km extra rondom, afgerond op 3 decimalen (ruim 100 m). */
function withMargin([w, s, e, n]: [number, number, number, number]): number[] {
  const dLat = 0.009;
  const dLng = 0.009 / Math.cos((((s + n) / 2) * Math.PI) / 180);
  const r = (v: number) => Math.round(v * 1000) / 1000;
  return [r(w - dLng), r(s - dLat), r(e + dLng), r(n + dLat)];
}

/**
 * Huisstijl van de eigen kaart aanpassen: kaartbestand, basisstijl, kleuren
 * en wat er op de kaart staat, apart voor binnen en buiten het speelveld.
 * Zie docs/kaart.md.
 */
export function BrandMapEditor({
  source,
  cities,
  suggested,
  area,
  disabled,
  onChange,
}: {
  /** Gebied van het speelveld (west, zuid, oost, noord), om een kaartbestand voor te maken. */
  area?: [number, number, number, number] | undefined;
  source: MapSource & { brand: MapBrand };
  cities: MapCity[];
  /** Stad waarin het speelveld past (voorstel als er nog geen kaartbestand gekozen is). */
  suggested: MapCity | undefined;
  disabled: boolean;
  onChange: (next: MapSource) => void;
}) {
  const t = useT();
  const [part, setPart] = useState<'outer' | 'inner'>('outer');
  const brand = source.brand;
  const edited: Omit<MapBrand, 'inside'> = part === 'inner' && brand.inside ? brand.inside : brand;
  const update = (patch: Partial<Omit<MapBrand, 'inside'>>) => {
    if (part === 'inner' && brand.inside) onChange({ ...source, brand: { ...brand, inside: { ...brand.inside, ...patch } } });
    else onChange({ ...source, brand: { ...brand, ...patch } });
  };
  const known = cities.some((c) => c.url === source.tiles);

  return (
    <div className="card" style={{ margin: '8px 0' }}>
      <div className="row" style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'flex-end' }}>
        <div style={{ flex: '0 1 260px' }}>
          <label htmlFor="kaartbestand">{t('Kaartbestand')}</label>
          <select
            id="kaartbestand"
            disabled={disabled}
            value={source.tiles ?? ''}
            onChange={(e) => {
              const next = { ...source };
              if (e.target.value) next.tiles = e.target.value;
              else delete next.tiles;
              onChange(next);
            }}
          >
            <option value="">{t('Geen kaartbestand')}</option>
            {cities.map((c) => (
              <option key={c.url} value={c.url}>
                {c.name} ({c.built})
              </option>
            ))}
            {source.tiles && !known ? <option value={source.tiles}>{source.tiles.split('/').pop()}</option> : null}
          </select>
        </div>
        <label className="check" style={{ flex: '0 1 auto', margin: 0 }}>
          <input
            type="checkbox"
            disabled={disabled}
            checked={!!brand.inside}
            onChange={(e) => {
              const { inside: _old, ...outer } = brand;
              if (e.target.checked) onChange({ ...source, brand: { ...outer, inside: { flavor: 'light', pois: true } } });
              else {
                setPart('outer');
                onChange({ ...source, brand: outer });
              }
            }}
          />
          {t('Andere stijl binnen het speelveld')}
        </label>
        {brand.inside ? (
          <div style={{ flex: '0 1 auto' }} role="group">
            <button className={part === 'outer' ? '' : 'secondary'} onClick={() => setPart('outer')}>
              {t('Buiten het speelveld')}
            </button>{' '}
            <button className={part === 'inner' ? '' : 'secondary'} onClick={() => setPart('inner')}>
              {t('Binnen het speelveld')}
            </button>
          </div>
        ) : null}
      </div>
      {!source.tiles ? (
        <p className="notice">
          {suggested
            ? t('Kies een kaartbestand; {name} past bij dit speelveld.', { name: suggested.name })
            : t('Nog geen kaartbestand voor dit speelveld. Maak er een via GitHub › Actions › Kaart per stad; tot die tijd zien spelers de gewone kaart.')}
          {area ? (
            <>
              <br />
              {t('Gebied van dit speelveld voor de workflow:')} <code>{withMargin(area).join(',')}</code>
            </>
          ) : null}
        </p>
      ) : null}
      <div className="row" style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'flex-end', marginTop: 8 }}>
        <div style={{ flex: '0 1 140px' }}>
          <label htmlFor="basis">{t('Basis')}</label>
          <select id="basis" disabled={disabled} value={edited.flavor} onChange={(e) => update({ flavor: e.target.value as BrandFlavor })}>
            {BRAND_FLAVORS.map((f) => (
              <option key={f} value={f}>
                {t(FLAVOR_LABELS[f])}
              </option>
            ))}
          </select>
        </div>
        {BRAND_COLORS.map((group) => (
          <div key={group} style={{ flex: '0 0 auto', textAlign: 'center' }}>
            <label htmlFor={`kleur-${group}`} style={{ fontSize: 12 }}>
              {t(COLOR_LABELS[group])}
            </label>
            <input
              id={`kleur-${group}`}
              type="color"
              disabled={disabled}
              value={pickerColor(edited, group)}
              onChange={(e) => update({ colors: { ...edited.colors, [group]: e.target.value } })}
              style={{ width: 44, height: 32, padding: 0 }}
            />
          </div>
        ))}
        <button className="link" disabled={disabled} onClick={() => update({ colors: {} })}>
          {t('Kleuren van de basis')}
        </button>
      </div>
      <div className="row" style={{ display: 'flex', gap: 16, flexWrap: 'wrap', marginTop: 8 }}>
        <label className="check" style={{ margin: 0 }}>
          <input type="checkbox" disabled={disabled} checked={edited.labels !== false} onChange={(e) => update({ labels: e.target.checked })} />
          {t('Straat- en plaatsnamen')}
        </label>
        <label className="check" style={{ margin: 0 }}>
          <input type="checkbox" disabled={disabled} checked={!!edited.pois} onChange={(e) => update({ pois: e.target.checked })} />
          {t('Pictogrammen (winkels, musea)')}
        </label>
        <label className="check" style={{ margin: 0 }}>
          <input type="checkbox" disabled={disabled} checked={edited.buildings !== false} onChange={(e) => update({ buildings: e.target.checked })} />
          {t('Gebouwen')}
        </label>
      </div>
    </div>
  );
}
