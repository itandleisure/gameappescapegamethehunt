'use client';
/**
 * Templateversies van een basisspel: per versie bekijken wat erin zit
 * (omschrijving, opdrachten, regels, steden) en een nieuwe template maken
 * van de werkversie, die dan het volgende versienummer krijgt.
 */
import { gameLanguageList } from '@/lib/game-languages';
import Link from 'next/link';
import { useEffect, useState, type FormEvent } from 'react';
import type { LayerRows } from '@/lib/game-model';
import {
  createBaseVersion,
  loadBaseVersionSnapshot,
  setBaseVersionName,
  setBaseVersionNote,
  setCitiesBaseVersion,
  versionLabel,
  versionTitle,
  type BaseVersion,
} from '@/lib/game-store';
import { versionContents, type VersionContents } from '@/lib/template-contents';
import { templateChanges } from '@/lib/template-diff';
import { TemplateDiff } from './TemplateDiff';
import { useLanguage } from '@/lib/language';
import { supabase } from '@/lib/supabase';

interface City {
  id: string;
  slug: string;
  /** Naam in de beheeromgeving; anders de slug. */
  name?: string;
  layer: 'city' | 'partner' | 'client';
  base_version: number | null;
}

interface Props {
  baseId: string;
  versions: BaseVersion[];
  cities: City[];
  /** De werkversie zoals die nu is, om te tonen wat er sinds de laatste templateversie is veranderd. */
  working?: LayerRows;
  /** Na een wijziging: opnieuw laden en een melding tonen. */
  onChanged: (notice: string) => Promise<void>;
  onError: (message: string) => void;
}

