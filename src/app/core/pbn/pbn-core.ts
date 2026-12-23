import type {
  FixedShadePool,
  PaletteMatchSummary,
  PaletteMode,
  PbnLabelPoint,
  PbnPaletteSwatch,
  PbnWorkerRequest,
  PbnWorkerResponse
} from '../models/studio.models';
import {
  MasterPaintShade,
  matchClustersToFixedPool,
  perceptualLabDistSq
} from './master-palette';

/**
 * Deterministic PRNG (Mulberry32) so browser previews and Node.js backend
 * print files produce identical clusters for the same seed.
 */
function createRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state |= 0;
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** sRGB [0..255] -> CIELAB (D65) for perceptual colour clustering. */
function rgbToLab(r: number, g: number, b: number): [number, number, number] {
  let sr = r / 255;
  let sg = g / 255;
  let sb = b / 255;

  sr = sr > 0.04045 ? Math.pow((sr + 0.055) / 1.055, 2.4) : sr / 12.92;
  sg = sg > 0.04045 ? Math.pow((sg + 0.055) / 1.055, 2.4) : sg / 12.92;
  sb = sb > 0.04045 ? Math.pow((sb + 0.055) / 1.055, 2.4) : sb / 12.92;

  const x = (sr * 0.4124564 + sg * 0.3575761 + sb * 0.1804375) / 0.95047;
  const y = sr * 0.2126729 + sg * 0.7151522 + sb * 0.0721750;
  const z = (sr * 0.0193339 + sg * 0.1191920 + sb * 0.9503041) / 1.08883;

  const f = (v: number): number => (v > 0.008856 ? Math.cbrt(v) : 7.787 * v + 16 / 116);
  const fx = f(x);
  const fy = f(y);
  const fz = f(z);

  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}

/** CIELAB (D65) -> sRGB [0..255] */
function labToRgb(L: number, a: number, b: number): [number, number, number] {
  const fy = (L + 16) / 116;
  const fx = a / 500 + fy;
  const fz = fy - b / 200;

  const finv = (v: number): number => {
    const v3 = v * v * v;
    return v3 > 0.008856 ? v3 : (v - 16 / 116) / 7.787;
  };

  const x = finv(fx) * 0.95047;
  const y = finv(fy);
  const z = finv(fz) * 1.08883;

  const sr = x * 3.2404542 - y * 1.5371385 - z * 0.4985314;
  const sg = -x * 0.9692660 + y * 1.8760108 + z * 0.0415560;
  const sb = x * 0.0556434 - y * 0.2040259 + z * 1.0572252;

  const gamma = (v: number): number => {
    const c = Math.max(0, Math.min(1, v));
    return c > 0.0031308 ? 1.055 * Math.pow(c, 1 / 2.4) - 0.055 : 12.92 * c;
  };

  return [
    Math.round(gamma(sr) * 255),
    Math.round(gamma(sg) * 255),
    Math.round(gamma(sb) * 255)
  ];
}

function toHex(r: number, g: number, b: number): string {
  const h = (n: number): string => Math.max(0, Math.min(255, n)).toString(16).padStart(2, '0');
  return `#${h(r)}${h(g)}${h(b)}`.toUpperCase();
}

/** Generate human-friendly shade label + simulated studio paint stock code. */
function classifyShade(r: number, g: number, b: number, idx: number): { code: string; name: string } {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const lum = (max + min) / 2;
  const denom = 1 - Math.abs(2 * (lum / 255) - 1);
  const sat = max === min || denom === 0 ? 0 : (max - min) / (denom * 255);

  let tone = '';
  if (lum < 48) tone = 'Deep ';
  else if (lum < 105) tone = 'Muted ';
  else if (lum > 215) tone = 'Pale ';
  else if (lum > 170) tone = 'Soft ';

  let hueName = 'Neutral';
  if (sat < 0.14) {
    if (lum < 40) hueName = 'Charcoal';
    else if (lum < 110) hueName = 'Slate';
    else if (lum < 190) hueName = 'Warm Grey';
    else if (lum < 236) hueName = 'Ivory';
    else hueName = 'Titanium White';
  } else {
    let hue = 0;
    const d = max - min;
    if (max === r) hue = ((g - b) / d + (g < b ? 6 : 0)) * 60;
    else if (max === g) hue = ((b - r) / d + 2) * 60;
    else hue = ((r - g) / d + 4) * 60;

    if (hue < 18 || hue >= 342) hueName = 'Crimson';
    else if (hue < 38) hueName = 'Terracotta';
    else if (hue < 58) hueName = 'Ochre';
    else if (hue < 82) hueName = 'Olive';
    else if (hue < 150) hueName = 'Sage Green';
    else if (hue < 195) hueName = 'Teal';
    else if (hue < 235) hueName = 'Cerulean';
    else if (hue < 275) hueName = 'Indigo';
    else if (hue < 312) hueName = 'Plum';
    else hueName = 'Rose';
  }

  const hash = ((r * 3 + g * 5 + b * 7 + idx * 11) % 899) + 100;
  return {
    code: `VJ-${hash}`,
    name: `${tone}${hueName}`.trim()
  };
}

/**
 * Fast 2-pass edge-preserving bilateral filter (3x3 kernel).
 * Melts JPEG sensor noise into smooth painterly shapes while keeping
 * eyes, jawlines, hair, and high-contrast edges razor sharp.
 */
function bilateralDenoise(src: Uint8ClampedArray, w: number, h: number, passes = 2): Uint8ClampedArray {
  let curr = src;
  let next = new Uint8ClampedArray(src.length);
  const sigmaColor2 = 24 * 24 * 3; // Tight perceptual range weight across RGB
  const spatial = [0.7, 1.0, 0.7, 1.0, 1.4, 1.0, 0.7, 1.0, 0.7];

  for (let pass = 0; pass < passes; pass++) {
    for (let y = 0; y < h; y++) {
      const y0 = y > 0 ? y - 1 : 0;
      const y1 = y < h - 1 ? y + 1 : h - 1;
      for (let x = 0; x < w; x++) {
        const ci = (y * w + x) * 4;
        const cr = curr[ci];
        const cg = curr[ci + 1];
        const cb = curr[ci + 2];

        let wr = 0;
        let wg = 0;
        const x0 = x > 0 ? x - 1 : 0;
        const x1 = x < w - 1 ? x + 1 : w - 1;
        let wb = 0;
        let wsum = 0;

        for (let ny = y0; ny <= y1; ny++) {
          const sy = (ny - y + 1) * 3;
          const rowOff = ny * w;
          for (let nx = x0; nx <= x1; nx++) {
            const ni = (rowOff + nx) * 4;
            const dr = curr[ni] - cr;
            const dg = curr[ni + 1] - cg;
            const db = curr[ni + 2] - cb;
            const dist2 = dr * dr + dg * dg + db * db;
            if (dist2 > sigmaColor2 * 4) continue;
            const sw = spatial[sy + (nx - x + 1)];
            const weight = sw / (1 + (dist2 / sigmaColor2) * 2.2);
            wr += curr[ni] * weight;
            wg += curr[ni + 1] * weight;
            wb += curr[ni + 2] * weight;
            wsum += weight;
          }
        }

        if (wsum > 0) {
          next[ci] = Math.round(wr / wsum);
          next[ci + 1] = Math.round(wg / wsum);
          next[ci + 2] = Math.round(wb / wsum);
        } else {
          next[ci] = cr;
          next[ci + 1] = cg;
          next[ci + 2] = cb;
        }
        next[ci + 3] = 255;
      }
    }
    const tmp = curr;
    curr = next;
    next = pass === 0 ? new Uint8ClampedArray(src.length) : tmp;
  }
  return curr;
}

let cachedDenoiseKey = '';
let cachedDenoiseBuf: Uint8ClampedArray | null = null;

function computeFrameKey(src: Uint8ClampedArray, w: number, h: number): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  const len = src.length;
  const step = Math.max(4, Math.floor(len / 4096) & ~3);
  for (let i = 0; i < len; i += step) {
    const v = src[i] | (src[i + 1] << 8) | (src[i + 2] << 16);
    h1 = Math.imul(h1 ^ v, 0x01000193);
    h2 = Math.imul(h2 ^ (v + i), 0x85ebca6b);
  }
  return `${w}x${h}:${len}:${h1 >>> 0}:${h2 >>> 0}`;
}

