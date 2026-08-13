// Generic renderer for branded asset templates (see src/templates/).
// Interprets a template's declarative layer list and composites the
// processed headshot into it. Everything is drawn through a uniform
// scale transform, so exports are retina-crisp at any factor.
//
// Layer types: rect, text (with optional field binding + auto-fit),
// headshot (framed slot), cutout (transparent headshot with generated
// sticker outline), nameplate (auto-width plate), custom (template-
// provided draw function or a name from CUSTOM_DRAWS).

import { renderPipeline } from './pipeline.js';
import { applyAlphaThreshold } from './adjust.js';

const PREVIEW_MAX = 900; // must match App's preview size for consistent grain
const RETINA = 2;        // export density: exportSize logical px × RETINA

const MONO_STACK = '"Roobert Mono VF", "Roobert Mono", ui-monospace, "SF Mono", Menlo, monospace';
const SANS_STACK = '"Roobert", -apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", sans-serif';

// ---------- optional real brand assets ----------
// Drop exact vectors into src/assets/brand/ (e.g. span-logo.svg,
// arrow.svg) and they are used automatically — always drawn at their
// intrinsic aspect ratio.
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

function drawImageAtHeight(g, img, x, cy, h, align = 'left') {
  const aspect = img.naturalWidth && img.naturalHeight
    ? img.naturalWidth / img.naturalHeight
    : img.width / img.height;
  const w = h * aspect;
  const dx = align === 'right' ? x - w : x;
  g.drawImage(img, dx, cy - h / 2, w, h);
  return w;
}

// ---------- shared drawing helpers (also used by templates) ----------

function setFont(g, weight, size, stack = 'mono') {
  g.font = `${weight} ${size}px ${stack === 'sans' ? SANS_STACK : MONO_STACK}`;
}

function setTracking(g, px) {
  if ('letterSpacing' in g) g.letterSpacing = `${px}px`;
}

function measure(g, text, tracking = 0) {
  const w = g.measureText(text).width;
  return 'letterSpacing' in g ? w : w + tracking * Math.max(0, text.length - 1);
}

function roundRectPath(g, x, y, w, h, radius) {
  const r = Array.isArray(radius) ? radius : [radius, radius, radius, radius];
  g.beginPath();
  g.roundRect(x, y, w, h, r);
}

export const helpers = { setFont, setTracking, measure, roundRectPath, loadBrandImage, drawImageAtHeight };

const maskDataCache = new WeakMap();
function getMaskData(mask) {
  if (!maskDataCache.has(mask)) {
    maskDataCache.set(
      mask,
      mask.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, mask.width, mask.height)
    );
  }
  return maskDataCache.get(mask);
}

/**
 * Bounding box of the subject in a mask canvas, as fractions.
 * `cutoff` must match the alpha level the pipeline actually renders
 * (the UI threshold), otherwise invisible matte haze inflates the box
 * and alignment targets miss the visible subject.
 */
