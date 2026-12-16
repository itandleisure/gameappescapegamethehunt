'use client';
/**
 * Lijst met wat er anders is tussen twee versies van een basisspel, per
 * opdracht, regel, einde en tabblad. Zie lib/template-diff.ts.
 */
import { gameLanguageList } from '@/lib/game-languages';
import { tKey } from '@/lib/i18n';
import { useT } from '@/lib/language';
import { hasChanges, type Change, type ChangeArea, type ChangeDetail, type TemplateChanges } from '@/lib/template-diff';

const AREAS: { area: ChangeArea; label: string }[] = [
  { area: 'game', label: tKey('Spel') },
  { area: 'task', label: tKey('Opdrachten') },
  { area: 'rule', label: tKey('Spelverloop') },
  { area: 'ending', label: tKey('Eindes') },
  { area: 'playground', label: tKey('Tabbladen') },
];

export function TemplateDiff({ changes, empty }: { changes: TemplateChanges; empty: string }) {
  const t = useT();
  if (!hasChanges(changes)) return <p className="muted" style={{ marginTop: 0 }}>{empty}</p>;

  const detail = (d: ChangeDetail): string => t(d.text, { ...d.vars, ...(d.field ? { field: detail(d.field) } : {}) });
  const badge = (c: Change) =>
    c.kind === 'new' ? (
      <span className="badge open">{t('nieuw')}</span>
    ) : c.kind === 'removed' ? (
      <span className="badge closed">{t('weggehaald')}</span>
    ) : (
      <span className="badge test">{t('aangepast')}</span>
    );

  return (
    <div className="template-diff">
      {changes.languagesAdded.length ? (
        <p style={{ marginTop: 0 }}>{t('Talen erbij: {langs}', { langs: gameLanguageList(changes.languagesAdded) })}</p>
      ) : null}
      {changes.languagesRemoved.length ? (
        <p style={{ marginTop: 0 }}>{t('Talen weggehaald: {langs}', { langs: gameLanguageList(changes.languagesRemoved) })}</p>
      ) : null}
      {changes.settingsChanged ? (
        <p style={{ marginTop: 0 }}>{t('Instellingen van het spel aangepast (reeksen, eindes, speelveld of kaart).')}</p>
      ) : null}
      {changes.glossaryChanged ? <p style={{ marginTop: 0 }}>{t('Woordenlijst voor de vertaler aangepast.')}</p> : null}
      {changes.general?.length ? (
        <p style={{ marginTop: 0 }}>
          <strong>{t('Spel algemeen')}:</strong> {changes.general.map(detail).join(' · ')}
        </p>
      ) : null}
      {AREAS.map(({ area, label }) => {
        const list = changes.changes.filter((c) => c.area === area);
        if (!list.length) return null;
        return (
          <details key={area} open={list.length <= 12}>
            <summary>
              <strong>{t(label)}</strong> <span className="muted">({list.length})</span>
            </summary>
            <ul className="diff-list">
              {list.map((c) => (
                <li key={`${c.area}-${c.key}`}>
                  {badge(c)} <strong>{c.name || t('Naam en algemene teksten')}</strong>
                  {c.name && c.name !== c.key ? <span className="muted small"> {c.key}</span> : null}
                  {c.details.length ? <div className="muted small">{c.details.map(detail).join(' · ')}</div> : null}
                </li>
              ))}
            </ul>
          </details>
        );
      })}
    </div>
  );
}
