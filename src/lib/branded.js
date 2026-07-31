// Generic renderer for branded asset templates (see src/templates/).
// Interprets a template's declarative layer list and composites the
// processed headshot into it. Everything is drawn through a uniform
// scale transform, so exports are retina-crisp at any factor.

import { renderPipeline } from './pipeline.js';

const PREVIEW_MAX = 900; // must match App's preview size for consistent grain
const RETINA = 2;        // export density: exportSize logical px × RETINA

const MONO_STACK = '"Roobert Mono VF", "Roobert Mono", ui-monospace, "SF Mono", Menlo, monospace';

// ---------- optional real brand assets ----------
// Drop exact vectors into src/assets/brand/ (e.g. span-logo.svg,
// arrow.svg) and they are used automatically — always drawn at their
// intrinsic aspect ratio. Until then, canvas-drawn stand-ins render.
const brandFiles = import.meta.glob('../assets/brand/*.svg', {
  eager: true,
  query: '?url',
  import: 'default',
});
const brandUrl = (name) => {
  for (const path in brandFiles) {
    if (path.toLowerCase().includes(name)) return brandFiles[path];
  }
  return null;
};
const imageCache = new Map();
function loadBrandImage(name) {
  const url = brandUrl(name);
  if (!url) return Promise.resolve(null);
  if (!imageCache.has(url)) {
    imageCache.set(
      url,
      new Promise((resolve) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => resolve(null);
        img.src = url;
      })
    );
  }
  return imageCache.get(url);
}

/**
 * Draw an image at a fixed height, width derived from its intrinsic
 * aspect ratio — never stretched.
 */
function drawImageAtHeight(g, img, x, cy, h, align = 'left') {
  const aspect = img.naturalWidth && img.naturalHeight
    ? img.naturalWidth / img.naturalHeight
    : img.width / img.height;
  const w = h * aspect;
  const dx = align === 'right' ? x - w : x;
  g.drawImage(img, dx, cy - h / 2, w, h);
  return w;
}

// ---------- helpers ----------

function setFont(g, weight, size) {
  g.font = `${weight} ${size}px ${MONO_STACK}`;
}

function setTracking(g, px) {
  if ('letterSpacing' in g) g.letterSpacing = `${px}px`;
}

function measure(g, text, tracking) {
  const w = g.measureText(text).width;
  return 'letterSpacing' in g ? w : w + tracking * Math.max(0, text.length - 1);
}

function roundRectPath(g, x, y, w, h, radius) {
  const r = Array.isArray(radius) ? radius : [radius, radius, radius, radius];
  g.beginPath();
  g.roundRect(x, y, w, h, r);
}

/** Processed headshot with dither grain mapped 1:1 to device pixels. */
function renderHeadshotForSlot(image, mask, settings, slotW, slotH, k) {
  const iw = image.width;
  const ih = image.height;
  const s = Math.max((slotW * k) / iw, (slotH * k) / ih); // cover, in device px
  const targetMax = Math.ceil(Math.max(iw, ih) * s);
  const previewScale = Math.min(1, PREVIEW_MAX / Math.max(iw, ih));
  const px = Math.max(0.5, (settings.pixelSize * s) / previewScale);
  return renderPipeline(image, mask, settings, targetMax, px);
}

// ---------- canvas-drawn brand mark stand-ins ----------
// Used only when no SVG exists in src/assets/brand/. Drawn from a
// single height value so aspect ratio is inherently preserved.

function drawSpanLogoFallback(g, { x, cy, h }) {
  const r = h / 2;
  g.save();
  g.fillStyle = '#1d1916';
  g.beginPath();
  g.arc(x + r, cy, r, 0, Math.PI * 2);
  g.fill();
  g.globalCompositeOperation = 'destination-out';
  g.beginPath();
  g.arc(x + r * 1.25, cy + r * 0.95, r * 0.62, Math.PI, 0);
  g.rect(x + r * 0.63, cy + r * 0.95, r * 1.24, r);
  g.fill();
  g.globalCompositeOperation = 'source-over';
  g.font = `700 ${h * 1.05}px -apple-system, BlinkMacSystemFont, "Inter", sans-serif`;
  g.textAlign = 'left';
  g.textBaseline = 'middle';
  if ('letterSpacing' in g) g.letterSpacing = `${-h * 0.023}px`;
  g.fillText('span', x + h + h * 0.18, cy + h * 0.02);
  g.restore();
}

function drawArrowChipFallback(g, { x, cy, size }) {
  const y = cy - size / 2;
  g.save();
  g.strokeStyle = 'rgba(92,87,82,0.64)';
  g.lineWidth = size * 0.0625;
  const inset = g.lineWidth / 2 + 0.5;
  roundRectPath(g, x + inset, y + inset, size - 2 * inset, size - 2 * inset, size * 0.2);
  g.stroke();
  const cxm = x + size / 2;
  const arm = size * 0.2;
  g.lineCap = 'round';
  g.lineJoin = 'round';
  g.beginPath();
  g.moveTo(cxm - arm, cy);
  g.lineTo(cxm + arm, cy);
  g.moveTo(cxm + arm * 0.25, cy - arm * 0.75);
  g.lineTo(cxm + arm, cy);
  g.lineTo(cxm + arm * 0.25, cy + arm * 0.75);
  g.stroke();
  g.restore();
}

async function drawSpanLogo(g, layer) {
  const img = await loadBrandImage('logo');
  if (img) drawImageAtHeight(g, img, layer.x, layer.cy, layer.h);
  else drawSpanLogoFallback(g, layer);
}

async function drawArrowChip(g, layer) {
  const img = await loadBrandImage('arrow');
  if (img) drawImageAtHeight(g, img, layer.x, layer.cy, layer.size);
  else drawArrowChipFallback(g, layer);
}

