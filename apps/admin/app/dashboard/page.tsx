'use client';
import type { GamePackage } from '@hunt/engine';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useAuth } from '@/lib/auth';
import {
  isHard,
  taskStats,
  ticketTable,
  ticketTableCsv,
  withDescendants,
  type PlayedTicket,
  type TaskStat,
  type TicketStatRow,
} from '@/lib/dashboard';
import { displayName } from '@/lib/game-name';
import { currentLanguage, tKey } from '@/lib/i18n';
import { useLanguage } from '@/lib/language';
import type { EventRow, TeamRow } from '@/lib/results';
import { supabase } from '@/lib/supabase';

/**
 * Dashboard: tickets per maand per partner en stad, en per opdracht hoe vaak
 * teams hem goed of fout hebben. Wij zien alle partners, een partner alleen
 * zichzelf.
 */
export default function DashboardPage() {
  const { org } = useAuth();
  const { t } = useLanguage();
  if (!org) return null;
  if (org.role === 'instructor') return <p className="muted">{t('Spelleiders zien het dashboard niet.')}</p>;
  return (
    <>
      <h1>{t('Dashboard')}</h1>
      <TicketsPerMonth />
      <PuzzleStats />
    </>
  );
}

function download(name: string, csv: string) {
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  URL.revokeObjectURL(a.href);
}

