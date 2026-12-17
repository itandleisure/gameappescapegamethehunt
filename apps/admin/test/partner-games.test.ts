import { describe, expect, it } from 'vitest';
import type { BaseVersion } from '../src/lib/game-store.js';
import { chainBaseVersion, partnerVersionChoices, withKnownTasks } from '../src/lib/game-store.js';
import { changeEntries, entryLabel, isVisible, valueText } from '../src/lib/game-changes.js';

const game = (layer: 'base' | 'city' | 'partner' | 'client', base_version: number | null = null) => ({
  game: { id: layer, layer, slug: layer, parent_id: null, languages: ['nl'], default_language: 'nl', settings: {}, base_version },
});

describe('partnerspel: templateversie', () => {
  it('het partnerspel bepaalt de versie, anders de stad', () => {
    expect(chainBaseVersion([game('base'), game('city', 3)])).toBe(3);
    expect(chainBaseVersion([game('base'), game('city', 3), game('partner', 2)])).toBe(2);
    expect(chainBaseVersion([game('base'), game('city', 3), game('partner', 2), game('client')])).toBe(2);
    expect(chainBaseVersion([game('base'), game('city', null)])).toBe(null);
  });

  it('kiezen tussen het minimum en de versie van de stad', () => {
    const v = (n: number): BaseVersion => ({ version: n, name: null, note: null, created_at: '' });
    const all = [v(5), v(4), v(3), v(2), v(1)];
    expect(partnerVersionChoices(all, 2, 4).map((x) => x.version)).toEqual([4, 3, 2]);
    expect(partnerVersionChoices(all, null, null).map((x) => x.version)).toEqual([5, 4, 3, 2, 1]);
  });

  it('aanpassingen van de stad voor nieuwere opdrachten tellen niet mee', () => {
    const variants = [
      {
        id: 'stad',
        layer: 'city' as const,
        name: { nl: 'Stad' },
        overrides: [
          { target: { task: 'oud', field: 'location' as const }, value: { lat: 1, lng: 2, radius: 3 } },
          { target: { task: 'nieuw', field: 'location' as const }, value: { lat: 1, lng: 2, radius: 3 } },
          { target: { game: 'name' as const }, value: { nl: 'x' } },
        ],
      },
    ];
    const out = withKnownTasks(variants, { tasks: [{ id: 'oud' }] as never });
    expect(out[0]!.overrides.map((o) => ('task' in o.target ? o.target.task : o.target.game))).toEqual(['oud', 'name']);
  });
});

describe('wijzigingenlog', () => {
  const t = (key: string, vars?: Record<string, string | number>) => key.replace(/\{(\w+)\}/g, (_, k: string) => String(vars?.[k] ?? ''));

  it('weghalen en opnieuw invoegen telt als één wijziging, en zonder verschil als geen', () => {
    const summary = {
      entries: [
        { k: 'puzzel-4 · body', lang: 'nl', old: 'Oud', new: null },
        { k: 'puzzel-4 · title', lang: 'nl', old: 'Titel', new: null },
        { k: 'puzzel-4 · body', lang: 'nl', old: null, new: 'Nieuw' },
        { k: 'puzzel-4 · title', lang: 'nl', old: null, new: 'Titel' },
      ],
    };
    expect(changeEntries({ summary })).toEqual([{ k: 'puzzel-4 · body', lang: 'nl', old: 'Oud', new: 'Nieuw' }]);
    expect(isVisible({ kind: 'texts', summary: { entries: summary.entries.filter((e) => e.k.endsWith('title')) } })).toBe(false);
    expect(isVisible({ kind: 'published', summary: { version: 3 } })).toBe(true);
  });

  it('leesbare namen en waarden', () => {
    expect(entryLabel('puzzel-4 · hint.1', t)).toBe('puzzel-4 · hint 2');
    expect(entryLabel('puzzel-4 · option.0', t)).toBe('puzzel-4 · keuze 1');
    expect(entryLabel('puzzel-4 · answer', t)).toBe('puzzel-4 · antwoord');
    expect(valueText({ type: 'text', accepted: ['noord', 'north'] })).toBe('noord, north');
    expect(valueText({ type: 'number', value: 159 })).toBe('159');
    expect(valueText(null)).toBe('–');
  });
});
