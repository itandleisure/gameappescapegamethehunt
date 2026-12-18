'use client';
/**
 * Partnerspel: zelf overstappen naar een andere templateversie. De partner
 * ziet eerst wat er verandert en zet het spel dan over (en publiceert het
 * opnieuw, met de op-maatvarianten eronder). Kiezen kan tussen de
 * minimumversie voor partners en de versie van de stad eronder.
 */
import { useState } from 'react';
import { TemplateDiff } from './TemplateDiff';
import { loadBaseVersionSnapshot, partnerVersionChoices, setPartnerTemplateVersion, versionLabel, type BaseVersion, type LiveSessions } from '@/lib/game-store';
import { useLanguage } from '@/lib/language';
import { supabase } from '@/lib/supabase';
import { templateChanges, type TemplateChanges } from '@/lib/template-diff';

export function PartnerTemplateVersion({
  gameId,
  baseId,
  current,
  versions,
  cityVersion,
  minVersion,
  live,
  onDone,
  onError,
}: {
  gameId: string;
  baseId: string;
  current: number | null;
  /** Alle templateversies, nieuwste eerst. */
  versions: BaseVersion[];
  cityVersion: number | null;
  minVersion: number | null;
  live: LiveSessions | null;
  onDone: (message: string) => Promise<void> | void;
  onError: (message: string) => void;
}) {
  const { t } = useLanguage();
  const choices = partnerVersionChoices(versions, minVersion, cityVersion);
  const [target, setTarget] = useState<number | null>(null);
  const [diff, setDiff] = useState<TemplateChanges | null>(null);
  const [updateLive, setUpdateLive] = useState(false);
  const [busy, setBusy] = useState(false);
  const label = (n: number | null) => {
    const v = versions.find((x) => x.version === n);
    return v ? versionLabel(v) : n === null ? t('werkversie') : t('versie {n}', { n });
  };
  const newest = choices[0];
  const belowMinimum = minVersion !== null && (current ?? 0) < minVersion;

  const preview = async (value: string) => {
    const version = value === '' ? null : Number(value);
    setTarget(version);
    setDiff(null);
    if (version === null || current === null) return;
    setBusy(true);
    try {
      const db = supabase();
      const [before, after] = await Promise.all([loadBaseVersionSnapshot(db, baseId, current), loadBaseVersionSnapshot(db, baseId, version)]);
      setDiff(templateChanges(before, after));
    } catch (err) {
      onError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const apply = async () => {
    if (target === null) return;
    setBusy(true);
    try {
      const { updated } = await setPartnerTemplateVersion(
        supabase(),
        gameId,
        target,
        true,
        updateLive && (live?.sessions ?? 0) > 0,
        t('Overgezet naar {version}', { version: label(target) }),
      );
      setTarget(null);
      setDiff(null);
      await onDone(
        t('Het partnerspel draait nu op {version} en is opgeslagen als nieuwe versie.', { version: label(target) }) +
          (updated > 0 ? ` ${t('{count} lopende tickets zijn bijgewerkt.', { count: updated })}` : ''),
      );
    } catch (err) {
      onError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="card" style={{ marginTop: 16 }}>
      <h2 style={{ marginTop: 0 }}>{t('Templateversie')}</h2>
      <p style={{ marginTop: 0 }}>
        {t('Dit partnerspel draait op {version}.', { version: label(current) })}
        {belowMinimum ? (
          <span className="badge closed" style={{ marginLeft: 8 }}>
            {t('onder het minimum ({version})', { version: label(minVersion) })}
          </span>
        ) : null}
      </p>
      {belowMinimum ? (
        <p className="errors">{t('Met deze versie kun je geen nieuwe tickets maken. Stap over naar {version} of hoger.', { version: label(minVersion) })}</p>
      ) : newest && current !== null && newest.version > current ? (
        <p className="notice">{t('Er is een nieuwere templateversie voor jouw stad: {version}. Bekijk hieronder wat er verandert en stap over wanneer het jou uitkomt.', { version: versionLabel(newest) })}</p>
      ) : (
        <p className="muted">{t('Wij maken nieuwe templateversies. Jij kiest zelf wanneer je overstapt; terug naar een eerdere versie kan ook, zolang die niet onder het minimum ligt.')}</p>
      )}
      <label htmlFor="partner-version">{t('Overstappen naar')}</label>
      <select id="partner-version" value={target === null ? '' : String(target)} disabled={busy} onChange={(e) => void preview(e.target.value)}>
        <option value="">{t('Kies een versie')}</option>
        {choices
          .filter((v) => v.version !== current)
          .map((v) => (
            <option key={v.version} value={String(v.version)}>
              {versionLabel(v)}
              {v.note ? ` · ${v.note.split('\n')[0]}` : ''}
            </option>
          ))}
      </select>
      {target !== null ? (
        <>
          <h3>{t('Wat verandert er van {from} naar {to}', { from: label(current), to: label(target) })}</h3>
          {diff ? <TemplateDiff changes={diff} empty={t('Geen verschillen in de template.')} /> : <p className="muted">{t('Laden…')}</p>}
          {live && live.sessions > 0 ? (
            <label style={{ display: 'flex', gap: 6, alignItems: 'center', fontWeight: 'normal' }}>
              <input type="checkbox" checked={updateLive} disabled={busy} onChange={(e) => setUpdateLive(e.target.checked)} />
              {t('Ook lopende spelers bijwerken ({sessions} open tickets, {teams} teams spelen nu)', { sessions: live.sessions, teams: live.teams })}
            </label>
          ) : null}
          <div className="actions">
            <button type="button" onClick={() => void apply()} disabled={busy}>
              {busy ? t('Bezig…') : t('Overstappen en opslaan')}
            </button>
            <button type="button" className="secondary" onClick={() => void preview('')} disabled={busy}>
              {t('Annuleren')}
            </button>
          </div>
        </>
      ) : null}
    </section>
  );
}
