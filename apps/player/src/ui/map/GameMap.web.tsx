import { boundaryMaskGeoJson, circlesGeoJson } from '@hunt/engine';
import { useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { prepareMapProvider } from '../../services/map-provider';
import { resolveMapStyle } from '../../services/map-style';
import { colors } from '../theme';
import type { GameMapProps } from './types';
import { MAPLIBRE, MAP_SCRIPT, mapCss, PMTILES_JS } from './web-map-html';

/**
 * Kaart in de webapp: dezelfde kaartcode als in Expo Go (MapLibre GL JS),
 * maar rechtstreeks in de pagina en niet in een los venstertje (iframe).
 * Safari op de iPhone start in zo'n venstertje (srcdoc) de achtergrondtaak
 * van MapLibre niet: dan laden alleen de achtergrondkleur en losse plaatjes,
 * geen straten, en zoomt de kaart nooit in op het speelveld.
 */
type Hunt = ((data: unknown) => void) & { remove: () => void };
type MapFactory = (maplibregl: unknown, container: HTMLElement, styleUrl: unknown, rewrites: unknown, showError: (msg: string) => void) => Hunt;

let library: Promise<unknown> | null = null;

/** Laadt MapLibre (script en opmaak) één keer in de pagina. */
function loadMaplibre(accent: string, dark: string): Promise<unknown> {
  library ??= new Promise((resolve, reject) => {
    const w = window as Window & { maplibregl?: unknown };
    const style = document.createElement('style');
    style.textContent = mapCss(accent, dark);
    document.head.appendChild(style);
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = `${MAPLIBRE}/maplibre-gl.css`;
    document.head.appendChild(link);
    // Lezer voor de eigen kaartbestanden; mag mislukken (dan alleen de gewone kaarten).
    const reader = document.createElement('script');
    reader.src = PMTILES_JS;
    const readerLoaded = new Promise<void>((done) => {
      reader.onload = () => done();
      reader.onerror = () => done();
    });
    document.head.appendChild(reader);
    if (w.maplibregl) return void readerLoaded.then(() => resolve(w.maplibregl));
    const script = document.createElement('script');
    script.src = `${MAPLIBRE}/maplibre-gl.js`;
    script.onload = () => void readerLoaded.then(() => (w.maplibregl ? resolve(w.maplibregl) : reject(new Error('maplibre ontbreekt'))));
    script.onerror = () => reject(new Error('kon niet laden (geen internet?)'));
    document.head.appendChild(script);
  }).catch((e: unknown) => {
    library = null; // volgende keer opnieuw proberen
    throw e;
  });
  return library;
}

export default function GameMap({ styleUrl, map, bounds, markers, overlay, boundary, circles, position, follow, line }: GameMapProps) {
  const mapKey = JSON.stringify(map ?? null);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const resolved = useMemo(() => resolveMapStyle(styleUrl, map), [styleUrl, mapKey]);
  const container = useRef<HTMLDivElement>(null);
  const hunt = useRef<Hunt | null>(null);
  const [error, setError] = useState<string | null>(null);
  const mask = boundary && boundary.outside.opacity > 0 ? boundaryMaskGeoJson(boundary) : null;
  const payload = JSON.stringify({ bounds, markers, overlay, boundary, mask, circles: circles?.length ? circlesGeoJson(circles) : null, position, follow: follow?.length ? follow : null, line: line ?? null, style: resolved.style, inside: resolved.inside ?? null });
  const latest = useRef(payload);
  latest.current = payload;
  const [firstStyle] = useState(resolved.style);

  const send = () => {
    try {
      hunt.current?.(JSON.parse(latest.current));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };
  useEffect(send, [payload]);

  // Kaart één keer aanmaken, na het kiezen van de kaartdienst.
  useEffect(() => {
    let alive = true;
    void Promise.all([prepareMapProvider(), loadMaplibre(colors.accent, colors.background)])
      .then(([rewrites, maplibregl]) => {
        if (!alive || !container.current) return;
        const create = new Function('maplibregl', 'container', 'styleUrl', 'rewriteList', 'showError', MAP_SCRIPT) as MapFactory;
        hunt.current = create(maplibregl, container.current, firstStyle, rewrites, (msg) => alive && setError(msg));
        send();
      })
      .catch((e: unknown) => alive && setError(e instanceof Error ? e.message : String(e)));
    return () => {
      alive = false;
      hunt.current?.remove();
      hunt.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [firstStyle]);

  return (
    <View style={[StyleSheet.absoluteFill, { backgroundColor: colors.background }]}>
      <div style={{ position: 'relative', width: '100%', height: '100%' }}>
        <div ref={container} style={{ position: 'absolute', inset: 0, background: colors.background }} />
        {error ? <div id="err">{`Kaart: ${error}`}</div> : null}
      </div>
    </View>
  );
}

export type { GameMapProps, MapMarker } from './types';
