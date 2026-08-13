// Render pipeline: source → (mask) → downsample to dither grid →
// adjustments → alpha threshold → dither → nearest-neighbor upscale
// over the background color.

import { applyAdjustments, applyAlphaThreshold } from './adjust.js';
import { ditherImage, hexToRgb } from './dither.js';

/**
 * @param {CanvasImageSource & {width:number,height:number}} source
 * @param {HTMLCanvasElement|null} mask person mask at source resolution
 * @param {object} settings full settings object from the UI
 * @param {number} maxSize cap for the longest output edge
 * @param {number} pixelSize dither cell size in output pixels
 * @param {object} [opts] { transparent: keep removed background as
 *                          transparency instead of filling bgColor,
 *                          allowUpscale: render larger than the source
 *                          (needed when compositing into templates) }
 * @returns {HTMLCanvasElement} finished composite
 */
export function renderPipeline(source, mask, settings, maxSize, pixelSize, opts = {}) {
  const srcW = source.width;
  const srcH = source.height;
  const rawScale = maxSize / Math.max(srcW, srcH);
  const scale = opts.allowUpscale ? rawScale : Math.min(1, rawScale);
  const outW = Math.max(1, Math.round(srcW * scale));
  const outH = Math.max(1, Math.round(srcH * scale));

  const px = Math.max(0.5, pixelSize);
  const gw = Math.max(1, Math.round(outW / px));
  const gh = Math.max(1, Math.round(outH / px));

  // 1. Downsample source (and mask) to the dither grid
  const small = document.createElement('canvas');
  small.width = gw;
  small.height = gh;
  const sctx = small.getContext('2d', { willReadFrequently: true });
  sctx.imageSmoothingEnabled = true;
  sctx.imageSmoothingQuality = 'high';
  sctx.drawImage(source, 0, 0, gw, gh);

  if (mask && settings.removeBg) {
    sctx.globalCompositeOperation = 'destination-in';
    const featherPx = (settings.feather * gw) / outW;
    if (featherPx > 0.05) sctx.filter = `blur(${featherPx}px)`;
    sctx.drawImage(mask, 0, 0, gw, gh);
    sctx.filter = 'none';
    sctx.globalCompositeOperation = 'source-over';
  }

  // 2. Pixel operations
  const img = sctx.getImageData(0, 0, gw, gh);
  if (mask && settings.removeBg) {
    applyAlphaThreshold(img.data, settings.threshold, settings.softness);
    // binarize for dithering: cells are either subject or background
    for (let i = 3; i < img.data.length; i += 4) {
      img.data[i] = img.data[i] >= 128 ? 255 : 0;
    }
  }
  applyAdjustments(img.data, settings);

  const palette = settings.palette
    .filter((p) => p.enabled)
    .map((p) => hexToRgb(p.color));
  if (palette.length) {
    ditherImage(img.data, gw, gh, palette, {
      algorithm: settings.algorithm,
      intensity: settings.intensity,
    });
  }
  sctx.putImageData(img, 0, 0);

  // 3. Composite over background at output size, crisp pixels
  const out = document.createElement('canvas');
  out.width = outW;
  out.height = outH;
  const octx = out.getContext('2d');
  if (!opts.transparent) {
    octx.fillStyle = settings.bgColor;
    octx.fillRect(0, 0, outW, outH);
  }
  octx.imageSmoothingEnabled = false;
  octx.drawImage(small, 0, 0, outW, outH);
  return out;
}