function bilateralDenoiseCached(src: Uint8ClampedArray, w: number, h: number): Uint8ClampedArray {
  const key = computeFrameKey(src, w, h);
  if (cachedDenoiseKey === key && cachedDenoiseBuf && cachedDenoiseBuf.length === src.length) {
    return cachedDenoiseBuf;
  }
  const denoised = bilateralDenoise(src, w, h, 2);
  cachedDenoiseKey = key;
  cachedDenoiseBuf = denoised;
  return denoised;
}

/**
 * Deterministic K-means++ quantization in CIELAB space with 6-bit RGB LUT (64^3).
 * Preserves subtle skin-tone gradients and facial details far better than 5-bit RGB.
 */
function quantizeLabKMeans(
  rgba: Uint8ClampedArray,
  pixelCount: number,
  k: number,
  seed: number,
  paletteMode: PaletteMode = 'dynamic',
  fixedShadePool: FixedShadePool = 72
): {
  labels: Uint8Array;
  centersLab: Float32Array;
  centersRgb: Uint8Array;
  matchedShades?: MasterPaintShade[];
  matchDeltaEs?: Float32Array;
  isCustomMixFlags?: Uint8Array;
  paletteMatch: PaletteMatchSummary;
} {
  const rng = createRng(seed);
  const targetSamples = Math.min(pixelCount, 24000);
  const step = Math.max(1, Math.floor(pixelCount / targetSamples));
  const sampleCount = Math.ceil(pixelCount / step);

  const sampleLab = new Float32Array(sampleCount * 3);
  let si = 0;
  for (let p = 0; p < pixelCount && si < sampleCount; p += step) {
    const off = p * 4;
    const [L, a, b] = rgbToLab(rgba[off], rgba[off + 1], rgba[off + 2]);
    sampleLab[si * 3] = L;
    sampleLab[si * 3 + 1] = a;
    sampleLab[si * 3 + 2] = b;
    si++;
  }
  const actualSamples = si;

  const centers = new Float32Array(k * 3);
  const minDist = new Float32Array(actualSamples);
  minDist.fill(Infinity);

  // Pick initial centroid deterministically
  const first = Math.floor(rng() * actualSamples);
  centers[0] = sampleLab[first * 3];
  centers[1] = sampleLab[first * 3 + 1];
  centers[2] = sampleLab[first * 3 + 2];

  // K-means++ farthest-weighted seeding
  for (let c = 1; c < k; c++) {
    const prevL = centers[(c - 1) * 3];
    const preva = centers[(c - 1) * 3 + 1];
    const prevb = centers[(c - 1) * 3 + 2];
    let totalDist = 0;

    for (let i = 0; i < actualSamples; i++) {
      const dL = sampleLab[i * 3] - prevL;
      const da = sampleLab[i * 3 + 1] - preva;
      const db = sampleLab[i * 3 + 2] - prevb;
      const d2 = dL * dL + da * da + db * db;
      if (d2 < minDist[i]) minDist[i] = d2;
      totalDist += minDist[i];
    }

    let r = rng() * totalDist;
    let chosen = 0;
    for (let i = 0; i < actualSamples; i++) {
      r -= minDist[i];
      if (r <= 0) {
        chosen = i;
        break;
      }
    }
    centers[c * 3] = sampleLab[chosen * 3];
    centers[c * 3 + 1] = sampleLab[chosen * 3 + 1];
    centers[c * 3 + 2] = sampleLab[chosen * 3 + 2];
  }

  // Lloyd iterations
  const sumL = new Float64Array(k);
  const suma = new Float64Array(k);
  const sumb = new Float64Array(k);
  const counts = new Int32Array(k);
  const maxIter = 18;

  for (let iter = 0; iter < maxIter; iter++) {
    sumL.fill(0);
    suma.fill(0);
    sumb.fill(0);
    counts.fill(0);

    for (let i = 0; i < actualSamples; i++) {
      const L = sampleLab[i * 3];
      const a = sampleLab[i * 3 + 1];
      const b = sampleLab[i * 3 + 2];
      let best = 0;
      let bestD = Infinity;
      for (let c = 0; c < k; c++) {
        const dL = L - centers[c * 3];
        const da = a - centers[c * 3 + 1];
        const db = b - centers[c * 3 + 2];
        const d2 = dL * dL + da * da + db * db;
        if (d2 < bestD) {
          bestD = d2;
          best = c;
        }
      }
      sumL[best] += L;
      suma[best] += a;
      sumb[best] += b;
      counts[best]++;
    }

    let maxShift = 0;
    for (let c = 0; c < k; c++) {
      if (counts[c] === 0) continue;
      const nL = sumL[c] / counts[c];
      const na = suma[c] / counts[c];
      const nb = sumb[c] / counts[c];
      const shift =
        Math.abs(nL - centers[c * 3]) +
        Math.abs(na - centers[c * 3 + 1]) +
        Math.abs(nb - centers[c * 3 + 2]);
      if (shift > maxShift) maxShift = shift;
      centers[c * 3] = nL;
      centers[c * 3 + 1] = na;
      centers[c * 3 + 2] = nb;
    }
    if (maxShift < 0.18) break;
  }

  let sortedLab: Float32Array;
  let centersRgb: Uint8Array;
  let matchedShades: MasterPaintShade[] | undefined;
  let matchDeltaEs: Float32Array | undefined;
  let isCustomMixFlags: Uint8Array | undefined;
  let paletteMatch: PaletteMatchSummary;

  if (paletteMode === 'fixed' || paletteMode === 'hybrid') {
    const matched = matchClustersToFixedPool(
      centers,
      sampleLab,
      actualSamples,
      k,
      fixedShadePool,
      paletteMode
    );
    sortedLab = matched.centersLab;
    centersRgb = matched.centersRgb;
    matchedShades = matched.matchedShades;
    matchDeltaEs = matched.matchDeltaEs;
    isCustomMixFlags = matched.isCustomMixFlags;
    paletteMatch = matched.summary;
  } else {
    // Sort centroids dark -> light for logical paint-pot numbering
    const order = Array.from({ length: k }, (_, i) => i).sort(
      (i, j) => centers[i * 3] - centers[j * 3]
    );
    sortedLab = new Float32Array(k * 3);
    centersRgb = new Uint8Array(k * 3);
    for (let ni = 0; ni < k; ni++) {
      const oi = order[ni];
      const L = centers[oi * 3];
      const a = centers[oi * 3 + 1];
      const b = centers[oi * 3 + 2];
      sortedLab[ni * 3] = L;
      sortedLab[ni * 3 + 1] = a;
      sortedLab[ni * 3 + 2] = b;
      const [r, g, bl] = labToRgb(L, a, b);
      centersRgb[ni * 3] = r;
      centersRgb[ni * 3 + 1] = g;
      centersRgb[ni * 3 + 2] = bl;
    }
    paletteMatch = {
      mode: 'dynamic',
      poolSize: null,
      meanDeltaE: 0,
      maxDeltaE: 0,
      accuracyPct: 100,
      highDriftCount: 0,
      stockCount: 0,
      customMixCount: k
    };
  }
  const activeK = Math.round(sortedLab.length / 3);
  const usePerceptual = paletteMode !== 'dynamic';

  // Assign every pixel using 6-bit RGB cache (64^3 = 262,144 entries = 512 KB)
  const lut = new Int16Array(262144);
  lut.fill(-1);
  const labels = new Uint8Array(pixelCount);

  for (let p = 0; p < pixelCount; p++) {
    const off = p * 4;
    const r = rgba[off];
    const g = rgba[off + 1];
    const b = rgba[off + 2];
    const key = ((r >> 2) << 12) | ((g >> 2) << 6) | (b >> 2);
    let assigned = lut[key];
    if (assigned === -1) {
      const [L, a, lb] = rgbToLab((r & 0xfc) + 2, (g & 0xfc) + 2, (b & 0xfc) + 2);
      let best = 0;
      let bestD = Infinity;
      for (let c = 0; c < activeK; c++) {
        const cL = sortedLab[c * 3];
        const ca = sortedLab[c * 3 + 1];
        const cb = sortedLab[c * 3 + 2];
        let d2: number;
        if (usePerceptual) {
          d2 = perceptualLabDistSq(L, a, lb, cL, ca, cb);
        } else {
          const dL = L - cL;
          const da = a - ca;
          const db = lb - cb;
          d2 = dL * dL + da * da + db * db;
        }
        if (d2 < bestD) {
          bestD = d2;
          best = c;
        }
      }
      lut[key] = best;
      assigned = best;
    }
    labels[p] = assigned;
  }

  return {
    labels,
    centersLab: sortedLab,
    centersRgb,
    matchedShades,
    matchDeltaEs,
    isCustomMixFlags,
    paletteMatch
  };
}

