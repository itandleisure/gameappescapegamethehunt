/**
 * Wat er anders is tussen twee gepubliceerde versies van een spel (een stad of
 * klant). Elke publicatie bewaart het complete spelpakket zoals de app het
 * speelt; deze module vergelijkt twee pakketten en geeft per opdracht, regel,
 * einde en tabblad wat er veranderd is, in dezelfde vorm als de vergelijking
 * van templateversies (zie template-diff.ts), zodat TemplateDiff het toont.
 * Puur, zodat het te testen is.
 */
import { distanceMeters, type GamePackage, type LatLng, type Task, type TaskLocation, type Text } from '@hunt/engine';
import { tKey } from './i18n';
import { textDetails, type Change, type ChangeDetail, type TemplateChanges, type Texts } from './template-diff';

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** Teksten van een onderdeel als veld -> taal -> tekst; `fields` geeft per veldnaam de Text. */
function texts(fields: Record<string, Text | undefined>): Texts {
  const out: Texts = new Map();
  for (const [field, text] of Object.entries(fields)) {
    if (!text) continue;
    const byLang = new Map<string, string>();
    for (const [lang, value] of Object.entries(text)) if (typeof value === 'string' && value !== '') byLang.set(lang, value);
    if (byLang.size) out.set(field, byLang);
  }
  return out;
}

function pick(text: Text | undefined, lang: string): string {
  if (!text) return '';
  return text[lang as keyof Text] ?? Object.values(text).find((v) => !!v) ?? '';
}

function taskTexts(t: Task): Texts {
  const fields: Record<string, Text | undefined> = {
    title: t.title,
    body: t.body,
    confirm: t.confirm,
    correctComment: t.correctComment,
    wrongComment: t.wrongComment,
  };
  (t.hints ?? []).forEach((h, i) => (fields[`hint.${i}`] = h.text));
  if (t.answer.type === 'choice' || t.answer.type === 'multi') t.answer.options.forEach((o, i) => (fields[`option.${i}`] = o));
  return texts(fields);
}

/** Het antwoord zonder de teksten van de keuzes (die tellen als tekstwijziging). */
function answerCore(t: Task): unknown {
  const a = t.answer;
  return a.type === 'choice' || a.type === 'multi' ? { ...a, options: a.options.length } : a;
}

const round = (m: number) => Math.max(1, Math.round(m));

/** Uitleg bij een verplaatste of aangepaste locatie. */
function locationDetails(before: Task, after: Task): ChangeDetail[] {
  const out: ChangeDetail[] = [];
  const one = (b: TaskLocation | undefined, a: TaskLocation | undefined, track?: string) => {
    const vars: Record<string, string | number> = track ? { track } : {};
    if (!b && !a) return;
    if (!b) return void out.push({ text: track ? tKey('locatie track {track} toegevoegd') : tKey('locatie toegevoegd'), vars });
    if (!a) return void out.push({ text: track ? tKey('locatie track {track} weggehaald') : tKey('locatie weggehaald'), vars });
    const moved = distanceMeters(b, a);
    if (moved >= 0.5) out.push({ text: track ? tKey('track {track} {m} m verplaatst') : tKey('locatie {m} m verplaatst'), vars: { ...vars, m: round(moved) } });
    if (b.radius !== a.radius)
      out.push({ text: track ? tKey('straal track {track} {from} → {to} m') : tKey('straal {from} → {to} m'), vars: { ...vars, from: b.radius, to: a.radius } });
  };
  one(before.location, after.location);
  const tb = before.trackLocations ?? {};
  const ta = after.trackLocations ?? {};
  const tracks = [...new Set([...Object.keys(tb), ...Object.keys(ta)])].sort((x, y) => Number(x) - Number(y));
  for (const tr of tracks) one(tb[Number(tr)], ta[Number(tr)], tr);
  return out;
}

const imageOf = (t: Task) => [t.image, t.images, t.mapImage, t.illustration, t.playfieldImage, (t.hints ?? []).map((h) => h.image ?? null)];

