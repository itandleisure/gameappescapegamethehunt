'use client';
/**
 * Spellen lezen, importeren en publiceren via Supabase. De omzetting tussen
 * engine-model en rijen staat in game-model.ts.
 */
import { composeGame, CompositionError, type BaseGame, type GamePackage, type Variant } from '@hunt/engine';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  baseToRows,
  rowsToBase,
  rowsToVariant,
  variantToRows,
  type GameRow,
  type LayerRows,
  type TaskRow,
} from './game-model';
import { applyGameSettings, DEFAULT_SETTINGS, parseSettings, type GameSettings } from './org-settings';
import { withCurrentName } from './game-name';
import { PUZZLE_COLUMNS, applyPuzzles, puzzleChoice, type PuzzleRow } from './puzzles';
import { centredLocations, centredMeetingPoint, citySlug, newTodoState, type Place } from './city-rollout';
import { mediaPath } from './map-settings';
import { loadMaplibre } from './maplibre';
import { withPlayfieldImage } from './playfield-image';
import { withIllustrations } from './illustrations';
import { t as tr } from './i18n';
import type { CustomRows } from './custom-variant';

/** Zoveel rijen geeft Supabase hooguit per aanvraag (max_rows). */
const PAGE = 1000;

const GAME_COLUMNS = 'id, org_id, layer, slug, parent_id, languages, default_language, settings, base_version';

function check<T>(result: { data: T | null; error: { message: string } | null }): T {
  if (result.error) throw new Error(result.error.message);
  return result.data as T;
}

/** Alle rijen van één laag. */
export async function loadLayer(db: SupabaseClient, gameId: string): Promise<LayerRows> {
  // Per 1000 rijen: meer geeft de server niet in één keer. Een template in 25
  // talen heeft al gauw een paar duizend vertalingen; zonder dit zouden er
  // stilletjes teksten ontbreken (en bij opslaan verdwijnen).
  const by = async <T>(table: string, columns: string): Promise<T[]> => {
    const out: T[] = [];
    for (let from = 0; ; from += PAGE) {
      const page = check<T[]>((await db.from(table).select(columns).eq('game_id', gameId).order('id').range(from, from + PAGE - 1)) as never);
      out.push(...page);
      if (page.length < PAGE) return out;
    }
  };
  const [game, tasks, locations, rules, playgrounds, overridable, overrides, translations] = await Promise.all([
    db.from('games').select(GAME_COLUMNS).eq('id', gameId).single().then((r) => check<GameRow>(r as never)),
    by<TaskRow>('tasks', 'id, key, position, answer, points, wrong_points, tags, hint_costs, has_confirm, retry_until_correct, settings'),
    by<LayerRows['locations'][number]>('task_locations', 'task_id, track, lat, lng, radius'),
    by<LayerRows['rules'][number]>('rules', 'key, position, label, condition, actions'),
    by<LayerRows['playgrounds'][number]>('playgrounds', 'key'),
    by<LayerRows['overridable'][number]>('overridable_fields', 'task_id, field, layers, label'),
    by<LayerRows['overrides'][number]>('overrides', 'task_id, field, value'),
    by<LayerRows['translations'][number]>('translations', 'entity, entity_id, field, lang, text'),
  ]);
  return { game, tasks, locations, rules, playgrounds, overridable, overrides, translations };
}

/**
 * Basisspel → (stad) → (partnerspel) → (klant): de keten tot en met dit spel.
 * Draait het spel op een vaste versie van het basisspel, dan staat die versie
 * vooraan in plaats van het basisspel zoals het nu is, wel met de huidige
 * naam van het basisspel. Die versie is die van het partnerspel als dat in de
 * keten zit (een partner kiest zelf wanneer hij overstapt), en anders die van
 * de stad.
 */
export async function loadChain(db: SupabaseClient, gameId: string): Promise<LayerRows[]> {
  const chain: LayerRows[] = [];
  let id: string | null = gameId;
  while (id) {
    const layer = await loadLayer(db, id);
    chain.unshift(layer);
    id = layer.game.parent_id;
  }
  const version = chainBaseVersion(chain);
  if (version != null && chain.length > 1) {
    const snapshot = check<{ snapshot: LayerRows }>(
      (await db
        .from('base_versions')
        .select('snapshot')
        .eq('game_id', chain[0]!.game.id)
        .eq('version', version)
        .single()) as never,
    ).snapshot;
    chain[0] = withCurrentName(snapshotToLayer(snapshot), chain[0]!);
  }
  return chain;
}

/** De templateversie van een keten: die van het partnerspel, anders die van de stad (null: de werkversie). */
export function chainBaseVersion(chain: Pick<LayerRows, 'game'>[]): number | null {
  const partner = chain.find((c) => c.game.layer === 'partner');
  if (partner) return partner.game.base_version ?? null;
  return chain.find((c) => c.game.layer === 'city')?.game.base_version ?? null;
}

