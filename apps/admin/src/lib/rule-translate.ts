/**
 * Berichten in het spelverloop vertalen: welke teksten van een regel naar de
 * vertaaldienst gaan en hoe de vertalingen terugkomen. Puur (zonder netwerk),
 * zodat het te testen is.
 *
 * Velden heten zoals in de tabel `translations`: message.<n>, waarbij n de
 * plek van de actie in de regel is (zoals in game-model.ts).
 */
import type { Rule } from '@hunt/engine';
import { isBlank, type Translations, type TranslationJob } from './task-translate';

/** Alle berichten van een regel, met hun plek in de regel. */
function messages(rule: Rule) {
  return rule.then.flatMap((a, i) => (a.kind === 'message' ? [{ field: `message.${i}`, text: a.text as Record<string, string | undefined> }] : []));
}

/**
 * Wat er vanuit de brontaal te vertalen is. Met `emptyOnly` alleen berichten
 * waar in minstens één doeltaal nog niets staat.
 */
export function ruleTranslationJob(rule: Rule, source: string, targets: readonly string[], emptyOnly = false): TranslationJob {
  const texts: Record<string, string> = {};
  let filled = 0;
  for (const m of messages(rule)) {
    const src = m.text[source];
    if (isBlank(src)) continue;
    const done = targets.filter((l) => !isBlank(m.text[l])).length;
    if (emptyOnly && done === targets.length) continue;
    texts[m.field] = src!;
    filled += done;
  }
  return { texts, filled };
}

/** Zet vertalingen in de berichten. Met `emptyOnly` blijft een tekst die er al stond staan. */
export function applyRuleTranslations(rule: Rule, translations: Translations, emptyOnly: boolean): Rule {
  return {
    ...rule,
    then: rule.then.map((a, i) => {
      if (a.kind !== 'message') return a;
      let text = a.text;
      for (const [lang, byField] of Object.entries(translations)) {
        const value = byField[`message.${i}`];
        if (value === undefined || isBlank(value)) continue;
        if (emptyOnly && !isBlank((text as Record<string, string | undefined>)[lang])) continue;
        text = { ...text, [lang]: value };
      }
      return { ...a, text };
    }),
  };
}

/** Doeltalen waarin minstens één bericht (met een brontekst) nog leeg is. */
export function untranslatedLanguages(rule: Rule, source: string, targets: readonly string[]): string[] {
  const ms = messages(rule).filter((m) => !isBlank(m.text[source]));
  return targets.filter((l) => ms.some((m) => isBlank(m.text[l])));
}
