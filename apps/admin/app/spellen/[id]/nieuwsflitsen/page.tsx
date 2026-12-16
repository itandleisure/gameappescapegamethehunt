'use client';
import type { NewsPreset } from '@hunt/engine';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { GameNav } from '@/editor/GameNav';
import { useAuth } from '@/lib/auth';
import type { LayerRows } from '@/lib/game-model';
import { displayName } from '@/lib/game-name';
import { loadChain } from '@/lib/game-store';
import { useLanguage } from '@/lib/language';
import { loadOrgSettings } from '@/lib/org-settings-store';
import { supabase } from '@/lib/supabase';
import { effectiveNewsPresets, ownNewsPresets, withNewsPresets, type NewsSource } from '@/lib/variant-news';
import { NewsChanges } from '@/settings/NewsChanges';
import { NewsPresetsEditor } from '@/settings/NewsPresetsEditor';

/**
 * Nieuwsflitsen van één stad of op-maatvariant: eigen snelknoppen voor de
 * spelleiders, in plaats van de centrale lijst uit Instellingen › Nieuwsflitsen.
 * Net als de centrale lijst geldt een wijziging meteen, ook voor hunts die al
 * bezig zijn; publiceren is niet nodig.
 */
export default function GameNewsPage() {
  const { id } = useParams<{ id: string }>();
  const { org } = useAuth();
  const { t } = useLanguage();
  const [chain, setChain] = useState<LayerRows[] | null>(null);
  const [orgPresets, setOrgPresets] = useState<NewsPreset[] | null>(null);
  /** De eigen lijst zoals hij op de pagina staat; null = volgt de lijst erboven. */
  const [own, setOwn] = useState<NewsPreset[] | null>(null);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const canEdit = !!org && ['owner', 'admin', 'editor'].includes(org.role);

  const load = useCallback(async () => {
    if (!org) return;
    try {
      const [c, s] = await Promise.all([loadChain(supabase(), id), loadOrgSettings(org.id)]);
      setChain(c);
      setOrgPresets(s.news.presets);
      setOwn(ownNewsPresets(c[c.length - 1]!.game));
      setDirty(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [id, org]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!chain) return error ? <p className="error">{error}</p> : <p className="muted">{t('Laden…')}</p>;

  const self = chain[chain.length - 1]!;
  const isBase = self.game.layer === 'base';
  // Wat de spelleider krijgt zonder eigen lijst: de stad, de centrale lijst of de startset.
  const found = effectiveNewsPresets(chain.slice(0, -1).map((c) => c.game), orgPresets);
  const above = { ...found, source: found.source === 'own' ? ('city' as const) : found.source };
  const SOURCE_TEXT: Record<Exclude<NewsSource, 'own'>, string> = {
    city: t('Nu krijgen de spelleiders de snelknoppen van de stad.'),
    org: t('Nu krijgen de spelleiders de centrale snelknoppen uit Instellingen › Nieuwsflitsen.'),
    default: t('Nu krijgen de spelleiders de startset snelknoppen.'),
  };

  const change = (update: (list: NewsPreset[]) => NewsPreset[]) => {
    setOwn((cur) => update(cur ?? above.presets));
    setDirty(true);
    setNotice(null);
  };

  const save = async () => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const db = supabase();
      // Vers lezen: andere instellingen van het spel kunnen intussen veranderd zijn.
      const cur = await db.from('games').select('settings').eq('id', id).single();
      if (cur.error) throw new Error(cur.error.message);
      const settings = withNewsPresets((cur.data.settings as Record<string, unknown> | null) ?? {}, own);
      const res = await db.from('games').update({ settings }).eq('id', id).select('id');
      if (res.error) throw new Error(res.error.message);
      if (!res.data?.length) throw new Error(t('Je mag dit spel niet aanpassen.'));
      setNotice(t('Opgeslagen. Geldt meteen, ook voor hunts die al bezig zijn.'));
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <p className="muted">
        <Link href="/spellen">{t('Spellen')}</Link>
        {chain.map((c) => (
          <span key={c.game.id}>
            {' '}
            › <Link href={`/spellen/${c.game.id}`}>{displayName(c.game, c.translations)}</Link>
          </span>
        ))}
      </p>
      <h1>{t('Nieuwsflitsen')}</h1>
      <GameNav id={id} layer={self.game.layer} active="nieuwsflitsen" />

      {isBase ? (
        <p className="muted">
          {t('Een template heeft geen eigen snelknoppen. Stel de centrale lijst in bij')}{' '}
          <Link href="/instellingen/nieuwsflitsen">{t('Instellingen › Nieuwsflitsen')}</Link>.
        </p>
      ) : (
        <>
          <p className="muted">
            {self.game.layer === 'client'
              ? t('Geef deze op-maatvariant eigen snelknoppen voor de spelleiders, bijvoorbeeld passend bij de eigen vragen. Die gaan dan voor de snelknoppen van de stad en de centrale lijst.')
              : t('Geef deze stad eigen snelknoppen voor de spelleiders. Die gelden ook voor de op-maatvarianten van deze stad, tenzij een variant zelf eigen snelknoppen heeft. Ze gaan voor de centrale lijst.')}{' '}
            {t('Een wijziging geldt meteen, ook voor hunts die al bezig zijn.')}
          </p>

          <div className="card">
            <label className="check">
              <input
                type="checkbox"
                checked={own !== null}
                disabled={!canEdit}
                onChange={(e) => {
                  setOwn(e.target.checked ? above.presets : null);
                  setDirty(true);
                  setNotice(null);
                }}
              />
              {t('Eigen snelknoppen voor dit spel')}
            </label>
            {own === null ? (
              <p className="muted">
                {SOURCE_TEXT[above.source]}{' '}
                {above.source !== 'city' ? (
                  <Link href="/instellingen/nieuwsflitsen">{t('Centrale lijst bekijken')}</Link>
                ) : null}
              </p>
            ) : (
              <p className="muted">{t('Haal je het vinkje weg en sla je op, dan volgt dit spel weer de lijst erboven.')}</p>
            )}
          </div>

          {own !== null ? <NewsPresetsEditor presets={own} onChange={change} canEdit={canEdit} onError={setError} /> : null}

          {canEdit ? (
            <div className="actions">
              <button disabled={busy || !dirty} onClick={() => void save()}>
                {busy ? t('Bezig…') : t('Opslaan')}
              </button>
            </div>
          ) : (
            <p className="muted">{t('Alleen eigenaren, beheerders en partners kunnen dit wijzigen.')}</p>
          )}
          {error ? <p className="error">{error}</p> : null}
          {notice ? <p className="muted">{notice}</p> : null}
          {org ? <NewsChanges orgId={org.id} gameId={id} reload={chain} /> : null}
        </>
      )}
    </>
  );
}