/** Een vastgezette versie in dezelfde vorm als loadLayer, ook als er later kolommen bijkomen. */
export function snapshotToLayer(snapshot: LayerRows): LayerRows {
  return {
    ...snapshot,
    game: { ...snapshot.game, base_version: null },
    tasks: snapshot.tasks ?? [],
    locations: snapshot.locations ?? [],
    rules: snapshot.rules ?? [],
    playgrounds: snapshot.playgrounds ?? [],
    overridable: snapshot.overridable ?? [],
    overrides: snapshot.overrides ?? [],
    translations: snapshot.translations ?? [],
  };
}

// ---------------------------------------------------------------------------
// Versies van het basisspel
// ---------------------------------------------------------------------------

export interface BaseVersion {
  version: number;
  /** Eigen naam, bv. "Nederland" of "Internationaal – Spanje/Frankrijk". */
  name: string | null;
  note: string | null;
  created_at: string;
}

/** De naam van een versie zoals je hem overal ziet: de eigen naam, of anders "Template v{n}". */
export function versionTitle(v: { version: number; name?: string | null }): string {
  return v.name?.trim() || tr('Template v{n}', { n: v.version });
}

/** Naam met nummer erachter, voor keuzelijsten en korte vermeldingen: "Nederland (v2)" of "Template v2". */
export function versionLabel(v: { version: number; name?: string | null }): string {
  return v.name?.trim() ? `${v.name.trim()} (v${v.version})` : tr('Template v{n}', { n: v.version });
}

/** De vastgezette versies van een basisspel, nieuwste eerst. */
export async function loadBaseVersions(db: SupabaseClient, baseId: string): Promise<BaseVersion[]> {
  return check<BaseVersion[]>(
    (await db
      .from('base_versions')
      .select('version, name, note, created_at')
      .eq('game_id', baseId)
      .order('version', { ascending: false })) as never,
  );
}

/** Zet het basisspel zoals het nu is vast als nieuwe versie. Geeft het versienummer. */
export async function createBaseVersion(db: SupabaseClient, baseId: string, note: string, name = ''): Promise<number> {
  const row = check<{ version: number }>(await db.rpc('create_base_version', { p_game: baseId, p_note: note }));
  if (name.trim()) await setBaseVersionName(db, baseId, row.version, name);
  return row.version;
}

/** Geeft een versie een eigen naam (leeg: weer gewoon "Template v{n}"). */
export async function setBaseVersionName(db: SupabaseClient, baseId: string, version: number, name: string): Promise<void> {
  const text = name.trim().slice(0, 80);
  check(
    await db
      .from('base_versions')
      .update({ name: text === '' ? null : text })
      .eq('game_id', baseId)
      .eq('version', version)
      .select('version')
      .single(),
  );
}

/** De inhoud van één vastgezette versie, in dezelfde vorm als loadLayer. */
export async function loadBaseVersionSnapshot(db: SupabaseClient, baseId: string, version: number): Promise<LayerRows> {
  const row = check<{ snapshot: LayerRows }>(
    (await db.from('base_versions').select('snapshot').eq('game_id', baseId).eq('version', version).single()) as never,
  );
  return snapshotToLayer(row.snapshot);
}

/** Past de omschrijving van een versie aan (voor het eigen team: wat zit erin). */
export async function setBaseVersionNote(db: SupabaseClient, baseId: string, version: number, note: string): Promise<void> {
  const text = note.trim();
  check(
    await db
      .from('base_versions')
      .update({ note: text === '' ? null : text })
      .eq('game_id', baseId)
      .eq('version', version)
      .select('version')
      .single(),
  );
}

/**
 * Verwijdert een templateversie. Kan alleen als er geen stad meer op die
 * versie voortbouwt; dan geeft de database een foutmelding.
 */
export async function deleteBaseVersion(db: SupabaseClient, baseId: string, version: number): Promise<void> {
  const r = await db.from('base_versions').delete().eq('game_id', baseId).eq('version', version).select('version');
  if (r.error) {
    if (r.error.code === '23503') throw new Error(tr('Er staan nog steden op versie {n}. Zet die eerst over naar een andere versie.', { n: version }));
    throw new Error(r.error.message);
  }
  if (!r.data?.length) throw new Error(tr('Geen rechten om deze versie te verwijderen.'));
}

/** Koppelt een stad aan een versie van het basisspel (null: altijd de werkversie). */
export async function setCityBaseVersion(db: SupabaseClient, cityId: string, version: number | null): Promise<void> {
  check(await db.from('games').update({ base_version: version }).eq('id', cityId).select('id').single());
}

/**
 * Zet meerdere steden tegelijk over naar een versie van het basisspel, en
 * publiceert ze (met de klantvarianten eronder) meteen opnieuw als dat
 * gevraagd is, zodat nieuwe hunts de nieuwe versie gebruiken. Geeft per stad
 * terug of het lukte: een stad die niet lukt, houdt de andere niet tegen.
 */
