'use client';
import { DEFAULT_NEWS_PRESETS, type NewsAuto, type NewsPreset } from '@hunt/engine';
import { useLanguage } from '@/lib/language';
import type { OrgSettings } from '@/lib/org-settings';
import { NewsChanges } from '@/settings/NewsChanges';
import { NewsPresetsEditor } from '@/settings/NewsPresetsEditor';
import { SaveBar } from '@/settings/SaveBar';
import { SettingsNav } from '@/settings/SettingsNav';
import { useSettingsForm } from '@/settings/useSettingsForm';

/**
 * Instellingen › Nieuwsflitsen: welke automatische flitsen de teams krijgen
 * en de snelknoppen die de spelleiders in de app met één tik versturen.
 */
export default function NewsSettingsPage() {
  const { t } = useLanguage();
  const form = useSettingsForm();
  const { org, settings, change, canEdit } = form;
  if (!org) return null;
  if (!settings) return form.error ? <p className="error">{form.error}</p> : <p className="muted">{t('Laden…')}</p>;

  const news = settings.news;
  const presets = news.presets ?? DEFAULT_NEWS_PRESETS;
  const setAuto = (patch: Partial<NewsAuto>) => change((s) => ({ ...s, news: { ...s.news, auto: { ...s.news.auto, ...patch } } }));
  const setPresets = (update: (list: NewsPreset[]) => NewsPreset[]) =>
    change((s: OrgSettings) => ({ ...s, news: { ...s.news, presets: update(s.news.presets ?? DEFAULT_NEWS_PRESETS) } }));

  return (
    <>
      <h1>{t('Nieuwsflitsen')}</h1>
      <SettingsNav active="nieuwsflitsen" orgName={org.name} />
      <p className="muted">
        {t('Een nieuwsflits verschijnt onderin het kaartscherm van elk team, trilt kort en verdwijnt na een paar seconden of als het team erop tikt. In de app staan ze terug te lezen onder "Nieuws". Wijzigingen gelden meteen, ook voor hunts die al bezig zijn.')}
      </p>

      <h2>{t('Automatisch')}</h2>
      <div className="card">
        <label className="check">
          <input type="checkbox" checked={news.auto.escaped} disabled={!canEdit} onChange={(e) => setAuto({ escaped: e.target.checked })} />
          {t('Een ander team heeft het extractiepunt bereikt')}
        </label>
        <label className="check">
          <input type="checkbox" checked={news.auto.puzzle} disabled={!canEdit} onChange={(e) => setAuto({ puzzle: e.target.checked })} />
          {t('Een ander team heeft een puzzel opgelost')}
        </label>
        <label className="check">
          <input type="checkbox" checked={news.auto.timeLeft} disabled={!canEdit} onChange={(e) => setAuto({ timeLeft: e.target.checked })} />
          {t('"Nog 10 minuten" (bij een spel dat na een vaste tijd eindigt)')}
        </label>
      </div>

      <h2>{t('Snelknoppen voor de spelleiders')}</h2>
      <p className="muted">
        {t('In de spelleider-app staan deze knoppen onder "Flits". Eén tik (en bevestigen) stuurt het bericht naar alle teams van de hunt, in de taal van elk team. Daarnaast kan de spelleider een eigen tekst typen; die wordt automatisch vertaald.')}
      </p>
      {news.presets === null ? <p className="muted">{t('Dit is de startset. Pas hem gerust aan: na opslaan gelden jullie eigen knoppen.')}</p> : null}

      <NewsPresetsEditor
        presets={presets}
        onChange={setPresets}
        canEdit={canEdit}
        onError={form.setError}
        extraActions={
          news.presets !== null ? (
            <button className="link" onClick={() => change((s) => ({ ...s, news: { ...s.news, presets: null } }))}>
              {t('Terug naar de startset')}
            </button>
          ) : null
        }
      />
      <p className="muted">
        {t('Dit is de centrale lijst. Een stad of op-maatvariant kan eigen snelknoppen krijgen (bij het spel onder "Nieuwsflitsen"); die gaan dan voor deze lijst.')}
      </p>

      <SaveBar {...form} onSave={() => void form.save()} />

      <NewsChanges orgId={org.id} reload={form.notice} />
    </>
  );
}