function TicketsPerMonth() {
  const { org } = useAuth();
  const { t, locale } = useLanguage();
  const platform = !!org?.platform;
  const [year, setYear] = useState(() => new Date().getFullYear());
  const [rows, setRows] = useState<TicketStatRow[] | null>(null);
  const [partner, setPartner] = useState('');
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!org) return;
    setRows(null);
    const { data, error: e } = await supabase().rpc('ticket_stats', {
      p_from: new Date(year, 0, 1).toISOString(),
      p_to: new Date(year + 1, 0, 1).toISOString(),
      p_org: platform ? null : org.id,
    });
    setError(e ? e.message : null);
    setRows((data ?? []) as TicketStatRow[]);
  }, [org, platform, year]);

  useEffect(() => {
    void load();
  }, [load]);

  const partners = useMemo(
    () => [...new Map((rows ?? []).map((r) => [r.org_id, r.partner])).entries()].sort((a, b) => a[1].localeCompare(b[1], 'nl')),
    [rows],
  );
  const table = useMemo(() => ticketTable((rows ?? []).filter((r) => !partner || r.org_id === partner), year), [rows, partner, year]);
  const monthNames = useMemo(() => {
    const f = new Intl.DateTimeFormat(locale, { month: 'short' });
    return Array.from({ length: 12 }, (_, i) => f.format(new Date(year, i, 15)));
  }, [locale, year]);
  const max = Math.max(1, ...table.months);
  const showPartner = platform && !partner;

  return (
    <section className="card">
      <h2>{t('Tickets per maand')}</h2>
      <p className="muted">
        {t('Per stad het aantal tickets, in de maand waarin het ticket is aangemaakt. Zonder testtickets, zoals op de factuur; die staan apart in de laatste kolom.')}
      </p>
      <div className="periodbar">
        <button className="secondary" aria-label={t('Vorig jaar')} onClick={() => setYear(year - 1)}>
          ‹
        </button>
        <strong>{year}</strong>
        <button className="secondary" aria-label={t('Volgend jaar')} onClick={() => setYear(year + 1)}>
          ›
        </button>
        {platform ? (
          <select aria-label={t('Partner')} value={partner} onChange={(e) => setPartner(e.target.value)}>
            <option value="">{t('Alle partners')}</option>
            {partners.map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        ) : null}
        <button
          className="secondary"
          disabled={table.lines.length === 0}
          onClick={() =>
            download(
              `${t('tickets')}-${year}.csv`,
              ticketTableCsv(table, monthNames, { partner: t('Partner'), game: t('Stad'), total: t('Totaal'), teams: t('Teams'), tests: t('Testtickets') }),
            )
          }
        >
          {t('Excel-export')}
        </button>
      </div>
      {error ? <p className="error">{error}</p> : null}
      {rows === null ? (
        <p className="muted">{t('Laden…')}</p>
      ) : table.lines.length === 0 ? (
        <p className="muted">{t('Geen tickets in {year}.', { year })}</p>
      ) : (
        <>
          <div className="monthbars" role="img" aria-label={t('Tickets per maand')}>
            {table.months.map((n, i) => (
              <div key={i} className="monthbar" title={`${monthNames[i]}: ${n}`}>
                <span className="value">{n || ''}</span>
                <span className="bar" style={{ height: `${(n / max) * 100}%` }} />
                <span className="label">{monthNames[i]}</span>
              </div>
            ))}
          </div>
          <div className="table-wrap">
            <table className="standings">
              <thead>
                <tr>
                  {showPartner ? <th>{t('Partner')}</th> : null}
                  <th>{t('Stad')}</th>
                  {monthNames.map((m) => (
                    <th key={m} className="num">
                      {m}
                    </th>
                  ))}
                  <th className="num">{t('Totaal')}</th>
                  <th className="num">{t('Teams')}</th>
                  <th className="num" title={t('Testtickets zijn gratis en tellen niet mee op de factuur.')}>
                    {t('Testtickets')}
                  </th>
                </tr>
              </thead>
              <tbody>
                {table.lines.map((l) => (
                  <tr key={l.key}>
                    {showPartner ? <td>{l.partner}</td> : null}
                    <td>{l.game}</td>
                    {l.months.map((n, i) => (
                      <td key={i} className={`num${n ? '' : ' muted'}`}>
                        {n}
                      </td>
                    ))}
                    <td className="num">
                      <strong>{l.total}</strong>
                    </td>
                    <td className="num">{l.teams}</td>
                    <td className={`num${l.tests ? '' : ' muted'}`}>{l.tests}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td colSpan={showPartner ? 2 : 1}>{t('Totaal')}</td>
                  {table.months.map((n, i) => (
                    <td key={i} className="num">
                      {n}
                    </td>
                  ))}
                  <td className="num">{table.total}</td>
                  <td className="num">{table.teams}</td>
                  <td className="num">{table.tests}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        </>
      )}
    </section>
  );
}

interface GameRow {
  id: string;
  parent_id: string | null;
  layer: 'base' | 'city' | 'partner' | 'client';
  slug: string;
  settings: Record<string, unknown>;
  org_id: string;
  organizations: { name: string } | null;
}

const PERIODS = [
  { days: 30, label: tKey('Laatste 30 dagen') },
  { days: 90, label: tKey('Laatste 3 maanden') },
  { days: 365, label: tKey('Laatste 12 maanden') },
] as const;
const MAX_TICKETS = 150;
const CHUNK = 100;
const PAGE = 1000;

async function allPages<T>(fetch: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await fetch(from, from + PAGE - 1);
    if (error) throw new Error(error.message);
    out.push(...(data ?? []));
    if (!data || data.length < PAGE) return out;
  }
}

function chunks<T>(list: T[]): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += CHUNK) out.push(list.slice(i, i + CHUNK));
  return out;
}