interface FacetInfo {
  id: number;
  color: number;
  origColor: number;
  area: number;
  perimeter: number;
  alive: boolean;
  neighbors: Map<number, number>; // neighborFacetId -> sharedEdgeCount
}

/** 4-connected component labeling + weighted adjacency graph. */
function buildFacets(
  colorMap: Uint8Array,
  w: number,
  h: number
): { facetMap: Int32Array; facets: FacetInfo[] } {
  const n = w * h;
  const facetMap = new Int32Array(n);
  facetMap.fill(-1);
  const queue = new Int32Array(n);
  const facets: FacetInfo[] = [];

  for (let start = 0; start < n; start++) {
    if (facetMap[start] !== -1) continue;
    const id = facets.length;
    const color = colorMap[start];
    let head = 0;
    let tail = 0;
    queue[tail++] = start;
    facetMap[start] = id;

    let area = 0;
    let perimeter = 0;

    while (head < tail) {
      const p = queue[head++];
      const x = p % w;
      const y = (p / w) | 0;
      area++;

      if (x > 0) {
        const np = p - 1;
        if (colorMap[np] === color) {
          if (facetMap[np] === -1) {
            facetMap[np] = id;
            queue[tail++] = np;
          }
        } else perimeter++;
      } else perimeter++;

      if (x < w - 1) {
        const np = p + 1;
        if (colorMap[np] === color) {
          if (facetMap[np] === -1) {
            facetMap[np] = id;
            queue[tail++] = np;
          }
        } else perimeter++;
      } else perimeter++;

      if (y > 0) {
        const np = p - w;
        if (colorMap[np] === color) {
          if (facetMap[np] === -1) {
            facetMap[np] = id;
            queue[tail++] = np;
          }
        } else perimeter++;
      } else perimeter++;

      if (y < h - 1) {
        const np = p + w;
        if (colorMap[np] === color) {
          if (facetMap[np] === -1) {
            facetMap[np] = id;
            queue[tail++] = np;
          }
        } else perimeter++;
      } else perimeter++;
    }

    facets.push({
      id,
      color,
      origColor: color,
      area,
      perimeter,
      alive: true,
      neighbors: new Map<number, number>()
    });
  }

  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      const p = row + x;
      const a = facetMap[p];
      if (x + 1 < w) {
        const b = facetMap[p + 1];
        if (a !== b) {
          facets[a].neighbors.set(b, (facets[a].neighbors.get(b) ?? 0) + 1);
          facets[b].neighbors.set(a, (facets[b].neighbors.get(a) ?? 0) + 1);
        }
      }
      if (y + 1 < h) {
        const b = facetMap[p + w];
        if (a !== b) {
          facets[a].neighbors.set(b, (facets[a].neighbors.get(b) ?? 0) + 1);
          facets[b].neighbors.set(a, (facets[b].neighbors.get(a) ?? 0) + 1);
        }
      }
    }
  }

  return { facetMap, facets };
}

function mergeFacetInto(
  srcId: number,
  dstId: number,
  facets: FacetInfo[],
  parent: Int32Array
): void {
  const src = facets[srcId];
  const dst = facets[dstId];
  if (!src.alive || !dst.alive || srcId === dstId) return;

  const shared = src.neighbors.get(dstId) ?? 0;
  dst.area += src.area;
  dst.perimeter = Math.max(4, dst.perimeter + src.perimeter - 2 * shared);

  dst.neighbors.delete(srcId);
  for (const [nbId, edgeLen] of src.neighbors.entries()) {
    if (nbId === dstId) continue;
    const nb = facets[nbId];
    if (!nb.alive) continue;
    nb.neighbors.delete(srcId);
    const updated = (dst.neighbors.get(nbId) ?? 0) + edgeLen;
    dst.neighbors.set(nbId, updated);
    nb.neighbors.set(dstId, updated);
  }

  src.neighbors.clear();
  src.alive = false;
  parent[srcId] = dstId;
}

function findRoot(parent: Int32Array, id: number): number {
  let r = id;
  while (parent[r] !== r) r = parent[r];
  let curr = id;
  while (curr !== r) {
    const next = parent[curr];
    parent[curr] = r;
    curr = next;
  }
  return r;
}

function labDistance(centersLab: Float32Array, c1: number, c2: number): number {
  const dL = centersLab[c1 * 3] - centersLab[c2 * 3];
  const da = centersLab[c1 * 3 + 1] - centersLab[c2 * 3 + 1];
  const db = centersLab[c1 * 3 + 2] - centersLab[c2 * 3 + 2];
  return Math.sqrt(dL * dL + da * da + db * db);
}

/** 3x3 majority mode filter to gently round single-pixel spikes before tracing. */
function modeFilter(colorMap: Uint8Array, w: number, h: number, k: number, threshold = 5): Uint8Array {
  const out = new Uint8Array(colorMap);
  const hist = new Uint8Array(k);
  for (let y = 1; y < h - 1; y++) {
    const row = y * w;
    for (let x = 1; x < w - 1; x++) {
      const center = colorMap[row + x];
      const n0 = colorMap[row - w + x - 1];
      const n1 = colorMap[row - w + x];
      const n2 = colorMap[row - w + x + 1];
      const n3 = colorMap[row + x - 1];
      const n5 = colorMap[row + x + 1];
      const n6 = colorMap[row + w + x - 1];
      const n7 = colorMap[row + w + x];
      const n8 = colorMap[row + w + x + 1];

      hist[n0]++; hist[n1]++; hist[n2]++;
      hist[n3]++; hist[center]++; hist[n5]++;
      hist[n6]++; hist[n7]++; hist[n8]++;

      let best = center;
      let bestC = hist[center];
      if (hist[n0] > bestC) { bestC = hist[n0]; best = n0; }
      if (hist[n1] > bestC) { bestC = hist[n1]; best = n1; }
      if (hist[n2] > bestC) { bestC = hist[n2]; best = n2; }
      if (hist[n3] > bestC) { bestC = hist[n3]; best = n3; }
      if (hist[n5] > bestC) { bestC = hist[n5]; best = n5; }
      if (hist[n6] > bestC) { bestC = hist[n6]; best = n6; }
      if (hist[n7] > bestC) { bestC = hist[n7]; best = n7; }
      if (hist[n8] > bestC) { bestC = hist[n8]; best = n8; }

      if (bestC >= threshold) out[row + x] = best;

      hist[n0] = 0; hist[n1] = 0; hist[n2] = 0;
      hist[n3] = 0; hist[center] = 0; hist[n5] = 0;
      hist[n6] = 0; hist[n7] = 0; hist[n8] = 0;
    }
  }
  return out;
}

/** Douglas-Peucker polyline simplification keeping endpoints pinned. */
function simplifyPolyline(pts: Array<[number, number]>, eps: number): Array<[number, number]> {
  if (pts.length <= 2) return pts;
  const [x1, y1] = pts[0];
  const [x2, y2] = pts[pts.length - 1];
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len2 = dx * dx + dy * dy;

  let maxD2 = 0;
  let index = 0;
  for (let i = 1; i < pts.length - 1; i++) {
    const [px, py] = pts[i];
    let d2: number;
    if (len2 === 0) {
      d2 = (px - x1) * (px - x1) + (py - y1) * (py - y1);
    } else {
      const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / len2));
      const projX = x1 + t * dx;
      const projY = y1 + t * dy;
      d2 = (px - projX) * (px - projX) + (py - projY) * (py - projY);
    }
    if (d2 > maxD2) {
      maxD2 = d2;
      index = i;
    }
  }

  if (maxD2 > eps * eps) {
    const left = simplifyPolyline(pts.slice(0, index + 1), eps);
    const right = simplifyPolyline(pts.slice(index), eps);
    return left.slice(0, -1).concat(right);
  }
  return [pts[0], pts[pts.length - 1]];
}

