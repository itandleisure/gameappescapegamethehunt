'use client';
import Link from 'next/link';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { ChangeLog } from '@/editor/ChangeLog';
import { useAuth } from '@/lib/auth';
import { displayName } from '@/lib/game-name';
import type { GameRow } from '@/lib/game-model';
import { createPartnerGame, loadBaseVersions, versionLabel, type BaseVersion } from '@/lib/game-store';
import { useLanguage } from '@/lib/language';
import { supabase } from '@/lib/supabase';

interface Partner {
  id: string;
  name: string;
  description: string | null;
}
type Game = Pick<GameRow, 'id' | 'slug' | 'layer' | 'parent_id' | 'settings' | 'base_version'> & {
  org_id: string;
  partner_min_version?: number | null;
  game_versions?: { version: number; published_at: string }[];
};

/**
 * Partners (alleen het platform): per partner de partnerspellen, met de knop
 * "Partnerspel maken" (een eigen spel van de partner op een van onze steden),
 * de minimumversie van de template voor partners en het wijzigingenlog van
 * alle partners. Accounts en gedeelde steden staan bij "Accounts en steden".
 */
export default function PartnersPage() {
  const { org } = useAuth();
  const { t, locale } = useLanguage();
  const [partners, setPartners] = useState<Partner[] | null>(null);
  const [cities, setCities] = useState<Game[]>([]);
  const [bases, setBases] = useState<Game[]>([]);
  const [partnerGames, setPartnerGames] = useState<Game[]>([]);
  const [baseVersions, setBaseVersions] = useState<Map<string, BaseVersion[]>>(new Map());
  /** Formulier "Partnerspel maken" per partner: gekozen stad en naam. */
  const [draft, setDraft] = useState<Record<string, { city: string; name: string }>>({});
  const [logPartner, setLogPartner] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const allowed = !!org && org.platform && ['owner', 'admin'].includes(org.role);

  const load = useCallback(async () => {
    if (!org || !allowed) return;
    const db = supabase();
    const [p, own, pg] = await Promise.all([
      db.rpc('partner_orgs'),
      db.from('games').select('id, slug, layer, parent_id, settings, base_version, org_id, partner_min_version').eq('org_id', org.id).in('layer', ['base', 'city']),
      db
        .from('games')
        .select('id, slug, layer, parent_id, settings, base_version, org_id, game_versions(version, published_at)')
        .eq('layer', 'partner')
        .neq('org_id', org.id)
        .order('slug'),
    ]);
    const err = p.error ?? own.error ?? pg.error;
    if (err) {
      setError(err.message);
      return;
    }
    const games = (own.data ?? []) as Game[];
    const baseList = games.filter((g) => g.layer === 'base');
    setPartners((p.data ?? []) as Partner[]);
    setCities(games.filter((g) => g.layer === 'city').sort((a, b) => displayName(a).localeCompare(displayName(b))));
    setBases(baseList);
    setPartnerGames((pg.data ?? []) as Game[]);
    const versions = new Map<string, BaseVersion[]>();
    for (const b of baseList) versions.set(b.id, await loadBaseVersions(db, b.id));
    setBaseVersions(versions);
  }, [org, allowed]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!org) return null;
  if (!allowed) return <p className="muted">{t('Alleen eigenaars en beheerders van het platform beheren partners.')}</p>;

  const run = async (action: () => Promise<string>) => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      setNotice(await action());
      await load();
      setReload((n) => n + 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const cityName = (id: string | null) => {
    const c = cities.find((x) => x.id === id);
    return c ? displayName(c) : '–';
  };
  const baseOf = (cityId: string | null) => bases.find((b) => b.id === cities.find((c) => c.id === cityId)?.parent_id);
  const versionText = (g: Game) => {
    const base = baseOf(g.parent_id);
    const v = base ? baseVersions.get(base.id)?.find((x) => x.version === g.base_version) : undefined;
    return v ? versionLabel(v) : g.base_version ? t('versie {n}', { n: g.base_version }) : t('werkversie');
  };

  const create = (partner: Partner) => (e: FormEvent) => {
    e.preventDefault();
    const d = draft[partner.id];
    if (!d?.city) return;
    const name = d.name.trim() || `${cityName(d.city)} – ${partner.name}`;
    void run(async () => {
      await createPartnerGame(supabase(), partner.id, d.city, name);
      setDraft((prev) => ({ ...prev, [partner.id]: { city: '', name: '' } }));
      return t('Partnerspel {name} aangemaakt. {partner} ziet het nu onder Spellen en kan het zelf aanpassen en live zetten.', { name, partner: partner.name });
    });
  };

  const setMinimum = (base: Game, value: string) =>
    void run(async () => {
      const version = value === '' ? null : Number(value);
      const r = await supabase().from('games').update({ partner_min_version: version }).eq('id', base.id);
      if (r.error) throw new Error(r.error.message);
      return version === null
        ? t('Geen minimumversie meer voor partners.')
        : t('Partners moeten nu minstens op versie {n} zitten om nieuwe tickets te maken.', { n: version });
    });

  const names = new Map([...partnerGames, ...cities].map((g) => [g.id, displayName(g)]));
  const partnerIds = (partners ?? []).map((p) => p.id);

  return (
    <>
      <h1>{t('Partners')}</h1>
      <p className="muted">
        {t('Een partnerspel is een eigen spel van een partner op een van onze steden, bijvoorbeeld “The Hunt Groningen – Partnernaam”. De partner past de opdrachten aan die de template voor partners openzet, kiest zelf wanneer hij naar een nieuwe templateversie gaat en maakt zelf tickets. Locaties, spelverloop en punten blijven van ons.')}
      </p>
      {notice ? <p className="notice">{notice}</p> : null}
      {error ? <p className="errors">{error}</p> : null}

      {partners === null ? (
        <p className="muted">{t('Laden…')}</p>
      ) : partners.length === 0 ? (
        <p className="muted">
          {t('Nog geen partners. Voeg een partner toe onder Toegang.')} <Link href="/instellingen/leden">{t('Toegang')}</Link>
        </p>
      ) : (
        partners.map((p) => {
          const own = partnerGames.filter((g) => g.org_id === p.id);
          const d = draft[p.id] ?? { city: '', name: '' };
          return (
            <section key={p.id} className="card" style={{ marginTop: 16 }}>
              <h2 style={{ marginTop: 0 }}>
                {p.name}{' '}
                <Link href={`/instellingen/partners/${p.id}`} className="muted" style={{ fontSize: 14, fontWeight: 400 }}>
                  {t('Accounts en steden')}
                </Link>
              </h2>
              {p.description ? <p className="muted">{p.description}</p> : null}
              {own.length === 0 ? (
                <p className="muted">{t('Nog geen partnerspellen.')}</p>
              ) : (
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>{t('Partnerspel')}</th>
                        <th>{t('Stad')}</th>
                        <th>{t('Templateversie')}</th>
                        <th>{t('Laatste versie')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {own.map((g) => {
                        const latest = [...(g.game_versions ?? [])].sort((a, b) => b.version - a.version)[0];
                        const min = baseOf(g.parent_id)?.partner_min_version ?? null;
                        return (
                          <tr key={g.id}>
                            <td>
                              <Link href={`/spellen/${g.id}`}>{displayName(g)}</Link>
                            </td>
                            <td>{cityName(g.parent_id)}</td>
                            <td>
                              {versionText(g)}
                              {min !== null && (g.base_version ?? 0) < min ? (
                                <span className="badge closed" style={{ marginLeft: 6 }}>{t('onder het minimum')}</span>
                              ) : null}
                            </td>
                            <td className="small">
                              {latest
                                ? t('v{n} van {date}', { n: latest.version, date: new Date(latest.published_at).toLocaleDateString(locale) })
                                : t('Nog niet opgeslagen als versie.')}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
              <form className="row" onSubmit={create(p)} style={{ marginTop: 12 }}>
                <div>
                  <label htmlFor={`city-${p.id}`}>{t('Partnerspel maken op stad')}</label>
                  <select
                    id={`city-${p.id}`}
                    value={d.city}
                    disabled={busy}
                    onChange={(e) => setDraft((prev) => ({ ...prev, [p.id]: { ...d, city: e.target.value } }))}
                  >
                    <option value="">{t('Kies een stad')}</option>
                    {cities.map((c) => (
                      <option key={c.id} value={c.id}>
                        {displayName(c)}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor={`name-${p.id}`}>{t('Naam')}</label>
                  <input
                    id={`name-${p.id}`}
                    value={d.name}
                    maxLength={120}
                    disabled={busy}
                    placeholder={d.city ? `${cityName(d.city)} – ${p.name}` : ''}
                    onChange={(e) => setDraft((prev) => ({ ...prev, [p.id]: { ...d, name: e.target.value } }))}
                  />
                </div>
                <div style={{ flex: '0 0 auto' }}>
                  <button type="submit" disabled={busy || !d.city}>
                    {t('Partnerspel maken')}
                  </button>
                </div>
              </form>
            </section>
          );
        })
      )}

      {bases.length > 0 ? (
        <>
          <h2>{t('Minimumversie voor partners')}</h2>
          <p className="muted">
            {t('Een partner kiest zelf naar welke templateversie hij overstapt, maar niet lager dan dit minimum en niet hoger dan de versie van de stad. Zit een partnerspel onder het minimum, dan kan de partner er geen nieuwe tickets mee maken tot hij overstapt.')}
          </p>
          {bases.map((b) => (
            <div key={b.id} className="row" style={{ alignItems: 'center' }}>
              <div>
                <label htmlFor={`min-${b.id}`}>{displayName(b)}</label>
                <select
                  id={`min-${b.id}`}
                  value={b.partner_min_version == null ? '' : String(b.partner_min_version)}
                  disabled={busy}
                  onChange={(e) => setMinimum(b, e.target.value)}
                >
                  <option value="">{t('Geen minimum')}</option>
                  {(baseVersions.get(b.id) ?? []).map((v) => (
                    <option key={v.version} value={String(v.version)}>
                      {versionLabel(v)}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          ))}
        </>
      ) : null}

      <h2>{t('Wijzigingen bij partners')}</h2>
      <p className="muted">{t('Wat partners aanpassen in hun spellen, wat ze publiceren of terugzetten en welke tickets ze maken.')}</p>
      {partners && partners.length > 1 ? (
        <p>
          <label htmlFor="log-partner">{t('Partner')}</label>
          <select id="log-partner" value={logPartner} onChange={(e) => setLogPartner(e.target.value)}>
            <option value="">{t('Alle partners')}</option>
            {partners.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </p>
      ) : null}
      {partners ? <ChangeLog filter={{ orgIds: logPartner ? [logPartner] : partnerIds }} gameNames={names} reload={reload} /> : null}
    </>
  );
}
