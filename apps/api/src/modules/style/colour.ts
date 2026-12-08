import type { ColourFamily, MeasuredColour, MetalTone } from '@zewarhub/contracts';
import sharp from 'sharp';

/**
 * Colour measured from pixels, not guessed. Photos are shrunk to about 160 px a side, the
 * background is removed, and the rest is clustered in CIELAB, where distances follow what people
 * see. CIEDE2000 compares colours, as outfit matching (M15) will.
 */

export type Lab = [number, number, number];

const SIDE = 160;
const CLUSTERS = 6;
const ITERATIONS = 12;
/** Clusters closer than this are one colour to the eye. */
const MERGE_DE = 7;
/** Colours covering less of the piece than this are noise, not a feature. */
const MIN_SHARE = 0.03;
/** A pixel this close to the background colour is background. */
const BACKGROUND_DE = 10;

function linear(channel: number): number {
  const c = channel / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

function gamma(c: number): number {
  const v = c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055;
  return Math.round(Math.min(1, Math.max(0, v)) * 255);
}

const XN = 0.95047;
const YN = 1;
const ZN = 1.08883;
const EPSILON = 216 / 24389;
const KAPPA = 24389 / 27;

/** sRGB (0 to 255) to CIELAB under D65. */
export function rgbToLab(r: number, g: number, b: number): Lab {
  const R = linear(r);
  const G = linear(g);
  const B = linear(b);
  const x = (0.4124564 * R + 0.3575761 * G + 0.1804375 * B) / XN;
  const y = (0.2126729 * R + 0.7151522 * G + 0.072175 * B) / YN;
  const z = (0.0193339 * R + 0.119192 * G + 0.9503041 * B) / ZN;
  const f = (t: number) => (t > EPSILON ? Math.cbrt(t) : (KAPPA * t + 16) / 116);
  const fx = f(x);
  const fy = f(y);
  const fz = f(z);
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}

export function labToHex([L, a, b]: Lab): string {
  const fy = (L + 16) / 116;
  const fx = fy + a / 500;
  const fz = fy - b / 200;
  const inv = (t: number) => (t ** 3 > EPSILON ? t ** 3 : (116 * t - 16) / KAPPA);
  const x = inv(fx) * XN;
  const y = (L > KAPPA * EPSILON ? fy ** 3 : L / KAPPA) * YN;
  const z = inv(fz) * ZN;
  const R = 3.2404542 * x - 1.5371385 * y - 0.4985314 * z;
  const G = -0.969266 * x + 1.8760108 * y + 0.041556 * z;
  const B = 0.0556434 * x - 0.2040259 * y + 1.0572252 * z;
  return `#${[R, G, B].map((c) => gamma(c).toString(16).padStart(2, '0')).join('')}`;
}

export function hexToLab(hex: string): Lab {
  const n = Number.parseInt(hex.slice(1), 16);
  return rgbToLab((n >> 16) & 255, (n >> 8) & 255, n & 255);
}

const rad = (deg: number) => (deg * Math.PI) / 180;
const deg = (r: number) => (r * 180) / Math.PI;

/** CIEDE2000 colour difference (Sharma, Wu and Dalal, 2005). About 2.3 is just noticeable. */
export function deltaE2000([L1, a1, b1]: Lab, [L2, a2, b2]: Lab): number {
  const C1 = Math.hypot(a1, b1);
  const C2 = Math.hypot(a2, b2);
  const Cbar = (C1 + C2) / 2;
  const G = 0.5 * (1 - Math.sqrt(Cbar ** 7 / (Cbar ** 7 + 25 ** 7)));
  const a1p = (1 + G) * a1;
  const a2p = (1 + G) * a2;
  const C1p = Math.hypot(a1p, b1);
  const C2p = Math.hypot(a2p, b2);
  const hue = (a: number, b: number) => {
    if (a === 0 && b === 0) return 0;
    const h = deg(Math.atan2(b, a));
    return h >= 0 ? h : h + 360;
  };
  const h1p = hue(a1p, b1);
  const h2p = hue(a2p, b2);

  const dLp = L2 - L1;
  const dCp = C2p - C1p;
  let dhp = 0;
  if (C1p * C2p !== 0) {
    dhp = h2p - h1p;
    if (dhp > 180) dhp -= 360;
    else if (dhp < -180) dhp += 360;
  }
  const dHp = 2 * Math.sqrt(C1p * C2p) * Math.sin(rad(dhp / 2));

  const Lbarp = (L1 + L2) / 2;
  const Cbarp = (C1p + C2p) / 2;
  let hbarp = h1p + h2p;
  if (C1p * C2p !== 0) {
    if (Math.abs(h1p - h2p) <= 180) hbarp = (h1p + h2p) / 2;
    else hbarp = h1p + h2p < 360 ? (h1p + h2p + 360) / 2 : (h1p + h2p - 360) / 2;
  }
  const T =
    1 -
    0.17 * Math.cos(rad(hbarp - 30)) +
    0.24 * Math.cos(rad(2 * hbarp)) +
    0.32 * Math.cos(rad(3 * hbarp + 6)) -
    0.2 * Math.cos(rad(4 * hbarp - 63));
  const dTheta = 30 * Math.exp(-(((hbarp - 275) / 25) ** 2));
  const RC = 2 * Math.sqrt(Cbarp ** 7 / (Cbarp ** 7 + 25 ** 7));
  const SL = 1 + (0.015 * (Lbarp - 50) ** 2) / Math.sqrt(20 + (Lbarp - 50) ** 2);
  const SC = 1 + 0.045 * Cbarp;
  const SH = 1 + 0.015 * Cbarp * T;
  const RT = -Math.sin(rad(2 * dTheta)) * RC;
  return Math.sqrt(
    (dLp / SL) ** 2 + (dCp / SC) ** 2 + (dHp / SH) ** 2 + RT * (dCp / SC) * (dHp / SH),
  );
}

/** Reference points for the chromatic families. Neutrals and metals are decided by rule first. */
const CHROMATIC: [ColourFamily, Lab][] = (
  [
    ['RED', [200, 30, 45]],
    ['MAROON', [120, 20, 40]],
    ['PINK', [230, 120, 165]],
    ['ORANGE', [235, 130, 40]],
    ['YELLOW', [240, 210, 50]],
    ['GREEN', [30, 140, 70]],
    ['TEAL', [0, 128, 128]],
    ['BLUE', [40, 90, 200]],
    ['NAVY', [25, 35, 95]],
    ['PURPLE', [120, 50, 150]],
    ['BROWN', [115, 70, 40]],
  ] as const
).map(([family, [r, g, b]]) => [family, rgbToLab(r, g, b)]);

/** Names a colour, and says whether it looks like metal rather than a stone or enamel. */
export function classify([L, a, b]: Lab): { family: ColourFamily; metallic: boolean } {
  const chroma = Math.hypot(a, b);
  const hue = (deg(Math.atan2(b, a)) + 360) % 360;
  // Gold, brass and gold plating: a warm yellow of moderate strength.
  if (hue >= 65 && hue <= 98 && chroma >= 14 && chroma <= 72 && L >= 40 && L <= 88) {
    return { family: 'GOLD', metallic: true };
  }
  if (chroma < 9) {
    if (L >= 88) return { family: 'WHITE', metallic: false };
    if (L >= 58) return { family: 'SILVER', metallic: true };
    if (L >= 28) return { family: 'GREY', metallic: true };
    return { family: 'BLACK', metallic: false };
  }
  let best: ColourFamily = 'RED';
  let bestDe = Number.POSITIVE_INFINITY;
  for (const [family, ref] of CHROMATIC) {
    const de = deltaE2000([L, a, b], ref);
    if (de < bestDe) {
      bestDe = de;
      best = family;
    }
  }
  return { family: best, metallic: false };
}

interface Cluster {
  lab: Lab;
  count: number;
}

/** k-means in Lab, started from spread-out points chosen deterministically, so reruns agree. */
export function cluster(pixels: Lab[], k = CLUSTERS): Cluster[] {
  if (pixels.length === 0) return [];
  const mean: Lab = [0, 0, 0];
  for (const p of pixels) for (let i = 0; i < 3; i++) mean[i] = (mean[i] ?? 0) + (p[i] ?? 0);
  const centres: Lab[] = [mean.map((v) => v / pixels.length) as Lab];
  const dist2 = (p: Lab, c: Lab) => (p[0] - c[0]) ** 2 + (p[1] - c[1]) ** 2 + (p[2] - c[2]) ** 2;
  while (centres.length < Math.min(k, pixels.length)) {
    let far = pixels[0] as Lab;
    let farD = -1;
    for (const p of pixels) {
      const d = Math.min(...centres.map((c) => dist2(p, c)));
      if (d > farD) {
        farD = d;
        far = p;
      }
    }
    if (farD <= 0) break;
    centres.push([...far]);
  }
  const assign = new Uint8Array(pixels.length);
  for (let iter = 0; iter < ITERATIONS; iter++) {
    const sums = centres.map(() => [0, 0, 0, 0]);
    pixels.forEach((p, i) => {
      let best = 0;
      let bestD = Number.POSITIVE_INFINITY;
      centres.forEach((c, j) => {
        const d = dist2(p, c);
        if (d < bestD) {
          bestD = d;
          best = j;
        }
      });
      assign[i] = best;
      const s = sums[best] as number[];
      s[0] = (s[0] ?? 0) + p[0];
      s[1] = (s[1] ?? 0) + p[1];
      s[2] = (s[2] ?? 0) + p[2];
      s[3] = (s[3] ?? 0) + 1;
    });
    sums.forEach((s, j) => {
      const n = s[3] ?? 0;
      if (n > 0) centres[j] = [(s[0] ?? 0) / n, (s[1] ?? 0) / n, (s[2] ?? 0) / n];
    });
  }
  const counts = centres.map(() => 0);
  for (const j of assign) counts[j] = (counts[j] ?? 0) + 1;
  return centres
    .map((lab, j) => ({ lab, count: counts[j] ?? 0 }))
    .filter((c) => c.count > 0)
    .sort((x, y) => y.count - x.count);
}

/** Joins clusters the eye can't tell apart, weighting by size. */
function merge(clusters: Cluster[]): Cluster[] {
  const out: Cluster[] = [];
  for (const c of clusters) {
    const near = out.find((o) => deltaE2000(o.lab, c.lab) < MERGE_DE);
    if (!near) {
      out.push({ lab: [...c.lab], count: c.count });
      continue;
    }
    const n = near.count + c.count;
    near.lab = near.lab.map((v, i) => (v * near.count + (c.lab[i] ?? 0) * c.count) / n) as Lab;
    near.count = n;
  }
  return out.sort((x, y) => y.count - x.count);
}

export interface PixelGrid {
  width: number;
  height: number;
  /** RGBA, four bytes a pixel. */
  data: Uint8Array;
}

/**
 * The piece's pixels without the background. Product photos are usually shot on a plain
 * background, which shows at the edges; pixels close to the edge colour are dropped. When the edges
 * are busy (a piece worn or on a styled set), only the middle of the frame is kept.
 */
export function foreground(grid: PixelGrid): Lab[] {
  const { width, height, data } = grid;
  const at = (x: number, y: number): Lab | null => {
    const i = (y * width + x) * 4;
    if ((data[i + 3] ?? 0) < 128) return null; // transparent: background in a cut-out
    return rgbToLab(data[i] ?? 0, data[i + 1] ?? 0, data[i + 2] ?? 0);
  };
  const edge: Lab[] = [];
  for (let x = 0; x < width; x++) {
    for (const y of [0, 1, height - 2, height - 1]) {
      const p = y >= 0 && y < height ? at(x, y) : null;
      if (p) edge.push(p);
    }
  }
  for (let y = 2; y < height - 2; y++) {
    for (const x of [0, 1, width - 2, width - 1]) {
      const p = x >= 0 && x < width ? at(x, y) : null;
      if (p) edge.push(p);
    }
  }
  const background = edge.length > 0 ? (cluster(edge, 3)[0]?.lab ?? null) : null;
  const plain =
    background !== null &&
    edge.filter((p) => deltaE2000(p, background) < BACKGROUND_DE).length >= 0.7 * edge.length;

  const pixels: Lab[] = [];
  const [x0, x1, y0, y1] = plain
    ? [0, width, 0, height]
    : [
        Math.floor(width * 0.2),
        Math.ceil(width * 0.8),
        Math.floor(height * 0.2),
        Math.ceil(height * 0.8),
      ];
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const p = at(x, y);
      if (!p) continue;
      if (plain && deltaE2000(p, background) < BACKGROUND_DE) continue;
      pixels.push(p);
    }
  }
  return pixels;
}

