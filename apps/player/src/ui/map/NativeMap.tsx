import {
  Camera,
  GeoJSONSource,
  ImageSource,
  Layer,
  Map,
  Marker,
  NativeUserLocation,
} from "@maplibre/maplibre-react-native";
import { boundaryGeoJson, boundaryMaskGeoJson, circlesGeoJson } from "@hunt/engine";
import { useMemo } from "react";
import { Image, StyleSheet, Text, View } from "react-native";
import { localOwnMap } from "../../services/map-download";
import { resolveMapStyle } from "../../services/map-style";
import { colors, radius, space } from "../theme";
import type { GameMapProps } from "./types";

/** Kaart met de native MapLibre-module (in de echte app). */
export default function NativeMap({
  styleUrl,
  map,
  bounds,
  markers,
  overlay,
  boundary,
  circles,
  follow,
  line,
}: GameMapProps) {
  const lng = follow?.map((p) => p.lng) ?? [];
  const lat = follow?.map((p) => p.lat) ?? [];
  const followBounds = follow?.length
    ? ([Math.min(...lng), Math.min(...lat), Math.max(...lng), Math.max(...lat)] as [number, number, number, number])
    : undefined;
  const start = followBounds ?? bounds;
  // Eigen kaart: van het bestand op de telefoon zodra dat er staat, anders via internet.
  const mapKey = JSON.stringify(map ?? null);
  const local = map?.tiles ? localOwnMap(map.tiles)?.tiles ?? "" : "";
  const mapStyle = useMemo(
    () => resolveMapStyle(styleUrl, map).style,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [styleUrl, mapKey, local],
  );
  return (
    <Map
      style={StyleSheet.absoluteFill}
      mapStyle={mapStyle as string}
      attribution
      attributionPosition={{ bottom: 8, left: 8 }}
      logo={false}
    >
      <Camera
        initialViewState={
          start
            ? {
                bounds: start,
                padding: { top: 120, bottom: 120, left: 40, right: 40 },
              }
            : undefined
        }
      />
      {overlay ? (
        <ImageSource
          id="overlay"
          url={overlay.url}
          coordinates={[
            [overlay.nw.lng, overlay.nw.lat],
            [overlay.se.lng, overlay.nw.lat],
            [overlay.se.lng, overlay.se.lat],
            [overlay.nw.lng, overlay.se.lat],
          ]}
        >
          <Layer
            type="raster"
            id="overlay-layer"
            paint={{ "raster-opacity": 0.85 }}
          />
        </ImageSource>
      ) : null}
      {boundary && boundary.outside.opacity > 0 ? (
        <GeoJSONSource id="outside" data={boundaryMaskGeoJson(boundary) as GeoJSON.GeoJSON}>
          <Layer
            type="fill"
            id="outside-fill"
            paint={{ "fill-color": boundary.outside.color, "fill-opacity": boundary.outside.opacity }}
          />
        </GeoJSONSource>
      ) : null}
      {boundary ? (
        <GeoJSONSource id="boundary" data={boundaryGeoJson(boundary) as GeoJSON.GeoJSON}>
          <Layer
            type="line"
            id="boundary-line"
            layout={{ "line-join": "round" }}
            paint={{ "line-color": boundary.color, "line-width": 3 }}
          />
        </GeoJSONSource>
      ) : null}
      {circles?.length ? (
        <GeoJSONSource id="circles" data={circlesGeoJson(circles) as GeoJSON.GeoJSON}>
          <Layer type="fill" id="circles-fill" paint={{ "fill-color": ["get", "color"], "fill-opacity": 0.15 }} />
          <Layer type="line" id="circles-line" paint={{ "line-color": ["get", "color"], "line-width": 2 }} />
        </GeoJSONSource>
      ) : null}
      {line ? (
        <GeoJSONSource
          id="route"
          data={{
            type: "Feature",
            properties: {},
            geometry: { type: "LineString", coordinates: [[line.from.lng, line.from.lat], [line.to.lng, line.to.lat]] },
          }}
        >
          <Layer
            type="line"
            id="route-line"
            layout={{ "line-cap": "round" }}
            paint={{ "line-color": line.color, "line-width": 4, "line-dasharray": [1, 2] }}
          />
        </GeoJSONSource>
      ) : null}
      {markers.map((m) => (
        <Marker key={m.id} id={m.id} lngLat={[m.lng, m.lat]} anchor={m.person ? "left" : "bottom"}>
          {m.person ? (
            <View style={[styles.person, m.person.stale ? styles.stale : null]}>
              <View
                style={[
                  styles.personDot,
                  { backgroundColor: m.person.color },
                  m.person.ring ? { borderColor: m.person.ring } : null,
                ]}
              />
              <Text style={styles.personName} numberOfLines={1}>
                {m.label}
              </Text>
            </View>
          ) : m.flag !== undefined ? (
            <View style={[styles.pin, styles.flag]}>
              <Text style={[styles.pinText, styles.flagText]}>{`\u{1F3C1}${m.flag}`}</Text>
            </View>
          ) : m.logoColor ? (
            <View style={[styles.logo, { backgroundColor: m.logoColor }]}>
              <Image
                source={require("../../../assets/logo-icoon.png")}
                style={styles.logoImage}
                resizeMode="contain"
              />
            </View>
          ) : (
            <View style={[styles.pin, m.badge ? styles.badge : null]}>
              <Text
                style={[styles.pinText, m.badge ? styles.badgeText : null]}
                numberOfLines={1}
              >
                {m.badge ?? m.label}
              </Text>
            </View>
          )}
        </Marker>
      ))}
      <NativeUserLocation mode="heading" />
    </Map>
  );
}

const styles = StyleSheet.create({
  pin: {
    backgroundColor: colors.accent,
    borderRadius: radius.md,
    paddingHorizontal: space.sm,
    paddingVertical: space.xs,
    maxWidth: 160,
    borderWidth: 2,
    borderColor: colors.background,
  },
  logo: { width: 36, height: 36, borderRadius: 18, borderWidth: 2, borderColor: colors.background, alignItems: 'center', justifyContent: 'center' },
  logoImage: { width: 28, height: 28 },
  badge: {
    width: 32,
    height: 32,
    borderRadius: 16,
    paddingHorizontal: 0,
    paddingVertical: 0,
    alignItems: "center",
    justifyContent: "center",
  },
  badgeText: { fontSize: 16 },
  flag: { backgroundColor: "#ffffff", borderRadius: 16 },
  flagText: { color: "#111111", fontSize: 15 },
  person: { flexDirection: "row", alignItems: "center", gap: 4 },
  stale: { opacity: 0.5 },
  personDot: { width: 18, height: 18, borderRadius: 9, borderWidth: 3, borderColor: "#ffffff" },
  personName: {
    backgroundColor: "#ffffff",
    color: "#111111",
    fontSize: 12,
    fontWeight: "600",
    paddingHorizontal: 6,
    paddingVertical: 3,
    borderRadius: 4,
    overflow: "hidden",
    maxWidth: 140,
  },
  pinText: { color: colors.accentText, fontWeight: "700", fontSize: 13 },
});
