import { composeGame, type GamePackage } from '@hunt/engine';
import { describe, expect, it } from 'vitest';
import { leeuwarden, theHuntBase } from '../../../packages/engine/test/fixtures/the-hunt.js';
import { hasChanges } from '../src/lib/template-diff.js';
import { changeCounts, packageChanges } from '../src/lib/version-diff.js';

const v1: GamePackage = JSON.parse(JSON.stringify(composeGame(theHuntBase, [leeuwarden], { id: 'lwd', version: 1 })));
const copy = (): GamePackage => ({ ...JSON.parse(JSON.stringify(v1)), version: 2, publishedAt: Date.now() });

describe('wijzigingen tussen gepubliceerde versies', () => {
  it('alleen een nieuw versienummer en publicatiemoment is geen wijziging', () => {
    const c = packageChanges(v1, copy());
    expect(hasChanges(c)).toBe(false);
  });

  it('noemt verplaatste locaties met afstand, punten en teksten per opdracht', () => {
    const v2 = copy();
    const task = v2.tasks.find((t) => t.location || t.trackLocations)!;
    if (task.location) task.location = { ...task.location, lat: task.location.lat + 0.001 };
    else {
      const [tr, loc] = Object.entries(task.trackLocations!)[0]!;
      task.trackLocations![Number(tr)] = { ...loc, lat: loc.lat + 0.001 };
    }
    task.points += 5;
    task.title = { ...task.title, nl: 'Nieuwe titel', en: 'New title' };
    const c = packageChanges(v1, v2);
    const ch = c.changes.find((x) => x.key === task.id)!;
    expect(ch.kind).toBe('changed');
    expect(ch.name).toBe('Nieuwe titel');
    const texts = ch.details.map((d) => d.text);
    expect(texts.some((t) => t.includes('m verplaatst'))).toBe(true);
    const moved = ch.details.find((d) => d.text.includes('m verplaatst'))!;
    expect(moved.vars!.m).toBeGreaterThan(100);
    expect(moved.vars!.m).toBeLessThan(120);
    expect(texts).toContain('punten {from} → {to}');
    expect(texts).toContain('{field} aangepast');
    expect(texts).toContain('vertaling {lang} aangepast ({parts})');
    expect(changeCounts(c).task).toBe(1);
  });

  it('ziet nieuwe en weggehaalde opdrachten, en wijzigingen aan het spel als geheel', () => {
    const v2 = copy();
    const removed = v2.tasks.pop()!;
    v2.tasks.push({ ...removed, id: 'nieuwe-opdracht' });
    v2.caughtPenalty = 250;
    v2.boundary = { points: [{ lat: 1, lng: 1 }, { lat: 1, lng: 2 }, { lat: 2, lng: 2 }] };
    const c = packageChanges(v1, v2);
    expect(c.changes.find((x) => x.key === 'nieuwe-opdracht')?.kind).toBe('new');
    expect(c.changes.find((x) => x.key === removed.id)?.kind).toBe('removed');
    expect(c.general!.map((d) => d.text)).toEqual(
      expect.arrayContaining(['speelveld (grens) aangepast', 'strafpunten bij gepakt {from} → {to}']),
    );
  });

  it('kan foto’s negeren voor een nog niet gepubliceerde versie', () => {
    const v2 = copy();
    v2.tasks[0]!.image = 'https://example.com/nieuw.png';
    expect(hasChanges(packageChanges(v1, v2))).toBe(true);
    expect(hasChanges(packageChanges(v1, v2, { ignoreImages: true }))).toBe(false);
  });
});
