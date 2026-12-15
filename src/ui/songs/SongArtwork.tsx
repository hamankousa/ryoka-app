import { useMemo } from "react";
import { StyleSheet, View } from "react-native";
import { SvgXml } from "react-native-svg";

import { mixHex } from "../../domain/color";
import { EraKey, getEraKey, getEraLabel } from "../../features/songs/yearFilters";
import { Text } from "../fonts/Text";

/** One calm color per era, so eras can be told apart at a glance. */
export const ERA_COLORS: Record<EraKey, string> = {
  m: "#5856D6",
  t: "#2E9AB0",
  s: "#E2700A",
  h: "#2FA84F",
  r: "#D93055",
  a: "#7D7D85",
  other: "#7D7D85",
};

const ERA_SHORT: Record<EraKey, string> = {
  m: "明",
  t: "大",
  s: "昭",
  h: "平",
  r: "令",
  a: "他",
  other: "−",
};

export function getSongYearNumber(songId: string) {
  const match = songId.match(/^[a-z](\d{1,3})/i);
  return match ? String(Number(match[1])) : songId.toUpperCase();
}

function hashString(value: string) {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return Math.abs(hash);
}

/** The colors of a song's cover gradient (also used to tint the Now Playing screen). */
export function getSongColors(songId: string) {
  const base = ERA_COLORS[getEraKey(songId)];
  const hash = hashString(songId);
  return {
    base,
    light: mixHex(base, "#FFFFFF", 0.1 + (hash % 4) * 0.05),
    dark: mixHex(base, "#000000", 0.3 + ((hash >> 3) % 4) * 0.06),
    deep: mixHex(base, "#000000", 0.72),
  };
}

function buildCoverSvg(songId: string, size: number) {
  const { light, dark } = getSongColors(songId);
  const hash = hashString(songId);
  const direction = (hash % 3) - 1; // -1..1: gradient direction variety
  const cx = 20 + (hash % 70);
  const cy = 15 + ((hash >> 5) % 60);
  const r = 38 + ((hash >> 9) % 30);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 100 100" preserveAspectRatio="none">
<defs><linearGradient id="g${hash}" x1="${direction < 0 ? 1 : 0}" y1="0" x2="${direction > 0 ? 1 : 0.4}" y2="1">
<stop offset="0" stop-color="${light}"/><stop offset="1" stop-color="${dark}"/></linearGradient></defs>
<rect width="100" height="100" fill="url(#g${hash})"/>
<circle cx="${cx}" cy="${cy}" r="${r}" fill="#FFFFFF" fill-opacity="0.09"/>
<circle cx="${100 - cx / 2}" cy="${100 - cy / 3}" r="${(r * 0.55).toFixed(1)}" fill="#000000" fill-opacity="0.08"/>
</svg>`;
}

type Props = {
  songId: string;
  size?: number;
  /** Cover variant: era name, year and (if given) the title, like an album cover. */
  large?: boolean;
  title?: string;
  /** Rounded corner radius override. */
  radius?: number;
};

/** Album-art stand-in: a per-song gradient in the era's color with era + year (+ title). */
export function SongArtwork({ songId, size = 48, large = false, title, radius }: Props) {
  const era = getEraKey(songId);
  const pixel = Math.round(size);
  const xml = useMemo(() => buildCoverSvg(songId, pixel), [songId, pixel]);
  const cornerRadius = radius ?? Math.round(size * (large || size >= 110 ? 0.06 : 0.18));
  const showCoverText = large || size >= 110;
  // "その他" songs are numbered, not dated: a number on the cover would read like a year.
  const hasYear = era !== "a" && era !== "other";

  return (
    <View
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      style={[styles.tile, { width: size, height: size, borderRadius: cornerRadius, backgroundColor: ERA_COLORS[era] }]}
    >
      <View style={StyleSheet.absoluteFill} pointerEvents="none">
        <SvgXml xml={xml} width={pixel} height={pixel} />
      </View>
      {showCoverText ? (
        <View style={[styles.cover, { padding: size * 0.08 }]}>
          <View style={styles.coverTop}>
            <Text style={[styles.coverEra, { fontSize: Math.max(12, size * 0.07) }]} numberOfLines={1}>
              {getEraLabel(era)}
            </Text>
            {hasYear ? (
              <Text style={[styles.coverYear, { fontSize: size * 0.2, lineHeight: size * 0.23 }]} numberOfLines={1}>
                {getSongYearNumber(songId)}
              </Text>
            ) : null}
          </View>
          {title ? (
            <Text
              style={[styles.coverTitle, { fontSize: Math.max(13, size * 0.1), lineHeight: Math.max(17, size * 0.13) }]}
              numberOfLines={3}
            >
              {title}
            </Text>
          ) : null}
        </View>
      ) : (
        <View style={styles.center}>
          <Text
            style={[
              styles.era,
              hasYear
                ? { fontSize: Math.round(size * 0.26), lineHeight: Math.round(size * 0.32) }
                : { fontSize: Math.round(size * 0.42), lineHeight: Math.round(size * 0.5) },
            ]}
            numberOfLines={1}
          >
            {ERA_SHORT[era]}
          </Text>
          {hasYear ? (
            <Text style={[styles.year, { fontSize: Math.round(size * 0.34), lineHeight: Math.round(size * 0.38) }]} numberOfLines={1}>
              {getSongYearNumber(songId)}
            </Text>
          ) : null}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  tile: {
    overflow: "hidden",
  },
  center: {
    alignItems: "center",
    flex: 1,
    justifyContent: "center",
  },
  era: {
    color: "rgba(255,255,255,0.92)",
    fontWeight: "700",
  },
  year: {
    color: "#FFFFFF",
    fontVariant: ["tabular-nums"],
    fontWeight: "800",
    letterSpacing: -0.5,
  },
  cover: {
    flex: 1,
    justifyContent: "space-between",
  },
  coverTop: {
    gap: 2,
  },
  coverEra: {
    color: "rgba(255,255,255,0.85)",
    fontWeight: "700",
    letterSpacing: 1,
  },
  coverYear: {
    color: "#FFFFFF",
    fontVariant: ["tabular-nums"],
    fontWeight: "800",
    letterSpacing: -1,
  },
  coverTitle: {
    color: "#FFFFFF",
    fontWeight: "700",
  },
});