/** Chaikin corner-cutting curve smoothing (pins endpoints on open chains so junctions never separate). */
function chaikinSmooth(
  pts: Array<[number, number]>,
  closed: boolean,
  iterations: number
): Array<[number, number]> {
  let curr = pts;
  for (let it = 0; it < iterations; it++) {
    const m = curr.length;
    if (m < 3) return curr;
    const next: Array<[number, number]> = [];
    if (closed) {
      for (let i = 0; i < m; i++) {
        const [x0, y0] = curr[i];
        const [x1, y1] = curr[(i + 1) % m];
        next.push([0.75 * x0 + 0.25 * x1, 0.75 * y0 + 0.25 * y1]);
        next.push([0.25 * x0 + 0.75 * x1, 0.25 * y0 + 0.75 * y1]);
      }
    } else {
      next.push(curr[0]);
      for (let i = 0; i < m - 1; i++) {
        const [x0, y0] = curr[i];
        const [x1, y1] = curr[i + 1];
        next.push([0.75 * x0 + 0.25 * x1, 0.75 * y0 + 0.25 * y1]);
        next.push([0.25 * x0 + 0.75 * x1, 0.25 * y0 + 0.75 * y1]);
      }
      next.push(curr[m - 1]);
    }
    curr = next;
  }
  return curr;
}

function fmtPt(x: number, y: number): string {
  return `${Math.round(x * 10) / 10},${Math.round(y * 10) / 10}`;
}

function ringToPathD(pts: Array<[number, number]>): string {
  if (pts.length < 3) return '';
  let d = `M${fmtPt(pts[0][0], pts[0][1])}`;
  for (let i = 1; i < pts.length; i++) {
    d += `L${fmtPt(pts[i][0], pts[i][1])}`;
  }
  return d + 'Z';
}

function chainToPathD(pts: Array<[number, number]>, closed: boolean): string {
  if (pts.length < 2) return '';
  let d = `M${fmtPt(pts[0][0], pts[0][1])}`;
  for (let i = 1; i < pts.length; i++) {
    d += `L${fmtPt(pts[i][0], pts[i][1])}`;
  }
  return closed ? d + 'Z' : d;
}

interface RawEdge {
  u: number;
  v: number;
  fL: number;
  fR: number;
}

interface SharedChain {
  startV: number;
  endV: number;
  pts: Array<[number, number]>;
  fL: number;
  fR: number;
  closed: boolean;
}

/**
 * Extracts mathematically flush shared curved boundary chains between facets.
 * Produces BOTH:
 *  1. Single-stroke outline paths (no overlapping double strokes when printing)
 *  2. Grouped closed polygon fills per colour (fill-rule="evenodd", supports nested holes)
 */
function buildVectorGeometry(
  facetMap: Int32Array,
  facetColors: Uint8Array,
  colorCount: number,
  w: number,
  h: number
): { outlinePaths: string[]; colorPathBuckets: string[][]; pathCount: number } {
  const stride = w + 1;
  const edges: RawEdge[] = [];
  const vertEdges = new Map<number, number[]>();

  const addEdge = (u: number, v: number, fL: number, fR: number): void => {
    const idx = edges.length;
    edges.push({ u, v, fL, fR });
    let lu = vertEdges.get(u);
    if (!lu) {
      lu = [];
      vertEdges.set(u, lu);
    }
    lu.push(idx);
    let lv = vertEdges.get(v);
    if (!lv) {
      lv = [];
      vertEdges.set(v, lv);
    }
    lv.push(idx);
  };

  // Horizontal edges (x,y) -> (x+1,y): above is LEFT, below is RIGHT in screen coordinates
  for (let y = 0; y <= h; y++) {
    const rowAbove = (y - 1) * w;
    const rowBelow = y * w;
    const vRow = y * stride;
    for (let x = 0; x < w; x++) {
      const fL = y > 0 ? facetMap[rowAbove + x] : -1;
      const fR = y < h ? facetMap[rowBelow + x] : -1;
      if (fL !== fR) {
        addEdge(vRow + x, vRow + x + 1, fL, fR);
      }
    }
  }

  // Vertical edges (x,y) -> (x,y+1): right is LEFT, left is RIGHT in screen coordinates
  for (let y = 0; y < h; y++) {
    const row = y * w;
    const vRow = y * stride;
    for (let x = 0; x <= w; x++) {
      const fL = x < w ? facetMap[row + x] : -1;
      const fR = x > 0 ? facetMap[row + x - 1] : -1;
      if (fL !== fR) {
        addEdge(vRow + x, vRow + stride + x, fL, fR);
      }
    }
  }

  // Force the 4 outer canvas corners to remain sharp 90° junctions
  const c0 = 0;
  const c1 = w;
  const c2 = h * stride;
  const c3 = h * stride + w;
  const isJunction = (v: number): boolean => {
    if (v === c0 || v === c1 || v === c2 || v === c3) return true;
    const list = vertEdges.get(v);
    return !list || list.length !== 2;
  };

  const toPt = (v: number): [number, number] => [v % stride, (v / stride) | 0];
  const visited = new Uint8Array(edges.length);
  const chains: SharedChain[] = [];

  const traceFrom = (startV: number, firstE: number): void => {
    visited[firstE] = 1;
    const e0 = edges[firstE];
    let curr = e0.u === startV ? e0.v : e0.u;
    const fL = e0.u === startV ? e0.fL : e0.fR;
    const fR = e0.u === startV ? e0.fR : e0.fL;
    const rawPts: Array<[number, number]> = [toPt(startV), toPt(curr)];
    let prevE = firstE;

    while (!isJunction(curr) && curr !== startV) {
      const elist = vertEdges.get(curr);
      if (!elist || elist.length !== 2) break;
      const nxtE = elist[0] === prevE ? elist[1] : elist[0];
      if (visited[nxtE]) break;
      visited[nxtE] = 1;
      const ne = edges[nxtE];
      curr = ne.u === curr ? ne.v : ne.u;
      rawPts.push(toPt(curr));
      prevE = nxtE;
    }

    const closed = curr === startV && !isJunction(startV);
    if (closed) {
      rawPts.pop();
    }

    // Keep outer frame borders perfectly straight; apply silky 2-pass Chaikin smoothing to interior edges
    const isOuterEdge = fL === -1 || fR === -1;
    let smoothed: Array<[number, number]>;
    if (isOuterEdge) {
      smoothed = simplifyPolyline(rawPts, 0.05);
    } else if (closed) {
      const c1Pts = chaikinSmooth(rawPts, true, 2);
      // Light cleanup on collinear segments while keeping smooth curves
      smoothed = c1Pts.length > 20 ? simplifyPolyline(c1Pts.concat([c1Pts[0]]), 0.28).slice(0, -1) : c1Pts;
      if (smoothed.length < 3) smoothed = rawPts;
    } else {
      const preSimp = rawPts.length > 3 ? simplifyPolyline(rawPts, 0.55) : rawPts;
      const c2Pts = chaikinSmooth(preSimp, false, 2);
      smoothed = c2Pts.length > 4 ? simplifyPolyline(c2Pts, 0.25) : c2Pts;
    }

    chains.push({ startV, endV: curr, pts: smoothed, fL, fR, closed });
  };

  // 1. Open chains anchored at junctions
  for (const [v, elist] of vertEdges.entries()) {
    if (!isJunction(v)) continue;
    for (let i = 0; i < elist.length; i++) {
      if (!visited[elist[i]]) traceFrom(v, elist[i]);
    }
  }

  // 2. Pure closed interior loops (holes / islands)
  for (const [v, elist] of vertEdges.entries()) {
    if (isJunction(v)) continue;
    for (let i = 0; i < elist.length; i++) {
      if (!visited[elist[i]]) traceFrom(v, elist[i]);
    }
  }

  const outlinePaths: string[] = [];
  const colorPathBuckets: string[][] = Array.from({ length: colorCount }, () => []);
  const facetOpenSegs = new Map<number, Array<{ u: number; v: number; pts: Array<[number, number]> }>>();

  const pushSeg = (f: number, u: number, v: number, pts: Array<[number, number]>): void => {
    let list = facetOpenSegs.get(f);
    if (!list) {
      list = [];
      facetOpenSegs.set(f, list);
    }
    list.push({ u, v, pts });
  };

  for (const ch of chains) {
    // Emit single-stroke outline for interior borders only
    if (ch.fL >= 0 && ch.fR >= 0) {
      const d = chainToPathD(ch.pts, ch.closed);
      if (d) outlinePaths.push(d);
    }

    if (ch.closed) {
      if (ch.fL >= 0) {
        const d = ringToPathD(ch.pts);
        if (d) colorPathBuckets[facetColors[ch.fL]].push(d);
      }
      if (ch.fR >= 0) {
        const rev = ch.pts.slice().reverse();
        const d = ringToPathD(rev);
        if (d) colorPathBuckets[facetColors[ch.fR]].push(d);
      }
    } else {
      if (ch.fL >= 0) {
        pushSeg(ch.fL, ch.startV, ch.endV, ch.pts);
      }
      if (ch.fR >= 0) {
        pushSeg(ch.fR, ch.endV, ch.startV, ch.pts.slice().reverse());
      }
    }
  }

  // Stitch each facet's oriented open segments into flush closed rings
  for (const [f, segs] of facetOpenSegs.entries()) {
    const outMap = new Map<number, number[]>();
    for (let i = 0; i < segs.length; i++) {
      const u = segs[i].u;
      let list = outMap.get(u);
      if (!list) {
        list = [];
        outMap.set(u, list);
      }
      list.push(i);
    }

    const used = new Uint8Array(segs.length);
    const bucket = colorPathBuckets[facetColors[f]];

    for (let i = 0; i < segs.length; i++) {
      if (used[i]) continue;
      used[i] = 1;
      const startV = segs[i].u;
      let currV = segs[i].v;
      const ring: Array<[number, number]> = segs[i].pts.slice();

      let guard = 0;
      while (currV !== startV && guard++ <= segs.length) {
        const cands = outMap.get(currV);
        if (!cands) break;
        let nextIdx = -1;
        for (let k = 0; k < cands.length; k++) {
          if (!used[cands[k]]) {
            nextIdx = cands[k];
            break;
          }
        }
        if (nextIdx === -1) break;
        used[nextIdx] = 1;
        const npts = segs[nextIdx].pts;
        for (let p = 1; p < npts.length; p++) {
          ring.push(npts[p]);
        }
        currV = segs[nextIdx].v;
      }

      if (ring.length > 1 && currV === startV) {
        ring.pop();
      }
      const d = ringToPathD(ring);
      if (d) bucket.push(d);
    }
  }

  return { outlinePaths, colorPathBuckets, pathCount: outlinePaths.length };
}

