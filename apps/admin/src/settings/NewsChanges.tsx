'use client';
import { useEffect, useState } from 'react';
import { tKey } from '@/lib/i18n';
import { useLanguage } from '@/lib/language';
import { supabase } from '@/lib/supabase';

interface Change {
  id: number;
  created_at: string;
  email: string | null;
  changes: string[];
}

const LABEL: Record<string, string> = {
  presets: tKey('snelknoppen aangepast'),
  presets_default: tKey('snelknoppen terug naar de startset'),
  auto: tKey('automatische flitsen aangepast'),
  own_on: tKey('eigen snelknoppen aangezet'),
  own_changed: tKey('eigen snelknoppen aangepast'),
  own_off: tKey('eigen snelknoppen uitgezet'),
};

/**
 * Wie heeft de nieuwsflitsen aangepast en wanneer: de laatste wijzigingen van
 * de centrale lijst (gameId leeg) of van de eigen snelknoppen van één spel.
 * De database houdt dit zelf bij (news_changes). `reload` verandert na opslaan.
 */
export function NewsChanges({ orgId, gameId, reload }: { orgId: string; gameId?: string; reload?: unknown }) {
  const { t, locale } = useLanguage();
  const [list, setList] = useState<Change[] | null>(null);

  useEffect(() => {
    const q = supabase().from('news_changes').select('id, created_at, email, changes').order('created_at', { ascending: false }).limit(10);
    void (gameId ? q.eq('game_id', gameId) : q.eq('org_id', orgId).is('game_id', null)).then((r) => setList((r.data as Change[] | null) ?? []));
  }, [orgId, gameId, reload]);

  if (!list) return null;
  return (
    <>
      <h2>{t('Wie heeft wat aangepast')}</h2>
      {list.length === 0 ? (
        <p className="muted">{t('Nog geen wijzigingen bijgehouden.')}</p>
      ) : (
        <ul className="muted">
          {list.map((c) => (
            <li key={c.id}>
              {new Date(c.created_at).toLocaleString(locale)} · <strong>{c.email ?? t('onbekend')}</strong> ·{' '}
              {c.changes.map((k) => (LABEL[k] ? t(LABEL[k]) : k)).join(', ')}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