const bboxCache = new WeakMap();
function maskBBox(mask, cutoff = 128) {
  let byCutoff = bboxCache.get(mask);
  if (!byCutoff) bboxCache.set(mask, (byCutoff = new Map()));
  if (byCutoff.has(cutoff)) return byCutoff.get(cutoff);
  const { width: w, height: h } = mask;
  const d = getMaskData(mask).data;
  let x0 = w, y0 = h, x1 = 0, y1 = 0, found = false;
  for (let y = 0; y < h; y += 2) {
    for (let x = 0; x < w; x += 2) {
      if (d[(y * w + x) * 4 + 3] >= cutoff) {
        found = true;
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
  }
  const r = found
    ? { x0: x0 / w, y0: y0 / h, x1: (x1 + 2) / w, y1: (y1 + 2) / h }
    : null;
  byCutoff.set(cutoff, r);
  return r;
}

/**
 * Leftmost subject edge within a vertical band of the mask (fractions
 * of image height in, fraction of image width out).
 */
function maskLeftInRange(mask, f0, f1, cutoff = 128) {
  const { width: w, height: h } = mask;
  const d = getMaskData(mask).data;
  const y0 = Math.max(0, Math.floor(f0 * h));
  const y1 = Math.min(h, Math.ceil(f1 * h));
  let minX = null;
  for (let y = y0; y < y1; y += 2) {
    for (let x = 0; x < w; x += 2) {
      if (d[(y * w + x) * 4 + 3] >= cutoff) {
        if (minX === null || x < minX) minX = x;
        break;
      }
    }
  }
  return minX === null ? null : minX / w;
}

// ---------- headshot rendering ----------

/** Framed slot: cover-fit, dither grain 1:1 with device pixels. */
function renderHeadshotForSlot(image, mask, settings, slotW, slotH, k) {
  const iw = image.width;
  const ih = image.height;
  const s = Math.max((slotW * k) / iw, (slotH * k) / ih);
  const targetMax = Math.ceil(Math.max(iw, ih) * s);
  const previewScale = Math.min(1, PREVIEW_MAX / Math.max(iw, ih));
  const px = Math.max(0.5, (settings.pixelSize * s) / previewScale);
  return renderPipeline(image, mask, settings, targetMax, px, { allowUpscale: true });
}

/** Cutout: transparent background, sized by target height. */
function renderHeadshotForCutout(image, mask, settings, targetH, k) {
  const ih = image.height;
  const s = (targetH * k) / ih;
  const targetMax = Math.ceil(Math.max(image.width, ih) * s);
  const previewScale = Math.min(1, PREVIEW_MAX / Math.max(image.width, ih));
  const px = Math.max(0.5, (settings.pixelSize * s) / previewScale);
  return renderPipeline(image, mask, settings, targetMax, px, { transparent: true, allowUpscale: true });
}

/**
 * Smooth, high-resolution silhouette of the subject at the drawn
 * device size, built from the guided-filter matte (not the blocky
 * dithered pixels) with the same edge threshold the pipeline uses.
 */
function buildSilhouette(mask, wDev, hDev, settings) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(wDev));
  c.height = Math.max(1, Math.round(hDev));
  const x = c.getContext('2d', { willReadFrequently: true });
  x.imageSmoothingEnabled = true;
  x.imageSmoothingQuality = 'high';
  x.drawImage(mask, 0, 0, c.width, c.height);
  const id = x.getImageData(0, 0, c.width, c.height);
  applyAlphaThreshold(id.data, settings.threshold, settings.softness);
  for (let i = 0; i < id.data.length; i += 4) {
    id.data[i] = 255; id.data[i + 1] = 255; id.data[i + 2] = 255;
  }
  x.putImageData(id, 0, 0);
  return c;
}

/**
 * Build a "sticker" outline by dilating a silhouette's alpha —
 * shaped to the actual subject, antialiased edges, works at any
 * export resolution.
 */
function makeSticker(silhouette, radiusDevice, color = '#ffffff') {
  const R = Math.ceil(Math.max(1, radiusDevice));
  const c = document.createElement('canvas');
  c.width = silhouette.width + 2 * R;
  c.height = silhouette.height + 2 * R;
  const x = c.getContext('2d');
  x.imageSmoothingEnabled = true;
  x.imageSmoothingQuality = 'high';
  const steps = 32;
  for (let ring of [1, 0.66, 0.33]) {
    for (let i = 0; i < steps; i++) {
      const a = (i / steps) * 2 * Math.PI;
      x.drawImage(silhouette, R + Math.cos(a) * R * ring, R + Math.sin(a) * R * ring);
    }
  }
  x.globalCompositeOperation = 'source-in';
  x.fillStyle = color;
  x.fillRect(0, 0, c.width, c.height);
  return { canvas: c, R };
}

// ---------- named custom draws (Welcome template) ----------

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
  g.font = `700 ${h * 1.05}px ${SANS_STACK}`;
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