/**
 * Two-pass Chamfer distance transform across the facet map.
 * Guarantees interior number placement (pole of inaccessibility) even inside
 * concave / C-shaped regions, plus extra repeated labels in very large zones.
 */
function computeInteriorLabels(
  facetMap: Int32Array,
  facetColors: Uint8Array,
  facetAreas: Int32Array,
  facetCount: number,
  w: number,
  h: number,
  minRadiusPx: number
): PbnLabelPoint[] {
  const n = w * h;
  const dist = new Float32Array(n);
  const INF = 1e6;

  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      const p = row + x;
      const f = facetMap[p];
      if (
        x === 0 || y === 0 || x === w - 1 || y === h - 1 ||
        facetMap[p - 1] !== f ||
        facetMap[p + 1] !== f ||
        facetMap[p - w] !== f ||
        facetMap[p + w] !== f
      ) {
        dist[p] = 1;
      } else {
        dist[p] = INF;
      }
    }
  }

  // Forward pass
  for (let y = 1; y < h - 1; y++) {
    const row = y * w;
    for (let x = 1; x < w - 1; x++) {
      const p = row + x;
      let d = dist[p];
      if (d <= 1) continue;
      const f = facetMap[p];
      if (facetMap[p - 1] === f) d = Math.min(d, dist[p - 1] + 1);
      if (facetMap[p - w] === f) d = Math.min(d, dist[p - w] + 1);
      if (facetMap[p - w - 1] === f) d = Math.min(d, dist[p - w - 1] + 1.414);
      if (facetMap[p - w + 1] === f) d = Math.min(d, dist[p - w + 1] + 1.414);
      dist[p] = d;
    }
  }

  // Backward pass
  for (let y = h - 2; y >= 1; y--) {
    const row = y * w;
    for (let x = w - 2; x >= 1; x--) {
      const p = row + x;
      let d = dist[p];
      if (d <= 1) continue;
      const f = facetMap[p];
      if (facetMap[p + 1] === f) d = Math.min(d, dist[p + 1] + 1);
      if (facetMap[p + w] === f) d = Math.min(d, dist[p + w] + 1);
      if (facetMap[p + w - 1] === f) d = Math.min(d, dist[p + w - 1] + 1.414);
      if (facetMap[p + w + 1] === f) d = Math.min(d, dist[p + w + 1] + 1.414);
      dist[p] = d;
    }
  }

  const bestR = new Float32Array(facetCount);
  const bestX = new Int32Array(facetCount);
  const bestY = new Int32Array(facetCount);

  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      const p = row + x;
      const f = facetMap[p];
      const d = dist[p];
      if (d > bestR[f]) {
        bestR[f] = d;
        bestX[f] = x;
        bestY[f] = y;
      }
    }
  }

  const labels: PbnLabelPoint[] = [];
  const placedByFacet = new Map<number, Array<[number, number]>>();
  const largeThreshold = Math.round(n * 0.032);
  const minSpacing2 = Math.pow(Math.min(w, h) * 0.22, 2);

  for (let f = 0; f < facetCount; f++) {
    if (bestR[f] >= minRadiusPx) {
      const lx = bestX[f] + 0.5;
      const ly = bestY[f] + 0.5;
      labels.push({
        x: lx,
        y: ly,
        radius: bestR[f],
        colorIndex: facetColors[f] + 1
      });
      if (facetAreas[f] >= largeThreshold) {
        placedByFacet.set(f, [[lx, ly]]);
      }
    }
  }

  // Secondary labels inside huge regions (e.g. skies, walls, shirts) so painters don't lose track
  if (placedByFacet.size > 0) {
    const strideStep = Math.max(8, Math.round(Math.min(w, h) * 0.025));
    const secondaryMinR = Math.max(minRadiusPx * 2.2, Math.min(w, h) * 0.018);
    for (let y = strideStep; y < h - strideStep; y += strideStep) {
      const row = y * w;
      for (let x = strideStep; x < w - strideStep; x += strideStep) {
        const p = row + x;
        const f = facetMap[p];
        const existing = placedByFacet.get(f);
        if (!existing || existing.length >= 3) continue;
        const d = dist[p];
        if (d < secondaryMinR) continue;

        let farEnough = true;
        for (let i = 0; i < existing.length; i++) {
          const dx = x + 0.5 - existing[i][0];
          const dy = y + 0.5 - existing[i][1];
          if (dx * dx + dy * dy < minSpacing2) {
            farEnough = false;
            break;
          }
        }
        if (farEnough) {
          existing.push([x + 0.5, y + 0.5]);
          labels.push({
            x: x + 0.5,
            y: y + 0.5,
            radius: Math.min(d, bestR[f] * 0.9),
            colorIndex: facetColors[f] + 1
          });
        }
      }
    }
  }

  return labels;
}

/**
 * Main deterministic vector Paint-by-Numbers engine.
 * Runs identically in browser Web Workers, main thread, and Node.js Cloud Functions.
 */
