'use client';
import { useCallback, useEffect, useState } from 'react';
import { BOOK_LANGUAGES, BOOK_LANGUAGE_NAMES, bookLanguage, isBookLanguage } from '@/lib/book-languages';
import { loadLanguage } from '@/lib/i18n';
import { useLanguage } from '@/lib/language';
import { mailBody, whatsappLink, type BookBrand } from '@/lib/photobook';
import {
  loadTeamBooks,
  rotateTeamBook,
  setTeamBookLanguage,
  shareLink,
  shareTeamBook,
  type TeamBook,
} from '@/lib/photobook-store';

/**
 * Fotoboek per team: elk gestart team heeft een eigen link en wachtwoord. Het
 * boek zelf stelt de klantpagina samen uit de foto's van het team, dus er
 * hoeft niets gemaakt te worden: alleen versturen (het team ziet de link ook
 * op het eindscherm van de app).
 */
export function TeamPhotobooks({ sessionId, brand, shareDays }: { sessionId: string; brand: BookBrand; shareDays: number }) {
  const { t, locale } = useLanguage();
  const [books, setBooks] = useState<TeamBook[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const reload = useCallback(
    () =>
      loadTeamBooks(sessionId)
        // eerst de woordenboeken van de talen van de teams, voor de mail en WhatsApp
        .then((list) => Promise.all(list.map((b) => loadLanguage(bookLanguage(b.language)).catch(() => {}))).then(() => list))
        .then(setBooks)
        .catch((err: unknown) => setError(err instanceof Error ? err.message : String(err))),
    [sessionId],
  );
  useEffect(() => {
    void reload();
  }, [reload]);

  const run = (teamId: string, work: () => Promise<unknown>, done?: string) => {
    setBusy(teamId);
    setError(null);
    setNotice(null);
    void work()
      .then(() => reload())
      .then(() => done && setNotice(done))
      .catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)))
      .finally(() => setBusy(null));
  };

  if (!books) return error ? <p className="error">{error}</p> : <p className="muted">{t('Laden…')}</p>;
  const fmtDate = (iso: string) => new Intl.DateTimeFormat(locale, { dateStyle: 'long' }).format(new Date(iso));

  return (
    <>
      <h2>{t('Fotoboeken per team')}</h2>
      <p className="muted small">
        {t(
          "Elk team ziet de link ook op het eindscherm van de app. Stuur hem gerust nog een keer: het fotoboek groeit mee met foto's die later binnenkomen.",
        )}
      </p>
      {notice ? <p className="notice">{notice}</p> : null}
      {error ? <p className="error">{error}</p> : null}
      {books.length === 0 ? <p className="muted">{t('Nog geen gestarte teams.')}</p> : null}
      {books.map((b) => {
        const link = shareLink(b.share_token, b.language);
        const expired = !!b.shared_until && Date.parse(b.shared_until) < Date.now();
        const mail = mailBody(b.language, b.name, link, b.share_password, b.shared_until, brand);
        const disabled = busy !== null;
        return (
          <div className="card" key={b.team_id}>
            <div className="row" style={{ alignItems: 'end' }}>
              <div style={{ flex: '2 1 220px' }}>
                <strong>
                  {b.rank}. {b.name}
                </strong>
                <div className="muted small">{t("{n} foto's", { n: b.photos })}</div>
              </div>
              <div style={{ flex: '1 1 160px' }}>
                <label htmlFor={`tb-lang-${b.team_id}`}>{t('Taal van het fotoboek')}</label>
                <select
                  id={`tb-lang-${b.team_id}`}
                  value={b.language}
                  disabled={disabled}
                  onChange={(e) => isBookLanguage(e.target.value) && run(b.team_id, () => setTeamBookLanguage(b.team_id, e.target.value as TeamBook['language']))}
                >
                  {BOOK_LANGUAGES.map((l) => (
                    <option key={l} value={l}>
                      {BOOK_LANGUAGE_NAMES[l]}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            {b.shared ? (
              <>
                <div className="row" style={{ alignItems: 'end' }}>
                  <div style={{ flex: '3 1 320px' }}>
                    <label htmlFor={`tb-link-${b.team_id}`}>{t('Link')}</label>
                    <input id={`tb-link-${b.team_id}`} readOnly value={link} onFocus={(e) => e.target.select()} />
                  </div>
                  <div style={{ flex: '1 1 160px' }}>
                    <label htmlFor={`tb-pw-${b.team_id}`}>{t('Wachtwoord')}</label>
                    <input id={`tb-pw-${b.team_id}`} className="mono" readOnly value={b.share_password} onFocus={(e) => e.target.select()} />
                  </div>
                </div>
                {b.shared_until ? (
                  <p className={expired ? 'error' : 'muted small'}>
                    {expired
                      ? t('Verlopen op {date}. Verleng om het opnieuw te delen.', { date: fmtDate(b.shared_until) })
                      : t('Te bekijken tot {date}.', { date: fmtDate(b.shared_until) })}
                  </p>
                ) : null}
                <div className="actions" style={{ marginTop: 0 }}>
                  <a className="button secondary" href={whatsappLink(b.phone, `${mail.subject}\n\n${mail.body}`)} target="_blank" rel="noreferrer">
                    {t('WhatsApp')}
                    {b.phone ? ` (${b.phone})` : ''}
                  </a>
                  <a className="button secondary" href={`mailto:?subject=${encodeURIComponent(mail.subject)}&body=${encodeURIComponent(mail.body)}`}>
                    {t('Mail naar de klant')}
                  </a>
                  <button
                    className="secondary"
                    onClick={() =>
                      void navigator.clipboard.writeText(`${link}\n${t('Wachtwoord: {password}', { password: b.share_password })}`).then(
                        () => setNotice(t('Link en wachtwoord gekopieerd.')),
                        () => setError(t('Kopiëren lukte niet. Selecteer de link en kopieer hem zelf.')),
                      )
                    }
                  >
                    {t('Kopieer link en wachtwoord')}
                  </button>
                  <a className="button secondary" href={`${link}#${b.share_password}`} target="_blank" rel="noreferrer">
                    {t('Bekijken')}
                  </a>
                  <button className="secondary" disabled={disabled} onClick={() => run(b.team_id, () => shareTeamBook(b.team_id, true))}>
                    {t('Verlengen tot {days} dagen vanaf nu', { days: shareDays })}
                  </button>
                </div>
                <p>
                  <button
                    className="link"
                    disabled={disabled}
                    onClick={() =>
                      run(b.team_id, () => rotateTeamBook(b.team_id), t('Nieuwe link en wachtwoord gemaakt. De oude werken niet meer.'))
                    }
                  >
                    {t('Nieuwe link en wachtwoord maken (de oude werken dan niet meer)')}
                  </button>{' '}
                  <button className="link" disabled={disabled} onClick={() => run(b.team_id, () => shareTeamBook(b.team_id, false))}>
                    {t('Niet meer delen')}
                  </button>
                </p>
              </>
            ) : (
              <div className="actions">
                <button className="secondary" disabled={disabled} onClick={() => run(b.team_id, () => shareTeamBook(b.team_id, true))}>
                  {t('Delen met de klant ({days} dagen)', { days: shareDays })}
                </button>
              </div>
            )}
          </div>
        );
      })}
    </>
  );
}