const CUSTOM_DRAWS = { spanLogo: drawSpanLogo, arrowChip: drawArrowChip };

// ---------- layer interpreters ----------

function drawTextLayer(g, layer, fields) {
  let text = layer.field ? (fields[layer.field] || layer.placeholder || '') : layer.text;
  if (!text) return;
  if (layer.uppercase) text = text.toUpperCase();
  g.save();
  setFont(g, layer.weight || 400, layer.size);
  setTracking(g, layer.tracking || 0);
  g.fillStyle = layer.color;
  g.textAlign = layer.align || 'left';
  g.textBaseline = layer.baseline || 'alphabetic';
  g.fillText(text, layer.x, layer.y);
  g.restore();
}

function drawHeadshotLayer(g, layer, headshotCanvas, k) {
  const { x, y, w, h } = layer;
  g.save();
  roundRectPath(g, x, y, w, h, layer.radius);
  g.clip();
  g.fillStyle = layer.bg || '#e9e3dd';
  g.fillRect(x, y, w, h);
  if (headshotCanvas) {
    // The headshot was rendered at device resolution; draw it in
    // template units, snapped to device pixels so dither cells stay
    // 1:1 with no interpolation.
    const dw = headshotCanvas.width / k;
    const dh = headshotCanvas.height / k;
    const dx = Math.round((x + (w - dw) / 2) * k) / k;
    const dy = Math.round((layer.anchor === 'bottom' ? y + h - dh : y + (h - dh) / 2) * k) / k;
    g.imageSmoothingEnabled = false;
    g.drawImage(headshotCanvas, dx, dy, dw, dh);
  }
  g.restore();
  if (layer.borderWidth) {
    g.save();
    g.strokeStyle = layer.borderColor;
    g.lineWidth = layer.borderWidth;
    const inset = layer.borderWidth / 2;
    roundRectPath(g, x + inset, y + inset, w - 2 * inset, h - 2 * inset, layer.radius);
    g.stroke();
    g.restore();
  }
}

function drawNameplateLayer(g, layer, fields) {
  const raw = fields[layer.field] || '';
  const isPlaceholder = !raw;
  let text = (raw || layer.placeholder || '').trim();
  if (!text) return;
  if (layer.uppercase) text = text.toUpperCase();

  g.save();
  setTracking(g, layer.tracking || 0);

  let size = layer.size;
  setFont(g, layer.weight || 500, size);
  while (measure(g, text, layer.tracking || 0) + 2 * layer.padX > layer.maxWidth && size > layer.minSize) {
    size -= 2;
    setFont(g, layer.weight || 500, size);
  }
  const textW = measure(g, text, layer.tracking || 0);
  const plateW = Math.ceil(textW + 2 * layer.padX);
  const left = layer.right - plateW;

  g.fillStyle = layer.bg;
  roundRectPath(g, left, layer.top, plateW, layer.height, layer.radius);
  g.fill();
  if (layer.borderWidth) {
    g.strokeStyle = layer.borderColor;
    g.lineWidth = layer.borderWidth;
    const inset = layer.borderWidth / 2;
    roundRectPath(g, left + inset, layer.top + inset, plateW - 2 * inset, layer.height - 2 * inset, layer.radius);
    g.stroke();
  }

  g.fillStyle = layer.color;
  g.globalAlpha = isPlaceholder ? 0.4 : 1;
  g.textAlign = 'left';
  g.textBaseline = 'middle';
  const innerH = layer.height - layer.padTop - layer.padBottom;
  g.fillText(text, left + layer.padX, layer.top + layer.padTop + innerH / 2 + size * 0.04);
  g.restore();
}

// ---------- main entry ----------

/**
 * Render a branded template.
 * @param {object} template from src/templates/
 * @param {object} params { image, mask, settings, fields, forExport }
 *   forExport=true renders at exportSize × RETINA (e.g. 1200 @2x =
 *   2400px); otherwise at exportSize for the live preview.
 * @returns {Promise<HTMLCanvasElement>}
 */
export async function renderBrandedAsset(template, { image, mask, settings, fields, forExport = false }) {
  try {
    await Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 800))]);
  } catch { /* fall back to system fonts */ }

  const logical = template.exportSize || template.width;
  const k = (logical / template.width) * (forExport ? RETINA : 1);

  const canvas = document.createElement('canvas');
  canvas.width = Math.round(template.width * k);
  canvas.height = Math.round(template.height * k);
  const g = canvas.getContext('2d');
  g.scale(k, k); // all layers draw in template units, scaled uniformly

  g.fillStyle = template.background;
  g.fillRect(0, 0, template.width, template.height);

  let headshotCanvas = null;
  const slotLayer = template.layers.find((l) => l.type === 'headshot');
  if (slotLayer && image) {
    headshotCanvas = renderHeadshotForSlot(image, mask, settings, slotLayer.w, slotLayer.h, k);
  }

  for (const layer of template.layers) {
    switch (layer.type) {
      case 'rect':
        g.save();
        g.fillStyle = layer.fill;
        roundRectPath(g, layer.x, layer.y, layer.w, layer.h, layer.radius || 0);
        g.fill();
        g.restore();
        break;
      case 'text':
        drawTextLayer(g, layer, fields);
        break;
      case 'headshot':
        drawHeadshotLayer(g, layer, headshotCanvas, k);
        break;
      case 'nameplate':
        drawNameplateLayer(g, layer, fields);
        break;
      case 'custom':
        await CUSTOM_DRAWS[layer.draw]?.(g, layer);
        break;
      default:
        console.warn('Unknown template layer type:', layer.type);
    }
  }
  return canvas;
}
