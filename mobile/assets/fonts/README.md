# Tajarib font assets

The five owner-supplied OTF files are loaded by Expo Font from
`mobile/src/theme/fonts.ts`:

- `Tajarib_Typeface_Light.otf` (300)
- `Tajarib_Typeface_Regular.otf` (400)
- `Tajarib_Typeface_Medium.otf` (500)
- `Tajarib_Typeface_Bold.otf` (700)
- `Tajarib_Typeface_Black.otf` (900)

The owner confirmed web embedding and conversion on 2026-11-29; the matching
WOFF2 files are in `admin-web/public/fonts/`. The repository does not contain a
separate license file. The font metadata credits Harf Library
(`harflibrary.com`) and Abdulmalik Jassim.

Expo Font loads the real faces before branded UI is shown; if a device cannot
load them the app falls back to the platform Arabic font instead of synthesizing
weights.
