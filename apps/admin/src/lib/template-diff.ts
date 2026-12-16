/**
 * Wat er precies anders is tussen twee versies van een basisspel (twee
 * templateversies, of de laatste templateversie en de werkversie): per
 * opdracht, regel, einde en tabblad welke teksten, vertalingen en
 * instellingen zijn veranderd. Puur, zodat het te testen is.
 */
import type { LayerRows, TranslationRow } from './game-model';
import { tKey } from './i18n';

export type ChangeKind = 'new' | 'removed' | 'changed';
export type ChangeArea = 'game' | 'task' | 'rule' | 'ending' | 'playground';

/** Eén regel uitleg bij een wijziging; `text` is een Nederlandse sleutel voor t(). */
export interface ChangeDetail {
  text: string;
  vars?: Record<string, string | number>;
  /** Vult {field} in de tekst: de naam van het veld (zelf ook te vertalen). */
  field?: ChangeDetail;
}

export interface Change {
  area: ChangeArea;
  key: string;
  /** Naam in de standaardtaal (titel van de opdracht, omschrijving van de regel …). */
  name: string;
  kind: ChangeKind;
  details: ChangeDetail[];
}

const FIELD_NAMES: Record<string, string> = {
  title: tKey('titel'),
  body: tKey('tekst'),
  confirm: tKey('bevestiging'),
  correctComment: tKey('feedback bij goed'),
  wrongComment: tKey('feedback bij fout'),
  name: tKey('naam'),
  meetingPoint: tKey('verzamelpunt'),
};

/** Leesbare naam van een veld, zoals "hint 2" of "bericht 1". */
export function fieldName(field: string): ChangeDetail {
  const m = /^(hint|option|message)\.(\d+)$/.exec(field);
  if (m) {
    const n = Number(m[2]) + 1;
    return m[1] === 'hint' ? { text: tKey('hint {n}'), vars: { n } } : m[1] === 'option' ? { text: tKey('antwoord {n}'), vars: { n } } : { text: tKey('bericht {n}'), vars: { n } };
  }
  return { text: FIELD_NAMES[field] ?? field };
}

export type Texts = Map<string, Map<string, string>>; // veld -> taal -> tekst

function textsOf(rows: LayerRows, entity: TranslationRow['entity'], id: string): Texts {
  const out: Texts = new Map();
  for (const r of rows.translations) {
    if (r.entity !== entity || r.entity_id !== id) continue;
    if (!out.has(r.field)) out.set(r.field, new Map());
    out.get(r.field)!.set(r.lang, r.text);
  }
  return out;
}

/**
 * Tekstwijzigingen van één onderdeel. Wijzigingen in de brontaal staan per
 * veld; vertalingen worden samengevat per taal ("FR: 3 teksten aangepast").
 */