export function TemplateVersions({ baseId, versions, cities, working: workingRows, onChanged, onError }: Props) {
  const { t, locale } = useLanguage();
  const [open, setOpen] = useState<number | null>(null);
  const [snapshots, setSnapshots] = useState<Record<number, LayerRows>>({});
  const [noteDraft, setNoteDraft] = useState<string | null>(null);
  const [nameDraft, setNameDraft] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [newNote, setNewNote] = useState('');
  const [newName, setNewName] = useState('');
  /** Steden die op de geopende versie gezet worden. */
  const [moving, setMoving] = useState<Set<string>>(new Set());
  const [republish, setRepublish] = useState(true);
  const [updateLive, setUpdateLive] = useState(false);
  const [busy, setBusy] = useState(false);
  const next = (versions[0]?.version ?? 0) + 1;
  const byNumber = (n: number | null) => versions.find((v) => v.version === n);
  const cityName = (c: City) => c.name || c.slug;

  // De nieuwste templateversie, om de werkversie mee te vergelijken.
  const latest = versions[0]?.version ?? null;
  useEffect(() => {
    if (latest === null || snapshots[latest]) return;
    loadBaseVersionSnapshot(supabase(), baseId, latest)
      .then((snap) => setSnapshots((s) => ({ ...s, [latest]: snap })))
      .catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [baseId, latest]);
  const sinceLatest = latest !== null && snapshots[latest] && workingRows ? templateChanges(snapshots[latest]!, workingRows) : null;

  // Vanaf de templatepagina: ?versie=3 opent meteen die versie.
  const wanted = typeof window === 'undefined' ? null : Number(new URLSearchParams(window.location.search).get('versie')) || null;
  useEffect(() => {
    if (wanted && open === null && versions.some((v) => v.version === wanted)) void toggle(wanted);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wanted, versions.length]);

  const toggle = async (version: number) => {
    setNoteDraft(null);
    setNameDraft(null);
    setMoving(new Set());
    if (open === version) {
      setOpen(null);
      return;
    }
    setOpen(version);
    if (snapshots[version]) return;
    try {
      const db = supabase();
      const [own, previous] = await Promise.all([
        loadBaseVersionSnapshot(db, baseId, version),
        version > 1 && !snapshots[version - 1] ? loadBaseVersionSnapshot(db, baseId, version - 1).catch(() => null) : null,
      ]);
      setSnapshots((s) => ({ ...s, [version]: own, ...(previous ? { [version - 1]: previous } : {}) }));
    } catch (err) {
      onError(err instanceof Error ? err.message : String(err));
    }
  };

  const run = async (work: () => Promise<string>) => {
    setBusy(true);
    try {
      await onChanged(await work());
    } catch (err) {
      onError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const saveNote = (e: FormEvent, version: number) => {
    e.preventDefault();
    void run(async () => {
      await setBaseVersionNote(supabase(), baseId, version, noteDraft ?? '');
      setNoteDraft(null);
      return t('Omschrijving van versie {n} opgeslagen.', { n: version });
    });
  };

  const saveName = (e: FormEvent, version: number) => {
    e.preventDefault();
    void run(async () => {
      await setBaseVersionName(supabase(), baseId, version, nameDraft ?? '');
      setNameDraft(null);
      return t('Naam van versie {n} opgeslagen.', { n: version });
    });
  };

  const moveCities = (v: BaseVersion) => {
    const ids = [...moving];
    void run(async () => {
      const results = await setCitiesBaseVersion(supabase(), ids, v.version, republish, republish && updateLive, t('Overgezet naar {version}', { version: versionLabel(v) }));
      setMoving(new Set());
      setUpdateLive(false);
      const failed = results.filter((r) => r.error);
      const ok = results.length - failed.length;
      const updated = results.reduce((n, r) => n + (r.updated ?? 0), 0);
      const done =
        (republish
          ? t('{n} steden overgezet naar {version} en opgeslagen als nieuwe versie.', { n: ok, version: versionLabel(v) })
          : t('{n} steden overgezet naar {version}. Klik bij elke stad op Opslaan om dit in nieuwe tickets te gebruiken.', { n: ok, version: versionLabel(v) })) +
        (updated > 0 ? ' ' + t('{count} lopende tickets zijn live bijgewerkt.', { count: updated }) : '');
      if (failed.length) {
        const names = failed.map((f) => {
          const c = cities.find((x) => x.id === f.id);
          return `${c ? cityName(c) : f.id}: ${f.error}`;
        });
        onError(t('Niet gelukt bij:') + ' ' + names.join('; '));
      }
      return done;
    });
  };

  const create = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => {
      const n = await createBaseVersion(supabase(), baseId, newNote, newName);
      setNewNote('');
      setNewName('');
      setCreating(false);
      setOpen(n);
      return t('Template versie {n} gemaakt. Steden blijven op hun huidige versie tot je ze zelf overzet.', { n });
    });
  };

  const citiesOn = (version: number) => cities.filter((c) => c.layer === 'city' && c.base_version === version);
  const working = cities.filter((c) => c.layer === 'city' && c.base_version === null);

  return (
    <section className="card" id="versies" style={{ marginTop: 16 }}>
      <h2 style={{ marginTop: 0 }}>{t('Templateversies')}</h2>
      <p className="muted">
        {t('Een template is een vaste versie van dit basisspel. Nieuwe steden rol je uit vanaf een template. Wat je hieronder in de opdrachten aanpast, komt pas in een template als je een nieuwe template maakt.')}
      </p>

      {versions.length === 0 ? <p className="muted">{t('Nog geen templates.')}</p> : null}
      <div className="versions">
        {versions.map((v, i) => {
          const used = citiesOn(v.version);
          const isOpen = open === v.version;
          const snapshot = snapshots[v.version];
          const contents: VersionContents | null = snapshot ? versionContents(snapshot, snapshots[v.version - 1] ?? null) : null;
          return (
            <div key={v.version} className={`version${isOpen ? ' open' : ''}`}>
              <button type="button" className="version-head" onClick={() => void toggle(v.version)} aria-expanded={isOpen}>
                <span className="version-title">
                  {versionTitle(v)}
                  {v.name ? <span className="muted" style={{ marginLeft: 8, fontWeight: 'normal' }}>v{v.version}</span> : null}
                  {i === 0 ? <span className="badge open" style={{ marginLeft: 8 }}>{t('nieuwste')}</span> : null}
                </span>
                <span className="muted">
                  {new Date(v.created_at).toLocaleDateString(locale)} · {used.length === 1 ? t('1 stad') : t('{n} steden', { n: used.length })}
                </span>
                <span className="version-summary">{v.note ? v.note.split('\n')[0] : <em className="muted">{t('Nog geen omschrijving bij deze versie.')}</em>}</span>
                <span className="version-chevron" aria-hidden>
                  {isOpen ? '▾' : '▸'}
                </span>
              </button>

              {isOpen ? (
                <div className="version-body">
                  <h3>{t('Naam')}</h3>
                  {nameDraft !== null ? (
                    <form onSubmit={(e) => saveName(e, v.version)}>
                      <input
                        value={nameDraft}
                        maxLength={80}
                        autoFocus
                        onChange={(e) => setNameDraft(e.target.value)}
                        placeholder={t('Bijvoorbeeld: Nederland, of Internationaal – Spanje/Frankrijk')}
                      />
                      <p className="muted" style={{ marginTop: 4 }}>
                        {t('Leeg laten = gewoon "Template v{n}". Het versienummer blijft altijd hetzelfde.', { n: v.version })}
                      </p>
                      <div className="actions">
                        <button type="submit" disabled={busy}>
                          {busy ? t('Bezig…') : t('Opslaan')}
                        </button>
                        <button type="button" className="secondary" onClick={() => setNameDraft(null)} disabled={busy}>
                          {t('Annuleren')}
                        </button>
                      </div>
                    </form>
                  ) : (
                    <p style={{ marginTop: 0 }}>
                      {v.name ? <strong>{v.name}</strong> : <span className="muted">{t('Nog geen eigen naam.')}</span>}{' '}
                      <button type="button" className="link small" onClick={() => setNameDraft(v.name ?? '')}>
                        {v.name ? t('Naam aanpassen') : t('Naam geven')}
                      </button>
                    </p>
                  )}

                  <h3>{t('Omschrijving (alleen voor ons team)')}</h3>
                  {noteDraft !== null ? (
                    <form onSubmit={(e) => saveNote(e, v.version)}>
                      <textarea value={noteDraft} maxLength={2000} rows={5} autoFocus onChange={(e) => setNoteDraft(e.target.value)} />
                      <div className="actions">
                        <button type="submit" disabled={busy}>
                          {busy ? t('Bezig…') : t('Opslaan')}
                        </button>
                        <button type="button" className="secondary" onClick={() => setNoteDraft(null)} disabled={busy}>
                          {t('Annuleren')}
                        </button>
                      </div>
                    </form>
                  ) : (
                    <>
                      {v.note ? <p style={{ whiteSpace: 'pre-wrap', marginTop: 0 }}>{v.note}</p> : null}
                      <button type="button" className="link small" onClick={() => setNoteDraft(v.note ?? '')}>
                        {v.note ? t('Aanpassen') : t('Omschrijving toevoegen')}
                      </button>
                    </>
                  )}

                  {!contents ? (
                    <p className="muted">{t('Laden…')}</p>
                  ) : (
                    <>
                      <h3>{t('Wat zit erin')}</h3>
                      <p className="muted" style={{ marginTop: 0 }}>
                        {t('{tasks} opdrachten · {rules} regels · {locations} locaties op de kaart · talen {languages}', {
                          tasks: contents.tasks.length,
                          rules: contents.rules,
                          locations: contents.locations,
                          languages: gameLanguageList(contents.languages),
                        })}
                      </p>
                      {snapshots[v.version - 1] ? (
                        <>
                          <h3>{t('Wat is er anders dan versie {n}', { n: v.version - 1 })}</h3>
                          <TemplateDiff
                            changes={templateChanges(snapshots[v.version - 1]!, snapshot!)}
                            empty={t('Niets veranderd ten opzichte van versie {n}.', { n: v.version - 1 })}
                          />
                        </>
                      ) : null}
                      {contents.compared ? (
                        <p style={{ marginTop: 0 }}>
                          {contents.added.length === 0 && contents.removed.length === 0 && contents.changed.length === 0
                            ? t('Zelfde opdrachten als versie {n}.', { n: v.version - 1 })
                            : [
                                contents.added.length ? t('{n} nieuw', { n: contents.added.length }) : null,
                                contents.changed.length ? t('{n} aangepast', { n: contents.changed.length }) : null,
                                contents.removed.length ? t('{n} weggehaald', { n: contents.removed.length }) : null,
                              ]
                                .filter(Boolean)
                                .join(' · ') +
                              ' ' +
                              t('ten opzichte van versie {n}', { n: v.version - 1 })}
                          {contents.removed.length ? (
                            <span className="muted"> ({t('weggehaald')}: {contents.removed.join(', ')})</span>
                          ) : null}
                        </p>
                      ) : null}
                      <div className="table-wrap">
                        <table>
                          <thead>
                            <tr>
                              <th>{t('Opdracht')}</th>
                              <th>{t('Soort')}</th>
                              <th>{t('Punten')}</th>
                              <th>{t('Stad past aan')}</th>
                            </tr>
                          </thead>
                          <tbody>
                            {contents.tasks.map((tk) => (
                              <tr key={tk.key}>
                                <td>
                                  <strong>{tk.title}</strong>
                                  {tk.status === 'new' ? (
                                    <span className="badge open" style={{ marginLeft: 8 }}>
                                      {t('nieuw')}
                                    </span>
                                  ) : tk.status === 'changed' ? (
                                    <span className="badge test" style={{ marginLeft: 8 }}>
                                      {t('aangepast')}
                                    </span>
                                  ) : null}
                                  <div className="muted">{tk.key}</div>
                                </td>
                                <td>{t(tk.type)}</td>
                                <td>{tk.points}</td>
                                <td className="muted">{tk.cityFields.join(', ') || '–'}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </>
                  )}

                  <h3>{t('Steden op deze versie')}</h3>
                  {used.length ? (
                    <p style={{ marginTop: 0 }}>
                      {used.map((c, j) => (
                        <span key={c.id}>
                          {j > 0 ? ', ' : ''}
                          <Link href={`/spellen/${c.id}`}>{cityName(c)}</Link>
                        </span>
                      ))}
                    </p>
                  ) : (
                    <p className="muted" style={{ marginTop: 0 }}>
                      {t('Nog geen.')}{' '}
                      <Link href={`/spellen/nieuw?basis=${baseId}&versie=${v.version}`}>{t('Nieuwe stad uitrollen')}</Link>
                    </p>
                  )}

                  {(() => {
                    const others = cities.filter((c) => c.layer === 'city' && c.base_version !== v.version);
                    if (!others.length) return null;
                    return (
                      <>
                        <h3>{t('Steden overzetten naar deze versie')}</h3>
                        <p className="muted" style={{ marginTop: 0 }}>
                          {t('Vink de steden aan die {version} moeten krijgen. Wat de stad zelf heeft ingericht (locaties, stadsvragen, puzzels) blijft staan.', { version: versionLabel(v) })}
                        </p>
                        <div className="actions" style={{ margin: '0 0 8px' }}>
                          <button
                            type="button"
                            className="link small"
                            onClick={() => setMoving(moving.size === others.length ? new Set() : new Set(others.map((c) => c.id)))}
                          >
                            {moving.size === others.length ? t('Niets aanvinken') : t('Alles aanvinken')}
                          </button>
                        </div>
                        <ul style={{ listStyle: 'none', paddingLeft: 0, marginTop: 0 }}>
                          {others.map((c) => {
                            const current = byNumber(c.base_version);
                            return (
                              <li key={c.id}>
                                <label style={{ display: 'inline-flex', gap: 8, alignItems: 'center', fontWeight: 'normal' }}>
                                  <input
                                    type="checkbox"
                                    checked={moving.has(c.id)}
                                    disabled={busy}
                                    onChange={(e) => {
                                      const s2 = new Set(moving);
                                      if (e.target.checked) s2.add(c.id);
                                      else s2.delete(c.id);
                                      setMoving(s2);
                                    }}
                                  />
                                  {cityName(c)}
                                  <span className="muted">
                                    ({c.base_version === null ? t('werkversie') : current ? versionLabel(current) : t('versie {n}', { n: c.base_version })})
                                  </span>
                                </label>
                              </li>
                            );
                          })}
                        </ul>
                        <label style={{ display: 'inline-flex', gap: 8, alignItems: 'center', fontWeight: 'normal' }}>
                          <input type="checkbox" checked={republish} disabled={busy} onChange={(e) => setRepublish(e.target.checked)} />
                          {t('Meteen een nieuwe versie maken (ook van de klantvarianten eronder), zodat nieuwe tickets deze templateversie krijgen')}
                        </label>
                        {republish ? (
                          <label style={{ display: 'inline-flex', gap: 8, alignItems: 'center', fontWeight: 'normal' }}>
                            <input type="checkbox" checked={updateLive} disabled={busy} onChange={(e) => setUpdateLive(e.target.checked)} />
                            {t('Ook lopende spelers bijwerken: open tickets van deze steden krijgen meteen de nieuwe versie, met behoud van hun voortgang')}
                          </label>
                        ) : null}
                        <div className="actions">
                          <button type="button" disabled={busy || moving.size === 0} onClick={() => moveCities(v)}>
                            {busy
                              ? t('Bezig…')
                              : moving.size === 1
                                ? t('1 stad overzetten')
                                : t('{n} steden overzetten', { n: moving.size })}
                          </button>
                        </div>
                      </>
                    );
                  })()}
                </div>
              ) : null}
            </div>
          );
        })}
      </div>

      {working.length ? (
        <p className="muted">
          {t('Op de werkversie (voor testen):')}{' '}
          {working.map((c, j) => (
            <span key={c.id}>
              {j > 0 ? ', ' : ''}
              <Link href={`/spellen/${c.id}`}>{cityName(c)}</Link>
            </span>
          ))}
        </p>
      ) : null}

      {sinceLatest ? (
        <details className="version-since" open={creating}>
          <summary>
            <strong>{t('Wijzigingen in de werkversie sinds v{n}', { n: latest! })}</strong>
          </summary>
          <TemplateDiff changes={sinceLatest} empty={t('Nog niets veranderd sinds v{n}.', { n: latest! })} />
        </details>
      ) : null}

      {creating ? (
        <form className="version-new" onSubmit={create}>
          <h3 style={{ marginTop: 0 }}>{t('Opslaan als nieuwe templateversie: v{n}', { n: next })}</h3>
          <p className="muted" style={{ marginTop: 0 }}>
            {t('Legt het basisspel zoals het nu is vast als template versie {n}. Bestaande steden blijven op hun eigen versie; nieuwe steden kunnen versie {n} kiezen.', { n: next })}
          </p>
          <label htmlFor="new-version-name">{t('Naam (mag leeg)')}</label>
          <input
            id="new-version-name"
            value={newName}
            maxLength={80}
            autoFocus
            onChange={(e) => setNewName(e.target.value)}
            placeholder={t('Bijvoorbeeld: Nederland, of Internationaal – Spanje/Frankrijk')}
          />
          <label htmlFor="new-version-note">{t('Wat zit erin, of wat is er anders?')}</label>
          <textarea
            id="new-version-note"
            value={newNote}
            maxLength={2000}
            rows={4}
            onChange={(e) => setNewNote(e.target.value)}
            placeholder={t('Bijvoorbeeld: nieuwe puzzel bij het extractiepunt')}
          />
          <div className="actions">
            <button type="submit" disabled={busy}>
              {busy ? t('Bezig…') : t('Opslaan als v{n}', { n: next })}
            </button>
            <button type="button" className="secondary" onClick={() => setCreating(false)} disabled={busy}>
              {t('Annuleren')}
            </button>
          </div>
        </form>
      ) : (
        <div className="actions" style={{ marginTop: 12 }}>
          <button type="button" onClick={() => setCreating(true)}>
            {t('Opslaan als nieuwe versie (v{n})', { n: next })}
          </button>
        </div>
      )}
    </section>
  );
}