export async function setCitiesBaseVersion(
  db: SupabaseClient,
  cityIds: string[],
  version: number,
  republish: boolean,
  updateLive = false,
  /** Notitie bij de nieuwe versies, zoals "Overgezet naar Template v3". */
  note?: string,
): Promise<{ id: string; error: string | null; updated?: number }[]> {
  const results: { id: string; error: string | null; updated?: number }[] = [];
  // Na elkaar: publiceren stelt het hele spel samen en is niet licht.
  for (const id of cityIds) {
    try {
      await setCityBaseVersion(db, id, version);
      let updated = 0;
      if (republish) {
        updated += (await publishLive(db, id, updateLive, note)).updated;
        const clients = check<{ id: string }[]>(
          (await db.from('games').select('id').eq('parent_id', id).eq('layer', 'client')) as never,
        );
        for (const c of clients) updated += (await publishLive(db, c.id, updateLive, note)).updated;
      }
      results.push({ id, error: null, updated });
    } catch (err) {
      results.push({ id, error: err instanceof Error ? err.message : String(err) });
    }
  }
  return results;
}

/** Stelt het spel samen zoals het gespeeld wordt. Gooit een CompositionError bij fouten. */
export function composeChain(chain: LayerRows[], version = 0): GamePackage {
  const [baseRows, ...variantRows] = chain;
  if (!baseRows) throw new Error(tr('Geen basisspel gevonden.'));
  const base = rowsToBase(baseRows);
  let variants = variantRows.map((rows) => rowsToVariant(rows, baseRows));
  // Een partnerspel kan op een oudere templateversie draaien dan de stad
  // eronder: wat de stad voor nieuwere opdrachten invult, telt dan niet mee.
  if (variantRows.some((r) => r.game.layer === 'partner')) variants = withKnownTasks(variants, base);
  const last = chain[chain.length - 1]!;
  return composeGame(base, variants, { id: last.game.slug, version });
}

/** Alleen aanpassingen van opdrachten die in het basisspel (deze versie) bestaan. */
export function withKnownTasks(variants: Variant[], base: Pick<BaseGame, 'tasks'>): Variant[] {
  const keys = new Set(base.tasks.map((t) => t.id));
  return variants.map((v) => ({ ...v, overrides: v.overrides.filter((o) => !('task' in o.target) || keys.has(o.target.task)) }));
}

export async function publish(db: SupabaseClient, gameId: string): Promise<number> {
  return (await publishVersion(db, gameId)).version;
}

/**
 * De algemene spelinstellingen van de organisatie van het spel (Instellingen ›
 * Spellen en landen). Lukt het ophalen niet, dan de standaardwaarden.
 */
export async function orgGameSettings(db: SupabaseClient, gameId: string): Promise<GameSettings> {
  try {
    const game = await db.from('games').select('org_id').eq('id', gameId).maybeSingle();
    const orgId = (game.data as { org_id?: string } | null)?.org_id;
    if (!orgId) return DEFAULT_SETTINGS.games;
    const row = await db.from('org_settings').select('settings').eq('org_id', orgId).maybeSingle();
    return parseSettings((row.data as { settings?: unknown } | null)?.settings).games;
  } catch {
    return DEFAULT_SETTINGS.games;
  }
}

/**
 * Het spel zoals het nu gepubliceerd zou worden, zonder de foto's die pas bij
 * het publiceren gemaakt worden (kaartje van het speelveld, illustraties). Om
 * te tonen wat er sinds de laatste publicatie is veranderd.
 */
export async function draftPackage(db: SupabaseClient, gameId: string): Promise<GamePackage> {
  const chain = await loadChain(db, gameId);
  const composed = applyGameSettings(composeChain(chain), await orgGameSettings(db, gameId));
  return withChosenPuzzles(db, chain, composed);
}

/**
 * Publiceert het spel; geeft het id en nummer van de nieuwe versie. `note`:
 * korte uitleg van wat er veranderd is, te zien op de pagina Versies.
 */
export async function publishVersion(db: SupabaseClient, gameId: string, note?: string): Promise<{ id: string; version: number }> {
  const chain = await loadChain(db, gameId);
  const composed = applyGameSettings(composeChain(chain), await orgGameSettings(db, gameId));
  const pkg = await withIllustrations(
    db,
    gameId,
    await withPlayfieldImage(db, gameId, await withChosenPuzzles(db, chain, composed), loadMaplibre),
  );
  const text = note?.trim();
  const row = check<{ id: string; version: number }>(
    await db.rpc('publish_game_version', { p_game: gameId, p_package: pkg, ...(text ? { p_note: text } : {}) }),
  );
  return { id: row.id, version: row.version };
}

// ---------------------------------------------------------------------------
// Opslaan = meteen een nieuwe versie (het schuifje Live bepaalt wie hem krijgt)
// ---------------------------------------------------------------------------

/**
 * Wat er na het opslaan van een wijziging met de versies gebeurde.
 * - template: een template (basisspel) krijgt geen versie bij opslaan; die legt
 *   zijn versies vast bij Templateversies.
 * - saved: er is een nieuwe versie; `live` zegt of nieuwe tickets hem krijgen.
 * - failed: opgeslagen, maar het spel is (nog) niet speelbaar samen te stellen.
 */
