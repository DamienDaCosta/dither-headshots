# Dither Headshots

Branded headshot tool: upload a portrait, apply a custom brand-palette
dithering treatment, remove the background, and export PNG/JPG.

## Run it

```bash
npm install
npm run dev      # opens on http://localhost:5173
```

Production build: `npm run build` (output in `dist/`, deployable to any
static host).

## Workflow

1. Drop a JPG/PNG onto the stage.
2. Automatic enhancement runs first: Lanczos upscale so the shortest
   side is ≥2000px, edge-preserving denoise (luminance-only, keeps
   skin texture natural), and a thresholded unsharp mask for facial
   detail without halos or an "AI look".
3. Background detection then runs on the enhanced image (first run
   downloads a ~16 MB model — needs internet).
4. Tweak in the left panel; the preview updates live.
5. In Export, choose "Headshot only" (PNG/JPG at full working
   resolution) or a branded template like "Welcome asset": the preview
   switches to the final 1080×1080 design, you type the person's name
   (the only editable field — layout, type, and branding are fixed,
   long names auto-shrink), and export PNG or JPG.

## Branded templates

Templates live in `src/templates/` as declarative metadata: export
dimensions, editable fields, image slots, and an ordered layer list
(rects, text, headshot slot, name plate, custom marks). The renderer
is `src/lib/branded.js`. To add a template, create a sibling of
`welcome.js` and register it in `templates/index.js` — the export UI
picks it up automatically. The headshot is dithered at exactly the
slot's resolution so grain stays 1:1 crisp in the composite.

Branded exports render at retina quality: 1200×1200 logical @2x =
2400×2400 actual pixels, with all vectors and type drawn through a
uniform scale transform (no raster upscaling). The live preview
renders at 1200px.

Note: the span logo and arrow chip in the footer are canvas-drawn
stand-ins (Figma's asset CDN was unreachable at build time). For
pixel-exact marks, export both as SVG from Figma and drop them into
`src/assets/brand/` as `span-logo.svg` and `arrow.svg` — they are
picked up automatically and always drawn at intrinsic aspect ratio.

## Brand defaults

Palette: `#1D1916` (ink), `#74191A` (deep red), `#E9E3DD` (cream,
doubles as background), `#FFD230` (yellow accent, off by default —
toggle it on for a bolder look). Each color slot is editable and can
be toggled on/off per image.

## Controls

The floating panel (top-left) is built from the Figma design
("Dither Tool", node 1:2) with collapsible sections: Dither
(algorithm, pixel size, intensity), Palette, Image
(hue/saturation/brightness/contrast/gamma), Background (Off/On
removal, color, threshold/softness/feather), and Export (PNG/JPG at
full resolution).

Interactions: drag anywhere on a value row to change it (arrow keys
work too). Palette swatches — click to toggle a color on/off,
double-click to edit it, "+" to add one; custom swatches show a remove
button on hover. The background swatch opens a picker on click.

The design uses Roobert / Roobert Mono VF. The CSS references them
first and falls back to system fonts; if you have the Roobert files,
add `@font-face` rules in `src/styles.css` to get exact type. The
chevron/plus icons are inline SVGs recreated to the design's 16px
geometry (Figma's asset CDN wasn't reachable at build time) — swap in
exported SVGs at `src/components/icons.jsx` if you want the exact
glyphs.

## Architecture

- `src/lib/pipeline.js` — orchestrates: downsample to dither grid →
  mask → adjustments → dither → nearest-neighbor upscale over the
  background color. Same pipeline runs preview (≤900px) and export
  (full-res, pixel size scaled to match the preview look).
- `src/lib/dither.js` — modular algorithms (Atkinson serpentine
  error-diffusion by default, Floyd–Steinberg, ordered Bayer,
  posterize). Add a new style by adding a kernel + registry entry.
- `src/lib/adjust.js` — hue/saturation/brightness/contrast/gamma in a
  single pixel pass, plus alpha thresholding for edges.
- `src/lib/enhance.js` — automatic enhancement pass:
  [pica](https://github.com/nodeca/pica) Lanczos-class upscaling plus
  pure-function bilateral denoise and thresholded unsharp filters
  (unit-testable outside the browser).
- `src/lib/segment.js` — two-stage background removal: MediaPipe's
  multiclass portrait segmenter (hair, skin, clothes, and accessories
  modeled explicitly — helps glasses and hairlines) produces a coarse
  mask, then…
- `src/lib/matting.js` — …a guided filter (He et al.) refines it at up
  to 2000px against the real image: edges snap to hair/shoulder
  contours and wisps get continuous alpha instead of a hard cut.
  Threshold/softness/feather in the UI shape the final matte.

Dithering runs on the downsampled grid (not the full image), so even
pixel size 1 stays responsive; error diffusion never bleeds into the
removed background, keeping edges clean.

## Notes

- Tips for best edges: front-lit portraits, some contrast between hair
  and original background. Use Edge threshold/feather to fine-tune.
- If a photo already has a transparent background (PNG), untick
  "Remove background" — transparency is respected as-is.
