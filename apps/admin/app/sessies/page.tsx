'use client';
import Link from 'next/link';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useAuth } from '@/lib/auth';
import { useT } from '@/lib/language';
import {
  formatInZone,
  teamsLabel,
  timezoneOptions,
  toJoinCode,
  validateSession,
  zonedToUtc,
  type SessionInput,
  type SessionStatus,
} from '@/lib/sessions';
import { supabase } from '@/lib/supabase';
import { DeleteSession } from '@/results/DeleteSession';
import { MaxTeamsField } from '@/results/MaxTeams';
import { OpenToggle } from '@/results/OpenToggle';
import { tx } from '@/lib/text';
import { t as tr } from '@/lib/i18n';
import { displayName } from '@/lib/game-name';
import { DEFAULT_SETTINGS, type OrgSettings } from '@/lib/org-settings';
import { useOrgSettings } from '@/lib/org-settings-store';

type GameRef = { layer: 'base' | 'city' | 'partner' | 'client'; slug: string; settings: Record<string, unknown>; org_id?: string; live?: boolean } | null;

/**
 * Spel van een versie zoals de beheerder het kent: de naam in de app, en bij
 * een stad of klant de huidige naam van die variant erachter.
 */
function versionLabel(v: { version: number; name: unknown; games?: GameRef; template?: unknown }): string {
  const name = tx(v.name);
  const variant = v.games && v.games.layer !== 'base' ? displayName(v.games) : '';
  // Templateversie waarop deze versie is gepubliceerd (bewaard sinds de partnerspellen).
  const template = typeof v.template === 'number' ? ` · ${tr('template v{n}', { n: v.template })}` : '';
  return `${name}${variant && variant !== name ? ` · ${variant}` : ''} (v${v.version}${template})`;
}

interface SessionRow {
  id: string;
  name: string;
  join_code: string;
  status: SessionStatus;
  test_mode: boolean;
  track_count: number;
  max_teams: number | null;
  starts_at: string | null;
  timezone: string;
  game_versions: { version: number; name: unknown; games?: GameRef; template?: unknown } | null;
  teams: { count: number }[];
}

interface VersionOption {
  id: string;
  label: string;
  /** Land van de stad waar het spel speelt (bij een klant: van zijn stad). */
  country: string | null;
  /** Staat het spel live? Zo niet, dan kan er alleen een testticket mee. */
  live: boolean;
}

/** Een nieuw ticket met de standaard uit Instellingen; de tijdzone volgt het land van het spel. */
function freshForm(settings: OrgSettings, versions: VersionOption[], versionId: string): SessionInput {
  return {
    ...EMPTY,
    gameVersionId: versionId,
    timezone: zoneFor(settings, versions, versionId),
    trackCount: settings.tickets.track_count,
    testMode: settings.tickets.test_mode || versions.find((v) => v.id === versionId)?.live === false,
    teamChat: settings.tickets.team_chat,
  };
}

function zoneFor(settings: OrgSettings, versions: VersionOption[], versionId: string): string {
  const country = versions.find((v) => v.id === versionId)?.country;
  return settings.countries.find((c) => c.country === country)?.timezone ?? settings.tickets.timezone;
}

const EMPTY: SessionInput = {
  name: '',
  gameVersionId: '',
  startsAt: '',
  timezone: 'Europe/Amsterdam',
  trackCount: 5,
  testMode: false,
  teamChat: false,
  joinCode: '',
  maxTeams: null,
};

