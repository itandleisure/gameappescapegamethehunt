import { describe, expect, it } from 'vitest';
import type { TranslationRow } from '../src/lib/game-model.js';
import { sourcesForEdits, sourcesForTranslations, staleJobs, staleTranslations } from '../src/lib/translation-sources.js';

const tr = (entity_id: string, field: string, lang: string, text: string): TranslationRow => ({ entity: 'task', entity_id, field, lang, text });

describe('verouderde vertalingen', () => {
  const rows = [
    tr('p1', 'title', 'nl', 'Zoek de toren'),
    tr('p1', 'title', 'fr', 'Cherchez la tour'),
    tr('p1', 'title', 'de', 'Sucht den Turm'),
    tr('p1', 'body', 'nl', 'Nieuwe tekst'),
    tr('p1', 'body', 'fr', 'Ancien texte'),
  ];

  it('alleen als de brontekst veranderd is sinds de vertaling', () => {
    const sources = [
      { entity: 'task' as const, entity_id: 'p1', field: 'title', lang: 'fr', source_text: 'Zoek de toren' },
      { entity: 'task' as const, entity_id: 'p1', field: 'body', lang: 'fr', source_text: 'Oude tekst' },
      // de: geen bron bekend, dus niet verouderd
    ];
    const stale = staleTranslations(rows, sources, 'nl');
    expect(stale).toEqual([{ entity: 'task', entity_id: 'p1', field: 'body', lang: 'fr', source: 'Nieuwe tekst', text: 'Ancien texte' }]);
    const [job] = staleJobs(stale);
    expect(job).toMatchObject({ entity: 'task', key: 'p1', texts: { body: 'Nieuwe tekst' }, langs: ['fr'] });
    expect(job!.pairs.has('body\u0000fr')).toBe(true);
  });

  it('onthoudt de bron bij vertalen en bij handmatige verbeteringen', () => {
    expect(sourcesForTranslations('task', 'p1', { title: 'Zoek' }, { fr: { title: 'Cherchez' } })).toEqual([
      { entity: 'task', entity_id: 'p1', field: 'title', lang: 'fr', source_text: 'Zoek' },
    ]);
    const before = { title: { nl: 'Zoek', fr: 'Cherche', de: 'Sucht' } };
    const after = { title: { nl: 'Zoek', fr: 'Cherchez', de: 'Sucht' } };
    expect(sourcesForEdits('task', 'p1', before, after, 'nl')).toEqual([
      { entity: 'task', entity_id: 'p1', field: 'title', lang: 'fr', source_text: 'Zoek' },
    ]);
  });
});
