'use client';
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { t as textIn, type Lang } from '@hunt/engine';
import { BOOK_LANGUAGES, BOOK_LANGUAGE_NAMES, bookLanguage, commonLanguage, isBookLanguage, type BookLanguage } from '@/lib/book-languages';
import { useLanguage, useLanguageReady } from '@/lib/language';
import { buildPhotoZip, saveBlob } from '@/lib/photo-zip';
import {
  defaultItems,
  gameCaption,
  groupPhotoIndex,
  huntStats,
  mailBody,
  moveItem,
  paginate,
  pdfFileName,
  setGroupPhoto,
  TEAM_PHOTO_KEY,
  unusedGamePhotos,
  withBrand,
  zipFileName,
  type BookItem,
  type Photobook,
  type PhotobookSettings,
} from '@/lib/photobook';
import { buildPhotobookPdf } from '@/lib/photobook-pdf';
import { bookBrand, bookClosing, DEFAULT_SETTINGS, withContact, type OrgSettings } from '@/lib/org-settings';
import { loadOrgSettings, signedLogo } from '@/lib/org-settings-store';
import {
  deleteFile,
  listOwnPhotos,
  loadPerTeam,
  loadPhotobook,
  loadSettings,
  rotateToken,
  savePhotobook,
  sessionOrg,
  setPerTeam,
  setShared,
  shareLink,
  signItems,
  signPdf,
  uploadOwnPhoto,
  uploadPdf,
} from '@/lib/photobook-store';
import type { SessionResultsView } from '@/lib/results';
import type { SessionLive } from '@/lib/session-live';
import { TeamPhotobooks } from './TeamPhotobooks';

type Draft = Pick<Photobook, 'title' | 'city' | 'intro' | 'items' | 'show_ranking' | 'language'>;

/**
 * Fotoboek voor de klant: spelfoto's, eigen foto's en de vaste foto's kiezen
 * en ordenen, een PDF in Escape Game The Hunt-stijl maken en die met link en
 * wachtwoord met de klant delen (standaard 28 dagen, zie Instellingen › Fotoboek).
 */