/** Laadt de gespeelde tickets van een spel (en de spellen eronder) in een periode. */
async function loadPlayed(gameIds: string[], days: number): Promise<{ tickets: PlayedTicket[]; latest: GamePackage | null; capped: boolean }> {
  const db = supabase();
  const versions = await allPages<{ id: string; game_id: string; version: number }>((a, b) =>
    db.from('game_versions').select('id, game_id, version').in('game_id', gameIds).range(a, b),
  );
  if (versions.length === 0) return { tickets: [], latest: null, capped: false };
  const since = new Date(Date.now() - days * 86_400_000).toISOString();
  const sessions: { id: string; game_version_id: string }[] = [];
  for (const ids of chunks(versions.map((v) => v.id))) {
    const { data, error } = await db
      .from('sessions')
      .select('id, game_version_id')
      .in('game_version_id', ids)
      .eq('test_mode', false)
      .gte('created_at', since)
      .order('created_at', { ascending: false })
      .limit(MAX_TICKETS + 1);
    if (error) throw new Error(error.message);
    sessions.push(...(data ?? []));
  }
  const capped = sessions.length > MAX_TICKETS;
  const used = sessions.slice(0, MAX_TICKETS);
  // Titels uit de nieuwste versie van het gekozen spel.
  const newest = [...versions].sort((a, b) => (a.game_id === gameIds[0] ? 0 : 1) - (b.game_id === gameIds[0] ? 0 : 1) || b.version - a.version)[0]!;
  const versionIds = [...new Set([...used.map((s) => s.game_version_id), newest.id])];
  const packages = new Map<string, GamePackage>();
  for (const ids of chunks(versionIds)) {
    const { data, error } = await db.from('game_versions').select('id, package').in('id', ids);
    if (error) throw new Error(error.message);
    for (const v of data ?? []) packages.set(v.id as string, v.package as GamePackage);
  }
  const teams: (TeamRow & { session_id: string })[] = [];
  for (const ids of chunks(used.map((s) => s.id))) {
    teams.push(
      ...(await allPages<TeamRow & { session_id: string }>((a, b) =>
        db
          .from('teams')
          .select('id, session_id, name, track, language, score, outcome, started_at, ended_at, caught, ready_at')
          .in('session_id', ids)
          .not('started_at', 'is', null)
          .order('id')
          .range(a, b),
      )),
    );
  }
  const events: EventRow[] = [];
  for (const ids of chunks(teams.map((x) => x.id))) {
    events.push(
      ...(await allPages<EventRow>((a, b) =>
        db.from('events').select('id, team_id, type, task_key, payload, client_time').in('team_id', ids).order('id').range(a, b),
      )),
    );
  }
  const eventsByTeam = new Map<string, EventRow[]>();
  for (const e of events) eventsByTeam.set(e.team_id, [...(eventsByTeam.get(e.team_id) ?? []), e]);
  const tickets: PlayedTicket[] = [];
  for (const s of used) {
    const game = packages.get(s.game_version_id);
    const sessionTeams = teams.filter((x) => x.session_id === s.id);
    if (!game || sessionTeams.length === 0) continue;
    tickets.push({ game, teams: sessionTeams, events: sessionTeams.flatMap((x) => eventsByTeam.get(x.id) ?? []) });
  }
  return { tickets, latest: packages.get(newest.id) ?? null, capped };
}