const round1 = (v: number) => Math.round(v * 10) / 10;

/** The dominant colours of a set of pixels, named, largest first. */
export function dominantColours(pixels: Lab[]): MeasuredColour[] {
  if (pixels.length < 50) return [];
  const total = pixels.length;
  return merge(cluster(pixels))
    .map((c) => ({ ...c, share: c.count / total }))
    .filter((c) => c.share >= MIN_SHARE)
    .map((c) => {
      const lab = c.lab.map(round1) as Lab;
      return {
        lab,
        hex: labToHex(lab),
        ...classify(lab),
        share: Math.round(c.share * 1000) / 1000,
      };
    });
}

/** Decodes a photo to a small RGBA grid, sideways photos turned upright. */
export async function pixelGrid(bytes: Uint8Array): Promise<PixelGrid> {
  const { data, info } = await sharp(bytes, { limitInputPixels: 50_000_000 })
    .rotate()
    .resize(SIDE, SIDE, { fit: 'inside', withoutEnlargement: true })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return { width: info.width, height: info.height, data: new Uint8Array(data) };
}

/**
 * Measures several photos of one piece together, so a colour seen in one close-up still counts.
 * Each photo weighs the same, however large the piece is in it.
 */
export function combine(perPhoto: MeasuredColour[][]): MeasuredColour[] {
  const photos = perPhoto.filter((list) => list.length > 0);
  if (photos.length === 0) return [];
  const weighted: Cluster[] = photos.flatMap((list) =>
    list.map((c) => ({ lab: c.lab, count: c.share / photos.length })),
  );
  return merge(weighted)
    .filter((c) => c.count >= MIN_SHARE)
    .slice(0, 8)
    .map((c) => {
      const lab = c.lab.map(round1) as Lab;
      return {
        lab,
        hex: labToHex(lab),
        ...classify(lab),
        share: Math.round(c.count * 1000) / 1000,
      };
    });
}

