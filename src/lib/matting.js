// Guided-filter alpha matting (He et al.). Refines a coarse
// segmentation mask against the real image so edges snap to hair,
// glasses, and shoulder contours, and semi-transparent wisps get
// continuous alpha instead of a hard cut. Pure typed-array math —
// unit-testable outside the browser.

/** O(n) box filter with edge-aware normalization (moving sums). */
export function boxFilter(src, w, h, r, out = new Float32Array(w * h)) {
  const tmp = new Float32Array(w * h);

  // horizontal pass
  for (let y = 0; y < h; y++) {
    const row = y * w;
    let acc = 0;
    for (let x = 0; x <= Math.min(r, w - 1); x++) acc += src[row + x];
    for (let x = 0; x < w; x++) {
      const x0 = x - r - 1;
      const x1 = x + r;
      if (x > 0) {
        if (x1 < w) acc += src[row + x1];
        if (x0 >= 0) acc -= src[row + x0];
      }
      const count = Math.min(w - 1, x + r) - Math.max(0, x - r) + 1;
      tmp[row + x] = acc / count;
    }
  }

  // vertical pass (on already-normalized horizontal means, weighted by
  // window counts to stay exact at the borders)
  for (let x = 0; x < w; x++) {
    let acc = 0;
    for (let y = 0; y <= Math.min(r, h - 1); y++) acc += tmp[y * w + x];
    for (let y = 0; y < h; y++) {
      const y0 = y - r - 1;
      const y1 = y + r;
      if (y > 0) {
        if (y1 < h) acc += tmp[y1 * w + x];
        if (y0 >= 0) acc -= tmp[y0 * w + x];
      }
      const count = Math.min(h - 1, y + r) - Math.max(0, y - r) + 1;
      out[y * w + x] = acc / count;
    }
  }
  return out;
}

/**
 * Gray-guide guided filter.
 * @param {Float32Array} I guide image (grayscale, 0..1)
 * @param {Float32Array} P input mask (0..1)
 * @param {number} w
 * @param {number} h
 * @param {number} r window radius in pixels
 * @param {number} eps regularization (smaller = crisper edges)
 * @returns {Float32Array} refined mask, clamped to 0..1
 */
export function guidedFilter(I, P, w, h, r = 8, eps = 5e-4) {
  const n = w * h;
  const meanI = boxFilter(I, w, h, r);
  const meanP = boxFilter(P, w, h, r);

  const IP = new Float32Array(n);
  const II = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    IP[i] = I[i] * P[i];
    II[i] = I[i] * I[i];
  }
  const meanIP = boxFilter(IP, w, h, r);
  const meanII = boxFilter(II, w, h, r);

  const a = IP; // reuse buffers
  const b = II;
  for (let i = 0; i < n; i++) {
    const varI = meanII[i] - meanI[i] * meanI[i];
    const covIP = meanIP[i] - meanI[i] * meanP[i];
    a[i] = covIP / (varI + eps);
    b[i] = meanP[i] - a[i] * meanI[i];
  }
  const meanA = boxFilter(a, w, h, r, meanI); // reuse output buffers
  const meanB = boxFilter(b, w, h, r, meanP);

  const q = meanA;
  for (let i = 0; i < n; i++) {
    let v = meanA[i] * I[i] + meanB[i];
    q[i] = v < 0 ? 0 : v > 1 ? 1 : v;
  }
  return q;
}

/**
 * Gentle S-curve on alpha to clear residual background haze and
 * solidify the subject core while keeping soft hair edges.
 */
export function alphaCurve(alpha, lo = 0.06, hi = 0.94) {
  const range = hi - lo;
  for (let i = 0; i < alpha.length; i++) {
    let t = (alpha[i] - lo) / range;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    alpha[i] = t * t * (3 - 2 * t);
  }
  return alpha;
}