function PuzzleStats() {
  const { org } = useAuth();
  const { t, locale } = useLanguage();
  const [games, setGames] = useState<GameRow[] | null>(null);
  const [gameId, setGameId] = useState('');
  const [days, setDays] = useState<number>(90);
  const [result, setResult] = useState<{ stats: TaskStat[]; tickets: number; teams: number; capped: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [onlyHard, setOnlyHard] = useState(false);

  useEffect(() => {
    if (!org) return;
    void (async () => {
      let q = supabase().from('games').select('id, parent_id, layer, slug, settings, org_id, organizations(name)');
      q = org.platform ? q.in('layer', ['city', 'partner', 'client']) : q.eq('org_id', org.id).in('layer', ['partner', 'client', 'city']);
      const { data, error: e } = await q;
      if (e) setError(e.message);
      setGames((data ?? []) as unknown as GameRow[]);
    })();
  }, [org]);

  // In de keuzelijst: steden en partnerspellen (op maat telt mee bij het spel erboven).
  const choices = useMemo(() => {
    const list = (games ?? []).filter((g) => g.layer !== 'client' || !(games ?? []).some((p) => p.id === g.parent_id));
    const label = (g: GameRow) =>
      g.layer === 'city' && org?.platform
        ? `${displayName(g)} · ${t('alle partners')}`
        : org?.platform && g.organizations
          ? `${displayName(g)} · ${g.organizations.name}`
          : displayName(g);
    return list.map((g) => ({ id: g.id, label: label(g) })).sort((a, b) => a.label.localeCompare(b.label, 'nl'));
  }, [games, org, t]);

  useEffect(() => {
    if (!gameId && choices[0]) setGameId(choices[0].id);
  }, [choices, gameId]);

  const load = useCallback(async () => {
    if (!gameId || !games) return;
    setBusy(true);
    setError(null);
    try {
      const { tickets, latest, capped } = await loadPlayed(withDescendants(gameId, games), days);
      const stats = latest ? taskStats(tickets, latest, Date.now(), currentLanguage()) : [];
      setResult({ stats, tickets: tickets.length, teams: tickets.reduce((s, x) => s + x.teams.length, 0), capped });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setResult(null);
    } finally {
      setBusy(false);
    }
  }, [gameId, games, days]);

  useEffect(() => {
    void load();
  }, [load]);

  const pct = (n: number | null) => (n === null ? '–' : new Intl.NumberFormat(locale, { style: 'percent' }).format(n));
  const shown = (result?.stats ?? []).filter((s) => !onlyHard || isHard(s));

  return (
    <section className="card">
      <h2>{t('Puzzels en vragen')}</h2>
      <p className="muted">
        {t('Per opdracht hoeveel teams hem goed of fout hadden, hoeveel pogingen en hints ze nodig hadden en welke foute antwoorden vaak terugkomen. Rood: minder dan de helft goed, bij minstens 5 teams.')}
      </p>
      <div className="periodbar">
        <select aria-label={t('Spel')} value={gameId} onChange={(e) => setGameId(e.target.value)}>
          {choices.map((c) => (
            <option key={c.id} value={c.id}>
              {c.label}
            </option>
          ))}
        </select>
        <select aria-label={t('Periode')} value={days} onChange={(e) => setDays(Number(e.target.value))}>
          {PERIODS.map((p) => (
            <option key={p.days} value={p.days}>
              {t(p.label)}
            </option>
          ))}
        </select>
        <label className="check" style={{ margin: 0 }}>
          <input type="checkbox" checked={onlyHard} onChange={(e) => setOnlyHard(e.target.checked)} />
          {t('Alleen lastige opdrachten')}
        </label>
      </div>
      {error ? <p className="error">{error}</p> : null}
      {games !== null && choices.length === 0 ? <p className="muted">{t('Nog geen spellen.')}</p> : null}
      {busy || (games === null && !error) ? (
        <p className="muted">{t('Laden…')}</p>
      ) : result ? (
        <>
          <p className="muted small">
            {t('{tickets} tickets met {teams} teams.', { tickets: result.tickets, teams: result.teams })}
            {result.capped ? ` ${t('Alleen de nieuwste {n} tickets.', { n: MAX_TICKETS })}` : ''}
          </p>
          {shown.length === 0 ? (
            <p className="muted">{t('Nog geen antwoorden in deze periode.')}</p>
          ) : (
            <div className="table-wrap">
              <table className="standings">
                <thead>
                  <tr>
                    <th className="num">#</th>
                    <th>{t('Opdracht')}</th>
                    <th className="num">{t('Teams')}</th>
                    <th className="num">{t('Goed')}</th>
                    <th className="num">{t('Pogingen')}</th>
                    <th className="num">{t('Hint gebruikt')}</th>
                    <th>{t('Vaak gegeven fout antwoord')}</th>
                  </tr>
                </thead>
                <tbody>
                  {shown.map((s) => (
                    <tr key={s.id} className={isHard(s) ? 'hard' : ''}>
                      <td className="num muted">{s.order < 9999 ? s.order : ''}</td>
                      <td>{s.title}</td>
                      <td className="num">{s.answered}</td>
                      <td className="num">{s.open ? t('foto/video') : pct(s.correctRate)}</td>
                      <td className="num">{new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(s.avgAttempts)}</td>
                      <td className="num">{pct(s.hintRate)}</td>
                      <td className="small">{s.wrongAnswers.map((w) => `${w.answer} (${w.count}×)`).join(', ')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      ) : null}
    </section>
  );
}
