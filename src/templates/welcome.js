// "Welcome announcement" template, extracted from Figma
// (file Jg8yAAuBXrzQjkR6a21Gqr, node 16:795 "jeff_announcement").
//
// A template is declarative metadata: export dimensions, editable
// fields, image slots, and an ordered list of layers. Add new branded
// assets by creating a sibling file and registering it in index.js —
// the export workflow picks it up automatically.

export const welcomeTemplate = {
  id: 'welcome',
  label: 'Welcome asset',
  // Layer coordinates are authored in the Figma frame's 1080×1080
  // space; the renderer scales everything uniformly to exportSize
  // (logical px) × retina factor at export time.
  width: 1080,
  height: 1080,
  exportSize: 1200, // logical export dimensions (1200×1200 @2x = 2400px)
  background: '#f7f6f5',

  // The only user-editable variables.
  fields: [
    { id: 'name', label: 'Name', placeholder: "Person's name" },
  ],

  layers: [
    // Yellow accent chip, top-left of "WELCOME"
    { type: 'rect', x: 159, y: 80, w: 64, h: 64, fill: '#ffd84b', radius: 4 },

    // WELCOME heading
    {
      type: 'text', text: 'Welcome', uppercase: true,
      x: 246, y: 111, align: 'left', baseline: 'middle',
      size: 32, weight: 500, color: '#5c5752', tracking: 1.28,
    },

    // Headshot plate: 640px square, centered horizontally, portrait
    // bottom-anchored (cover), square corner bottom-right.
    {
      type: 'headshot', slot: 'headshot',
      x: 220, y: 141, w: 640, h: 640,
      radius: [4, 4, 0, 4],
      bg: '#e9e3dd',
      borderColor: 'rgba(29,25,22,0.08)', borderWidth: 2,
      anchor: 'bottom',
    },

    // Name plate: right edge pinned to the photo's right edge, grows
    // leftward with the name; square corner top-right (meets the
    // photo's square corner). Font auto-shrinks for long names.
    {
      type: 'nameplate', field: 'name', uppercase: true,
      right: 860, top: 780, height: 91,
      padX: 24, padTop: 14, padBottom: 18,
      radius: [4, 0, 4, 4],
      bg: '#ffd84b',
      borderColor: 'rgba(29,25,22,0.16)', borderWidth: 2,
      size: 48, minSize: 26, weight: 500, color: '#1d1916', tracking: 0.48,
      maxWidth: 760,
      placeholder: 'Your name',
    },

    // Footer divider
    { type: 'rect', x: 48, y: 948, w: 984, h: 3, fill: 'rgba(205,198,191,0.5)' },

    // Footer left: span logo (SVG from src/assets/brand/), left edge
    // aligned with the divider above
    { type: 'custom', draw: 'spanLogo', x: 48, cy: 1012, h: 44 },

    // Footer right: SPAN.APP + arrow chip
    {
      type: 'text', text: 'span.app', uppercase: true,
      x: 980, y: 1012, align: 'right', baseline: 'middle',
      size: 32, weight: 500, color: 'rgba(92,87,82,0.64)', tracking: 1.28,
    },
    { type: 'custom', draw: 'arrowChip', x: 992, cy: 1012, size: 40 },
  ],
};
