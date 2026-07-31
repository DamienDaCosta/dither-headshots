// Per-pixel image adjustments: hue rotation, saturation, brightness,
// contrast, gamma. Operates in-place on ImageData.data (RGBA).

const clamp = (v) => (v < 0 ? 0 : v > 255 ? 255 : v);

/**
 * @param {Uint8ClampedArray} data RGBA pixels, mutated in place
 * @param {object} s settings: hue (deg), saturation, brightness,
 *                   contrast (multipliers, 1 = neutral), gamma (1 = neutral)
 */
export function applyAdjustments(data, s) {
  const { hue = 0, saturation = 1, brightness = 1, contrast = 1, gamma = 1 } = s;

  // Hue rotation matrix (SVG feColorMatrix hueRotate)
  const rad = (hue * Math.PI) / 180;
  const c = Math.cos(rad);
  const n = Math.sin(rad);
  const m00 = 0.213 + c * 0.787 - n * 0.213;
  const m01 = 0.715 - c * 0.715 - n * 0.715;
  const m02 = 0.072 - c * 0.072 + n * 0.928;
  const m10 = 0.213 - c * 0.213 + n * 0.143;
  const m11 = 0.715 + c * 0.285 + n * 0.14;
  const m12 = 0.072 - c * 0.072 - n * 0.283;
  const m20 = 0.213 - c * 0.213 - n * 0.787;
  const m21 = 0.715 - c * 0.715 + n * 0.715;
  const m22 = 0.072 + c * 0.928 + n * 0.072;
  const doHue = Math.abs(hue) > 0.01;

  // Gamma LUT
  const doGamma = Math.abs(gamma - 1) > 0.001;
  let lut = null;
  if (doGamma) {
    lut = new Uint8ClampedArray(256);
    const inv = 1 / gamma;
    for (let i = 0; i < 256; i++) lut[i] = 255 * Math.pow(i / 255, inv);
  }

  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] === 0) continue;
    let r = data[i];
    let g = data[i + 1];
    let b = data[i + 2];

    if (doHue) {
      const nr = m00 * r + m01 * g + m02 * b;
      const ng = m10 * r + m11 * g + m12 * b;
      const nb = m20 * r + m21 * g + m22 * b;
      r = nr; g = ng; b = nb;
    }

    // Saturation: lerp from luma
    if (saturation !== 1) {
      const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      r = luma + (r - luma) * saturation;
      g = luma + (g - luma) * saturation;
      b = luma + (b - luma) * saturation;
    }

    // Brightness (multiply) then contrast (pivot at mid-gray)
    if (brightness !== 1) { r *= brightness; g *= brightness; b *= brightness; }
    if (contrast !== 1) {
      r = (r - 128) * contrast + 128;
      g = (g - 128) * contrast + 128;
      b = (b - 128) * contrast + 128;
    }

    r = clamp(r); g = clamp(g); b = clamp(b);
    if (doGamma) { r = lut[r | 0]; g = lut[g | 0]; b = lut[b | 0]; }

    data[i] = r;
    data[i + 1] = g;
    data[i + 2] = b;
  }
}

/**
 * Remap alpha with a threshold + softness (smoothstep). Pixels below
 * become transparent; keeps a feathered edge in between.
 */
export function applyAlphaThreshold(data, threshold, softness) {
  const lo = Math.max(0, threshold - softness) * 255;
  const hi = Math.min(1, threshold + softness) * 255;
  const range = Math.max(1, hi - lo);
  for (let i = 3; i < data.length; i += 4) {
    const a = data[i];
    if (a >= 255) continue;
    let t = (a - lo) / range;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    data[i] = 255 * t * t * (3 - 2 * t);
  }
}
