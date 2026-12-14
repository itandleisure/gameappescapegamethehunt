import type { Rule } from '@hunt/engine';
import { describe, expect, it } from 'vitest';
import { applyRuleTranslations, ruleTranslationJob, untranslatedLanguages } from '../src/lib/rule-translate.js';

const rule: Rule = {
  id: 'moment-60',
  when: { kind: 'elapsed', minutes: 60 },
  then: [
    { kind: 'message', text: { nl: 'Er zijn 60 minuten verstreken.', en: '60 minutes have passed.' } },
    { kind: 'show', select: { task: 'kompas' }, on: 'list' },
    { kind: 'message', text: { nl: 'Succes!' } },
  ],
};

describe('berichten in het spelverloop vertalen', () => {
  it('stuurt de Nederlandse berichten naar de vertaler, met hun plek in de regel', () => {
    expect(ruleTranslationJob(rule, 'nl', ['en', 'de'])).toEqual({
      texts: { 'message.0': 'Er zijn 60 minuten verstreken.', 'message.2': 'Succes!' },
      filled: 1,
    });
    expect(ruleTranslationJob(rule, 'nl', ['en'], true).texts).toEqual({ 'message.2': 'Succes!' });
  });

  it('zet vertalingen terug en laat bestaande staan met emptyOnly', () => {
    const tr = { en: { 'message.0': 'Sixty minutes!', 'message.2': 'Good luck!' }, de: { 'message.2': 'Viel Glück!' } };
    const kept = applyRuleTranslations(rule, tr, true);
    expect(kept.then[0]).toEqual({ kind: 'message', text: { nl: 'Er zijn 60 minuten verstreken.', en: '60 minutes have passed.' } });
    expect(kept.then[2]).toEqual({ kind: 'message', text: { nl: 'Succes!', en: 'Good luck!', de: 'Viel Glück!' } });
    expect(kept.then[1]).toBe(rule.then[1]);
    expect(applyRuleTranslations(rule, tr, false).then[0]).toMatchObject({ text: { en: 'Sixty minutes!' } });
  });

  it('weet welke talen nog ontbreken', () => {
    expect(untranslatedLanguages(rule, 'nl', ['en', 'de', 'fr'])).toEqual(['en', 'de', 'fr']);
    const done = applyRuleTranslations(rule, { en: { 'message.2': 'Good luck!' } }, true);
    expect(untranslatedLanguages(done, 'nl', ['en', 'de'])).toEqual(['de']);
  });
});