export function processPbnImage(req: PbnWorkerRequest): PbnWorkerResponse {
  const t0 = performance.now();
  const {
    width: w,
    height: h,
    colours,
    colourMerge,
    minNumberSizePx,
    thinLineMergePx,
    showColourBorders,
    outlineTintPercent,
    seed,
    canvasAreaCm2,
    paletteMode = 'dynamic',
    fixedShadePool = 72
  } = req;
  const pixelCount = w * h;
  const maxEdge = Math.max(w, h);
  // Normalize slider thresholds to a 500px reference canvas so Fast/High/Ultra keep consistent regions
  const resScale = maxEdge / 500;
  const srcRgba = new Uint8ClampedArray(req.rgbaBuffer);

  // 1. Two-pass edge-preserving bilateral denoise (cached across Fixed/Dynamic toggles)
  const denoised = bilateralDenoiseCached(srcRgba, w, h);

  // 2. High-fidelity perceptual K-means++ quantization in CIELAB (6-bit LUT)
  const k = Math.max(2, Math.min(48, colours));
  const quant = quantizeLabKMeans(
    denoised,
    pixelCount,
    k,
    seed,
    paletteMode,
    fixedShadePool
  );
  let colorMap = quant.labels;
  const centersLab = quant.centersLab;
  const centersRgb = quant.centersRgb;
  const matchedShades = quant.matchedShades;
  const matchDeltaEs = quant.matchDeltaEs;
  const isCustomMixFlags = quant.isCustomMixFlags;
  const paletteMatch = quant.paletteMatch;
  const activeK = Math.round(centersLab.length / 3);

  // 3. Single gentle mode filter to remove stray 1px JPEG speckles
  colorMap = modeFilter(colorMap, w, h, activeK, 6);

  // 4. Connected components + weighted adjacency graph
  let { facetMap, facets } = buildFacets(colorMap, w, h);
  const parent = new Int32Array(facets.length);
  for (let i = 0; i < facets.length; i++) parent[i] = i;

  // Stage A: Non-transitive colour merge (prevents skin-tone/gradient chain-collapse!)
  if (colourMerge > 0) {
    const deltaThreshold = (colourMerge / 100) * 20;
    const maxMergeArea = pixelCount * 0.045;
    const sorted = facets.slice().sort((a, b) => a.area - b.area);
    for (const f of sorted) {
      if (!f.alive || f.area > maxMergeArea) continue;
      let bestNb = -1;
      let bestDist = deltaThreshold;
      for (const [nbId] of f.neighbors.entries()) {
        const nb = facets[nbId];
        if (!nb.alive) continue;
        // Compare against original cluster anchor to stop unbounded chaining
        const d = labDistance(centersLab, f.origColor, nb.origColor);
        if (d <= bestDist && nb.area >= f.area) {
          bestDist = d;
          bestNb = nbId;
        }
      }
      if (bestNb !== -1) {
        mergeFacetInto(f.id, bestNb, facets, parent);
      }
    }
  }

  // Stage B: Thin line merge (accounts for Manhattan perimeter inflation ~1.28x)
  const scaledThin = thinLineMergePx * resScale;
  const minHalfWidth = Math.max(0.45, scaledThin * 0.36);
  const maxThinArea = pixelCount * 0.008;
  const thinCandidates = facets.slice().sort((a, b) => a.area - b.area);
  for (const f of thinCandidates) {
    if (!f.alive || f.neighbors.size === 0 || f.area > maxThinArea) continue;
    const euclideanPerim = Math.max(4, f.perimeter * 0.78);
    const approxHalfWidth = (2 * f.area) / euclideanPerim;
    if (approxHalfWidth < minHalfWidth) {
      let bestNb = -1;
      let bestScore = Infinity;
      for (const [nbId, sharedEdge] of f.neighbors.entries()) {
        const nb = facets[nbId];
        if (!nb.alive) continue;
        const d = labDistance(centersLab, f.color, nb.color);
        const score = d / (1 + Math.log1p(sharedEdge) * 0.65);
        if (score < bestScore) {
          bestScore = score;
          bestNb = nbId;
        }
      }
      if (bestNb !== -1) {
        mergeFacetInto(f.id, bestNb, facets, parent);
      }
    }
  }

  // Stage C: Minimum readable number size merge (resolution-normalized)
  const scaledMinNum = minNumberSizePx * resScale;
  const minArea = Math.max(5, Math.round(scaledMinNum * scaledMinNum * 1.15));
  const areaCandidates = facets.slice().sort((a, b) => a.area - b.area);
  for (const f of areaCandidates) {
    if (!f.alive || f.neighbors.size === 0) continue;
    if (f.area < minArea) {
      let bestNb = -1;
      let bestScore = Infinity;
      for (const [nbId, sharedEdge] of f.neighbors.entries()) {
        const nb = facets[nbId];
        if (!nb.alive) continue;
        const d = labDistance(centersLab, f.color, nb.color);
        const score = d - Math.min(8, sharedEdge * 0.12);
        if (score < bestScore) {
          bestScore = score;
          bestNb = nbId;
        }
      }
      if (bestNb !== -1) {
        mergeFacetInto(f.id, bestNb, facets, parent);
      }
    }
  }

  // Write merged colors back
  for (let p = 0; p < pixelCount; p++) {
    const root = findRoot(parent, facetMap[p]);
    colorMap[p] = facets[root].color;
  }

  // Final light smoothing pass for cleaner organic curves
  colorMap = modeFilter(colorMap, w, h, activeK, 6);

  // Rebuild final contiguous facets (coalesces same-colour regions now touching)
  const rebuilt = buildFacets(colorMap, w, h);
  facetMap = rebuilt.facetMap;
  const finalFacets = rebuilt.facets;

  // Compact active colours
  const colorPixels = new Int32Array(activeK);
  const colorRegions = new Int32Array(activeK);
  for (const f of finalFacets) {
    colorPixels[f.color] += f.area;
    colorRegions[f.color]++;
  }

  const remap = new Int16Array(activeK);
  remap.fill(-1);
  const palette: PbnPaletteSwatch[] = [];
  let activeIdx = 0;

  for (let c = 0; c < activeK; c++) {
    if (colorPixels[c] === 0) continue;
    remap[c] = activeIdx;
    const r = centersRgb[c * 3];
    const g = centersRgb[c * 3 + 1];
    const b = centersRgb[c * 3 + 2];
    const areaPercent = (colorPixels[c] / pixelCount) * 100;
    const shadeAreaCm2 = (colorPixels[c] / pixelCount) * canvasAreaCm2;
    const estimatedPots = Math.max(1, Math.ceil(shadeAreaCm2 / 190));
    const fixedShade = matchedShades ? matchedShades[c] : undefined;
    const meta = fixedShade
      ? { code: fixedShade.code, name: fixedShade.name }
      : classifyShade(r, g, b, activeIdx + 1);
    const matchDeltaE = matchDeltaEs ? Math.round(matchDeltaEs[c] * 10) / 10 : undefined;
    const isCustomMix = isCustomMixFlags ? isCustomMixFlags[c] === 1 : undefined;
    palette.push({
      index: activeIdx + 1,
      r,
      g,
      b,
      hex: toHex(r, g, b),
      shadeCode: meta.code,
      shadeName: meta.name,
      pixelCount: colorPixels[c],
      areaPercent: Math.round(areaPercent * 10) / 10,
      estimatedPots,
      regionCount: colorRegions[c],
      ...(matchDeltaE !== undefined ? { matchDeltaE } : {}),
      ...(isCustomMix ? { isCustomMix: true } : {})
    });
    activeIdx++;
  }

  const facetColors = new Uint8Array(finalFacets.length);
  const facetAreas = new Int32Array(finalFacets.length);
  for (let i = 0; i < finalFacets.length; i++) {
    facetColors[i] = remap[finalFacets[i].color];
    facetAreas[i] = finalFacets[i].area;
  }

  // 5. Compute deepest interior label points (+ repeated labels on large zones)
  const minLabelRadius = Math.max(2.2 * resScale, scaledMinNum * 0.42);
  const labels = computeInteriorLabels(
    facetMap,
    facetColors,
    facetAreas,
    finalFacets.length,
    w,
    h,
    minLabelRadius
  );

  // 6. Build silky-smooth Chaikin vector SVG geometry (both colour fill & single-stroke outline)
  const { outlinePaths, colorPathBuckets, pathCount } = buildVectorGeometry(
    facetMap,
    facetColors,
    palette.length,
    w,
    h
  );

  const strokeW = Math.max(0.45, Math.min(1.05, maxEdge / 1050)).toFixed(2);
  const seamStroke = Math.max(0.45, 0.4 * resScale).toFixed(2);
  const outlineD = outlinePaths.join('');

  // Build shared colour fill paths once (reused for both opaque preview and soft canvas tint!)
  const fillPaths: string[] = [];
  for (let c = 0; c < palette.length; c++) {
    const bucket = colorPathBuckets[c];
    if (bucket.length === 0) continue;
    const hex = palette[c].hex;
    fillPaths.push(
      `<path fill="${hex}" stroke="${hex}" stroke-width="${seamStroke}" stroke-linejoin="round" fill-rule="evenodd" d="${bucket.join('')}"/>`
    );
  }
  const fillMarkup = fillPaths.join('');

  // Build shared printed labels group (dark high-contrast ink stays legible over 10-30% tints)
  const minFont = Math.max(4.4, 3.6 * resScale);
  const maxFont = Math.max(10.5, 8.8 * resScale);
  const textParts: string[] = [
    `<g fill="#2B332F" font-family="system-ui, -apple-system, Arial, sans-serif" font-weight="600" text-anchor="middle" dominant-baseline="central">`
  ];
  for (let i = 0; i < labels.length; i++) {
    const lbl = labels[i];
    const fontSize = Math.max(minFont, Math.min(maxFont, lbl.radius * 0.62));
    textParts.push(
      `<text x="${lbl.x.toFixed(1)}" y="${lbl.y.toFixed(1)}" font-size="${fontSize.toFixed(1)}">${lbl.colorIndex}</text>`
    );
  }
  textParts.push(`</g>`);
  const labelsMarkup = textParts.join('');

  const outlinePathEl = `<path fill="none" stroke="#5A635E" stroke-width="${strokeW}" stroke-linecap="round" stroke-linejoin="round" d="${outlineD}"/>`;
  const frameStroke = Math.max(0.9, 0.8 * resScale).toFixed(2);
  const innerEdgeBorder = `<rect x="0.5" y="0.5" width="${w - 1}" height="${h - 1}" fill="none" stroke="#2B332F" stroke-width="${frameStroke}"/>`;

  // 1. Classic plain white B&W NUMBERED OUTLINE SVG
  const plainSvg = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" shape-rendering="geometricPrecision">`,
    `<rect width="${w}" height="${h}" fill="#FCFBF8"/>`,
    outlinePathEl,
    labelsMarkup,
    innerEdgeBorder,
    `</svg>`
  ].join('');

  // 2. Soft translucent COLOUR-TINTED NUMBERED OUTLINE SVG (default 18% opacity for optimal readability)
  const clampedTint = Math.max(0.08, Math.min(0.35, (outlineTintPercent || 18) / 100));
  const tintedSvg = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" shape-rendering="geometricPrecision">`,
    `<rect width="${w}" height="${h}" fill="#FCFBF8"/>`,
    `<g id="pbn-tint-layer" opacity="${clampedTint.toFixed(2)}">`,
    `<rect width="${w}" height="${h}" fill="${palette[0]?.hex ?? '#FCFBF8'}"/>`,
    fillMarkup,
    `</g>`,
    outlinePathEl,
    labelsMarkup,
    innerEdgeBorder,
    `</svg>`
  ].join('');

  // 3. Full opaque vector COLOUR PREVIEW SVG
  const colSvg: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" shape-rendering="geometricPrecision">`,
    `<rect width="${w}" height="${h}" fill="${palette[0]?.hex ?? '#FCFBF8'}"/>`,
    fillMarkup
  ];
  if (showColourBorders && outlineD) {
    colSvg.push(
      `<path fill="none" stroke="rgba(25,30,28,0.16)" stroke-width="${strokeW}" stroke-linecap="round" stroke-linejoin="round" d="${outlineD}"/>`
    );
  }
  colSvg.push(`</svg>`);

  const elapsedMs = Math.round(performance.now() - t0);

  return {
    jobId: req.jobId,
    width: w,
    height: h,
    colourSvgString: colSvg.join(''),
    svgString: plainSvg,
    tintedSvgString: tintedSvg,
    palette,
    labels,
    pathCount,
    regionCount: finalFacets.length,
    elapsedMs,
    paletteMatch
  };
}