export function textDetails(before: Texts, after: Texts, source: string): ChangeDetail[] {
  const out: ChangeDetail[] = [];
  const fields = [...new Set([...before.keys(), ...after.keys()])].sort();
  const perLang = new Map<string, { added: number; changed: number; removed: number }>();
  for (const field of fields) {
    const b = before.get(field) ?? new Map<string, string>();
    const a = after.get(field) ?? new Map<string, string>();
    for (const lang of new Set([...b.keys(), ...a.keys()])) {
      const was = b.get(lang);
      const now = a.get(lang);
      if (was === now) continue;
      if (lang === source) {
        const f = fieldName(field);
        out.push(
          was === undefined
            ? { text: tKey('{field} toegevoegd'), field: f }
            : now === undefined
              ? { text: tKey('{field} weggehaald'), field: f }
              : { text: tKey('{field} aangepast'), field: f },
        );
        continue;
      }
      const c = perLang.get(lang) ?? { added: 0, changed: 0, removed: 0 };
      if (was === undefined) c.added++;
      else if (now === undefined) c.removed++;
      else c.changed++;
      perLang.set(lang, c);
    }
  }
  const added = [...perLang].filter(([, c]) => c.added && !c.changed && !c.removed).map(([l]) => l);
  if (added.length) out.push({ text: tKey('vertaald naar {langs}'), vars: { langs: added.map((l) => l.toUpperCase()).join(', ') } });
  for (const [lang, c] of perLang) {
    if (added.includes(lang)) continue;
    const parts = [c.added ? `+${c.added}` : '', c.changed ? `~${c.changed}` : '', c.removed ? `−${c.removed}` : ''].filter(Boolean).join(' ');
    out.push({ text: tKey('vertaling {lang} aangepast ({parts})'), vars: { lang: lang.toUpperCase(), parts } });
  }
  return out;
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

function nameOf(rows: LayerRows, entity: TranslationRow['entity'], id: string, field: string, lang: string): string {
  const list = rows.translations.filter((r) => r.entity === entity && r.entity_id === id && r.field === field);
  return (list.find((r) => r.lang === lang) ?? list[0])?.text ?? '';
}

function taskChanges(before: LayerRows, after: LayerRows, source: string): Change[] {
  const out: Change[] = [];
  const old = new Map(before.tasks.map((t) => [t.key, t]));
  const now = new Map(after.tasks.map((t) => [t.key, t]));
  const locs = (rows: LayerRows, id: string) =>
    rows.locations
      .filter((l) => l.task_id === id)
      .map((l) => `${l.track}|${l.lat}|${l.lng}|${l.radius}`)
      .sort();
  const cityFields = (rows: LayerRows, id: string) =>
    rows.overridable
      .filter((o) => o.task_id === id)
      .map((o) => `${o.field}|${[...o.layers].sort().join(',')}`)
      .sort();
  for (const t of [...after.tasks].sort((a, b) => a.position - b.position)) {
    const name = nameOf(after, 'task', t.key, 'title', source) || t.key;
    const b = old.get(t.key);
    if (!b) {
      out.push({ area: 'task', key: t.key, name, kind: 'new', details: [] });
      continue;
    }
    const details: ChangeDetail[] = [];
    if (b.points !== t.points) details.push({ text: tKey('punten {from} → {to}'), vars: { from: b.points, to: t.points } });
    if (b.wrong_points !== t.wrong_points) details.push({ text: tKey('strafpunten {from} → {to}'), vars: { from: b.wrong_points, to: t.wrong_points } });
    if (!same(b.answer, t.answer)) details.push({ text: tKey('antwoord of soort vraag aangepast') });
    if (!same(b.hint_costs, t.hint_costs)) details.push({ text: tKey('kosten van hints aangepast') });
    if (!same([...b.tags].sort(), [...t.tags].sort())) details.push({ text: tKey('labels aangepast') });
    if (b.has_confirm !== t.has_confirm || b.retry_until_correct !== t.retry_until_correct || !same(b.settings ?? {}, t.settings ?? {}))
      details.push({ text: tKey('instellingen aangepast') });
    if (!same(locs(before, b.id), locs(after, t.id))) details.push({ text: tKey('locatie aangepast') });
    if (!same(cityFields(before, b.id), cityFields(after, t.id))) details.push({ text: tKey('wat een stad mag aanpassen is veranderd') });
    if (b.position !== t.position && before.tasks.length === after.tasks.length) details.push({ text: tKey('andere plek in de lijst') });
    details.push(...textDetails(textsOf(before, 'task', t.key), textsOf(after, 'task', t.key), source));
    if (details.length) out.push({ area: 'task', key: t.key, name, kind: 'changed', details });
  }
  for (const [key] of old) {
    if (!now.has(key)) out.push({ area: 'task', key, name: nameOf(before, 'task', key, 'title', source) || key, kind: 'removed', details: [] });
  }
  return out;
}

function ruleChanges(before: LayerRows, after: LayerRows, source: string): Change[] {
  const out: Change[] = [];
  const old = new Map(before.rules.map((r) => [r.key, r]));
  const now = new Set(after.rules.map((r) => r.key));
  for (const r of [...after.rules].sort((a, b) => a.position - b.position)) {
    const name = r.label || r.key;
    const b = old.get(r.key);
    if (!b) {
      out.push({ area: 'rule', key: r.key, name, kind: 'new', details: [] });
      continue;
    }
    const details: ChangeDetail[] = [];
    if ((b.label ?? '') !== (r.label ?? '')) details.push({ text: tKey('omschrijving was: {old}'), vars: { old: b.label || b.key } });
    if (!same(b.condition, r.condition)) details.push({ text: tKey('wanneer of voorwaarde aangepast') });
    if (!same(b.actions, r.actions)) details.push({ text: tKey('wat er gebeurt is aangepast') });
    details.push(...textDetails(textsOf(before, 'rule', r.key), textsOf(after, 'rule', r.key), source));
    if (details.length) out.push({ area: 'rule', key: r.key, name, kind: 'changed', details });
  }
  for (const [key, b] of old) if (!now.has(key)) out.push({ area: 'rule', key, name: b.label || key, kind: 'removed', details: [] });
  return out;
}

/** Eindes, tabbladen en het spel zelf: alleen teksten (en of ze er zijn). */
function textEntityChanges(before: LayerRows, after: LayerRows, source: string, entity: 'ending' | 'playground' | 'game'): Change[] {
  const ids = (rows: LayerRows) => new Set(rows.translations.filter((r) => r.entity === entity).map((r) => r.entity_id));
  const b = ids(before);
  const a = ids(after);
  const out: Change[] = [];
  const nameField = entity === 'ending' ? 'title' : 'name';
  for (const id of [...new Set([...b, ...a])].sort()) {
    const name = entity === 'game' ? '' : nameOf(after, entity, id, nameField, source) || nameOf(before, entity, id, nameField, source) || id;
    if (!b.has(id)) out.push({ area: entity, key: id, name, kind: 'new', details: [] });
    else if (!a.has(id)) out.push({ area: entity, key: id, name, kind: 'removed', details: [] });
    else {
      const details = textDetails(textsOf(before, entity, id), textsOf(after, entity, id), source);
      if (details.length) out.push({ area: entity, key: id, name, kind: 'changed', details });
    }
  }
  return out;
}

export interface TemplateChanges {
  /** Talen die erbij zijn gekomen of weg zijn. */
  languagesAdded: string[];
  languagesRemoved: string[];
  /** Instellingen van het spel (reeksen, eindes, speelveld …). */
  settingsChanged: boolean;
  /** De woordenlijst voor de vertaler. */
  glossaryChanged: boolean;
  /** Losse wijzigingen aan het spel als geheel (alleen bij gepubliceerde versies, zie version-diff.ts). */
  general?: ChangeDetail[];
  changes: Change[];
}

/** Instellingen die het spel zelf raken (zonder woordenlijst en afvinklijst). */
function gameSettings(rows: LayerRows): Record<string, unknown> {
  const { glossary: _g, todo: _t, ...rest } = rows.game.settings ?? {};
  return rest;
}

/** Alles wat er in `after` anders is dan in `before`. */
export function templateChanges(before: LayerRows, after: LayerRows): TemplateChanges {
  const source = after.game.languages.includes('nl') ? 'nl' : after.game.default_language;
  const bl = before.game.languages ?? [];
  const al = after.game.languages ?? [];
  return {
    languagesAdded: al.filter((l) => !bl.includes(l)),
    languagesRemoved: bl.filter((l) => !al.includes(l)),
    settingsChanged: !same(gameSettings(before), gameSettings(after)),
    glossaryChanged: !same(before.game.settings?.glossary ?? {}, after.game.settings?.glossary ?? {}),
    changes: [
      ...textEntityChanges(before, after, source, 'game'),
      ...taskChanges(before, after, source),
      ...ruleChanges(before, after, source),
      ...textEntityChanges(before, after, source, 'ending'),
      ...textEntityChanges(before, after, source, 'playground'),
    ],
  };
}

/** Is er iets veranderd? */
export function hasChanges(c: TemplateChanges): boolean {
  return c.languagesAdded.length + c.languagesRemoved.length + c.changes.length + (c.general?.length ?? 0) > 0 || c.settingsChanged || c.glossaryChanged;
}
