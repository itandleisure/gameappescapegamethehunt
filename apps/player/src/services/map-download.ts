import { brandAssetsBase, brandAssetUrls, brandStyle, DEFAULT_MAP_SOURCE, ownMap, type GamePackage } from '@hunt/engine';
import { chooseMaxZoom, playAreaBounds } from '../core/play-area';
import { prepareMapProvider } from './map-provider';
import { IN_EXPO_GO } from './runtime';

type OfflineManagerType = typeof import('@maplibre/maplibre-react-native').OfflineManager;

/** De native kaartmodule ontbreekt in Expo Go; daar wordt niets gedownload. */
function offlineManager(): OfflineManagerType | null {
  if (IN_EXPO_GO) return null;
  return (require('@maplibre/maplibre-react-native') as typeof import('@maplibre/maplibre-react-native')).OfflineManager;
}

/**
 * Downloadt alleen het speelveld van deze sessie (enkele MB) zodat de kaart
 * ook werkt in steegjes zonder bereik. Na afloop wordt het weer verwijderd.
 * Zie docs/ontwerp.md §2.1.
 */

const packName = (sessionId: string) => `speelveld-${sessionId}`;
const MIN_ZOOM = 12;

export function mapStyleUrl(game: GamePackage): string {
  return game.map?.styleUrl ?? DEFAULT_MAP_SOURCE.styleUrl;
}

export async function downloadPlayArea(
  sessionId: string,
  game: GamePackage,
  onProgress: (percent: number) => void,
): Promise<void> {
  if (!IN_EXPO_GO && ownMap(game.map)) return downloadOwnMap(game, onProgress);
  const bounds = playAreaBounds(game);
  const OfflineManager = offlineManager();
  // Downloaden bij dezelfde kaartdienst als waar de kaart straks uit leest.
  await prepareMapProvider();
  if (!bounds || !OfflineManager) return;
  const name = packName(sessionId);
  const existing = (await OfflineManager.getPacks()).find((p) => (p.metadata as { name?: string } | undefined)?.name === name);
  if (existing) {
    onProgress(100);
    return;
  }
  await OfflineManager.createPack(
    {
      mapStyle: mapStyleUrl(game),
      bounds,
      minZoom: MIN_ZOOM,
      maxZoom: chooseMaxZoom(bounds, MIN_ZOOM),
      metadata: { name },
    },
    (_pack, status) => onProgress(Math.round(status.percentage)),
    () => undefined,
  );
}

// ---------------------------------------------------------------------------
// Eigen kaart: het kaartbestand van de stad (PMTiles) plus letters en
// pictogrammen als gewone bestanden op de telefoon. MapLibre leest ze daarna
// met pmtiles://file://... en file://..., ook zonder bereik. Zie docs/kaart.md.
// ---------------------------------------------------------------------------

type FS = typeof import('expo-file-system');
function fs(): FS {
  return require('expo-file-system') as FS;
}

/** Map op de telefoon voor de eigen kaart. */
function ownMapDir() {
  const { Directory, Paths } = fs();
  return new Directory(Paths.document, 'kaarten');
}

/** Bestandsnaam op de telefoon voor dit kaartbestand (de naam bevat de datum, dus een nieuwe kaart = nieuw bestand). */
function tilesName(tilesUrl: string): string {
  return decodeURIComponent(tilesUrl.split('?')[0]!.split('/').pop() ?? 'kaart.pmtiles').replace(/[^a-z0-9._-]/gi, '-');
}

/**
 * Pad op de telefoon voor een bestand uit de map met letters en pictogrammen.
 * Letters staan op twee plekken (met spaties en met %20), omdat niet zeker is
 * welke van de twee MapLibre op de telefoon opvraagt.
 */
function assetPaths(url: string, assetsBase: string): string[] {
  const rel = url.slice(assetsBase.length).split('?')[0]!;
  const decoded = decodeURIComponent(rel);
  return decoded === rel ? [rel] : [decoded, rel];
}

/** Kaartbestand en letters op de telefoon, als die er (helemaal) staan. */
export function localOwnMap(tilesUrl: string): { tiles: string; assets: string } | null {
  if (IN_EXPO_GO) return null;
  try {
    const { File, Directory } = fs();
    const dir = ownMapDir();
    const tiles = new File(dir, tilesName(tilesUrl));
    const ready = new File(dir, `${tilesName(tilesUrl)}.klaar`);
    if (!tiles.exists || !ready.exists) return null;
    const assets = new Directory(dir, 'assets');
    return { tiles: `pmtiles://${tiles.uri}`, assets: assets.uri.endsWith('/') ? assets.uri : `${assets.uri}/` };
  } catch {
    return null;
  }
}

async function downloadOwnMap(game: GamePackage, onProgress: (percent: number) => void): Promise<void> {
  const own = ownMap(game.map)!;
  const { File, Directory } = fs();
  const dir = ownMapDir();
  dir.create({ intermediates: true, idempotent: true });
  const name = tilesName(own.tiles);
  const ready = new File(dir, `${name}.klaar`);
  if (ready.exists) {
    onProgress(100);
    return;
  }
  // Letters en pictogrammen van de stijl (binnen en buiten het speelveld): klein, eerst.
  const assetsBase = brandAssetsBase(own.tiles);
  const styles = [brandStyle(own.brand, own.tiles), ...(own.brand.inside ? [brandStyle(own.brand.inside, own.tiles)] : [])];
  const assets = [...new Set(styles.flatMap(brandAssetUrls))].filter((u) => u.startsWith(assetsBase));
  const assetDir = new Directory(dir, 'assets');
  for (const url of assets) {
    for (const rel of assetPaths(url, assetsBase)) {
      const target = new File(assetDir, rel);
      if (target.exists) continue;
      target.parentDirectory.create({ intermediates: true, idempotent: true });
      // Een ontbrekend plaatje of letterbestand is geen ramp: dan alleen zonder dat onderdeel.
      await File.downloadFileAsync(url, target, { idempotent: true }).catch(() => undefined);
    }
  }
  onProgress(5);
  const tiles = new File(dir, name);
  await File.downloadFileAsync(own.tiles, tiles, {
    idempotent: true,
    onProgress: ({ bytesWritten, totalBytes }) => totalBytes > 0 && onProgress(5 + Math.round((bytesWritten / totalBytes) * 95)),
  });
  ready.create({ overwrite: true });
  onProgress(100);
}

/** Kaartbestanden van eerdere spellen weghalen (de letters en pictogrammen blijven: die zijn klein en voor elk spel gelijk). */
function removeOwnMaps(): void {
  if (IN_EXPO_GO) return;
  try {
    const { File } = fs();
    for (const entry of ownMapDir().list()) {
      if (!(entry instanceof File)) continue;
      entry.delete();
    }
  } catch {
    // map bestaat nog niet
  }
}

/** Verwijdert de kaarten van eerdere sessies. */
export async function removePlayAreas(keepSessionId?: string): Promise<void> {
  if (!keepSessionId) removeOwnMaps();
  const OfflineManager = offlineManager();
  if (!OfflineManager) return;
  const keep = keepSessionId ? packName(keepSessionId) : undefined;
  for (const pack of await OfflineManager.getPacks()) {
    const name = (pack.metadata as { name?: string } | undefined)?.name;
    if (name?.startsWith('speelveld-') && name !== keep) await OfflineManager.deletePack(pack.id);
  }
}