/** Instant <1ms tint opacity updater (avoids re-running K-means when tweaking 10-30%). */
export function updateTintedSvgOpacity(tintedSvg: string, tintPercent: number): string {
  const clamped = Math.max(0.08, Math.min(0.35, tintPercent / 100)).toFixed(2);
  return tintedSvg.replace(/id="pbn-tint-layer" opacity="[0-9.]+"/, `id="pbn-tint-layer" opacity="${clamped}"`);
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export interface PhysicalSheetLayout {
  outerWidthCm: number;
  outerHeightCm: number;
  innerWidthCm: number;
  innerHeightCm: number;
  outerWidthMm: number;
  outerHeightMm: number;
  innerWidthMm: number;
  innerHeightMm: number;
  leftMm: number;
  rightMm: number;
  topMm: number;
  bottomMm: number;
}

/**
 * Computes exact physical sheet & inner-art margins (in mm) for 70 x 93 cm production sheets:
 *  - Portrait & Landscape: identical 10 mm L/R, 10 mm top, 15 mm compact bottom logo/ID band
 *  - Squares:              12.5 mm L/R, 10 mm top, 15 mm compact bottom band (keeps inner art truly square)
 */
export function computePhysicalSheetLayout(
  outerWidthCm: number,
  outerHeightCm: number
): PhysicalSheetLayout {
  const owMm = Math.round(Math.max(10, outerWidthCm) * 100) / 10;
  const ohMm = Math.round(Math.max(10, outerHeightCm) * 100) / 10;
  let leftMm = 10;
  let rightMm = 10;
  const topMm = 10;
  const bottomMm = 15;

  if (Math.abs(owMm - ohMm) < 0.05) {
    leftMm = 12.5;
    rightMm = 12.5;
  }

  const innerWidthMm = Math.max(40, Math.round((owMm - leftMm - rightMm) * 10) / 10);
  const innerHeightMm = Math.max(40, Math.round((ohMm - topMm - bottomMm) * 10) / 10);

  return {
    outerWidthCm: Math.round(owMm) / 10,
    outerHeightCm: Math.round(ohMm) / 10,
    innerWidthCm: Math.round(innerWidthMm) / 10,
    innerHeightCm: Math.round(innerHeightMm) / 10,
    outerWidthMm: owMm,
    outerHeightMm: ohMm,
    innerWidthMm,
    innerHeightMm,
    leftMm,
    rightMm,
    topMm,
    bottomMm
  };
}

export interface FramedSvgOptions {
  innerSvg: string;
  artWidth: number;
  artHeight: number;
  brandName: string;
  refCode: string;
  logoDataUrl?: string;
  logoAspectRatio?: number;
  logoIncludesWordmark?: boolean;
  customerName?: string;
  widthCm?: number;
  heightCm?: number;
  colours?: number;
  pathCount?: number;
  modeLabel?: string;
  includeTintDisclaimer?: boolean;
  watermarkText?: string;
}

/**
 * Wraps any inner vector PBN SVG with a print-ready double border outline frame,
 * corner alignment/crop ticks, embedded Varnajaalam brand logo, brand name,
 * and unique order-frame ID (e.g. 000001-2230). Outputs exact physical mm dimensions
 * when widthCm/heightCm are supplied so sheets drop 1:1 onto a 70 x 93 cm layout.
 */
export function buildFramedPrintSvg(opts: FramedSvgOptions): string {
  const {
    innerSvg,
    artWidth: aw,
    artHeight: ah,
    brandName,
    refCode,
    logoDataUrl,
    logoAspectRatio,
    logoIncludesWordmark,
    widthCm,
    heightCm
  } = opts;

  const base = Math.max(aw, ah);
  const hasPhysical = Boolean(widthCm && heightCm && widthCm > 0 && heightCm > 0);
  const layout = hasPhysical ? computePhysicalSheetLayout(widthCm!, heightCm!) : null;
  const r1 = (n: number): number => Math.round(n * 10) / 10;

  let padL: number;
  let padR: number;
  let padT: number;
  let bottomH: number;
  let totalW: number;
  let totalH: number;
  let widthAttr: string;
  let heightAttr: string;

  if (layout) {
    const uPerMmX = aw / layout.innerWidthMm;
    const uPerMmY = ah / layout.innerHeightMm;
    padL = r1(layout.leftMm * uPerMmX);
    padR = r1(layout.rightMm * uPerMmX);
    padT = r1(layout.topMm * uPerMmY);
    bottomH = r1(layout.bottomMm * uPerMmY);
    totalW = r1(padL + aw + padR);
    totalH = r1(padT + ah + bottomH);
    widthAttr = `${layout.outerWidthMm}mm`;
    heightAttr = `${layout.outerHeightMm}mm`;
  } else {
    const pad = Math.round(base * 0.055);
    padL = pad;
    padR = pad;
    padT = pad;
    bottomH = Math.round(base * 0.075);
    totalW = aw + pad * 2;
    totalH = ah + pad + bottomH;
    widthAttr = `${totalW}`;
    heightAttr = `${totalH}`;
  }

  // Strip outer <svg ...>...</svg> wrapper to nest cleanly inside <g transform>
  const innerBody = innerSvg
    .replace(/^<svg[^>]*>/i, '')
    .replace(/<\/svg>\s*$/i, '');

  const minSidePad = Math.min(padL, padR, padT);
  const tick = r1(Math.max(4, minSidePad * 0.36));
  const outerInset = r1(Math.max(2, minSidePad * 0.28));
  const matInset = r1(Math.max(2, minSidePad * 0.14));
  const thinSw = Math.max(0.6, base / 1150).toFixed(2);
  const frameSw = Math.max(1.0, base / 640).toFixed(2);

  // Compact bottom footer geometry (exact physical bottom band, smaller logo + unique ID only, no note)
  const divOffset = r1(matInset + Math.max(2.5, bottomH * 0.1));
  const divY = r1(padT + ah + divOffset);
  const bottomTick = r1(Math.max(1.5, Math.min(tick, divOffset - matInset - 1.5)));
  const footerBandH = Math.max(12, r1(totalH - outerInset - divY));
  const titleFs = r1(Math.max(7.5, footerBandH * 0.38));
  const idFs = r1(Math.max(6.8, footerBandH * 0.31));
  const midY = r1(divY + footerBandH * 0.5);

  const parts: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" data-vj-frame="sheet-v4" viewBox="0 0 ${totalW} ${totalH}" width="${widthAttr}" height="${heightAttr}" shape-rendering="geometricPrecision">`,
    `<rect width="${totalW}" height="${totalH}" fill="#F6F5F0"/>`,

    // Outer printable cut / border outline frame
    `<rect x="${outerInset}" y="${outerInset}" width="${r1(totalW - outerInset * 2)}" height="${r1(totalH - outerInset * 2)}" fill="#FFFFFF" stroke="#B7B4A8" stroke-width="${thinSw}"/>`,

    // Subtle double mat outline around the artwork
    `<rect x="${r1(padL - matInset)}" y="${r1(padT - matInset)}" width="${r1(aw + matInset * 2)}" height="${r1(ah + matInset * 2)}" fill="#FCFBF8" stroke="#9AA19D" stroke-width="${thinSw}"/>`,

    // Nested artwork clipped strictly to inner painted canvas boundary
    `<defs><clipPath id="vj-art-clip"><rect x="0" y="0" width="${aw}" height="${ah}"/></clipPath></defs>`,
    `<g transform="translate(${padL}, ${padT})" clip-path="url(#vj-art-clip)">`,
    innerBody,
    `</g>`,

    // Crisp primary canvas outline border frame
    `<rect x="${padL}" y="${padT}" width="${aw}" height="${ah}" fill="none" stroke="#1B2420" stroke-width="${frameSw}"/>`,

    // Four corner registration / cut-guide crop ticks
    `<g stroke="#1E5643" stroke-width="${thinSw}" stroke-linecap="round">`,
    `<line x1="${r1(padL - matInset - tick)}" y1="${padT}" x2="${r1(padL - matInset - 1.5)}" y2="${padT}"/>`,
    `<line x1="${padL}" y1="${r1(padT - matInset - tick)}" x2="${padL}" y2="${r1(padT - matInset - 1.5)}"/>`,
    `<line x1="${r1(padL + aw + matInset + 1.5)}" y1="${padT}" x2="${r1(padL + aw + matInset + tick)}" y2="${padT}"/>`,
    `<line x1="${r1(padL + aw)}" y1="${r1(padT - matInset - tick)}" x2="${r1(padL + aw)}" y2="${r1(padT - matInset - 1.5)}"/>`,
    `<line x1="${r1(padL - matInset - tick)}" y1="${r1(padT + ah)}" x2="${r1(padL - matInset - 1.5)}" y2="${r1(padT + ah)}"/>`,
    `<line x1="${padL}" y1="${r1(padT + ah + matInset + 1.5)}" x2="${padL}" y2="${r1(padT + ah + matInset + bottomTick)}"/>`,
    `<line x1="${r1(padL + aw + matInset + 1.5)}" y1="${r1(padT + ah)}" x2="${r1(padL + aw + matInset + tick)}" y2="${r1(padT + ah)}"/>`,
    `<line x1="${r1(padL + aw)}" y1="${r1(padT + ah + matInset + 1.5)}" x2="${r1(padL + aw)}" y2="${r1(padT + ah + matInset + bottomTick)}"/>`,
    `</g>`
  ];

  // Footer divider line
  parts.push(
    `<line x1="${padL}" y1="${divY}" x2="${r1(padL + aw)}" y2="${divY}" stroke="#E2E0D6" stroke-width="${thinSw}"/>`
  );

  // Varnajaalam brand logo (compact sizing, embedded data URI) + unique ID only (no disclaimer note)
  if (logoDataUrl) {
    const aspect = Math.max(0.5, Math.min(8, logoAspectRatio ?? 3.2));
    const maxW = Math.round(aw * (logoIncludesWordmark ? 0.34 : 0.11));
    let logoH = Math.max(8, r1(footerBandH * (logoIncludesWordmark ? 0.64 : 0.58)));
    let logoW = r1(logoH * aspect);
    if (logoW > maxW) {
      logoW = maxW;
      logoH = Math.max(8, r1(logoW / aspect));
    }
    const ly = r1(divY + (footerBandH - logoH) * 0.5);
    const safeHref = escapeXml(logoDataUrl);
    parts.push(
      `<image x="${padL}" y="${ly}" width="${logoW}" height="${logoH}" href="${safeHref}" xlink:href="${safeHref}" preserveAspectRatio="xMinYMid meet"/>`
    );
    if (!logoIncludesWordmark) {
      const tx = r1(padL + logoW + logoH * 0.32);
      parts.push(
        `<text x="${tx}" y="${midY}" dominant-baseline="central" fill="#1B2420" font-family="'Cinzel Decorative', Georgia, serif" font-size="${titleFs}" font-weight="700">${escapeXml(brandName)}</text>`
      );
    }
  } else {
    // Text-only fallback (old 4-dot geometric mark permanently removed)
    parts.push(
      `<text x="${padL}" y="${midY}" dominant-baseline="central" fill="#1B2420" font-family="'Cinzel Decorative', Georgia, serif" font-size="${titleFs}" font-weight="700">${escapeXml(brandName)}</text>`
    );
  }

  parts.push(
    `<text x="${r1(padL + aw)}" y="${midY}" text-anchor="end" dominant-baseline="central" fill="#1E5643" font-family="ui-monospace, Menlo, monospace" font-size="${idFs}" font-weight="700" letter-spacing="0.5">${escapeXml(refCode)}</text>`
  );

  parts.push(`</svg>`);
  return parts.join('');
}