export type SaveOutcome =
  | { kind: 'template' }
  | { kind: 'saved'; version: number; live: boolean }
  | { kind: 'failed'; error: string };

/** Staat het spel live (nieuwe tickets en webshop)? Zonder kolom live: ja. */
export async function isGameLive(db: SupabaseClient, gameId: string): Promise<boolean> {
  const r = await db.from('games').select('live').eq('id', gameId).maybeSingle();
  return (r.data as { live?: boolean } | null)?.live !== false;
}

/** Zet het schuifje Live van een stad, klant- of partnerspel. */
export async function setGameLive(db: SupabaseClient, gameId: string, live: boolean): Promise<void> {
  check(await db.from('games').update({ live }).eq('id', gameId).neq('layer', 'base').select('id').single());
}

/**
 * Na het opslaan van een stad, klant- of partnerspel: meteen een nieuwe versie
 * maken (vroeger de knop Publiceren), zodat nieuwe tickets de wijziging
 * krijgen. Een stad neemt de klantvarianten eronder mee. Lopende tickets
 * blijven op hun versie (zie "Lopende spelers bijwerken" op het overzicht).
 */
export async function saveVersion(db: SupabaseClient, gameId: string): Promise<SaveOutcome> {
  const game = check<{ layer: string }>(
    (await db.from('games').select('layer').eq('id', gameId).single()) as never,
  );
  if (game.layer === 'base') return { kind: 'template' };
  try {
    const v = await publishVersion(db, gameId);
    const live = await isGameLive(db, gameId);
    if (game.layer === 'city') {
      const clients = check<{ id: string }[]>(
        (await db.from('games').select('id').eq('parent_id', gameId).eq('layer', 'client')) as never,
      );
      // Een klantvariant die (nog) niet lukt, houdt de stad niet tegen.
      for (const c of clients) await publishVersion(db, c.id).catch(() => undefined);
    }
    return { kind: 'saved', version: v.version, live };
  } catch (err) {
    const error = err instanceof CompositionError ? err.issues.join(' · ') : err instanceof Error ? err.message : String(err);
    return { kind: 'failed', error };
  }
}

/**
 * Wat er na het opslaan met de versie gebeurde, om achter "Opgeslagen." te
 * zetten; null bij een template (die pagina heeft zijn eigen tekst).
 */
export function savedNotice(
  r: SaveOutcome,
  t: (key: string, vars?: Record<string, string | number>) => string,
): string | null {
  if (r.kind === 'template') return null;
  if (r.kind === 'failed') return t('Nog geen nieuwe versie, want het spel is nog niet speelbaar: {error}', { error: r.error });
  return r.live
    ? t('Staat live: nieuwe tickets krijgen versie {n}.', { n: r.version })
    : t('Versie {n} gemaakt. Het spel staat niet live, dus alleen testtickets kunnen het gebruiken.', { n: r.version });
}

// ---------------------------------------------------------------------------
// Lopende hunts live bijwerken
// ---------------------------------------------------------------------------

/** Open tickets van een spel die een nieuwe publicatie live kan bijwerken, en de teams die nu spelen. */
export interface LiveSessions {
  sessions: number;
  teams: number;
}

/** Hoeveel open tickets en spelende teams er nu zijn; null als dat niet op te vragen is. */
export async function liveSessionsSummary(db: SupabaseClient, gameId: string): Promise<LiveSessions | null> {
  const r = await db.rpc('live_sessions_summary', { p_game: gameId });
  if (r.error || !r.data) return null;
  const d = r.data as { sessions?: number; teams?: number };
  return { sessions: Number(d.sessions ?? 0), teams: Number(d.teams ?? 0) };
}

/** Open tickets die nog op een oudere versie spelen dan de nieuwste; null als dat niet op te vragen is. */
export async function liveSessionsBehind(db: SupabaseClient, gameId: string): Promise<LiveSessions | null> {
  const r = await db.rpc('live_sessions_behind', { p_game: gameId });
  if (r.error || !r.data) return null;
  const d = r.data as { sessions?: number; teams?: number };
  return { sessions: Number(d.sessions ?? 0), teams: Number(d.teams ?? 0) };
}

/**
 * Zijn er wijzigingen aan dit spel van na de nieuwste versie (bijvoorbeeld
 * omdat opslaan toen niet lukte)? Afvinken in het stappenplan telt niet.
 */
export async function hasUnsavedChanges(db: SupabaseClient, gameId: string, latest: string | null): Promise<boolean> {
  let q = db
    .from('game_changes')
    .select('kind, summary')
    .eq('game_id', gameId)
    .in('kind', ['texts', 'fields', 'locations', 'settings', 'template_version'])
    .order('updated_at', { ascending: false })
    .limit(50);
  if (latest) q = q.gt('updated_at', latest);
  const r = await q;
  if (r.error) return false;
  return ((r.data ?? []) as { kind: string; summary: { keys?: string[] } }[]).some(
    (c) => c.kind !== 'settings' || (c.summary.keys ?? []).some((k) => k !== 'todo'),
  );
}

