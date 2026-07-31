// Modular dithering algorithms mapping an image to an arbitrary brand
// palette. All operate in-place on ImageData.data. Transparent pixels
// (alpha 0 after thresholding) are left untouched so the background
// color can show through.

export const ALGORITHMS = [
  { id: 'atkinson', label: 'Atkinson (reference)' },
  { id: 'floyd', label: 'Floyd–Steinberg' },
  { id: 'bayer', label: 'Ordered (Bayer)' },
  { id: 'none', label: 'Posterize (no dither)' },
];

export function hexToRgb(hex) {
  const h = hex.replace('#', '');
  const v = parseInt(h.length === 3 ? h.split('').map((x) => x + x).join('') : h, 16);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
}

// Perceptually weighted squared distance
function nearest(palette, r, g, b) {
  let best = 0;
  let bestD = Infinity;
  for (let p = 0; p < palette.length; p++) {
    const pr = palette[p][0], pg = palette[p][1], pb = palette[p][2];
    const dr = r - pr, dg = g - pg, db = b - pb;
    const d = 2 * dr * dr + 4 * dg * dg + 3 * db * db;
    if (d < bestD) { bestD = d; best = p; }
  }
  return palette[best];
}

const BAYER8 = [
  0, 32, 8, 40, 2, 34, 10, 42,
  48, 16, 56, 24, 50, 18, 58, 26,
  12, 44, 4, 36, 14, 46, 6, 38,
  60, 28, 52, 20, 62, 30, 54, 22,
  3, 35, 11, 43, 1, 33, 9, 41,
  51, 19, 59, 27, 49, 17, 57, 25,
  15, 47, 7, 39, 13, 45, 5, 37,
  63, 31, 55, 23, 61, 29, 53, 21,
];

// Error-diffusion kernels: [dx, dy, weight]
const KERNELS = {
  atkinson: {
    div: 8,
    taps: [[1, 0, 1], [2, 0, 1], [-1, 1, 1], [0, 1, 1], [1, 1, 1], [0, 2, 1]],
  },
  floyd: {
    div: 16,
    taps: [[1, 0, 7], [-1, 1, 3], [0, 1, 5], [1, 1, 1]],
  },
};

/**
 * @param {Uint8ClampedArray} data RGBA, mutated in place
 * @param {number} w width
 * @param {number} h height
 * @param {number[][]} palette array of [r,g,b]
 * @param {object} opts { algorithm, intensity (0..1) }
 */
export function ditherImage(data, w, h, palette, { algorithm = 'atkinson', intensity = 1 } = {}) {
  if (!palette.length) return;

  if (algorithm === 'bayer' || algorithm === 'none') {
    const spread = algorithm === 'bayer' ? 128 * intensity : 0;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        if (data[i + 3] === 0) continue;
        let bias = 0;
        if (spread) bias = (BAYER8[(y & 7) * 8 + (x & 7)] / 63 - 0.5) * spread;
        const c = nearest(palette, data[i] + bias, data[i + 1] + bias, data[i + 2] + bias);
        data[i] = c[0]; data[i + 1] = c[1]; data[i + 2] = c[2];
      }
    }
    return;
  }

  const kernel = KERNELS[algorithm] || KERNELS.atkinson;
  const { div, taps } = kernel;

  // Float buffers for error accumulation
  const n = w * h;
  const R = new Float32Array(n), G = new Float32Array(n), B = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    R[i] = data[i * 4];
    G[i] = data[i * 4 + 1];
    B[i] = data[i * 4 + 2];
  }

  // Serpentine scan for a more organic grain
  for (let y = 0; y < h; y++) {
    const ltr = y % 2 === 0;
    for (let xi = 0; xi < w; xi++) {
      const x = ltr ? xi : w - 1 - xi;
      const idx = y * w + x;
      const i4 = idx * 4;
      if (data[i4 + 3] === 0) continue;

      const or_ = R[idx], og = G[idx], ob = B[idx];
      const c = nearest(palette, or_, og, ob);
      data[i4] = c[0]; data[i4 + 1] = c[1]; data[i4 + 2] = c[2];

      const er = (or_ - c[0]) * intensity;
      const eg = (og - c[1]) * intensity;
      const eb = (ob - c[2]) * intensity;
      if (er === 0 && eg === 0 && eb === 0) continue;

      for (let t = 0; t < taps.length; t++) {
        const dx = ltr ? taps[t][0] : -taps[t][0];
        const nx = x + dx;
        const ny = y + taps[t][1];
        if (nx < 0 || nx >= w || ny >= h) continue;
        const ni = ny * w + nx;
        if (data[ni * 4 + 3] === 0) continue; // don't bleed into background
        const wgt = taps[t][2] / div;
        R[ni] += er * wgt;
        G[ni] += eg * wgt;
        B[ni] += eb * wgt;
      }
    }
  }
}