export function PhotobookEditor({ data, view }: { data: SessionLive; view: SessionResultsView }) {
  const { t, lang, locale } = useLanguage();
  const { session } = data;
  const [saved, setSaved] = useState<Photobook | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [settings, setSettings] = useState<PhotobookSettings | null>(null);
  const [general, setGeneral] = useState<OrgSettings>(DEFAULT_SETTINGS);
  const [dirty, setDirty] = useState(false);
  const [ownFiles, setOwnFiles] = useState<string[]>([]);
  const [urls, setUrls] = useState<Map<string, string>>(new Map());
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pdfUrl, setPdfUrl] = useState<string | null>(null);
  const [dragging, setDragging] = useState<number | null>(null);
  // woordenboek van de fotoboektaal, voor de teksten, de mail en de pdf
  useLanguageReady(draft ? bookLanguage(draft.language) : 'nl');
  const [perTeam, setPerTeamState] = useState<{ own: boolean | null; effective: boolean } | null>(null);

  const teamName = useCallback((id: string) => data.teams.find((x) => x.id === id)?.name ?? t('Onbekend team'), [data.teams, t]);
  // Onderschrift in de taal van het fotoboek: teamnaam en de titel van de opdracht.
  const captionIn = useCallback(
    (p: { team_id: string; task_key: string }, language: BookLanguage) =>
      gameCaption(
        p,
        teamName(p.team_id),
        p.task_key === TEAM_PHOTO_KEY ? '' : textIn(data.game.tasks.find((x) => x.id === p.task_key)?.title, language as Lang, data.game.defaultLanguage),
      ),
    [data.game.tasks, data.game.defaultLanguage, teamName],
  );

  // Laden: bestaand fotoboek, of een eerste opzet met alle spelfoto's en de vaste foto's.
  useEffect(() => {
    let stop = false;
    void (async () => {
      try {
        const org = await sessionOrg(session.id);
        const [book, own, set, gen, mode] = await Promise.all([
          loadPhotobook(session.id),
          listOwnPhotos(session.id).catch(() => []),
          org ? loadSettings(org).catch(() => null) : Promise.resolve(null),
          org ? loadOrgSettings(org).catch(() => DEFAULT_SETTINGS) : Promise.resolve(DEFAULT_SETTINGS),
          loadPerTeam(session.id).catch(() => ({ own: null, effective: false })),
        ]);
        if (stop) return;
        setPerTeamState(mode);
        setSaved(book);
        setOwnFiles(own);
        setSettings(set);
        setGeneral(gen);
        // Nieuw fotoboek: in de taal die de meeste teams in de app kozen.
        const language = commonLanguage(data.teams.map((x) => x.language), lang);
        setDraft(
          book ?? {
            title: session.name,
            city: '',
            intro: '',
            items: defaultItems(data.photos, view.teams.map((x) => x.id), (p) => captionIn(p, language), set?.stock_paths ?? [], gen.photobook.min_photos),
            show_ranking: true,
            language,
          },
        );
        setDirty(!book);
      } catch (err) {
        if (!stop) setError(err instanceof Error ? err.message : String(err));
      }
    })();
    return () => {
      stop = true;
    };
    // Alleen bij het openen van de sessie; latere foto's verschijnen bij "Niet in het fotoboek".
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session.id]);

  const items = draft?.items ?? [];
  const unusedGame = useMemo(() => unusedGamePhotos(items, data.photos), [items, data.photos]);
  const unusedFiles = useMemo(() => {
    const used = new Set(items.filter((i) => i.source !== 'game').map((i) => i.path));
    return [
      ...ownFiles.filter((p) => !used.has(p)).map((path) => ({ source: 'own' as const, path })),
      ...(settings?.stock_paths ?? []).filter((p) => !used.has(p)).map((path) => ({ source: 'stock' as const, path })),
    ];
  }, [items, ownFiles, settings]);

  // Voorbeeldfoto's: tijdelijke links ophalen voor wat nog geen link heeft.
  const wanted = [...items, ...unusedGame.map((p) => ({ source: 'game' as const, path: p.path })), ...unusedFiles].filter(
    (i) => !urls.has(i.path),
  );
  const wantedKey = wanted.map((i) => `${i.source}:${i.path}`).join('|');
  useEffect(() => {
    if (!wantedKey) return;
    const list = wantedKey.split('|').map((k) => {
      const [source, ...rest] = k.split(':');
      return { source: source as BookItem['source'], path: rest.join(':') };
    });
    void signItems(list)
      .then((found) => setUrls((u) => new Map([...u, ...found])))
      .catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)));
  }, [wantedKey]);

  useEffect(() => {
    if (!saved?.pdf_path) return setPdfUrl(null);
    void signPdf(saved.pdf_path).then(setPdfUrl);
  }, [saved?.pdf_path, saved?.pdf_made_at]);

  if (error && !draft) return <p className="error">{error}</p>;
  if (!draft) return <p className="muted">{t('Laden…')}</p>;
  const caption = (p: { team_id: string; task_key: string }) => captionIn(p, draft.language);

  const change = (patch: Partial<Draft>) => {
    setDraft((d) => (d ? { ...d, ...patch } : d));
    setDirty(true);
    setNotice(null);
  };
  const setItems = (next: BookItem[]) => change({ items: next });
  const updateItem = (index: number, patch: Partial<BookItem>) =>
    setItems(items.map((it, i) => (i === index ? { ...it, ...patch } : it)));

  // Andere taal: de onderschriften die nog automatisch zijn, gaan mee naar de nieuwe taal.
  const changeLanguage = (language: BookLanguage) => {
    const photos = new Map(data.photos.map((p) => [p.path, p]));
    change({
      language,
      items: items.map((it) => {
        const p = it.source === 'game' ? photos.get(it.path) : undefined;
        return p && it.caption === captionIn(p, draft.language) ? { ...it, caption: captionIn(p, language) } : it;
      }),
    });
  };

  const changePerTeam = (value: boolean | null) =>
    void run(t('Opslaan…'), async () => {
      const effective = await setPerTeam(session.id, value);
      setPerTeamState({ own: value, effective });
    });

  const run = async (label: string, work: () => Promise<void>) => {
    setBusy(label);
    setError(null);
    setNotice(null);
    try {
      await work();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
    }
  };

  const save = async (extra: Partial<Pick<Photobook, 'pdf_path' | 'pdf_made_at'>> = {}) => {
    const book = await savePhotobook({ session_id: session.id, ...draft, ...extra });
    setSaved(book);
    setDirty(false);
    return book;
  };

  const addOwn = (files: FileList | null) =>
    void run(t("Foto's uploaden…"), async () => {
      const list = [...(files ?? [])];
      const added: BookItem[] = [];
      for (const [i, file] of list.entries()) {
        setBusy(t('Foto {n} van {total} uploaden…', { n: i + 1, total: list.length }));
        const path = await uploadOwnPhoto(session.id, file);
        added.push({ source: 'own', path, caption: '' });
      }
      setOwnFiles((f) => [...f, ...added.map((a) => a.path)]);
      setItems([...items, ...added]);
    });

  const makePdf = () =>
    void run(t('PDF maken…'), async () => {
      const extra = settings?.stock_paths.slice(0, 2) ?? [];
      const games = settings?.games ?? [];
      const signed = await signItems([
        ...items,
        ...extra.map((path) => ({ source: 'stock' as const, path })),
        ...games.flatMap((g) => (g.image_path ? [{ source: 'stock' as const, path: g.image_path }] : [])),
        ...(settings?.cover_path ? [{ source: 'stock' as const, path: settings.cover_path }] : []),
      ]);
      const bytes = await buildPhotobookPdf({
        title: draft.title || session.name,
        city: draft.city.trim(),
        intro: draft.intro,
        language: draft.language,
        items: items.flatMap((i) => (signed.has(i.path) ? [{ ...i, url: signed.get(i.path)! }] : [])),
        coverUrl: settings?.cover_path ? (signed.get(settings.cover_path) ?? null) : null,
        extraUrls: extra.flatMap((p) => (signed.has(p) ? [signed.get(p)!] : [])),
        stats: draft.show_ranking ? huntStats(view.teams) : null,
        links: withContact(settings?.links ?? {}, general.company),
        brand: bookBrand(general),
        // Met een slotpagina van de partner: logo van The Hunt voorop, dat van de partner achterin.
        ...(closing
          ? { logoUrl: null, closing: { ...closing, logoUrl: await signedLogo(general.company.logo_path) } }
          : { logoUrl: await signedLogo(general.company.logo_path) }),
        games: games.map((g) => ({ ...g, imageUrl: g.image_path ? (signed.get(g.image_path) ?? null) : null })),
        onProgress: (done, total) => setBusy(t('Foto {n} van {total} verwerken…', { n: done, total })),
      });
      setBusy(t('PDF opslaan…'));
      const path = await uploadPdf(session.id, bytes);
      await save({ pdf_path: path, pdf_made_at: new Date().toISOString() });
      saveBlob(new Blob([bytes as BlobPart], { type: 'application/pdf' }), pdfFileName(draft.title || session.name, draft.language));
      setNotice(t('De PDF is gemaakt en gedownload.'));
    });

  const makeZip = () =>
    void run(t('Zip maken…'), async () => {
      const signed = await signItems(items);
      const blob = await buildPhotoZip(
        items.flatMap((i) => (signed.has(i.path) ? [{ ...i, url: signed.get(i.path)! }] : [])),
        (done, total) => setBusy(t('Foto {n} van {total} verwerken…', { n: done, total })),
      );
      saveBlob(blob, zipFileName(draft.title || session.name, draft.language));
    });

  const share = (on: boolean) =>
    void run(t('Opslaan…'), async () => {
      if (!saved) return;
      const until = await setShared(session.id, on);
      setSaved({ ...saved, shared: on, shared_until: until });
      if (on) setNotice(t('Het fotoboek is {days} dagen te bekijken.', { days: general.photobook.share_days }));
    });

  const pages = paginate(items).length;
  const closing = bookClosing(general);
  const link = saved ? shareLink(saved.share_token, draft.language) : '';
  const fmtDate = (iso: string) => new Intl.DateTimeFormat(locale, { dateStyle: 'long' }).format(new Date(iso));
  const expired = !!saved?.shared_until && Date.parse(saved.shared_until) < Date.now();
  const mail = saved
    ? mailBody(draft.language, draft.title || session.name, link, saved.share_password, saved.shared_until, bookBrand(general))
    : null;
  const madeAt = saved?.pdf_made_at
    ? new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(saved.pdf_made_at))
    : null;

  const thumb = (path: string, alt: string) =>
    urls.get(path) ? (
      // eslint-disable-next-line @next/next/no-img-element
      <img src={urls.get(path)} alt={alt} loading="lazy" />
    ) : (
      <div className="placeholder muted">{t('Laden…')}</div>
    );
  const sourceBadge = (source: BookItem['source']) =>
    source === 'own' ? (
      <span className="badge pb-own">{t('Eigen foto')}</span>
    ) : source === 'stock' ? (
      <span className="badge pb-own">{t('Vaste foto')}</span>
    ) : null;

  const intro = (
    <p className="muted">
      {t("Maak na afloop een fotoboek voor de klant: kies de foto's uit het spel, voeg jullie eigen foto's toe, zet ze in de goede volgorde en maak er een PDF van.")}{' '}
      <Link href="/instellingen/fotoboek">{t('Vaste foto\'s en links van elk fotoboek')}</Link>
    </p>
  );
  const modeCard = (
    <div className="card">
      <label className="check" style={{ marginTop: 0 }}>
        <input type="checkbox" checked={!!perTeam?.effective} disabled={!!busy || !perTeam} onChange={(e) => changePerTeam(e.target.checked)} />
        {t('Fotoboek per team (losse boekingen)')}
      </label>
      <p className="help">
        {t("Elk team krijgt een eigen fotoboek: alleen de eigen foto's, de eigen plek in de eindstand en in de taal die het team in de app koos. Handig als losse gezinnen of groepjes samen in één hunt spelen, bijvoorbeeld via TripAdvisor of GetYourGuide.")}{' '}
        {perTeam?.own === null || perTeam?.own === undefined ? (
          t('Nu volgt deze hunt de instelling bij Instellingen › Fotoboek.')
        ) : (
          <button className="link" disabled={!!busy} onClick={() => changePerTeam(null)}>
            {t('Terug naar de instelling bij Instellingen › Fotoboek')}
          </button>
        )}
      </p>
    </div>
  );

  if (perTeam?.effective) {
    return (
      <>
        {intro}
        {modeCard}
        <div className="card">
          <div className="row">
            <div>
              <label htmlFor="pb-city">{t('Stad')}</label>
              <input id="pb-city" value={draft.city} maxLength={80} placeholder="Barcelona" onChange={(e) => change({ city: e.target.value })} />
            </div>
          </div>
          <label htmlFor="pb-intro">{t('Tekst op de voorkant')}</label>
          <textarea
            id="pb-intro"
            rows={2}
            maxLength={4000}
            value={draft.intro}
            placeholder={t('Bijvoorbeeld: Wat een middag! Hier zijn de mooiste momenten van jullie hunt.')}
            onChange={(e) => change({ intro: e.target.value })}
          />
          <p className="help">{t('Stad en tekst gelden voor de fotoboeken van alle teams.')}</p>
          <div className="actions">
            <button className="secondary" disabled={!!busy || !dirty} onClick={() => void run(t('Opslaan…'), async () => void (await save()))}>
              {t('Opslaan')}
            </button>
          </div>
          {error ? <p className="error">{error}</p> : null}
        </div>
        <TeamPhotobooks sessionId={session.id} brand={bookBrand(general)} shareDays={general.photobook.share_days} />
      </>
    );
  }

  return (
    <>
      {intro}
      {modeCard}

      <div className="card">
        <div className="row">
          <div>
            <label htmlFor="pb-city">{t('Stad')}</label>
            <input
              id="pb-city"
              value={draft.city}
              maxLength={80}
              placeholder="Leeuwarden"
              onChange={(e) => change({ city: e.target.value })}
            />
          </div>
          <div style={{ flex: '2 1 300px' }}>
            <label htmlFor="pb-title">{t('Titel')}</label>
            <input id="pb-title" value={draft.title} maxLength={200} onChange={(e) => change({ title: e.target.value })} />
          </div>
          <div>
            <label htmlFor="pb-lang">{t('Taal van het fotoboek')}</label>
            <select id="pb-lang" value={draft.language} onChange={(e) => isBookLanguage(e.target.value) && changeLanguage(e.target.value)}>
              {BOOK_LANGUAGES.map((l) => (
                <option key={l} value={l}>
                  {BOOK_LANGUAGE_NAMES[l]}
                </option>
              ))}
            </select>
          </div>
        </div>
        <p className="help">
          {withBrand(
            t('Op de voorkant: "Bedankt voor het spelen van Escape Game The Hunt in {city}". De titel is de naam van de PDF en de klantpagina.', { city: draft.city || '…' }),
            bookBrand(general),
          )}
        </p>
        {settings && !settings.cover_path ? (
          <p className="help">
            {t('Er is nog geen vaste foto voor de voorkant, dus nu komt de eerste foto hieronder op de voorkant.')}{' '}
            <Link href="/instellingen/fotoboek">{t('Vaste foto voor de voorkant kiezen')}</Link>
          </p>
        ) : null}
        <label htmlFor="pb-intro">{t('Tekst op de voorkant')}</label>
        <textarea
          id="pb-intro"
          rows={2}
          maxLength={4000}
          value={draft.intro}
          placeholder={t('Bijvoorbeeld: Wat een middag! Hier zijn de mooiste momenten van jullie hunt.')}
          onChange={(e) => change({ intro: e.target.value })}
        />
        <label className="check">
          <input type="checkbox" checked={draft.show_ranking} onChange={(e) => change({ show_ranking: e.target.checked })} />
          {t('Pagina "Jullie Hunt in cijfers" (afstand, stappen en CO2 per team)')}
        </label>
      </div>

      <div className="row" style={{ alignItems: 'center', margin: '24px 0 12px' }}>
        <h2 style={{ margin: 0, flex: '1 1 auto' }}>
          {t('In het fotoboek')} ({items.length})
        </h2>
        <div className="actions" style={{ marginTop: 0, flex: '0 0 auto' }}>
          <label className={`filebutton ${busy ? 'disabled' : ''}`}>
            {t("Eigen foto's toevoegen")}
            <input type="file" accept="image/*" multiple disabled={!!busy} onChange={(e) => addOwn(e.target.files)} />
          </label>
        </div>
      </div>
      <p className="muted small">
        {items.length === 0
          ? t("Nog geen foto's gekozen.")
          : t(
              "Sleep de foto's in de goede volgorde. De groepsfoto staat vooraan, groot op een eigen pagina. Andere grote foto's krijgen ook een eigen pagina, de rest komt met maximaal vier op een pagina ({n} fotopagina's).",
              { n: pages },
            )}
      </p>
      <div className="photowall photobook">
        {items.map((item, i) => (
          <figure
            key={item.path}
            draggable
            className={dragging === i ? 'dragging' : ''}
            onDragStart={() => setDragging(i)}
            onDragEnd={() => setDragging(null)}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              if (dragging !== null) setItems(moveItem(items, dragging, i));
              setDragging(null);
            }}
          >
            <div className="pb-thumb">
              {thumb(item.path, item.caption)}
              <span className="pb-number">{i + 1}</span>
              {sourceBadge(item.source)}
              {i === groupPhotoIndex(items) ? <span className="badge pb-group">{t('Groepsfoto')}</span> : null}
            </div>
            <figcaption>
              <input
                value={item.caption}
                placeholder={item.large ? t('Groepsfoto') : t('Onderschrift')}
                aria-label={t('Onderschrift')}
                onChange={(e) => updateItem(i, { caption: e.target.value })}
              />
              <div className="pb-tools">
                <button className="secondary" title={t('Naar voren')} aria-label={t('Naar voren')} disabled={i === 0} onClick={() => setItems(moveItem(items, i, i - 1))}>
                  ←
                </button>
                <button
                  className="secondary"
                  title={t('Naar achteren')}
                  aria-label={t('Naar achteren')}
                  disabled={i === items.length - 1}
                  onClick={() => setItems(moveItem(items, i, i + 1))}
                >
                  →
                </button>
                <label className="check small">
                  <input type="checkbox" checked={!!item.large} onChange={(e) => updateItem(i, { large: e.target.checked || undefined })} />
                  {t('Groot')}
                </label>
                {i !== groupPhotoIndex(items) ? (
                  <button className="link" title={t('Vooraan en groot, op een eigen pagina')} onClick={() => setItems(setGroupPhoto(items, i))}>
                    {t('Maak groepsfoto')}
                  </button>
                ) : null}
                <button className="link" onClick={() => setItems(items.filter((_, j) => j !== i))}>
                  {t('Weghalen')}
                </button>
              </div>
            </figcaption>
          </figure>
        ))}
      </div>

      {unusedGame.length || unusedFiles.length ? (
        <>
          <div className="row" style={{ alignItems: 'center', margin: '24px 0 12px' }}>
            <h2 style={{ margin: 0, flex: '1 1 auto' }}>
              {t('Niet in het fotoboek')} ({unusedGame.length + unusedFiles.length})
            </h2>
            <div className="actions" style={{ marginTop: 0, flex: '0 0 auto' }}>
              <button
                className="secondary"
                onClick={() =>
                  setItems([
                    ...items,
                    ...unusedGame.map((p) => ({ source: 'game' as const, path: p.path, caption: caption(p) })),
                    ...unusedFiles.map((f) => ({ ...f, caption: '' })),
                  ])
                }
              >
                {t('Alles toevoegen')}
              </button>
            </div>
          </div>
          <div className="photowall photobook unused">
            {unusedGame.map((p) => (
              <figure key={p.path}>
                <div className="pb-thumb">{thumb(p.path, caption(p))}</div>
                <figcaption>
                  <div className="small">{caption(p)}</div>
                  <div className="pb-tools">
                    <button className="secondary" onClick={() => setItems([...items, { source: 'game', path: p.path, caption: caption(p) }])}>
                      {t('Toevoegen')}
                    </button>
                  </div>
                </figcaption>
              </figure>
            ))}
            {unusedFiles.map((f) => (
              <figure key={f.path}>
                <div className="pb-thumb">
                  {thumb(f.path, t('Eigen foto'))}
                  {sourceBadge(f.source)}
                </div>
                <figcaption>
                  <div className="pb-tools">
                    <button className="secondary" onClick={() => setItems([...items, { ...f, caption: '' }])}>
                      {t('Toevoegen')}
                    </button>
                    {f.source === 'own' ? (
                      <button
                        className="link"
                        onClick={() =>
                          void run(t('Verwijderen…'), async () => {
                            await deleteFile(f.path);
                            setOwnFiles((list) => list.filter((x) => x !== f.path));
                          })
                        }
                      >
                        {t('Verwijderen')}
                      </button>
                    ) : null}
                  </div>
                </figcaption>
              </figure>
            ))}
          </div>
        </>
      ) : null}

      <h2>{t('Maken en delen')}</h2>
      <div className="card">
        <div className="actions" style={{ marginTop: 0 }}>
          <button className="secondary" disabled={!!busy || !dirty} onClick={() => void run(t('Opslaan…'), async () => void (await save()))}>
            {t('Opslaan')}
          </button>
          <button disabled={!!busy || items.length === 0} onClick={makePdf}>
            {t('PDF maken')}
          </button>
          <button className="secondary" disabled={!!busy || items.length === 0} onClick={makeZip}>
            {t("Alle foto's als zip")}
          </button>
          {pdfUrl && !busy ? (
            <a className="button secondary" href={pdfUrl} target="_blank" rel="noreferrer">
              {t('Laatste PDF openen')}
            </a>
          ) : null}
        </div>
        {busy ? <p className="muted">{busy}</p> : null}
        {dirty && !busy ? <p className="muted">{t('Niet opgeslagen wijzigingen')}</p> : null}
        {madeAt ? (
          <p className="muted">
            {t('PDF gemaakt op {time}.', { time: madeAt })}
            {dirty ? ` ${t('Je hebt daarna nog iets veranderd: maak de PDF opnieuw voordat je hem deelt.')}` : ''}
          </p>
        ) : null}
        {error ? <p className="error">{error}</p> : null}
        {notice ? <p className="notice">{notice}</p> : null}

        {saved?.pdf_path ? (
          <>
            <label className="check" style={{ marginTop: 16 }}>
              <input type="checkbox" checked={saved.shared} disabled={!!busy} onChange={(e) => share(e.target.checked)} />
              {t('Delen met de klant ({days} dagen)', { days: general.photobook.share_days })}
            </label>
            {saved.shared ? (
              <>
                <p className="muted small">
                  {t("Met deze link en het wachtwoord bekijkt de klant de foto's en downloadt het fotoboek en alle foto's, zonder in te loggen.")}
                </p>
                <div className="row" style={{ alignItems: 'end' }}>
                  <div style={{ flex: '3 1 320px' }}>
                    <label htmlFor="pb-link">{t('Link')}</label>
                    <input id="pb-link" readOnly value={link} onFocus={(e) => e.target.select()} />
                  </div>
                  <div style={{ flex: '1 1 160px' }}>
                    <label htmlFor="pb-pw">{t('Wachtwoord')}</label>
                    <input id="pb-pw" className="mono" readOnly value={saved.share_password} onFocus={(e) => e.target.select()} />
                  </div>
                </div>
                <p className={expired ? 'error' : 'muted'}>
                  {saved.shared_until
                    ? expired
                      ? t('Verlopen op {date}. Verleng om het opnieuw te delen.', { date: fmtDate(saved.shared_until) })
                      : t('Te bekijken tot {date}.', { date: fmtDate(saved.shared_until) })
                    : null}
                </p>
                <div className="actions" style={{ marginTop: 0 }}>
                  <button
                    className="secondary"
                    onClick={() =>
                      void navigator.clipboard.writeText(`${link}\n${t('Wachtwoord: {password}', { password: saved.share_password })}`).then(
                        () => setNotice(t('Link en wachtwoord gekopieerd.')),
                        () => setError(t('Kopiëren lukte niet. Selecteer de link en kopieer hem zelf.')),
                      )
                    }
                  >
                    {t('Kopieer link en wachtwoord')}
                  </button>
                  {mail ? (
                    <a className="button secondary" href={`mailto:?subject=${encodeURIComponent(mail.subject)}&body=${encodeURIComponent(mail.body)}`}>
                      {t('Mail naar de klant')}
                    </a>
                  ) : null}
                  <a className="button secondary" href={link} target="_blank" rel="noreferrer">
                    {t('Bekijken')}
                  </a>
                  <button className="secondary" disabled={!!busy} onClick={() => share(true)}>
                    {t('Verlengen tot {days} dagen vanaf nu', { days: general.photobook.share_days })}
                  </button>
                </div>
                <p>
                  <button
                    className="link"
                    disabled={!!busy}
                    onClick={() =>
                      void run(t('Opslaan…'), async () => {
                        setSaved(await rotateToken(session.id));
                        setNotice(t('Nieuwe link en wachtwoord gemaakt. De oude werken niet meer.'));
                      })
                    }
                  >
                    {t('Nieuwe link en wachtwoord maken (de oude werken dan niet meer)')}
                  </button>
                </p>
              </>
            ) : null}
          </>
        ) : (
          <p className="muted small">{t('Na het maken van de PDF kun je het fotoboek met de klant delen.')}</p>
        )}
      </div>
    </>
  );
}