/**
 * Zet de open tickets van het spel over op deze (net gepubliceerde) versie.
 * De apps van de teams laden die binnen een halve minuut en melden "Spel
 * bijgewerkt"; de voortgang blijft. Geeft het aantal bijgewerkte tickets.
 */
export async function updateLiveSessions(db: SupabaseClient, versionId: string): Promise<number> {
  return Number(check<number>((await db.rpc('update_live_sessions', { p_version: versionId })) as never));
}

/** Publiceert en zet, als dat gevraagd is, ook de open tickets over. */
export async function publishLive(
  db: SupabaseClient,
  gameId: string,
  updateLive: boolean,
  note?: string,
): Promise<{ version: number; updated: number }> {
  const v = await publishVersion(db, gameId, note);
  return { version: v.version, updated: updateLive ? await updateLiveSessions(db, v.id) : 0 };
}

/**
 * De fysieke puzzels die de stad per puzzelplek heeft gekozen (stap 8 van
 * "Stad inrichten") in het spelpakket zetten. Een partnerspel kan per plek een
 * andere puzzel kiezen; een klant erft de keuze van zijn stad of partnerspel.
 */
export async function withChosenPuzzles(db: SupabaseClient, chain: LayerRows[], pkg: GamePackage): Promise<GamePackage> {
  const city = chain.find((c) => c.game.layer === 'city');
  if (!city) return pkg;
  const partner = chain.find((c) => c.game.layer === 'partner');
  const choice = chainPuzzleChoice(city.game.settings, partner?.game.settings, pkg);
  const ids = [...new Set(Object.values(choice).filter((v): v is string => !!v))];
  if (!ids.length) return pkg;
  const rows = check<PuzzleRow[]>((await db.from('puzzles').select(PUZZLE_COLUMNS).in('id', ids)) as never);
  return applyPuzzles(pkg, choice, rows);
}

/** Keuze van de stad, met daaroverheen wat het partnerspel per plek anders kiest. */
export function chainPuzzleChoice(
  city: Record<string, unknown>,
  partner: Record<string, unknown> | undefined,
  pkg: GamePackage,
): Record<string, string | null> {
  const base = puzzleChoice(city, pkg);
  if (!partner) return base;
  const own = puzzleChoice(partner, pkg);
  return Object.fromEntries(Object.entries(base).map(([slot, id]) => [slot, own[slot] ?? id]));
}

// ---------------------------------------------------------------------------
// Nieuwe stad uitrollen
// ---------------------------------------------------------------------------

export interface RolloutInput {
  baseId: string;
  version: number;
  place: Place;
  /** Naam in de beheeromgeving, per taal. */
  name: Record<string, string>;
  /**
   * Hoofdtaal van de stad (de taal van het land, zie Instellingen › Spellen en
   * landen). Alleen als het template die taal heeft; anders die van het template.
   */
  language?: string;
}

/**
 * Maakt een nieuwe stad op een versie van het basisspel. Alle opdrachtlocaties
 * uit die versie komen in het centrum van de stad (en het verzamelpunt ook,
 * als een stad dat mag aanpassen), en de stad krijgt een lijst met wat nog
 * moet gebeuren. Geeft het id van de nieuwe stad.
 */
export async function rolloutCity(db: SupabaseClient, orgId: string, input: RolloutInput): Promise<string> {
  const base = check<GameRow>(
    (await db.from('games').select(GAME_COLUMNS).eq('id', input.baseId).single()) as never,
  );
  const snapshot = snapshotToLayer(
    check<{ snapshot: LayerRows }>(
      (await db
        .from('base_versions')
        .select('snapshot')
        .eq('game_id', input.baseId)
        .eq('version', input.version)
        .single()) as never,
    ).snapshot,
  );
  const [current, slugs] = await Promise.all([
    db.from('tasks').select('id').eq('game_id', input.baseId).then((r) => check<{ id: string }[]>(r as never)),
    db.from('games').select('slug').eq('org_id', orgId).then((r) => check<{ slug: string }[]>(r as never)),
  ]);
  const center = { lat: input.place.lat, lng: input.place.lng };
  const meeting = centredMeetingPoint(snapshot, center);
  const created = check<{ id: string }>(
    await db
      .from('games')
      .insert({
        org_id: orgId,
        layer: 'city',
        slug: citySlug(base.slug, input.place.name, slugs.map((s) => s.slug)),
        parent_id: base.id,
        languages: base.languages,
        default_language: input.language && base.languages.includes(input.language) ? input.language : base.default_language,
        base_version: input.version,
        settings: { name: input.name, place: input.place, todo: newTodoState() },
        // Een nieuwe stad gaat live na de proefronde (laatste stap van het stappenplan).
        live: false,
      })
      .select('id')
      .single(),
  );
  try {
    const locations = centredLocations(snapshot, center, new Set(current.map((t) => t.id)));
    if (locations.length) check(await db.from('task_locations').insert(locations.map((l) => ({ ...l, game_id: created.id }))));
    // Het verzamelpunt is een extraatje: lukt het niet (bijvoorbeeld omdat het
    // basisspel het verzamelpunt inmiddels niet meer aanpasbaar maakt), dan
    // gaat het uitrollen gewoon door.
    if (meeting) await db.from('overrides').insert({ ...meeting, game_id: created.id });
    return created.id;
  } catch (err) {
    // Is de stad maar half aangemaakt, dan weer weghalen.
    await db.from('games').delete().eq('id', created.id);
    throw err;
  }
}