export default function SessionsPage() {
  const { org } = useAuth();
  const t = useT();
  const [sessions, setSessions] = useState<SessionRow[] | null>(null);
  const [versions, setVersions] = useState<VersionOption[]>([]);
  const [form, setForm] = useState<SessionInput>(EMPTY);
  const [showForm, setShowForm] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const general = useOrgSettings(org?.id) ?? DEFAULT_SETTINGS;

  const load = useCallback(async () => {
    if (!org) return;
    const db = supabase();
    const [s, v, g] = await Promise.all([
      db
        .from('sessions')
        .select('id, name, join_code, status, test_mode, track_count, max_teams, starts_at, timezone, teams(count), game_versions(version, name:package->name, template:snapshot->base_version, games(layer, slug, settings))')
        .eq('org_id', org.id)
        .order('created_at', { ascending: false }),
      db.from('game_versions').select('id, game_id, version, name:package->name, template:snapshot->base_version, games(layer, slug, settings, org_id, live)').order('version', { ascending: false }),
      db.from('games').select('id, parent_id, live, place:settings->place'),
    ]);
    if (s.error || v.error) {
      setErrors([(s.error ?? v.error)!.message]);
      return;
    }
    // Land per spel: de stad zelf, of bij een klant de stad erboven.
    const games = new Map(
      ((g.data ?? []) as { id: string; parent_id: string | null; live?: boolean; place: { country?: unknown } | null }[]).map((x) => [x.id, x]),
    );
    const countryOf = (id: string): string | null => {
      for (let x = games.get(id), n = 0; x && n < 5; x = x.parent_id ? games.get(x.parent_id) : undefined, n++) {
        if (typeof x.place?.country === 'string') return x.place.country;
      }
      return null;
    };
    // Live: het spel zelf en alles erboven (een stad die uit staat, neemt de varianten mee).
    const liveOf = (id: string): boolean => {
      for (let x = games.get(id), n = 0; x && n < 5; x = x.parent_id ? games.get(x.parent_id) : undefined, n++) {
        if (x.live === false) return false;
      }
      return true;
    };
    setSessions(s.data as unknown as SessionRow[]);
    // Per spel alleen de nieuwste versie aanbieden.
    const seen = new Set<string>();
    const options: VersionOption[] = [];
    for (const row of v.data as unknown as { id: string; game_id: string; version: number; name: unknown; games?: GameRef; template?: unknown }[]) {
      if (seen.has(row.game_id)) continue;
      // Hunts spelen met een stad of klantspel; een template heeft templateversies.
      if (row.games?.layer === 'base') continue;
      // Van een ander: alleen een gedeelde stad. Partnerspellen (en op maat
      // daarop) die wij mogen inzien, zijn voor de tickets van de partner.
      if (row.games?.org_id && row.games.org_id !== org.id && row.games.layer !== 'city') continue;
      seen.add(row.game_id);
      options.push({ id: row.id, label: versionLabel(row), country: countryOf(row.game_id), live: row.games?.live !== false && liveOf(row.game_id) });
    }
    setVersions(options);
    setForm((f) => (f.gameVersionId || !options[0] ? f : { ...f, gameVersionId: options[0].id }));
  }, [org]);

  useEffect(() => {
    void load();
  }, [load]);

  const create = async (e: FormEvent) => {
    e.preventDefault();
    if (!org) return;
    const problems = validateSession(form);
    setErrors(problems);
    if (problems.length > 0) return;
    setBusy(true);
    const { error } = await supabase()
      .from('sessions')
      .insert({
        org_id: org.id,
        game_version_id: form.gameVersionId,
        name: form.name.trim(),
        starts_at: form.startsAt ? zonedToUtc(form.startsAt, form.timezone) : null,
        timezone: form.timezone,
        track_count: form.trackCount,
        test_mode: form.testMode,
        team_chat: form.teamChat ?? false,
        max_teams: form.maxTeams ?? null,
        status: 'open',
        ...(form.joinCode?.trim() ? { join_code: form.joinCode.trim().toUpperCase() } : {}),
      });
    setBusy(false);
    if (error) {
      setErrors([
        /join_code/.test(error.message)
          ? t('Deze ticketcode is al in gebruik. Kies een andere.')
          : error.code === 'P0009'
            ? t('Dit spel staat niet live. Zet het live met het schuifje bij het spel, of maak een testticket.')
            : error.code === 'P0008'
            ? t('Dit partnerspel draait op een templateversie onder het minimum. Stap bij het spel over naar een nieuwere templateversie en maak dan het ticket.')
            : error.message,
      ]);
      return;
    }
    setForm(freshForm(general, versions, form.gameVersionId));
    setShowForm(false);
    await load();
  };

  return (
    <>
      <h1>{t('Tickets')}</h1>
      <p className="muted">
        {t('Een ticket is één spel op één moment, bijvoorbeeld een bedrijfsuitje. Teams doen mee met de ticketcode, zolang het ticket open staat. In testmodus kunnen opdrachten in de app geopend worden zonder ter plekke te zijn.')}
      </p>

      {!showForm ? (
        <div className="actions">
          <button
            onClick={() => {
              setForm(freshForm(general, versions, form.gameVersionId || versions[0]?.id || ''));
              setShowForm(true);
            }}
            disabled={versions.length === 0}
          >
            {t('Nieuw ticket')}
          </button>
          {versions.length === 0 && sessions !== null ? (
            <span className="muted">{t('Publiceer eerst een spel onder Spellen.')}</span>
          ) : null}
        </div>
      ) : (
        <form className="card" onSubmit={create}>
          <div className="row">
            <div>
              <label htmlFor="name">{t('Naam')}</label>
              <input id="name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder={t('Bedrijfsuitje Parteon')} />
            </div>
            <div>
              <label htmlFor="code">{t('Ticketcode (optioneel)')}</label>
              <input
                id="code"
                value={form.joinCode ?? ''}
                maxLength={12}
                onChange={(e) => setForm({ ...form, joinCode: toJoinCode(e.target.value) })}
                placeholder={t('bijv. PARTEON (leeg = 5 willekeurige tekens)')}
              />
              {form.name.trim() && toJoinCode(form.name) !== (form.joinCode ?? '') && toJoinCode(form.name).length >= 4 ? (
                <button type="button" className="link small" onClick={() => setForm({ ...form, joinCode: toJoinCode(form.name) })}>
                  {t('Gebruik {code}', { code: toJoinCode(form.name) })}
                </button>
              ) : null}
            </div>
            <div>
              <label htmlFor="game">{t('Spel')}</label>
              <select
                id="game"
                value={form.gameVersionId}
                onChange={(e) => {
                  // Een spel dat niet live staat: alleen een testticket.
                  const offline = versions.find((v) => v.id === e.target.value)?.live === false;
                  setForm({ ...form, gameVersionId: e.target.value, timezone: zoneFor(general, versions, e.target.value), ...(offline ? { testMode: true } : {}) });
                }}
              >
                {versions.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.live ? v.label : `${v.label} · ${t('niet live, alleen test')}`}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="row">
            <div>
              <label htmlFor="start">{t('Start (optioneel)')}</label>
              <input id="start" type="datetime-local" value={form.startsAt} onChange={(e) => setForm({ ...form, startsAt: e.target.value })} />
            </div>
            <div>
              <label htmlFor="tz">{t('Tijdzone')}</label>
              <select id="tz" value={form.timezone} onChange={(e) => setForm({ ...form, timezone: e.target.value })}>
                {timezoneOptions(form.timezone).map((z) => (
                  <option key={z}>{z}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="tracks">{t('Tracks')}</label>
              <input
                id="tracks"
                type="number"
                min={1}
                max={50}
                value={form.trackCount}
                onChange={(e) => setForm({ ...form, trackCount: Number(e.target.value) })}
              />
            </div>
          </div>
          <MaxTeamsField id="max-teams" value={form.maxTeams ?? null} onChange={(maxTeams) => setForm({ ...form, maxTeams })} />
          <label className="check">
            <input type="checkbox" checked={form.testMode} onChange={(e) => setForm({ ...form, testMode: e.target.checked })} />
            {t('Testmodus')}
          </label>
          <label className="check">
            <input type="checkbox" checked={form.teamChat ?? false} onChange={(e) => setForm({ ...form, teamChat: e.target.checked })} />
            {t('Teamchat: teams kunnen elkaar berichten sturen, de spelleiding leest mee (ook later aan of uit te zetten)')}
          </label>
          {errors.length > 0 ? (
            <ul className="errors">
              {errors.map((e, i) => (
                <li key={i}>{e}</li>
              ))}
            </ul>
          ) : null}
          <div className="actions">
            <button type="submit" disabled={busy}>
              {t('Ticket aanmaken')}
            </button>
            <button type="button" className="secondary" onClick={() => setShowForm(false)}>
              {t('Annuleren')}
            </button>
          </div>
        </form>
      )}

      {!showForm && errors.length > 0 ? (
        <ul className="errors">
          {errors.map((e, i) => (
            <li key={i}>{e}</li>
          ))}
        </ul>
      ) : null}

      <h2>{t('Overzicht')}</h2>
      {sessions === null ? (
        <p className="muted">{t('Laden…')}</p>
      ) : sessions.length === 0 ? (
        <p className="muted">{t('Nog geen tickets.')}</p>
      ) : (
        <div className="table-wrap">
          <table className="stack">
            <thead>
              <tr>
                <th>{t('Ticket')}</th>
                <th>{t('Ticketcode')}</th>
                <th>{t('Start')}</th>
                <th>{t('Status')}</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {sessions.map((s) => (
                <tr key={s.id}>
                  <td>
                    <Link href={`/sessies/${s.id}`}>
                      <strong>{s.name}</strong>
                    </Link>
                    <div className="muted">
                      {s.game_versions ? versionLabel(s.game_versions) : ''} · {t('{n} tracks', { n: s.track_count })} ·{' '}
                      {teamsLabel(s.teams?.[0]?.count ?? 0, s.max_teams)}
                    </div>
                  </td>
                  <td className="code" data-label={t('Ticketcode')}>{s.join_code}</td>
                  <td data-label={t('Start')}>{formatInZone(s.starts_at, s.timezone)}</td>
                  <td data-label={t('Status')}>
                    <OpenToggle id={s.id} status={s.status} onChange={() => void load()} />{' '}
                    {s.test_mode ? <span className="badge test">{t('Test')}</span> : null}
                  </td>
                  <td>
                    <div className="actions" style={{ marginTop: 0, flexWrap: 'wrap' }}>
                    <Link href={`/sessies/${s.id}`} className="buttonlink">
                      {t('Live & resultaten')}
                    </Link>
                    {org?.role !== 'instructor' ? (
                      <DeleteSession id={s.id} name={s.name} teamCount={s.teams?.[0]?.count ?? 0} onDeleted={() => void load()} short />
                    ) : null}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