/** True if a saved framed SVG has legacy logo/note markup or predates the exact-mm sheet-v4 layout. */
export function hasLegacyLogoMarkup(svg: string): boolean {
  return (
    svg.includes('#E79B74') ||
    svg.includes('#F2CC82') ||
    svg.includes('#8CBCA7') ||
    svg.includes('CANVAS PRINT GUIDE') ||
    svg.includes('Note:') ||
    svg.includes('match pots by number') ||
    !svg.includes('href="data:image/') ||
    !svg.includes('data-vj-frame="sheet-v4"')
  );
}

/** Extracts the clipped inner artwork SVG from any previously saved framed print SVG (for lossless re-branding). */
export function extractInnerArtworkFromFramedSvg(
  framedSvg: string
): { innerSvg: string; artWidth: number; artHeight: number } | null {
  const clipMatch = framedSvg.match(
    /<clipPath id="vj-art-clip"><rect x="0" y="0" width="(\d+)" height="(\d+)"\/><\/clipPath>/i
  );
  if (!clipMatch) return null;
  const artWidth = Number(clipMatch[1]);
  const artHeight = Number(clipMatch[2]);
  if (!Number.isFinite(artWidth) || !Number.isFinite(artHeight)) return null;

  const clipAttr = 'clip-path="url(#vj-art-clip)">';
  const startIdx = framedSvg.indexOf(clipAttr);
  if (startIdx === -1) return null;
  const bodyStart = startIdx + clipAttr.length;

  const frameRe = new RegExp(
    `</g>\\s*<rect\\s+x="\\d+(?:\\.\\d+)?"\\s+y="\\d+(?:\\.\\d+)?"\\s+width="${artWidth}"\\s+height="${artHeight}"\\s+fill="none"\\s+stroke="#1B2420"`,
    'i'
  );
  const tailSlice = framedSvg.slice(bodyStart);
  const endMatch = frameRe.exec(tailSlice);
  if (!endMatch) return null;

  const innerBody = tailSlice.slice(0, endMatch.index);
  const innerSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${artWidth} ${artHeight}" width="${artWidth}" height="${artHeight}" shape-rendering="geometricPrecision">${innerBody}</svg>`;
  return { innerSvg, artWidth, artHeight };
}
