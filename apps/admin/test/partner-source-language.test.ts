import { describe, expect, it } from 'vitest';
import { theHuntBase } from '../../../packages/engine/test/fixtures/the-hunt.js';
import type { OverridableRow } from '../src/lib/game-model.js';
import { allPartnerFieldChanges, openTaskCount, PARTNER_FIELDS } from '../src/lib/partner-fields.js';
import { taskToForm, type TaskForm } from '../src/lib/task-form.js';
import { changedSourceFields, sourceFirst, sourceLanguage } from '../src/lib/task-translate.js';

const form = (patch: Partial<TaskForm> = {}): TaskForm => ({
  ...taskToForm(theHuntBase.tasks[0]!),
  title: { nl: 'De toren', en: 'The tower', de: 'Der Turm' },
  body: { nl: '<p>Tel de ramen.</p>', en: '<p>Count the windows.</p>', de: '<p>Zähle die Fenster.</p>' },
  hasConfirm: false,
  confirm: {},
  correctComment: {},
  wrongComment: {},
  answerType: 'text',
  options: [],
  correct: [],
  hints: [],
  ...patch,
});

describe('brontaal van een partner', () => {
  it('gebruikt de brontaal van de partner als het spel die taal heeft', () => {
    expect(sourceLanguage(['nl', 'en', 'de'], 'nl', 'en')).toBe('en');
    expect(sourceLanguage(['nl', 'fr'], 'nl', 'de')).toBe('nl');
    expect(sourceLanguage(['nl', 'en'], 'nl', null)).toBe('nl');
  });

  it('zet de brontaal vooraan', () => {
    expect(sourceFirst(['nl', 'en', 'de', 'fr'], 'de')).toEqual(['de', 'nl', 'en', 'fr']);
    expect(sourceFirst(['nl', 'en'], 'de')).toEqual(['nl', 'en']);
  });

  it('ziet welke brontekst is aangepast terwijl de andere talen nog oud zijn', () => {
    const before = form();
    const after = form({ title: { ...before.title, en: 'The old tower' } });
    expect(changedSourceFields(before, after, 'en')).toEqual({ title: 'The old tower' });
    // Nederlands aangepast, maar de brontaal is Engels: niets te kopiëren.
    expect(changedSourceFields(before, form({ title: { ...before.title, nl: 'Oude toren' } }), 'en')).toEqual({});
  });

  it('stelt niets meer voor als de andere talen al zijn bijgewerkt', () => {
    const before = form();
    const after = form({ title: { nl: 'De oude toren', en: 'The old tower', de: 'Der alte Turm' } });
    expect(changedSourceFields(before, after, 'en')).toEqual({});
  });

  it('kijkt alleen naar de velden die de laag aanpast', () => {
    const before = form();
    const after = form({ title: { ...before.title, en: 'X' }, body: { ...before.body, en: '<p>Y</p>' } });
    expect(Object.keys(changedSourceFields(before, after, 'en', (g) => g === 'body'))).toEqual(['body']);
  });
});

describe('alle opdrachten openzetten voor partners', () => {
  const rows: OverridableRow[] = [
    ...PARTNER_FIELDS.map((field) => ({ task_id: 't1', field, layers: ['partner' as const], label: null })),
    { task_id: 't2', field: 'answer', layers: ['client'], label: 'Oplossing' },
  ];

  it('telt welke opdrachten al open staan', () => {
    expect(openTaskCount(rows, ['t1', 't2', 't3'])).toBe(1);
  });

  it('opent alle opdrachten en laat bestaande lagen staan', () => {
    const c = allPartnerFieldChanges(rows, ['t1', 't2', 't3'], true);
    expect(c.update).toEqual([{ task_id: 't2', field: 'answer', layers: ['client', 'partner'] }]);
    expect(c.insert).toHaveLength(PARTNER_FIELDS.length * 2 - 1);
    expect(c.remove).toEqual([]);
  });

  it('zet alles weer dicht', () => {
    const c = allPartnerFieldChanges(rows, ['t1', 't2', 't3'], false);
    expect(c.remove).toHaveLength(PARTNER_FIELDS.length);
    expect(c.insert).toEqual([]);
  });
});