// ---------------------------------------------------------------------------
// Importeren
// ---------------------------------------------------------------------------

export interface GameBundle {
  base: BaseGame;
  variants: Variant[];
}

async function insertLayer(db: SupabaseClient, rows: LayerRows, orgId: string, taskIds: Map<string, string>) {
  const { id: _ignore, ...game } = rows.game;
  const created = check<{ id: string }>(
    await db.from('games').insert({ ...game, org_id: orgId }).select('id').single(),
  );
  const gameId = created.id;

  if (rows.tasks.length > 0) {
    const inserted = check<{ id: string; key: string }[]>(
      await db
        .from('tasks')
        .insert(rows.tasks.map(({ id: _id, ...t }) => ({ ...t, game_id: gameId })))
        .select('id, key'),
    );
    for (const t of inserted) taskIds.set(t.key, t.id);
  }
  const task = (key: string | null) => (key === null ? null : (taskIds.get(key) ?? key));
  const insert = async (table: string, list: object[]) => {
    if (list.length > 0) check(await db.from(table).insert(list.map((r) => ({ ...r, game_id: gameId }))));
  };
  await insert('overridable_fields', rows.overridable.map((o) => ({ ...o, task_id: task(o.task_id) })));
  await insert('rules', rows.rules);
  await insert('playgrounds', rows.playgrounds);
  await insert('task_locations', rows.locations.map((l) => ({ ...l, task_id: task(l.task_id) })));
  await insert('overrides', rows.overrides.map((o) => ({ ...o, task_id: task(o.task_id) })));
  await insert('translations', rows.translations);
  return gameId;
}

/**
 * Zet een basisspel met stads- en klantvarianten in de database. Een
 * klantvariant komt onder de laatste stadsvariant ervoor. Mislukt er iets,
 * dan wordt wat al was aangemaakt weer verwijderd.
 */
export async function importBundle(db: SupabaseClient, orgId: string, bundle: GameBundle): Promise<string> {
  const created: string[] = [];
  const taskIds = new Map<string, string>();
  try {
    const baseId = await insertLayer(db, baseToRows(bundle.base, { id: '', slug: bundle.base.id }), orgId, taskIds);
    created.push(baseId);
    let city: string | null = null;
    for (const variant of bundle.variants) {
      const parent = variant.layer === 'city' ? baseId : (city ?? baseId);
      if (variant.layer === 'client' && !city) throw new Error(tr('Klantvariant {id} heeft geen stad ervoor.', { id: variant.id }));
      const rows = variantToRows(
        variant,
        { id: '', slug: variant.id, parent_id: parent, languages: bundle.base.languages, default_language: bundle.base.defaultLanguage },
        (key) => key,
      );
      const id = await insertLayer(db, rows, orgId, taskIds);
      created.push(id);
      if (variant.layer === 'city') city = id;
    }
    // Het geïmporteerde basisspel wordt versie 1, en elke stad begint daarop.
    await createBaseVersion(db, baseId, '');
    check(await db.from('games').update({ base_version: 1 }).eq('parent_id', baseId).eq('layer', 'city'));
    return baseId;
  } catch (err) {
    for (const id of created.reverse()) await db.from('games').delete().eq('id', id);
    throw err;
  }
}

// ---------------------------------------------------------------------------
// Foto's van buiten (bijvoorbeeld Loquiz) naar de eigen opslag kopiëren
// ---------------------------------------------------------------------------

/** Staat de afbeelding al in onze eigen bucket media? */
export function isOwnMedia(url: string, publicBase: string): boolean {
  return url.startsWith(publicBase);
}

/**
 * Kopieert foto's bij opdrachten die nog naar een andere site wijzen naar de
 * bucket media, voor het basisspel en alle varianten eronder. Lukt dat voor
 * een foto niet (bijvoorbeeld omdat de site dat blokkeert), dan blijft het
 * oude adres staan en komt hij in `failed`.
 */
