# Server PDF fonts

The invoice PDF uses the platform's own brand face so downloaded documents
match the admin dashboard:

- `Tajarib_Typeface_Regular.otf` (400)
- `Tajarib_Typeface_Bold.otf` (700)

Byte-identical copies of the owner-supplied OTFs in `mobile/assets/fonts/`;
see that folder's README for ownership and the web-embedding confirmation.
No separate license file ships with the repository. Shaping relies on the
font's own OpenType tables (contextual forms and the lam-alef ligature) with
logical-order input — the renderer never depends on Arabic presentation-form
code points.
