/**
 * Nieuwsflitsen per variant: een stad of op-maatvariant kan eigen snelknoppen
 * voor de spelleiders hebben (games.settings.news.presets). Die gaan voor de
 * centrale lijst van de organisatie (Instellingen › Nieuwsflitsen). De
 * database kiest in leader_news dezelfde lijst (session_news_presets).
 */
import { DEFAULT_NEWS_PRESETS, type NewsPreset } from '@hunt/engine';
import type { GameRow } from './game-model';
import { parseNewsPresets } from './org-settings';

/** Waar de snelknoppen van een spel vandaan komen. */
export type NewsSource = 'own' | 'city' | 'org' | 'default';

/** De eigen lijst van één spel (null = geen eigen lijst). */
export function ownNewsPresets(game: Pick<GameRow, 'layer' | 'settings'>): NewsPreset[] | null {
  if (game.layer === 'base') return null;
  const news = game.settings?.news;
  return parseNewsPresets(news && typeof news === 'object' ? (news as { presets?: unknown }).presets : undefined);
}

/**
 * Welke snelknoppen de spelleider krijgt bij een hunt op het laatste spel van
 * de keten (basis → stad → op maat), en waar ze vandaan komen. `orgPresets`
 * is de centrale lijst (null = de startset).
 */
export function effectiveNewsPresets(
  chain: Pick<GameRow, 'layer' | 'settings'>[],
  orgPresets: NewsPreset[] | null,
): { presets: NewsPreset[]; source: NewsSource } {
  for (let i = chain.length - 1; i >= 0; i--) {
    const own = ownNewsPresets(chain[i]!);
    if (own) return { presets: own, source: i === chain.length - 1 ? 'own' : 'city' };
  }
  if (orgPresets) return { presets: orgPresets, source: 'org' };
  return { presets: DEFAULT_NEWS_PRESETS, source: 'default' };
}

/** games.settings met (of zonder, bij null) een eigen lijst; de rest blijft staan. */
export function withNewsPresets(settings: Record<string, unknown>, presets: NewsPreset[] | null): Record<string, unknown> {
  const { news: _old, ...rest } = settings;
  return presets ? { ...rest, news: { presets } } : rest;
}
