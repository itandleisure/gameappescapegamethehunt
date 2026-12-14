import { describe, expect, it } from 'vitest';
import type { LayerRows, TranslationRow } from '../src/lib/game-model.js';
import { hasChanges, templateChanges } from '../src/lib/template-diff.js';

const tr = (entity: TranslationRow['entity'], entity_id: string, field: string, lang: string, text: string): TranslationRow => ({ entity, entity_id, field, lang, text });

function rows(over: Partial<LayerRows> = {}): LayerRows {
  return {
    game: { id: 'g', layer: 'base', slug: 's', parent_id: null, languages: ['nl', 'en'], default_language: 'nl', settings: {} },
    tasks: [
      { id: 't1', key: 'puzzel-1', position: 0, answer: { type: 'text' }, points: 10, wrong_points: 0, tags: [], hint_costs: [], has_confirm: false, retry_until_correct: false },
    ],
    locations: [],
    rules: [{ key: 'tijdlijn-10', position: 0, label: '10 - Puzzel 1', condition: { kind: 'elapsed', minutes: 10 }, actions: [{ kind: 'message' }] }],
    playgrounds: [],
    overridable: [],
    overrides: [],
    translations: [
      tr('task', 'puzzel-1', 'title', 'nl', 'Puzzel 1'),
      tr('task', 'puzzel-1', 'title', 'en', 'Puzzle 1'),
      tr('task', 'puzzel-1', 'body', 'nl', 'Zoek het'),
      tr('rule', 'tijdlijn-10', 'message.0', 'nl', '10 minuten'),
    ],
    ...over,
  };
}

describe('wat is er anders tussen templateversies', () => {
  it('niets veranderd', () => {
    expect(hasChanges(templateChanges(rows(), rows()))).toBe(false);
  });

  it('noemt talen, opdrachten, vertalingen en regels', () => {
    const before = rows();
    const after = rows({
      game: { ...before.game, languages: ['nl', 'en', 'fr'] },
      tasks: [{ ...before.tasks[0]!, points: 20 }, { ...before.tasks[0]!, id: 't2', key: 'puzzel-2', position: 1 }],
      translations: [
        tr('task', 'puzzel-1', 'title', 'nl', 'Puzzel 1'),
        tr('task', 'puzzel-1', 'title', 'en', 'Puzzle one'),
        tr('task', 'puzzel-1', 'title', 'fr', 'Énigme 1'),
        tr('task', 'puzzel-1', 'body', 'nl', 'Zoek het goed'),
        tr('task', 'puzzel-1', 'body', 'fr', 'Cherchez'),
        tr('task', 'puzzel-2', 'title', 'nl', 'Puzzel 2'),
        tr('rule', 'tijdlijn-10', 'message.0', 'nl', '10 minuten'),
        tr('rule', 'tijdlijn-10', 'message.0', 'fr', '10 minutes'),
      ],
    });
    const c = templateChanges(before, after);
    expect(c.languagesAdded).toEqual(['fr']);
    const p1 = c.changes.find((x) => x.key === 'puzzel-1')!;
    expect(p1.kind).toBe('changed');
    expect(p1.details).toContainEqual({ text: 'punten {from} → {to}', vars: { from: 10, to: 20 } });
    expect(p1.details).toContainEqual({ text: '{field} aangepast', field: { text: 'tekst' } });
    expect(p1.details).toContainEqual({ text: 'vertaald naar {langs}', vars: { langs: 'FR' } });
    expect(p1.details).toContainEqual({ text: 'vertaling {lang} aangepast ({parts})', vars: { lang: 'EN', parts: '~1' } });
    expect(c.changes.find((x) => x.key === 'puzzel-2')).toMatchObject({ kind: 'new', name: 'Puzzel 2' });
    expect(c.changes.find((x) => x.key === 'tijdlijn-10')).toMatchObject({ area: 'rule', details: [{ text: 'vertaald naar {langs}', vars: { langs: 'FR' } }] });
  });

  it('weggehaalde opdracht', () => {
    const c = templateChanges(rows(), rows({ tasks: [] }));
    expect(c.changes.find((x) => x.key === 'puzzel-1')).toMatchObject({ kind: 'removed', name: 'Puzzel 1' });
  });
});
