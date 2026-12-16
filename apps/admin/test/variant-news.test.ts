import { DEFAULT_NEWS_PRESETS } from '@hunt/engine';
import { describe, expect, it } from 'vitest';
import { effectiveNewsPresets, ownNewsPresets, withNewsPresets } from '../src/lib/variant-news.js';

const list = (nl: string) => [{ id: nl.toLowerCase(), icon: '📣', title: { nl } }];
const game = (layer: 'base' | 'city' | 'client', presets?: unknown) => ({
  layer,
  settings: presets === undefined ? {} : { news: { presets } },
});

describe('nieuwsflitsen per variant', () => {
  it('op maat gaat voor de stad, de stad voor de centrale lijst', () => {
    const central = list('Centraal');
    expect(effectiveNewsPresets([game('base'), game('city'), game('client')], null)).toEqual({ presets: DEFAULT_NEWS_PRESETS, source: 'default' });
    expect(effectiveNewsPresets([game('base'), game('city'), game('client')], central).source).toBe('org');
    expect(effectiveNewsPresets([game('base'), game('city', list('Stad')), game('client')], central)).toEqual({ presets: list('Stad'), source: 'city' });
    expect(effectiveNewsPresets([game('base'), game('city', list('Stad')), game('client', list('Groep'))], central)).toEqual({
      presets: list('Groep'),
      source: 'own',
    });
    expect(effectiveNewsPresets([game('base'), game('city', list('Stad'))], central).source).toBe('own');
  });

  it('het basisspel telt niet mee, een lege eigen lijst wel', () => {
    expect(effectiveNewsPresets([game('base', list('Basis')), game('city')], null).source).toBe('default');
    expect(ownNewsPresets(game('client', []))).toEqual([]);
    expect(ownNewsPresets(game('client', 'kapot'))).toBeNull();
  });

  it('bewaart de rest van de instellingen', () => {
    const s = { name: { nl: 'Groep' }, group: 'Parteon' };
    expect(withNewsPresets(s, list('X'))).toEqual({ ...s, news: { presets: list('X') } });
    expect(withNewsPresets({ ...s, news: { presets: [] } }, null)).toEqual(s);
  });
});