export async function copyExternalImages(db: SupabaseClient, baseId: string): Promise<{ copied: number; failed: string[] }> {
  const publicBase = db.storage.from('media').getPublicUrl('').data.publicUrl;
  const tasks = check<{ id: string; key: string; settings: Record<string, unknown> | null }[]>(
    (await db.from('tasks').select('id, key, settings').eq('game_id', baseId)) as never,
  );
  const keyById = new Map(tasks.map((t) => [t.id, t.key]));
  const cities = check<{ id: string }[]>((await db.from('games').select('id').eq('parent_id', baseId)) as never).map((g) => g.id);
  const clients = cities.length
    ? check<{ id: string }[]>((await db.from('games').select('id').in('parent_id', cities)) as never).map((g) => g.id)
    : [];
  const variants = [...cities, ...clients];
  const overrides = variants.length
    ? check<{ game_id: string; task_id: string; value: unknown }[]>(
        (await db.from('overrides').select('game_id, task_id, value').eq('field', 'image').in('game_id', variants)) as never,
      )
    : [];

  let copied = 0;
  const failed: string[] = [];
  const copy = async (url: string, gameId: string, key: string): Promise<string | null> => {
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(String(res.status));
      const blob = await res.blob();
      const type = blob.type.split(';')[0] ?? '';
      const path = mediaPath(gameId, key.startsWith('playground-') ? key : `opdracht-${key}`, type);
      const up = await db.storage.from('media').upload(path, blob, { contentType: type });
      if (up.error) throw new Error(up.error.message);
      copied++;
      return db.storage.from('media').getPublicUrl(path).data.publicUrl;
    } catch {
      failed.push(`${key}: ${url}`);
      return null;
    }
  };

  for (const t of tasks) {
    const settings = { ...(t.settings ?? {}) };
    let changed = false;
    if (typeof settings.image === 'string' && !isOwnMedia(settings.image, publicBase)) {
      const next = await copy(settings.image, baseId, t.key);
      if (next) [settings.image, changed] = [next, true];
    }
    if (Array.isArray(settings.hintImages)) {
      const list = [...(settings.hintImages as unknown[])];
      for (const [i, url] of list.entries()) {
        if (typeof url !== 'string' || isOwnMedia(url, publicBase)) continue;
        const next = await copy(url, baseId, `${t.key}-hint-${i + 1}`);
        if (next) [list[i], changed] = [next, true];
      }
      settings.hintImages = list;
    }
    if (changed) check(await db.from('tasks').update({ settings }).eq('id', t.id));
  }
  // De foto van een playground die stukje voor stukje zichtbaar wordt (zoals het extractiepunt).
  const game = check<{ settings: Record<string, unknown> | null }>((await db.from('games').select('settings').eq('id', baseId).single()) as never);
  const reveals = { ...((game.settings?.playgroundReveal ?? {}) as Record<string, { image?: unknown }>) };
  let revealChanged = false;
  for (const [key, reveal] of Object.entries(reveals)) {
    if (typeof reveal.image !== 'string' || isOwnMedia(reveal.image, publicBase)) continue;
    const next = await copy(reveal.image, baseId, `playground-${key}`);
    if (next) [reveals[key], revealChanged] = [{ ...reveal, image: next }, true];
  }
  if (revealChanged) check(await db.from('games').update({ settings: { ...game.settings, playgroundReveal: reveals } }).eq('id', baseId));

  for (const o of overrides) {
    if (typeof o.value !== 'string' || isOwnMedia(o.value, publicBase)) continue;
    const key = keyById.get(o.task_id) ?? o.task_id;
    const next = await copy(o.value, o.game_id, key);
    if (next) {
      check(await db.from('overrides').update({ value: next }).eq('game_id', o.game_id).eq('task_id', o.task_id).eq('field', 'image'));
    }
  }
  return { copied, failed };
}

// ---------------------------------------------------------------------------
// Op maat maken (klantvariant voor één groep)
// ---------------------------------------------------------------------------

export interface CustomVariantInput {
  cityId: string;
  /** Naam in de beheeromgeving, bv. "Leeuwarden · Parteon". */
  name: string;
  group: string;
  slug: string;
  /** Beginnen met een kopie van deze eerdere op-maat-versie op dezelfde stad. */
  copyFrom: string | null;
  rows: CustomRows;
}

/** Maakt de klantvariant met de aanpassingen uit het stappenplan; geeft het id. */
export async function createCustomVariant(db: SupabaseClient, orgId: string, input: CustomVariantInput): Promise<string> {
  const city = check<{ languages: string[] }>(
    (await db.from('games').select('languages').eq('id', input.cityId).single()) as never,
  );
  const id = check<string>(
    (await db.rpc('create_client_variant', {
      p_org: orgId,
      p_parent: input.cityId,
      p_slug: input.slug,
      p_copy_from: input.copyFrom,
    })) as never,
  );
  try {
    const name = Object.fromEntries(city.languages.map((l) => [l, input.name]));
    // Beginnen met een kopie: de eigen snelknoppen (nieuwsflitsen) gaan mee.
    const news = input.copyFrom
      ? check<{ settings: Record<string, unknown> | null }>(
          (await db.from('games').select('settings').eq('id', input.copyFrom).single()) as never,
        ).settings?.news
      : undefined;
    check(await db.from('games').update({ settings: { name, group: input.group, ...(news ? { news } : {}) } }).eq('id', id));
    for (const c of input.rows.clear) {
      if (c.field === 'answer') {
        check(await db.from('overrides').delete().eq('game_id', id).eq('task_id', c.taskId).eq('field', 'answer'));
        continue;
      }
      const texts = db.from('translations').delete().eq('game_id', id).eq('entity', 'task').eq('entity_id', c.key);
      check(await (c.field === 'hints' ? texts.like('field', 'hint.%') : texts.eq('field', c.field)));
    }
    if (input.rows.translations.length)
      check(await db.from('translations').insert(input.rows.translations.map((r) => ({ ...r, game_id: id }))));
    if (input.rows.overrides.length)
      check(await db.from('overrides').insert(input.rows.overrides.map((o) => ({ ...o, game_id: id }))));
    return id;
  } catch (err) {
    await db.from('games').delete().eq('id', id);
    throw err;
  }
}