/** Stone and enamel colour families, most prominent first. Metal is left out. */
export function stoneFamilies(colours: MeasuredColour[]): ColourFamily[] {
  const out: ColourFamily[] = [];
  for (const c of colours) {
    if (c.metallic || c.share < 0.04 || out.includes(c.family)) continue;
    out.push(c.family);
  }
  return out.slice(0, 4);
}

/** A metal tone read from the metal-looking colours, used only when nothing better is known. */
export function measuredMetalTone(colours: MeasuredColour[]): MetalTone | null {
  const metal = colours.filter((c) => c.metallic);
  const total = metal.reduce((s, c) => s + c.share, 0);
  if (total < 0.15) return null;
  const share = (family: ColourFamily) =>
    metal.filter((c) => c.family === family).reduce((s, c) => s + c.share, 0) / total;
  if (share('GOLD') >= 0.7) return 'YELLOW';
  if (share('SILVER') >= 0.7) return 'WHITE';
  if (share('GREY') >= 0.7) return 'OXIDISED';
  return null;
}

/** A typical colour for each family, for when only a name is known (a description, or a chip). */
const FAMILY_RGB: Record<ColourFamily, [number, number, number]> = {
  RED: [200, 30, 45],
  MAROON: [120, 20, 40],
  PINK: [230, 120, 165],
  ORANGE: [235, 130, 40],
  YELLOW: [240, 210, 50],
  GREEN: [30, 140, 70],
  TEAL: [0, 128, 128],
  BLUE: [40, 90, 200],
  NAVY: [25, 35, 95],
  PURPLE: [120, 50, 150],
  WHITE: [250, 250, 250],
  BLACK: [20, 20, 20],
  GREY: [128, 128, 128],
  BROWN: [115, 70, 40],
  GOLD: [212, 175, 55],
  SILVER: [192, 192, 192],
};

