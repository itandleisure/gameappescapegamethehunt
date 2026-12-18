'use client';
/**
 * Wijzigingenlog: wie wat wanneer aanpaste in een spel (stad, partnerspel of
 * op maat), publicaties, teruggezette versies, overstappen naar een andere
 * templateversie en tickets. Zie lib/game-changes.ts.
 */
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { changeEntries, entryLabel, KIND_LABEL, loadGameChanges, valueText, type GameChange } from '@/lib/game-changes';
import { gameLanguageTag } from '@/lib/game-languages';
import { useLanguage } from '@/lib/language';
import { supabase } from '@/lib/supabase';

export function ChangeLog({
  filter,
  gameNames,
  reload,
  limit = 100,
}: {
  filter: { orgId?: string; orgIds?: string[]; gameId?: string; gameIds?: string[] };
  /** Naam per spel-id: dan staat bij elke regel het spel (met een link). */
  gameNames?: Map<string, string>;
  /** Verandert na een wijziging, zodat het log opnieuw laadt. */
  reload?: unknown;
  limit?: number;
}) {
  const { t, locale } = useLanguage();
  const [list, setList] = useState<GameChange[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<Set<number>>(new Set());
  const key = JSON.stringify(filter);

  useEffect(() => {
    loadGameChanges(supabase(), JSON.parse(key) as typeof filter, limit)
      .then(setList)
      .catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)));
  }, [key, limit, reload]);

  if (error) return <p className="errors">{error}</p>;
  if (!list) return <p className="muted">{t('Laden…')}</p>;
  if (list.length === 0) return <p className="muted">{t('Nog geen wijzigingen bijgehouden.')}</p>;

  const headline = (c: GameChange): string => {
    const s = c.summary;
    switch (c.kind) {
      case 'template_version':
        return t('Templateversie {old} → {new}', { old: s.old == null ? t('werkversie') : `v${String(s.old)}`, new: s.new == null ? t('werkversie') : `v${String(s.new)}` });
      case 'published':
        return t('Nieuwe versie {n}', { n: String(s.version) }) + (s.note ? ` · ${String(s.note)}` : '');
      case 'live':
        return s.live ? t('Live gezet') : t('Niet meer live');
      case 'restored':
        return t('Versie {from} teruggezet als versie {n}', { from: String(s.from), n: String(s.version) });
      case 'ticket_created':
      case 'ticket_deleted':
        return `${t(KIND_LABEL[c.kind])}: ${String(s.name ?? '')}${s.version ? ` (v${String(s.version)})` : ''}`;
      case 'settings':
        return `${t(KIND_LABEL[c.kind])}: ${(Array.isArray(s.keys) ? (s.keys as string[]) : []).join(', ')}`;
      case 'texts':
      case 'fields':
      case 'locations': {
        const places = [...new Set(changeEntries(c).map((e) => entryLabel(e.k, t)))];
        return `${t(KIND_LABEL[c.kind])}: ${places.slice(0, 4).join('; ')}${places.length > 4 ? ` ${t('en {n} meer', { n: places.length - 4 })}` : ''}`;
      }
      default:
        return t(KIND_LABEL[c.kind] ?? c.kind);
    }
  };

  const toggle = (id: number) =>
    setOpen((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            <th>{t('Wanneer')}</th>
            <th>{t('Wie')}</th>
            {gameNames ? <th>{t('Spel')}</th> : null}
            <th>{t('Wat')}</th>
          </tr>
        </thead>
        <tbody>
          {list.map((c) => {
            const entries = changeEntries(c);
            return (
              <tr key={c.id}>
                <td className="small" style={{ whiteSpace: 'nowrap' }}>{new Date(c.updated_at).toLocaleString(locale)}</td>
                <td className="small">{c.email ?? t('onbekend')}</td>
                {gameNames ? (
                  <td className="small">
                    {c.game_id && gameNames.has(c.game_id) ? <Link href={`/spellen/${c.game_id}`}>{gameNames.get(c.game_id)}</Link> : '–'}
                  </td>
                ) : null}
                <td>
                  {headline(c)}
                  {entries.length > 0 ? (
                    <>
                      {' '}
                      <button type="button" className="link small" onClick={() => toggle(c.id)}>
                        {open.has(c.id) ? t('verbergen') : t('details')}
                      </button>
                      {open.has(c.id) ? (
                        <ul className="small" style={{ margin: '6px 0 0', paddingLeft: 18 }}>
                          {entries.map((e, i) => (
                            <li key={i}>
                              <strong>{entryLabel(e.k, t)}</strong>
                              {e.lang ? ` (${gameLanguageTag(e.lang)})` : ''}: <span className="muted">{valueText(e.old)}</span> → {valueText(e.new)}
                            </li>
                          ))}
                        </ul>
                      ) : null}
                    </>
                  ) : null}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