function taskChanges(before: GamePackage, after: GamePackage, source: string, ignoreImages: boolean): Change[] {
  const out: Change[] = [];
  const old = new Map(before.tasks.map((t, i) => [t.id, { t, i }]));
  const now = new Set(after.tasks.map((t) => t.id));
  // Volgorde vergelijken zonder nieuwe en weggehaalde opdrachten.
  const oldOrder = before.tasks.filter((t) => now.has(t.id)).map((t) => t.id);
  const newOrder = after.tasks.filter((t) => old.has(t.id)).map((t) => t.id);
  after.tasks.forEach((t) => {
    const name = pick(t.title, source) || t.id;
    const prev = old.get(t.id);
    if (!prev) {
      out.push({ area: 'task', key: t.id, name, kind: 'new', details: [] });
      return;
    }
    const b = prev.t;
    const details: ChangeDetail[] = [];
    if (b.points !== t.points) details.push({ text: tKey('punten {from} → {to}'), vars: { from: b.points, to: t.points } });
    if ((b.wrongPoints ?? 0) !== (t.wrongPoints ?? 0))
      details.push({ text: tKey('strafpunten {from} → {to}'), vars: { from: b.wrongPoints ?? 0, to: t.wrongPoints ?? 0 } });
    if (!same(answerCore(b), answerCore(t))) details.push({ text: tKey('antwoord of soort vraag aangepast') });
    if (!same((b.hints ?? []).map((h) => h.cost), (t.hints ?? []).map((h) => h.cost))) details.push({ text: tKey('kosten van hints aangepast') });
    if (!same([...(b.tags ?? [])].sort(), [...(t.tags ?? [])].sort())) details.push({ text: tKey('labels aangepast') });
    if (!!b.retryUntilCorrect !== !!t.retryUntilCorrect) details.push({ text: tKey('instellingen aangepast') });
    details.push(...locationDetails(b, t));
    if (!ignoreImages && !same(imageOf(b), imageOf(t))) details.push({ text: tKey('foto aangepast') });
    if (b.mapLabel !== t.mapLabel || b.mapIcon !== t.mapIcon) details.push({ text: tKey('kaarticoon aangepast') });
    if (oldOrder.indexOf(t.id) !== newOrder.indexOf(t.id)) details.push({ text: tKey('andere plek in de lijst') });
    details.push(...textDetails(taskTexts(b), taskTexts(t), source));
    if (details.length) out.push({ area: 'task', key: t.id, name, kind: 'changed', details });
  });
  for (const [id, { t }] of old) {
    if (!now.has(id)) out.push({ area: 'task', key: id, name: pick(t.title, source) || id, kind: 'removed', details: [] });
  }
  return out;
}

/** Teksten in de acties van een regel (berichten aan het team). */
function ruleTexts(actions: GamePackage['rules'][number]['then']): Texts {
  const fields: Record<string, Text | undefined> = {};
  let n = 0;
  for (const a of actions) if (a.kind === 'message') fields[`message.${n++}`] = a.text;
  return texts(fields);
}

function ruleChanges(before: GamePackage, after: GamePackage, source: string): Change[] {
  const out: Change[] = [];
  const old = new Map(before.rules.map((r) => [r.id, r]));
  const now = new Set(after.rules.map((r) => r.id));
  const noTexts = (actions: GamePackage['rules'][number]['then']) => actions.map((a) => (a.kind === 'message' ? { kind: 'message' } : a));
  for (const r of after.rules) {
    const name = r.label || r.id;
    const b = old.get(r.id);
    if (!b) {
      out.push({ area: 'rule', key: r.id, name, kind: 'new', details: [] });
      continue;
    }
    const details: ChangeDetail[] = [];
    if ((b.label ?? '') !== (r.label ?? '')) details.push({ text: tKey('omschrijving was: {old}'), vars: { old: b.label || b.id } });
    if (!same(b.when, r.when)) details.push({ text: tKey('wanneer of voorwaarde aangepast') });
    if (!same(noTexts(b.then), noTexts(r.then))) details.push({ text: tKey('wat er gebeurt is aangepast') });
    details.push(...textDetails(ruleTexts(b.then), ruleTexts(r.then), source));
    if (details.length) out.push({ area: 'rule', key: r.id, name, kind: 'changed', details });
  }
  for (const [id, b] of old) if (!now.has(id)) out.push({ area: 'rule', key: id, name: b.label || id, kind: 'removed', details: [] });
  return out;
}

function endingChanges(before: GamePackage, after: GamePackage, source: string): Change[] {
  const out: Change[] = [];
  const old = new Map(before.endings.map((e) => [e.id, e]));
  const now = new Set(after.endings.map((e) => e.id));
  for (const e of after.endings) {
    const name = pick(e.title, source) || e.id;
    const b = old.get(e.id);
    if (!b) {
      out.push({ area: 'ending', key: e.id, name, kind: 'new', details: [] });
      continue;
    }
    const details: ChangeDetail[] = [];
    if (b.bonus !== e.bonus) details.push({ text: tKey('bonuspunten {from} → {to}'), vars: { from: b.bonus, to: e.bonus } });
    details.push(...textDetails(texts({ title: b.title, body: b.body }), texts({ title: e.title, body: e.body }), source));
    if (details.length) out.push({ area: 'ending', key: e.id, name, kind: 'changed', details });
  }
  for (const [id, b] of old) if (!now.has(id)) out.push({ area: 'ending', key: id, name: pick(b.title, source) || id, kind: 'removed', details: [] });
  return out;
}

