import * as Font from 'expo-font';
import type { FontSource } from 'expo-font';

/**
 * Tajarib loading.
 *
 * The five owner-supplied OTF weights live in `mobile/assets/fonts/`. Expo Font
 * loads the real faces before branded UI is shown; if a device cannot load them
 * the app falls back to the platform Arabic face instead of synthesizing
 * weights. Web needs separately converted, authorized WOFF2 files; see
 * `admin-web/public/fonts/README.md`.
 */
export const FONT_FAMILY = 'Tajarib' as const;

export const FONT_WEIGHT = {
  light: 300,
  regular: 400,
  medium: 500,
  bold: 700,
  black: 900,
} as const;

export type AlifFontWeight = keyof typeof FONT_WEIGHT;

const FONT_NAMES: Record<AlifFontWeight, string> = {
  light: 'Tajarib-Light',
  regular: 'Tajarib-Regular',
  medium: 'Tajarib-Medium',
  bold: 'Tajarib-Bold',
  black: 'Tajarib-Black',
};

/** Web fallback; native falls back to the system Arabic face when unloaded. */
export const FONT_FALLBACK = "Tajarib, 'Noto Sans Arabic', Tahoma, 'Segoe UI', Arial, sans-serif";

/** Metro returns numbers on native and asset URLs on web. */
const FONT_SOURCES: Partial<Record<AlifFontWeight, FontSource>> = {
  light: require('../../assets/fonts/Tajarib_Typeface_Light.otf'),
  regular: require('../../assets/fonts/Tajarib_Typeface_Regular.otf'),
  medium: require('../../assets/fonts/Tajarib_Typeface_Medium.otf'),
  bold: require('../../assets/fonts/Tajarib_Typeface_Bold.otf'),
  black: require('../../assets/fonts/Tajarib_Typeface_Black.otf'),
};

export function fontFamily(weight: AlifFontWeight = 'regular'): string {
  return FONT_NAMES[weight];
}

let loadPromise: Promise<void> | null = null;

/** Loads real faces once; a failure must never block the app from rendering. */
export function loadAlifFonts(): Promise<void> {
  if (loadPromise) return loadPromise;
  const sources = Object.values(FONT_SOURCES).filter(
    (source): source is FontSource => typeof source === 'number' || typeof source === 'string',
  );
  if (sources.length === 0) {
    loadPromise = Promise.resolve();
    return loadPromise;
  }
  loadPromise = Font.loadAsync(
    Object.fromEntries(
      (Object.entries(FONT_SOURCES) as Array<[AlifFontWeight, FontSource | undefined]>)
        .filter(
          (entry): entry is [AlifFontWeight, FontSource] =>
            typeof entry[1] === 'number' || typeof entry[1] === 'string',
        )
        .map(([weight, source]) => [FONT_NAMES[weight], source]),
    ),
  )
    .catch(() => undefined)
    .then(() => undefined);
  return loadPromise;
}
