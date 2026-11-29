# Tajarib web fonts

These WOFF2 files were converted from the owner-supplied OTFs in
`mobile/assets/fonts/` after the owner confirmed web embedding and conversion
on 2026-11-29. The matching `@font-face` rules are active in
`admin-web/src/styles.css`.

Files:

- `Tajarib-Light.woff2` (300)
- `Tajarib-Regular.woff2` (400)
- `Tajarib-Medium.woff2` (500)
- `Tajarib-Bold.woff2` (700)
- `Tajarib-Black.woff2` (900)

No substitute font is fetched at runtime, and `font-synthesis: none` prevents
synthetic weights. The five source OTFs are from Harf Library
(`harflibrary.com`); the repository does not contain a separate license file.
