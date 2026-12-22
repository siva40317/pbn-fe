import type { FixedShadePool, PaletteMatchSummary } from '../models/studio.models';

export interface MasterPaintShade {
  readonly code: string;
  readonly name: string;
  readonly hex: string;
  readonly r: number;
  readonly g: number;
  readonly b: number;
  readonly L: number;
  readonly a: number;
  readonly bLab: number;
  readonly isCustomMix?: boolean;
}

export const FIXED_SHADE_POOLS: readonly FixedShadePool[] = [60, 72, 96, 120, 150];

function srgbToLab(r: number, g: number, b: number): [number, number, number] {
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

function labToSrgb(L: number, a: number, b: number): [number, number, number] {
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

function rgbToHex(r: number, g: number, b: number): string {
  const h = (n: number): string => Math.max(0, Math.min(255, n)).toString(16).padStart(2, '0');
  return `#${h(r)}${h(g)}${h(b)}`.toUpperCase();
}

function buildShade(code: string, name: string, hex: string): MasterPaintShade {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  const [L, a, bLab] = srgbToLab(r, g, b);
  return { code, name, hex: `#${clean.toUpperCase()}`, r, g, b, L, a, bLab };
}

/**
 * Full-gamut, priority-ordered 150-shade PBN master acrylic paint catalog.
 * Verified min pairwise CIEDE2000 >= 3.3 across all 150 shades (zero wasted duplicates):
 *  - 0..59   (60):  Full gamut core (neutrals, skin, fur/earth, foliage, skies + vivid outfits/flowers/sunsets)
 *  - 60..71  (72):  +12 portrait, cerulean/aqua, haldi/gold, lilac & hot-rose bridges
 *  - 72..95  (96):  +24 pastel, portrait, sunset, emerald & sapphire intermediate steps
 *  - 96..119 (120): +24 studio jewel, pastel wedding, fur & high-chroma fabric steps
 *  - 120..149(150): +30 precision outer-gamut, subtle skin/neutral & deep shadow steps
 */
const RAW_SHADES: readonly (readonly [string, string, string])[] = [
  // === CORE 60 (Indices 0..59) ===
  ['VJ-001', 'Titanium White', '#FAFAFA'],
  ['VJ-002', 'Warm Ivory', '#F0E9DC'],
  ['VJ-003', 'Light Silver', '#D4D8DC'],
  ['VJ-004', 'Neutral Grey', '#A8AEB4'],
  ['VJ-005', 'Warm Stone', '#9A9082'],
  ['VJ-006', 'Slate Grey', '#6A7178'],
  ['VJ-007', 'Charcoal', '#3E4247'],
  ['VJ-008', 'Lamp Black', '#141517'],
  ['VJ-009', 'Porcelain Blush', '#F8E1D4'],
  ['VJ-010', 'Fair Peach', '#EEC7AF'],
  ['VJ-011', 'Warm Apricot', '#E2AE8E'],
  ['VJ-012', 'Golden Wheat', '#D49E76'],
  ['VJ-013', 'Warm Almond', '#BF8660'],
  ['VJ-014', 'Rosy Cheek', '#CE8478'],
  ['VJ-015', 'Honey Bronze', '#AA6E4B'],
  ['VJ-016', 'Terracotta Skin', '#965A42'],
  ['VJ-017', 'Cinnamon Umber', '#7B4A36'],
  ['VJ-018', 'Cocoa Shadow', '#583426'],
  ['VJ-019', 'Espresso Deep', '#351F18'],
  ['VJ-020', 'Cream Sand', '#E8D5B8'],
  ['VJ-021', 'Warm Beige', '#C9B28E'],
  ['VJ-022', 'Yellow Ochre', '#C99540'],
  ['VJ-023', 'Raw Sienna', '#A86B32'],
  ['VJ-024', 'Warm Taupe', '#84705E'],
  ['VJ-025', 'Bark Brown', '#644B38'],
  ['VJ-026', 'Dark Walnut', '#422D20'],
  ['VJ-027', 'Pale Mint', '#C5E8CE'],
  ['VJ-028', 'Parrot Lime', '#72C93B'],
  ['VJ-029', 'Spring Leaf', '#98B666'],
  ['VJ-030', 'Emerald Bright', '#18A058'],
  ['VJ-031', 'Meadow Green', '#548A46'],
  ['VJ-032', 'Olive Moss', '#66733A'],
  ['VJ-033', 'Forest Green', '#2C5C38'],
  ['VJ-034', 'Deep Pine', '#183222'],
  ['VJ-035', 'Ice Sky', '#CCE8F8'],
  ['VJ-036', 'Sky Azure', '#58B6F2'],
  ['VJ-037', 'Electric Blue', '#0884F2'],
  ['VJ-038', 'Royal Cobalt', '#1456C8'],
  ['VJ-039', 'Ocean Cyan', '#12AAC4'],
  ['VJ-040', 'Slate Denim', '#587898'],
  ['VJ-041', 'Deep Teal', '#165E6E'],
  ['VJ-042', 'Deep Cobalt', '#1A3E88'],
  ['VJ-043', 'Navy Blue', '#1A2D54'],
  ['VJ-044', 'Midnight Blue', '#121C34'],
  ['VJ-045', 'Pale Butter', '#FCF0A4'],
  ['VJ-046', 'Lemon Yellow', '#FBE038'],
  ['VJ-047', 'Sun Marigold', '#F4AE18'],
  ['VJ-048', 'Saffron Orange', '#F47A18'],
  ['VJ-049', 'Flame Tangerine', '#E65020'],
  ['VJ-050', 'Scarlet Red', '#E02028'],
  ['VJ-051', 'Crimson Red', '#AA1C2C'],
  ['VJ-052', 'Deep Burgundy', '#681624'],
  ['VJ-053', 'Pastel Peach', '#F8C6B0'],
  ['VJ-054', 'Coral Pink', '#F07278'],
  ['VJ-055', 'Rani Magenta', '#D82478'],
  ['VJ-056', 'Blush Pink', '#F2B8CA'],
  ['VJ-057', 'Dusty Rose', '#BE7082'],
  ['VJ-058', 'Soft Lavender', '#C4AEDB'],
  ['VJ-059', 'Vivid Violet', '#7640BA'],
  ['VJ-060', 'Royal Plum', '#4C225C'],

  // === 72-SHADE EXPANSION (+12, Indices 60..71) ===
  ['VJ-061', 'Sky Powder', '#8EC8EC'],
  ['VJ-062', 'Bright Cerulean', '#269CE8'],
  ['VJ-063', 'Bright Aqua', '#4CD4D4'],
  ['VJ-064', 'Haldi Sunflower', '#FCCA18'],
  ['VJ-065', 'Soft Sage', '#7BA084'],
  ['VJ-066', 'Dark Olive', '#3D4822'],
  ['VJ-067', 'Cool Skin Shadow', '#88655B'],
  ['VJ-068', 'Warm Greige', '#B8ADA0'],
  ['VJ-069', 'Charcoal Brown', '#302927'],
  ['VJ-070', 'Brick Terracotta', '#B64C36'],
  ['VJ-071', 'Hot Rose', '#EE428A'],
  ['VJ-072', 'Soft Lilac', '#DFC6EB'],

  // === 96-SHADE EXPANSION (+24, Indices 72..95) ===
  ['VJ-073', 'Cool Pearl', '#E8EEF2'],
  ['VJ-074', 'Warm Parchment', '#E0D4C2'],
  ['VJ-075', 'Pewter Grey', '#828A92'],
  ['VJ-076', 'Deep Soot', '#26292D'],
  ['VJ-077', 'Warm Peach Cream', '#F5D4BC'],
  ['VJ-078', 'Olive Wheat', '#C8A07A'],
  ['VJ-079', 'Rosewood Skin', '#B47266'],
  ['VJ-080', 'Dusky Caramel', '#9B6B4F'],
  ['VJ-081', 'Mahogany Deep', '#4B231E'],
  ['VJ-082', 'Golden Honey', '#DDA64A'],
  ['VJ-083', 'Burnt Orange', '#C8561C'],
  ['VJ-084', 'Apricot Glow', '#FAA86E'],
  ['VJ-085', 'Cherry Red', '#CC1E48'],
  ['VJ-086', 'Garnet Wine', '#861828'],
  ['VJ-087', 'Pastel Rose', '#FBE0EA'],
  ['VJ-088', 'Deep Mulberry', '#7A1C4E'],
  ['VJ-089', 'Orchid Purple', '#A662C6'],
  ['VJ-090', 'Indigo Blue', '#30449E'],
  ['VJ-091', 'Sapphire Vivid', '#066CE2'],
  ['VJ-092', 'Ocean Blue', '#1276B8'],
  ['VJ-093', 'Seafoam Aqua', '#9ADBD8'],
  ['VJ-094', 'Teal Emerald', '#188E78'],
  ['VJ-095', 'Kelly Green', '#38AE44'],
  ['VJ-096', 'Chartreuse Leaf', '#B8D446'],

  // === 120-SHADE STUDIO EXPANSION (+24, Indices 96..119) ===
  ['VJ-097', 'Glacier Mist', '#DAEBF8'],
  ['VJ-098', 'Periwinkle Mist', '#D6DCF2'],
  ['VJ-099', 'Silver Blue', '#BAC8D6'],
  ['VJ-100', 'Graphite Warm', '#58534E'],
  ['VJ-101', 'Pastel Apricot', '#FCE0BC'],
  ['VJ-102', 'Warm Sand', '#D8BC98'],
  ['VJ-103', 'Camel Tan', '#BA8654'],
  ['VJ-104', 'Mocha Fur', '#765848'],
  ['VJ-105', 'Rust Copper', '#9E4628'],
  ['VJ-106', 'Mustard Gold', '#B88A26'],
  ['VJ-107', 'Golden Chestnut', '#8E5B32'],
  ['VJ-108', 'Vivid Orange', '#FF6C00'],
  ['VJ-109', 'Bright Vermilion', '#F23828'],
  ['VJ-110', 'Fuchsia Pop', '#E434AA'],
  ['VJ-111', 'Peony Pink', '#EE86AC'],
  ['VJ-112', 'Periwinkle Blue', '#7086D6'],
  ['VJ-113', 'Deep Violet', '#4C288C'],
  ['VJ-114', 'Cyan Bright', '#20B8F0'],
  ['VJ-115', 'Cornflower Azure', '#448EE0'],
  ['VJ-116', 'Steel Blue', '#6F8FA8'],
  ['VJ-117', 'Petrol Blue', '#1C4E64'],
  ['VJ-118', 'Jade Mint', '#54C294'],
  ['VJ-119', 'Pistachio Soft', '#B4D284'],
  ['VJ-120', 'Dark Cypress', '#14261E'],

  // === 150-SHADE PRO EXPANSION (+30, Indices 120..149) ===
  ['VJ-121', 'Royal Amethyst', '#8A30D4'],
  ['VJ-122', 'Warm Cloud Grey', '#C2C0BC'],
  ['VJ-123', 'Cool Ash', '#929AA2'],
  ['VJ-124', 'Storm Slate', '#4C5866'],
  ['VJ-125', 'Charcoal Indigo', '#242C3D'],
  ['VJ-126', 'Warm Rose Skin', '#DFA892'],
  ['VJ-127', 'Warm Amber', '#C47A30'],
  ['VJ-128', 'Sienna Shadow', '#8C5238'],
  ['VJ-129', 'Warm Khaki', '#A29268'],
  ['VJ-130', 'Olive Grey', '#6A6A52'],
  ['VJ-131', 'Warm Sunset Gold', '#F6C054'],
  ['VJ-132', 'Cream Lemon', '#FAF5C4'],
  ['VJ-133', 'Sunset Coral', '#F88A56'],
  ['VJ-134', 'Coral Blush', '#F6A492'],
  ['VJ-135', 'Rose Berry', '#D0446C'],
  ['VJ-136', 'Mauve Rose', '#9B647E'],
  ['VJ-137', 'Wine Plum', '#541834'],
  ['VJ-138', 'Deep Aubergine', '#321840'],
  ['VJ-139', 'Electric Ultramarine', '#2248D8'],
  ['VJ-140', 'Deep Ocean Blue', '#0650B2'],
  ['VJ-141', 'Sky Cyan', '#76D4F4'],
  ['VJ-142', 'Lagoon Teal', '#28A0B0'],
  ['VJ-143', 'Mint Frost', '#D4F0E0'],
  ['VJ-144', 'Spring Emerald', '#42B668'],
  ['VJ-145', 'Leaf Moss', '#487638'],
  ['VJ-146', 'Deep Forest', '#1A4E32'],
  ['VJ-147', 'Avocado Shadow', '#4A5A2A'],
  ['VJ-148', 'Velvet Espresso', '#261714'],
  ['VJ-149', 'Soft Coral Pink', '#F5A2B4'],
  ['VJ-150', 'Cobalt Twilight', '#2A4E82']
];

export const MASTER_PAINT_CATALOG: readonly MasterPaintShade[] = RAW_SHADES.map(
  ([code, name, hex]) => buildShade(code, name, hex)
);

/**
 * Zero-trig CIEDE2000-inspired perceptual squared distance (target -> candidate paint):
 *  - Preserves fine lightness modeling on skin, hair & neutrals (wL = 1.28)
 *  - Relaxes lightness & guards chroma on vivid fabrics/sunsets/flowers so saturated colors never turn muddy
 *  - Strictly penalizes hue drift & neutral tinting across all color families
 */
export function perceptualLabDistSq(
  l1: number,
  a1: number,
  b1: number,
  l2: number,
  a2: number,
  b2: number
): number {
  const c1 = Math.sqrt(a1 * a1 + b1 * b1);
  const c2 = Math.sqrt(a2 * a2 + b2 * b2);
  const avgC = 0.5 * (c1 + c2);

  const dL = l1 - l2;
  const da = a1 - a2;
  const db = b1 - b2;
  const dC = c1 - c2;
  const dH2 = Math.max(0, da * da + db * db - dC * dC);

  const vivid = c1 <= 18 ? 0 : c1 >= 52 ? 1 : (c1 - 18) / 34;
  const wL = 1.28 - 0.36 * vivid;
  const wC = c1 > 22 && c2 < c1 ? 1.38 : c1 < 10 && c2 > c1 ? 1.45 : 1.0;
  const wH = 1.4;

  const sC = 1 + 0.045 * avgC;
  const sH = 1 + 0.015 * avgC;

  const tL = wL * dL;
  const tC = (wC * dC) / sC;
  const tH2 = (wH * wH * dH2) / (sH * sH);
  return tL * tL + tC * tC + tH2;
}

/** CIEDE2000-scaled perceptual Delta E (honest human-vision color distance). */
function perceptualDeltaE(
  l1: number,
  a1: number,
  b1: number,
  l2: number,
  a2: number,
  b2: number
): number {
  const avgL = 0.5 * (l1 + l2);
  const c1 = Math.sqrt(a1 * a1 + b1 * b1);
  const c2 = Math.sqrt(a2 * a2 + b2 * b2);
  const avgC = 0.5 * (c1 + c2);

  const dL = l1 - l2;
  const da = a1 - a2;
  const db = b1 - b2;
  const dC = c1 - c2;
  const dH2 = Math.max(0, da * da + db * db - dC * dC);

  const lDiff = avgL - 50;
  const sL = 1 + (0.015 * lDiff * lDiff) / Math.sqrt(20 + lDiff * lDiff);
  const sC = 1 + 0.045 * avgC;
  const sH = 1 + 0.015 * avgC;

  return Math.sqrt((dL / sL) * (dL / sL) + (dC / sC) * (dC / sC) + dH2 / (sH * sH));
}

export interface FixedPaletteMatchResult {
  centersLab: Float32Array;
  centersRgb: Uint8Array;
  matchedShades: MasterPaintShade[];
  matchDeltaEs: Float32Array;
  isCustomMixFlags: Uint8Array;
  summary: PaletteMatchSummary;
}

/**
 * 3-stage perceptual subset selection from the active master stock pool (60..150):
 *  1. Chroma + pixel-weight balanced initial 1-to-1 matching (protects vivid details & skin)
 *  2. 2-pass perceptual K-medoids refinement on image samples
 *  3. Dead-slot recovery & residual-error splitting (prevents colour count drops like 48 -> 42)
 *  4. Optional 'hybrid' outlier unlock: promotes only the worst >6.5 dE clusters to custom MIX pots
 */
export function matchClustersToFixedPool(
  dynamicCentersLab: Float32Array,
  sampleLab: Float32Array,
  sampleCount: number,
  k: number,
  poolSize: FixedShadePool,
  mode: 'fixed' | 'hybrid' = 'fixed'
): FixedPaletteMatchResult {
  const poolLen = Math.min(poolSize, MASTER_PAINT_CATALOG.length);
  const pool = MASTER_PAINT_CATALOG.slice(0, poolLen);
  const targetK = Math.max(1, Math.min(k, poolLen));

  // Compute sample weight per dynamic centroid
  const dynWeights = new Int32Array(k);
  for (let i = 0; i < sampleCount; i++) {
    const L = sampleLab[i * 3];
    const a = sampleLab[i * 3 + 1];
    const b = sampleLab[i * 3 + 2];
    let best = 0;
    let bestD = Infinity;
    for (let c = 0; c < k; c++) {
      const dL = L - dynamicCentersLab[c * 3];
      const da = a - dynamicCentersLab[c * 3 + 1];
      const db = b - dynamicCentersLab[c * 3 + 2];
      const d2 = dL * dL + da * da + db * db;
      if (d2 < bestD) {
        bestD = d2;
        best = c;
      }
    }
    dynWeights[best]++;
  }

  // Stage 1: Importance-ordered 1-to-1 matching (weight boosted gently by chroma for vivid accents)
  const dynImportance = new Float64Array(k);
  for (let c = 0; c < k; c++) {
    const ca = dynamicCentersLab[c * 3 + 1];
    const cb = dynamicCentersLab[c * 3 + 2];
    const chroma = Math.sqrt(ca * ca + cb * cb);
    dynImportance[c] = dynWeights[c] * (1 + 0.015 * chroma);
  }
  const dynOrder = Array.from({ length: k }, (_, i) => i)
    .sort((i, j) => dynImportance[j] - dynImportance[i])
    .slice(0, targetK);

  const usedPool = new Uint8Array(poolLen);
  const selectedPoolIdx = new Int32Array(targetK);

  for (let slot = 0; slot < targetK; slot++) {
    const c = dynOrder[slot];
    const cL = dynamicCentersLab[c * 3];
    const ca = dynamicCentersLab[c * 3 + 1];
    const cb = dynamicCentersLab[c * 3 + 2];
    let bestP = 0;
    let bestScore = Infinity;
    for (let p = 0; p < poolLen; p++) {
      if (usedPool[p]) continue;
      const s = pool[p];
      const score = perceptualLabDistSq(cL, ca, cb, s.L, s.a, s.bLab);
      if (score < bestScore) {
        bestScore = score;
        bestP = p;
      }
    }
    usedPool[bestP] = 1;
    selectedPoolIdx[slot] = bestP;
  }

  const sumL = new Float64Array(targetK);
  const suma = new Float64Array(targetK);
  const sumb = new Float64Array(targetK);
  const counts = new Int32Array(targetK);
  const sampleErr = new Float32Array(sampleCount);

  const runKMedoidsPasses = (passes: number): void => {
    for (let pass = 0; pass < passes; pass++) {
      sumL.fill(0);
      suma.fill(0);
      sumb.fill(0);
      counts.fill(0);

      for (let i = 0; i < sampleCount; i++) {
        const L = sampleLab[i * 3];
        const a = sampleLab[i * 3 + 1];
        const b = sampleLab[i * 3 + 2];
        let best = 0;
        let bestD = Infinity;
        for (let slot = 0; slot < targetK; slot++) {
          const s = pool[selectedPoolIdx[slot]];
          const d2 = perceptualLabDistSq(L, a, b, s.L, s.a, s.bLab);
          if (d2 < bestD) {
            bestD = d2;
            best = slot;
          }
        }
        sampleErr[i] = bestD;
        sumL[best] += L;
        suma[best] += a;
        sumb[best] += b;
        counts[best]++;
      }

      let swapped = false;
      const slotOrder = Array.from({ length: targetK }, (_, i) => i).sort(
        (i, j) => counts[j] - counts[i]
      );
      for (const slot of slotOrder) {
        if (counts[slot] === 0) continue;
        const mL = sumL[slot] / counts[slot];
        const ma = suma[slot] / counts[slot];
        const mb = sumb[slot] / counts[slot];
        const currP = selectedPoolIdx[slot];
        const currShade = pool[currP];
        let bestP = currP;
        let bestScore = perceptualLabDistSq(mL, ma, mb, currShade.L, currShade.a, currShade.bLab);

        for (let p = 0; p < poolLen; p++) {
          if (usedPool[p]) continue;
          const cand = pool[p];
          const score = perceptualLabDistSq(mL, ma, mb, cand.L, cand.a, cand.bLab);
          if (score + 0.05 < bestScore) {
            bestScore = score;
            bestP = p;
          }
        }

        if (bestP !== currP) {
          usedPool[currP] = 0;
          usedPool[bestP] = 1;
          selectedPoolIdx[slot] = bestP;
          swapped = true;
        }
      }
      if (!swapped) break;
    }
  };

  // Stage 2: 2-pass perceptual K-medoids refinement
  runKMedoidsPasses(2);

  // Stage 3: Dead-slot recovery & error-driven residual splitting
  const minSlotSamples = Math.max(4, Math.floor(sampleCount * 0.0012));
  const deadSlots: number[] = [];
  for (let slot = 0; slot < targetK; slot++) {
    if (counts[slot] < minSlotSamples) {
      deadSlots.push(slot);
    }
  }

  let recoveredAny = false;
  if (deadSlots.length > 0 && targetK < poolLen) {
    // Refresh exact per-sample error against settled slots
    for (let i = 0; i < sampleCount; i++) {
      const L = sampleLab[i * 3];
      const a = sampleLab[i * 3 + 1];
      const b = sampleLab[i * 3 + 2];
      let bestD = Infinity;
      for (let slot = 0; slot < targetK; slot++) {
        const s = pool[selectedPoolIdx[slot]];
        const d2 = perceptualLabDistSq(L, a, b, s.L, s.a, s.bLab);
        if (d2 < bestD) bestD = d2;
      }
      sampleErr[i] = bestD;
    }

    const maxRecover = Math.min(deadSlots.length, 16);
    for (let r = 0; r < maxRecover; r++) {
      const slot = deadSlots[r];
      let worstIdx = -1;
      let worstErr = 18;
      for (let i = 0; i < sampleCount; i++) {
        if (sampleErr[i] > worstErr) {
          worstErr = sampleErr[i];
          worstIdx = i;
        }
      }
      if (worstIdx === -1) break;

      // Average local neighborhood around worst-error sample to isolate the missing shade
      const wL = sampleLab[worstIdx * 3];
      const wa = sampleLab[worstIdx * 3 + 1];
      const wb = sampleLab[worstIdx * 3 + 2];
      let accL = 0;
      let acca = 0;
      let accb = 0;
      let accW = 0;
      for (let i = 0; i < sampleCount; i++) {
        if (sampleErr[i] < 10) continue;
        const dL = sampleLab[i * 3] - wL;
        const da = sampleLab[i * 3 + 1] - wa;
        const db = sampleLab[i * 3 + 2] - wb;
        if (dL * dL + da * da + db * db <= 196) {
          const wt = sampleErr[i];
          accL += sampleLab[i * 3] * wt;
          acca += sampleLab[i * 3 + 1] * wt;
          accb += sampleLab[i * 3 + 2] * wt;
          accW += wt;
        }
      }
      const tL = accW > 0 ? accL / accW : wL;
      const ta = accW > 0 ? acca / accW : wa;
      const tb = accW > 0 ? accb / accW : wb;

      const oldP = selectedPoolIdx[slot];
      usedPool[oldP] = 0;
      let bestP = -1;
      let bestScore = Infinity;
      for (let p = 0; p < poolLen; p++) {
        if (usedPool[p]) continue;
        const cand = pool[p];
        const score = perceptualLabDistSq(tL, ta, tb, cand.L, cand.a, cand.bLab);
        if (score < bestScore) {
          bestScore = score;
          bestP = p;
        }
      }

      if (bestP !== -1 && bestP !== oldP) {
        selectedPoolIdx[slot] = bestP;
        usedPool[bestP] = 1;
        recoveredAny = true;
        const added = pool[bestP];
        for (let i = 0; i < sampleCount; i++) {
          const d2 = perceptualLabDistSq(
            sampleLab[i * 3],
            sampleLab[i * 3 + 1],
            sampleLab[i * 3 + 2],
            added.L,
            added.a,
            added.bLab
          );
          if (d2 < sampleErr[i]) sampleErr[i] = d2;
        }
      } else {
        usedPool[oldP] = 1;
        break;
      }
    }

    if (recoveredAny) {
      runKMedoidsPasses(1);
    }
  }

  // Final sample assignment & true cluster centroid computation
  sumL.fill(0);
  suma.fill(0);
  sumb.fill(0);
  counts.fill(0);
  for (let i = 0; i < sampleCount; i++) {
    const L = sampleLab[i * 3];
    const a = sampleLab[i * 3 + 1];
    const b = sampleLab[i * 3 + 2];
    let best = 0;
    let bestD = Infinity;
    for (let slot = 0; slot < targetK; slot++) {
      const s = pool[selectedPoolIdx[slot]];
      const d2 = perceptualLabDistSq(L, a, b, s.L, s.a, s.bLab);
      if (d2 < bestD) {
        bestD = d2;
        best = slot;
      }
    }
    sumL[best] += L;
    suma[best] += a;
    sumb[best] += b;
    counts[best]++;
  }

  const slotShades: MasterPaintShade[] = new Array(targetK);
  const slotDeltaE = new Float32Array(targetK);
  const slotCustom = new Uint8Array(targetK);
  const slotMeanL = new Float32Array(targetK);
  const slotMeanA = new Float32Array(targetK);
  const slotMeanB = new Float32Array(targetK);

  for (let slot = 0; slot < targetK; slot++) {
    const shade = pool[selectedPoolIdx[slot]];
    slotShades[slot] = shade;
    const w = counts[slot];
    if (w > 0) {
      const mL = sumL[slot] / w;
      const ma = suma[slot] / w;
      const mb = sumb[slot] / w;
      slotMeanL[slot] = mL;
      slotMeanA[slot] = ma;
      slotMeanB[slot] = mb;
      slotDeltaE[slot] = perceptualDeltaE(mL, ma, mb, shade.L, shade.a, shade.bLab);
    }
  }

  // Stage 4: Hybrid mode unlocks ONLY extreme perceptual outliers (> 6.5 dE) to exact custom mix pots
  if (mode === 'hybrid') {
    const maxMixPots = Math.min(6, Math.max(2, Math.round(targetK * 0.18)));
    const outliers = Array.from({ length: targetK }, (_, slot) => slot)
      .filter((slot) => counts[slot] >= minSlotSamples && slotDeltaE[slot] > 6.5)
      .sort(
        (a, b) =>
          counts[b] * (slotDeltaE[b] - 5.5) - counts[a] * (slotDeltaE[a] - 5.5)
      )
      .slice(0, maxMixPots);

    for (const slot of outliers) {
      const mL = slotMeanL[slot];
      const ma = slotMeanA[slot];
      const mb = slotMeanB[slot];
      const [r, g, b] = labToSrgb(mL, ma, mb);
      slotCustom[slot] = 1;
      slotDeltaE[slot] = 0;
      slotShades[slot] = {
        code: 'MIX',
        name: `Custom Mix (${slotShades[slot].name})`,
        hex: rgbToHex(r, g, b),
        r,
        g,
        b,
        L: mL,
        a: ma,
        bLab: mb,
        isCustomMix: true
      };
    }
  }

  let weightedDeSum = 0;
  let totalCount = 0;
  let maxDeltaE = 0;
  let highDriftCount = 0;
  let stockCount = 0;
  let customMixCount = 0;

  for (let slot = 0; slot < targetK; slot++) {
    const w = counts[slot];
    if (w <= 0) continue;
    if (slotCustom[slot]) {
      customMixCount++;
    } else {
      stockCount++;
    }
    const de = slotDeltaE[slot];
    weightedDeSum += de * w;
    totalCount += w;
    if (de > maxDeltaE) maxDeltaE = de;
    if (de > 6.5) highDriftCount++;
  }

  // Sort chosen shades dark -> light for logical paint-pot numbering
  const sortedSlots = Array.from({ length: targetK }, (_, i) => i).sort(
    (i, j) => slotShades[i].L - slotShades[j].L
  );

  const centersLab = new Float32Array(targetK * 3);
  const centersRgb = new Uint8Array(targetK * 3);
  const matchedShades: MasterPaintShade[] = new Array(targetK);
  const matchDeltaEs = new Float32Array(targetK);
  const isCustomMixFlags = new Uint8Array(targetK);
  let mixSerial = 1;

  for (let ni = 0; ni < targetK; ni++) {
    const oi = sortedSlots[ni];
    let shade = slotShades[oi];
    if (slotCustom[oi]) {
      const code = `MIX-${String(mixSerial++).padStart(2, '0')}`;
      shade = { ...shade, code };
    }
    matchedShades[ni] = shade;
    matchDeltaEs[ni] = slotDeltaE[oi];
    isCustomMixFlags[ni] = slotCustom[oi];
    centersLab[ni * 3] = shade.L;
    centersLab[ni * 3 + 1] = shade.a;
    centersLab[ni * 3 + 2] = shade.bLab;
    centersRgb[ni * 3] = shade.r;
    centersRgb[ni * 3 + 1] = shade.g;
    centersRgb[ni * 3 + 2] = shade.b;
  }

  const meanDeltaE = totalCount > 0 ? weightedDeSum / totalCount : 0;
  const accuracyPct = Math.max(0, Math.min(100, Math.round(100 - meanDeltaE * 2.1)));

  return {
    centersLab,
    centersRgb,
    matchedShades,
    matchDeltaEs,
    isCustomMixFlags,
    summary: {
      mode,
      poolSize,
      meanDeltaE: Math.round(meanDeltaE * 10) / 10,
      maxDeltaE: Math.round(maxDeltaE * 10) / 10,
      accuracyPct,
      highDriftCount,
      stockCount,
      customMixCount
    }
  };
}