function drawTextLayer(g, layer, fields, ctx) {
  const raw = layer.field ? (fields[layer.field] || '') : layer.text;
  const isPlaceholder = layer.field && !raw;
  let text = raw || layer.placeholder || layer.text || '';
  if (!text) return;
  if (layer.uppercase) text = text.toUpperCase();

  g.save();
  let size = layer.size;
  setFont(g, layer.weight || 400, size, layer.stack || 'mono');
  setTracking(g, layer.tracking || 0);
  // Available width: static cap, optionally bounded by the headshot
  // cutout so text never collides with the subject.
  let maxWidth = layer.maxWidth || Infinity;
  if (layer.avoidCutout && ctx?.cutout) {
    maxWidth = Math.min(maxWidth, ctx.cutout.subjectLeft - (layer.avoidCutout.gap ?? 48) - layer.x);
  }
  if (maxWidth !== Infinity) {
    const minSize = layer.minSize || 24;
    while (measure(g, text, layer.tracking || 0) > maxWidth && size > minSize) {
      size -= 2;
      setFont(g, layer.weight || 400, size, layer.stack || 'mono');
    }
  }
  g.fillStyle = layer.color;
  g.textAlign = layer.align || 'left';
  g.textBaseline = layer.baseline || 'alphabetic';
  if (isPlaceholder) g.globalAlpha = 0.5;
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

function drawCutoutLayer(g, layer, headshotCanvas, k, bbox, stickerSource) {
  if (!headshotCanvas) return;
  const dw = headshotCanvas.width / k;
  const dh = headshotCanvas.height / k;
  // Anchor on the subject's bounding box when available so the person
  // (not the photo frame) is centered and bottom-aligned.
  const cxFrac = bbox ? (bbox.x0 + bbox.x1) / 2 : 0.5;
  const bottomFrac = bbox ? bbox.y1 : 1;
  const dx = Math.round((layer.cx - cxFrac * dw) * k) / k;
  const dy = Math.round((layer.bottom - bottomFrac * dh) * k) / k;

  if (layer.sticker) {
    const { canvas: st, R } = makeSticker(stickerSource || headshotCanvas, layer.sticker.width * k, layer.sticker.color);
    g.save();
    if (layer.sticker.shadow) {
      g.shadowColor = 'rgba(31,29,27,0.25)';
      g.shadowBlur = 28;
      g.shadowOffsetY = 6;
    }
    g.drawImage(st, dx - R / k, dy - R / k, dw + (2 * R) / k, dh + (2 * R) / k);
    g.restore();
  }
  g.save();
  g.imageSmoothingEnabled = false;
  g.drawImage(headshotCanvas, dx, dy, dw, dh);
  g.restore();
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
  const left = layer.left ?? layer.right - plateW;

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
  g.scale(k, k);

  g.fillStyle = template.background;
  g.fillRect(0, 0, template.width, template.height);

  const ctx = { fields, k, image, mask, settings };

  // Pre-compute cutout geometry so earlier layers (e.g. text that
  // must not collide with the subject) can react to it.
  const cutLayer = template.layers.find((l) => l.type === 'cutout');
  if (cutLayer && image) {
    // Measure at the same alpha level the pipeline renders, so the
    // box tracks the VISIBLE subject, not sub-threshold matte haze.
    const cutoff = Math.round((settings.threshold ?? 0.5) * 255);
    let bbox = null;
    let subjFrac = 1;
    if (mask && settings.removeBg) {
      bbox = maskBBox(mask, cutoff);
      if (bbox) subjFrac = Math.max(0.05, bbox.y1 - bbox.y0);
    }
    let targetH = cutLayer.h;
    if (bbox) {
      const span = cutLayer.subjectTop != null
        ? cutLayer.bottom - cutLayer.subjectTop
        : (cutLayer.subjectHeight || 0.9) * template.height;
      targetH = Math.min(cutLayer.maxH || template.height * 3.5, span / subjFrac);
    }
    const dw = targetH * (image.width / image.height);
    const cxFrac = bbox ? (bbox.x0 + bbox.x1) / 2 : 0.5;
    const dx = cutLayer.cx - cxFrac * dw;
    // Subject's left edge for collision avoidance. When the layer
    // declares an avoidBand (template y-range, e.g. the name bar),
    // measure the edge within that band only — more accurate than the
    // global bounding box, which may be widened by hair or arms
    // elsewhere.
    let leftFrac = bbox ? bbox.x0 : 0;
    if (bbox && cutLayer.avoidBand && mask) {
      const dy = cutLayer.bottom - bbox.y1 * targetH;
      const f0 = (cutLayer.avoidBand[0] - dy) / targetH;
      const f1 = (cutLayer.avoidBand[1] - dy) / targetH;
      if (f1 > 0 && f0 < 1) {
        const lf = maskLeftInRange(mask, Math.max(0, f0), Math.min(1, f1), cutoff);
        if (lf != null) leftFrac = lf;
      }
    }
    ctx.cutout = {
      targetH,
      bbox,
      subjectLeft: dx + leftFrac * dw - (cutLayer.sticker?.width || 0),
    };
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
        drawTextLayer(g, layer, fields, ctx);
        break;
      case 'headshot':
        drawHeadshotLayer(
          g, layer,
          image ? renderHeadshotForSlot(image, mask, settings, layer.w, layer.h, k) : null,
          k
        );
        break;
      case 'cutout': {
        if (!image || !ctx.cutout) break;
        const { targetH, bbox } = ctx.cutout;
        const hs = renderHeadshotForCutout(image, mask, settings, targetH, k);
        const silhouette = mask && settings.removeBg
          ? buildSilhouette(mask, hs.width, hs.height, settings)
          : null;
        drawCutoutLayer(g, layer, hs, k, bbox, silhouette);
        break;
      }
      case 'nameplate':
        drawNameplateLayer(g, layer, fields);
        break;
      case 'custom': {
        const fn = typeof layer.draw === 'function' ? layer.draw : CUSTOM_DRAWS[layer.draw];
        await fn?.(g, layer, ctx);
        break;
      }
      default:
        console.warn('Unknown template layer type:', layer.type);
    }
  }
  return canvas;
}
