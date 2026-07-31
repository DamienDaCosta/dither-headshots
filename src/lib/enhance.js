// Automatic photo enhancement: high-quality Lanczos upscale to a
// minimum working resolution, edge-preserving denoise, and a
// thresholded unsharp mask. Deliberately conservative — the goal is a
// clean, natural source image for dithering, not an "AI look".
//
// The pixel filters (bilateralLumaDenoise, unsharpLuma) are pure
// functions over typed arrays so they can be unit-tested outside the
// browser.

import Pica from 'pica';

let picaInstance = null;
const getPica = () => (picaInstance ||= new Pica());

const luma = (r, g, b) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

/**
 * Edge-preserving denoise on the luminance channel only. Chroma is
 * left untouched (scaled multiplicatively), which preserves realistic
 * skin texture and avoids the waxy look of RGB smoothing. Also softens
 * JPEG compression artifacts.
 */
export function bilateralLumaDenoise(data, w, h, opts = {}) {
  const { radius = 2, sigmaSpatial = 1.5, sigmaRange = 10 } = opts;
  const n = w * h;
  const Y = new Float32Array(n);
  for (let i = 0; i < n; i++) Y[i] = luma(data[i * 4], data[i * 4 + 1], data[i * 4 + 2]);

  // Precompute weights
  const size = radius * 2 + 1;
  const spatial = new Float32Array(size * size);
  for (let dy = -radius; dy <= radius; dy++) {
    for (let dx = -radius; dx <= radius; dx++) {
      spatial[(dy + radius) * size + (dx + radius)] =
        Math.exp(-(dx * dx + dy * dy) / (2 * sigmaSpatial * sigmaSpatial));
    }
  }
  const range = new Float32Array(256);
  for (let d = 0; d < 256; d++) range[d] = Math.exp(-(d * d) / (2 * sigmaRange * sigmaRange));

  const out = new Float32Array(n);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = y * w + x;
      const yc = Y[idx];
      let acc = 0;
      let wsum = 0;
      const y0 = Math.max(0, y - radius);
      const y1 = Math.min(h - 1, y + radius);
      const x0 = Math.max(0, x - radius);
      const x1 = Math.min(w - 1, x + radius);
      for (let yy = y0; yy <= y1; yy++) {
        for (let xx = x0; xx <= x1; xx++) {
          const yv = Y[yy * w + xx];
          const d = Math.min(255, Math.abs(yv - yc) | 0);
          const wt = spatial[(yy - y + radius) * size + (xx - x + radius)] * range[d];
          acc += yv * wt;
          wsum += wt;
        }
      }
      out[idx] = acc / wsum;
    }
  }

  applyLumaRatio(data, Y, out, n);
  return data;
}

/**
 * Unsharp mask on luminance with a threshold, so uniform areas (skin,
 * background) are not amplified — only real detail is. Gaussian blur is
 * separable for speed.
 */
export function unsharpLuma(data, w, h, opts = {}) {
  const { amount = 0.4, radius = 1.2, threshold = 2 } = opts;
  const n = w * h;
  const Y = new Float32Array(n);
  for (let i = 0; i < n; i++) Y[i] = luma(data[i * 4], data[i * 4 + 1], data[i * 4 + 2]);

  // Separable gaussian
  const r = Math.max(1, Math.ceil(radius * 2.5));
  const kernel = new Float32Array(r * 2 + 1);
  let ksum = 0;
  for (let i = -r; i <= r; i++) {
    kernel[i + r] = Math.exp(-(i * i) / (2 * radius * radius));
    ksum += kernel[i + r];
  }
  for (let i = 0; i < kernel.length; i++) kernel[i] /= ksum;

  const tmp = new Float32Array(n);
  const blur = new Float32Array(n);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let acc = 0;
      for (let k = -r; k <= r; k++) {
        const xx = Math.min(w - 1, Math.max(0, x + k));
        acc += Y[y * w + xx] * kernel[k + r];
      }
      tmp[y * w + x] = acc;
    }
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let acc = 0;
      for (let k = -r; k <= r; k++) {
        const yy = Math.min(h - 1, Math.max(0, y + k));
        acc += tmp[yy * w + x] * kernel[k + r];
      }
      blur[y * w + x] = acc;
    }
  }

  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const diff = Y[i] - blur[i];
    out[i] = Math.abs(diff) > threshold ? Y[i] + amount * diff : Y[i];
  }

  applyLumaRatio(data, Y, out, n);
  return data;
}

/** Scale RGB by newLuma/oldLuma to change brightness without hue shifts. */
function applyLumaRatio(data, oldY, newY, n) {
  for (let i = 0; i < n; i++) {
    const yo = oldY[i];
    if (yo < 0.5) continue;
    const ratio = newY[i] / yo;
    if (ratio === 1) continue;
    const o = i * 4;
    let r = data[o] * ratio;
    let g = data[o + 1] * ratio;
    let b = data[o + 2] * ratio;
    data[o] = r < 0 ? 0 : r > 255 ? 255 : r;
    data[o + 1] = g < 0 ? 0 : g > 255 ? 255 : g;
    data[o + 2] = b < 0 ? 0 : b > 255 ? 255 : b;
  }
}

/**
 * Full enhancement pass. Returns a canvas at working resolution
 * (shortest side >= minSize where the source allows meaningful
 * upscaling, capped at maxSide on the long side).
 */
export async function enhanceImage(source, opts = {}) {
  const { minSize = 2000, maxSide = 4096 } = opts;
  const sw = source.width;
  const sh = source.height;

  let scale = Math.max(1, minSize / Math.min(sw, sh));
  scale = Math.min(scale, maxSide / Math.max(sw, sh));
  scale = Math.max(1, scale);
  const w = Math.round(sw * scale);
  const h = Math.round(sh * scale);

  const src = document.createElement('canvas');
  src.width = sw;
  src.height = sh;
  src.getContext('2d').drawImage(source, 0, 0);

  let out;
  if (scale > 1.02) {
    out = document.createElement('canvas');
    out.width = w;
    out.height = h;
    await getPica().resize(src, out, {
      filter: 'mks2013', // Lanczos-class kernel, crisp without ringing
      unsharpAmount: 0,  // sharpening handled by our thresholded pass
    });
  } else {
    out = src;
  }

  const ctx = out.getContext('2d', { willReadFrequently: true });
  const img = ctx.getImageData(0, 0, out.width, out.height);

  // Denoise before sharpening; slightly stronger when we upscaled
  // (upscaling magnifies source noise/JPEG artifacts).
  bilateralLumaDenoise(img.data, out.width, out.height, {
    radius: 2,
    sigmaSpatial: 1.5,
    sigmaRange: scale > 1.5 ? 12 : 8,
  });
  unsharpLuma(img.data, out.width, out.height, {
    amount: 0.45,
    radius: Math.max(1, out.width / 1200),
    threshold: 2,
  });

  ctx.putImageData(img, 0, 0);
  return out;
}