function playgroundChanges(before: GamePackage, after: GamePackage, source: string): Change[] {
  const out: Change[] = [];
  const old = new Map((before.playgrounds ?? []).map((p) => [p.id, p]));
  const now = new Set((after.playgrounds ?? []).map((p) => p.id));
  for (const p of after.playgrounds ?? []) {
    const name = pick(p.name, source) || p.id;
    const b = old.get(p.id);
    if (!b) {
      out.push({ area: 'playground', key: p.id, name, kind: 'new', details: [] });
      continue;
    }
    const details: ChangeDetail[] = [];
    if (!same(b.code, p.code)) details.push({ text: tKey('vakjes met de GPS-code aangepast') });
    if (!same(b.reveal, p.reveal)) details.push({ text: tKey('foto met afgedekte vakken aangepast') });
    details.push(...textDetails(texts({ name: b.name, body: b.body }), texts({ name: p.name, body: p.body }), source));
    if (details.length) out.push({ area: 'playground', key: p.id, name, kind: 'changed', details });
  }
  for (const [id, b] of old) if (!now.has(id)) out.push({ area: 'playground', key: id, name: pick(b.name, source) || id, kind: 'removed', details: [] });
  return out;
}

/** Wijzigingen aan het spel als geheel: verzamelpunt, speelveld, kaart, GPS … */
function generalDetails(before: GamePackage, after: GamePackage, source: string): ChangeDetail[] {
  const out: ChangeDetail[] = [];
  out.push(...textDetails(texts({ name: before.name }), texts({ name: after.name }), source));
  const mb = before.meetingPoint;
  const ma = after.meetingPoint;
  if (!mb && ma) out.push({ text: tKey('verzamelpunt toegevoegd') });
  else if (mb && !ma) out.push({ text: tKey('verzamelpunt weggehaald') });
  else if (mb && ma) {
    const moved = distanceMeters(mb as LatLng, ma as LatLng);
    if (moved >= 0.5) out.push({ text: tKey('verzamelpunt {m} m verplaatst'), vars: { m: round(moved) } });
    if ((mb.radius ?? null) !== (ma.radius ?? null)) out.push({ text: tKey('straal van het verzamelpunt aangepast') });
    out.push(...textDetails(texts({ meetingPoint: mb.text }), texts({ meetingPoint: ma.text }), source));
  }
  if (!same(before.boundary, after.boundary)) out.push({ text: tKey('speelveld (grens) aangepast') });
  if (!same(before.map, after.map) || !same(before.mapOverlay, after.mapOverlay)) out.push({ text: tKey('kaartstijl of kaartlaag aangepast') });
  if (!same(before.gps, after.gps)) out.push({ text: tKey('GPS-instellingen aangepast') });
  if ((before.caughtPenalty ?? null) !== (after.caughtPenalty ?? null))
    out.push({ text: tKey('strafpunten bij gepakt {from} → {to}'), vars: { from: before.caughtPenalty ?? '–', to: after.caughtPenalty ?? '–' } });
  if ((before.briefing ?? null) !== (after.briefing ?? null)) out.push({ text: tKey('speluitleg vóór de start aangepast') });
  if (!same(before.sequences, after.sequences)) out.push({ text: tKey('reeksen (schermen na elkaar) aangepast') });
  if (before.defaultLanguage !== after.defaultLanguage)
    out.push({ text: tKey('standaardtaal {from} → {to}'), vars: { from: before.defaultLanguage.toUpperCase(), to: after.defaultLanguage.toUpperCase() } });
  return out;
}

/**
 * Alles wat er in gepubliceerde versie `after` anders is dan in `before`.
 * `ignoreImages`: foto's niet vergelijken, voor een pakket dat nog niet
 * gepubliceerd is (de illustraties en het speelveldkaartje komen er pas bij het
 * publiceren in).
 */
export function packageChanges(before: GamePackage, after: GamePackage, { ignoreImages = false } = {}): TemplateChanges {
  const source = after.languages.includes('nl' as never) ? 'nl' : after.defaultLanguage;
  const bl = before.languages ?? [];
  const al = after.languages ?? [];
  return {
    languagesAdded: al.filter((l) => !bl.includes(l)),
    languagesRemoved: bl.filter((l) => !al.includes(l)),
    settingsChanged: false,
    glossaryChanged: false,
    general: generalDetails(before, after, source),
    changes: [
      ...taskChanges(before, after, source, ignoreImages),
      ...ruleChanges(before, after, source),
      ...endingChanges(before, after, source),
      ...playgroundChanges(before, after, source),
    ],
  };
}

/** Korte telling voor in de lijst: "3 opdrachten, 1 regel". */
export function changeCounts(c: TemplateChanges): Record<'general' | Change['area'], number> {
  const n = { general: c.general?.length ?? 0, game: 0, task: 0, rule: 0, ending: 0, playground: 0 };
  for (const ch of c.changes) n[ch.area]++;
  n.general += c.languagesAdded.length + c.languagesRemoved.length;
  return n;
}