export function familyLab(family: ColourFamily): Lab {
  const [r, g, b] = FAMILY_RGB[family];
  return rgbToLab(r, g, b);
}

export function familyHex(family: ColourFamily): string {
  return `#${FAMILY_RGB[family].map((c) => c.toString(16).padStart(2, '0')).join('')}`;
}

/** Hue angle in degrees and chroma, for telling a contrast from an echo. */
export function hueChroma([, a, b]: Lab): { hue: number; chroma: number } {
  return { hue: (deg(Math.atan2(b, a)) + 360) % 360, chroma: Math.hypot(a, b) };
}

/** A part of a photo, as fractions of its width and height from the top-left corner. */
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * The pixels inside a box, pulled in a little from its edges so a loosely drawn box does not pick
 * up what lies beside it.
 */
export function regionPixels(grid: PixelGrid, box: Box, inset = 0.1): Lab[] {
  const clamp = (v: number) => Math.min(1, Math.max(0, v));
  const x0 = Math.floor(clamp(box.x + box.w * inset) * grid.width);
  const x1 = Math.ceil(clamp(box.x + box.w * (1 - inset)) * grid.width);
  const y0 = Math.floor(clamp(box.y + box.h * inset) * grid.height);
  const y1 = Math.ceil(clamp(box.y + box.h * (1 - inset)) * grid.height);
  const pixels: Lab[] = [];
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const i = (y * grid.width + x) * 4;
      if ((grid.data[i + 3] ?? 0) < 128) continue;
      pixels.push(rgbToLab(grid.data[i] ?? 0, grid.data[i + 1] ?? 0, grid.data[i + 2] ?? 0));
    }
  }
  return pixels;
}
