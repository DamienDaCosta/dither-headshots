// "Stack Trace" quote-card template, extracted from Figma
// (file Jg8yAAuBXrzQjkR6a21Gqr, node 39:44 "template"), 1920×1080.
//
// The pattern, glow, and STACK TRACE logo are drawn procedurally from
// the design's exact geometry (Figma's asset CDN was unreachable);
// the white sticker outline is generated from each headshot's own
// silhouette, which matches the design technique for any subject.

import { helpers } from '../lib/branded.js';

const { setFont, setTracking, loadBrandImage } = helpers;

const INK = '#1f1d1b';
const W = 1920;
const H = 1080;

// ---------- procedural background ----------

function drawGlow(g) {
  // Blurred purple ellipse, rotated -5.51°, centered right of frame
  g.save();
  g.translate(2166, 712.5);
  g.rotate((-5.51 * Math.PI) / 180);
  g.scale(1, 537.5 / 1302);
  const grad = g.createRadialGradient(0, 0, 0, 0, 0, 1302);
  grad.addColorStop(0, 'rgba(150, 92, 255, 1)');
  grad.addColorStop(0.55, 'rgba(150, 92, 255, 0.9)');
  grad.addColorStop(1, 'rgba(150, 92, 255, 0)');
  g.fillStyle = grad;
  g.beginPath();
  g.arc(0, 0, 1302, 0, Math.PI * 2);
  g.fill();
  g.restore();
}

function drawPattern(g) {
  // 12px dot grid
  g.save();
  g.fillStyle = 'rgba(31, 29, 27, 0.3)';
  for (let y = 6; y < H; y += 12) {
    for (let x = 6; x < W; x += 12) {
      g.fillRect(x, y, 1.4, 1.4);
    }
  }
  g.restore();
}

// ---------- STACK TRACE logo ----------

function drawSpacedWord(g, text, x, y, targetW, boxH) {
  g.save();
  g.fillStyle = '#ffffff';
  g.textAlign = 'left';
  g.textBaseline = 'alphabetic';
  setFont(g, 500, boxH * 1.0, 'mono');
  setTracking(g, 0);
  const base = g.measureText(text).width;
  if ('letterSpacing' in g && text.length > 1) {
    g.letterSpacing = `${Math.max(0, (targetW - base) / text.length)}px`;
  }
  g.fillText(text, x, y + boxH * 0.82);
  g.restore();
}

async function drawLogo(g) {
  // Source of truth: the exact SVG in src/assets/brand/ (296×180,
  // placed at 56,64 per the design). Procedural fallback below.
  const img = await loadBrandImage('stack-trace');
  if (img) {
    g.drawImage(img, 56, 64, 296, 180);
    return;
  }
  const rects = [
    ['#ffe5fd', 56, 64],
    ['#dcc3ff', 67.43, 75.43],
    ['#a165ff', 78.86, 86.86],
    ['#3148a6', 90.29, 98.29],
    ['#1f1d1b', 101.72, 109.71],
  ];
  for (const [color, x, y] of rects) {
    g.fillStyle = color;
    g.fillRect(x, y, 250, 134.29);
  }
  drawSpacedWord(g, 'STACK', 114.57, 121.14, 224.68, 53.19);
  drawSpacedWord(g, 'TRACE', 114.57, 178.29, 225.64, 53.19);
}

// ---------- quote + highlight ----------

// Deterministic quote metrics shared by the sentence and the
// highlight box, so their 48px baseline gap is exact.
function quoteMetrics(g, fields) {
  const raw = (fields.sentence || '').trim();
  const text = raw || 'Input multiplier is';
  const str = `“${text}`;
  let size = 160;
  const maxW = 1335; // 1311 column + hanging quote − 48px safe area
  for (;;) {
    setFont(g, 400, size, 'sans');
    setTracking(g, -0.015 * size);
    if (g.measureText(str).width <= maxW || size <= 56) break;
    size -= 4;
  }
  // Copy block moved 24px down (332 → 356)
  return { raw, str, size, baseline: 356 + size * 0.75 };
}

function drawQuote(g, layer, { fields }) {
  g.save();
  const m = quoteMetrics(g, fields);
  g.textAlign = 'left';
  g.textBaseline = 'alphabetic';
  g.fillStyle = INK;
  setFont(g, 400, m.size, 'sans');
  setTracking(g, -0.015 * m.size);
  if (!m.raw) g.globalAlpha = 0.4;
  // Hanging quote: first glyph indents 0.45em into the left margin
  g.fillText(m.str, 102 - 0.45 * m.size, m.baseline);
  g.restore();
}

function drawHighlight(g, layer, { fields }) {
  const raw = (fields.highlight || '').trim();
  const text = (raw || 'not output').toUpperCase();
  g.save();
  // Fixed design value: box top sits exactly 48px below the sentence
  // baseline.
  const top = quoteMetrics(g, fields).baseline + 48;
  let size = 104;
  for (;;) {
    setFont(g, 500, size, 'mono');
    setTracking(g, 0);
    if (g.measureText(text).width + 48 <= 1452 || size <= 40) break; // −48px safe area
    size -= 4;
  }
  const w = g.measureText(text).width + 48; // 24px padding each side
  const h = size * 1.1 + 40;                // 20px padding top/bottom
  g.fillStyle = INK;
  g.fillRect(102, top, w, h);
  g.fillStyle = '#ffffff';
  g.textAlign = 'left';
  g.textBaseline = 'middle';
  if (!raw) g.globalAlpha = 0.5;
  g.fillText(text, 126, top + h / 2 + size * 0.05);
  g.restore();
}

// ---------- template ----------

export const stackTraceTemplate = {
  id: 'stacktrace',
  label: 'Stack Trace asset',
  width: W,
  height: H,
  background: '#ebe8e6',

  fields: [
    { id: 'name', label: 'Name, company', placeholder: 'Iccha Sethi, Vanta' },
    { id: 'sentence', label: 'Sentence', placeholder: 'Input multiplier is' },
    { id: 'highlight', label: 'Highlight', placeholder: 'not output' },
  ],

  layers: [
    { type: 'custom', draw: drawGlow },
    { type: 'custom', draw: drawPattern },
    { type: 'custom', draw: drawLogo },

    // Bottom bar + name, company
    { type: 'rect', x: 0, y: 900, w: W, h: 180, fill: '#4237be' },
    {
      type: 'text', field: 'name', placeholder: 'Iccha Sethi, Vanta',
      uppercase: true, x: 102, y: 992, baseline: 'middle',
      size: 72, minSize: 28, weight: 500, stack: 'mono',
      color: '#ffffff', maxWidth: 1716,
      avoidCutout: { gap: 24 }, // text → 24px → headshot outline
    },

    // Headshot cutout with silhouette sticker, in front of the bar.
    // Sized by the detected subject: the top of the person always
    // lands at y=32 (aligned with the logo block), bottom-anchored at
    // 1108 with a bleed. avoidBand: the name bar's y-range, where
    // text measures its gap to the outline.
    {
      type: 'cutout',
      cx: 1640, bottom: 1108, h: 1200,
      subjectTop: 64, // aligned with the logo's top edge
      avoidBand: [900, 1080],
      sticker: { width: 16, color: '#FFF5FE' },
    },

    // Quote + highlight chip
    { type: 'custom', draw: drawQuote },
    { type: 'custom', draw: drawHighlight },
  ],
};