/** Past de notitie bij een gepubliceerde versie aan (leeg = geen notitie). */
export async function setGameVersionNote(db: SupabaseClient, versionId: string, note: string): Promise<void> {
  const text = note.trim();
  check(await db.from('game_versions').update({ note: text || null }).eq('id', versionId).select('id').single());
}

// ---------------------------------------------------------------------------
// Partnerspellen
// ---------------------------------------------------------------------------

/**
 * Maakt een partnerspel op een stad, bij de partner. Geeft het id. Het spel
 * begint uit (niet live) maar krijgt meteen een versie, zodat de partner er
 * direct een testticket mee kan maken.
 */
export async function createPartnerGame(db: SupabaseClient, partnerId: string, cityId: string, name: string): Promise<string> {
  const id = check<string>(
    (await db.rpc('create_partner_game', { p_partner: partnerId, p_city: cityId, p_name: name.trim() })) as never,
  );
  // Lukt de eerste versie niet, dan kan de partner later zelf op Opslaan klikken.
  await saveVersion(db, id);
  return id;
}

/** Versies waar een partner naartoe kan: niet onder het minimum en niet boven de stad. */
export function partnerVersionChoices(versions: readonly BaseVersion[], min: number | null, city: number | null): BaseVersion[] {
  return versions.filter((v) => (min === null || v.version >= min) && (city === null || v.version <= city));
}

/** Foutmelding van de database (minimumversie of versie van de stad) in gewone taal. */
function versionError(error: { code?: string; message: string }): Error {
  if (error.code === 'P0008') return new Error(tr('Deze templateversie kan niet: {reason}', { reason: error.message }));
  return new Error(error.message);
}

/**
 * Zet een partnerspel over naar een andere templateversie en publiceert het
 * (met de op-maatvarianten eronder) opnieuw als dat gevraagd is.
 */
export async function setPartnerTemplateVersion(
  db: SupabaseClient,
  gameId: string,
  version: number,
  republish: boolean,
  updateLive = false,
  note?: string,
): Promise<{ updated: number }> {
  const r = await db.rpc('set_partner_template_version', { p_game: gameId, p_version: version });
  if (r.error) throw versionError(r.error);
  let updated = 0;
  if (republish) {
    updated += (await publishLive(db, gameId, updateLive, note)).updated;
    const clients = check<{ id: string }[]>(
      (await db.from('games').select('id').eq('parent_id', gameId).eq('layer', 'client')) as never,
    );
    for (const c of clients) updated += (await publishLive(db, c.id, updateLive, note)).updated;
  }
  return { updated };
}

/**
 * Zet een gepubliceerde versie terug als nieuwe versie (v10 terug wordt v12),
 * met de aanpassingen van toen. Zet eventueel de open tickets meteen over.
 */
export async function restoreGameVersion(
  db: SupabaseClient,
  versionId: string,
  note: string,
  updateLive: boolean,
): Promise<{ version: number; updated: number }> {
  const text = note.trim();
  const r = await db.rpc('restore_game_version', { p_version: versionId, ...(text ? { p_note: text } : {}) });
  if (r.error) throw versionError(r.error);
  const row = r.data as { id: string; version: number };
  return { version: row.version, updated: updateLive ? await updateLiveSessions(db, row.id) : 0 };
}

/**
 * Partnerspel: de eigen aanpassingen van één opdracht (of van alle opdrachten,
 * met `task` null) weghalen, zodat weer de tekst, het antwoord en de foto van
 * de template gelden. Gepubliceerde versies blijven zoals ze zijn; terugzetten
 * kan via Versies.
 */
export async function resetTasks(db: SupabaseClient, gameId: string, task: { id: string; key: string } | null): Promise<void> {
  const tr = db.from('translations').delete().eq('game_id', gameId).eq('entity', 'task');
  check(await (task ? tr.eq('entity_id', task.key) : tr).select('game_id'));
  const ov = db.from('overrides').delete().eq('game_id', gameId);
  check(await (task ? ov.eq('task_id', task.id) : ov.not('task_id', 'is', null)).select('game_id'));
  const src = db.from('translation_sources').delete().eq('game_id', gameId).eq('entity', 'task');
  // Niet fataal: zonder bron weten we alleen niet of een vertaling verouderd is.
  const r = await (task ? src.eq('entity_id', task.key) : src);
  if (r.error) console.warn('Vertaalbronnen niet opgeruimd:', r.error.message);
}
