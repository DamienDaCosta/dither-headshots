// In-browser background removal in two stages:
//  1. MediaPipe multiclass portrait segmenter (hair / skin / clothes /
//     accessories are modeled explicitly, which helps glasses and hair)
//     produces a coarse person-confidence mask.
//  2. Guided-filter matting refines that mask at high resolution
//     against the actual image, snapping edges to hair and shoulder
//     contours and giving wisps continuous alpha.

import { FilesetResolver, ImageSegmenter } from '@mediapipe/tasks-vision';
import { guidedFilter, alphaCurve } from './matting.js';

const WASM_BASE =
  'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm';
const MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_multiclass_256x256/float32/latest/selfie_multiclass_256x256.tflite';

// Longest side used for guided-filter refinement. Higher = crisper
// edges, slower. 2000px keeps the pass well under a second.
const REFINE_MAX = 2000;

let segmenterPromise = null;

export function loadSegmenter() {
  if (!segmenterPromise) {
    segmenterPromise = (async () => {
      const fileset = await FilesetResolver.forVisionTasks(WASM_BASE);
      return ImageSegmenter.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: MODEL_URL, delegate: 'GPU' },
        runningMode: 'IMAGE',
        outputConfidenceMasks: true,
        outputCategoryMask: false,
      });
    })().catch((err) => {
      segmenterPromise = null; // allow retry
      throw err;
    });
  }
  return segmenterPromise;
}

/**
 * Coarse person-probability from the segmenter.
 * Multiclass model: category 0 is background → person = 1 - bg.
 * Single-mask fallback: auto-detect polarity via center-vs-border.
 */
function personConfidence(result) {
  const masks = result.confidenceMasks;
  const mw = masks[0].width;
  const mh = masks[0].height;
  const n = mw * mh;
  const person = new Float32Array(n);

  if (masks.length > 1) {
    const bg = masks[0].getAsFloat32Array();
    for (let i = 0; i < n; i++) person[i] = 1 - bg[i];
  } else {
    const arr = masks[0].getAsFloat32Array();
    let center = 0, cn = 0, border = 0, bn = 0;
    const cx0 = (mw * 0.4) | 0, cx1 = (mw * 0.6) | 0;
    const cy0 = (mh * 0.35) | 0, cy1 = (mh * 0.65) | 0;
    for (let y = 0; y < mh; y += 4) {
      for (let x = 0; x < mw; x += 4) {
        const v = arr[y * mw + x];
        if (x >= cx0 && x < cx1 && y >= cy0 && y < cy1) { center += v; cn++; }
        else if (x < mw * 0.08 || x > mw * 0.92 || y < mh * 0.08) { border += v; bn++; }
      }
    }
    const invert = cn && bn && center / cn < border / bn;
    for (let i = 0; i < n; i++) person[i] = invert ? 1 - arr[i] : arr[i];
  }
  return { person, mw, mh };
}

/**
 * Build a refined person mask for the given image.
 * @returns {Promise<HTMLCanvasElement>} canvas whose alpha channel is
 *          the matte, at refinement resolution (scaled downstream).
 */
export async function buildPersonMask(image) {
  const segmenter = await loadSegmenter();

  // --- stage 1: coarse segmentation ---
  const src = document.createElement('canvas');
  src.width = image.width;
  src.height = image.height;
  src.getContext('2d').drawImage(image, 0, 0);

  const result = segmenter.segment(src);
  const { person, mw, mh } = personConfidence(result);
  result.close();

  // --- stage 2: guided-filter refinement at high resolution ---
  const scale = Math.min(1, REFINE_MAX / Math.max(image.width, image.height));
  const rw = Math.max(1, Math.round(image.width * scale));
  const rh = Math.max(1, Math.round(image.height * scale));

  // Grayscale guide at refine resolution
  const guideCanvas = document.createElement('canvas');
  guideCanvas.width = rw;
  guideCanvas.height = rh;
  const gctx = guideCanvas.getContext('2d', { willReadFrequently: true });
  gctx.drawImage(image, 0, 0, rw, rh);
  const gdata = gctx.getImageData(0, 0, rw, rh).data;
  const I = new Float32Array(rw * rh);
  for (let i = 0; i < I.length; i++) {
    I[i] = (0.2126 * gdata[i * 4] + 0.7152 * gdata[i * 4 + 1] + 0.0722 * gdata[i * 4 + 2]) / 255;
  }

  // Coarse mask upsampled to refine resolution (bilinear via canvas)
  const coarse = document.createElement('canvas');
  coarse.width = mw;
  coarse.height = mh;
  const cid = new ImageData(mw, mh);
  for (let i = 0; i < person.length; i++) {
    const v = Math.max(0, Math.min(255, person[i] * 255));
    const o = i * 4;
    cid.data[o] = v; cid.data[o + 1] = v; cid.data[o + 2] = v; cid.data[o + 3] = 255;
  }
  coarse.getContext('2d').putImageData(cid, 0, 0);

  const up = document.createElement('canvas');
  up.width = rw;
  up.height = rh;
  const uctx = up.getContext('2d', { willReadFrequently: true });
  uctx.imageSmoothingEnabled = true;
  uctx.imageSmoothingQuality = 'high';
  uctx.drawImage(coarse, 0, 0, rw, rh);
  const udata = uctx.getImageData(0, 0, rw, rh).data;
  const P = new Float32Array(rw * rh);
  for (let i = 0; i < P.length; i++) P[i] = udata[i * 4] / 255;

  const r = Math.max(4, Math.round(Math.max(rw, rh) * 0.006));
  const alpha = guidedFilter(I, P, rw, rh, r, 5e-4);
  alphaCurve(alpha);

  // --- output: white canvas with matte in alpha ---
  const out = document.createElement('canvas');
  out.width = rw;
  out.height = rh;
  const oid = new ImageData(rw, rh);
  for (let i = 0; i < alpha.length; i++) {
    const o = i * 4;
    oid.data[o] = 255;
    oid.data[o + 1] = 255;
    oid.data[o + 2] = 255;
    oid.data[o + 3] = Math.round(alpha[i] * 255);
  }
  out.getContext('2d').putImageData(oid, 0, 0);
  return out;
}
