import type { TryOnKind } from '@zewarhub/contracts';

/**
 * Geometry for the try-on preview. A face-landmark model, run in the customer's own browser, gives
 * points on the face; these functions turn them into where each piece is drawn and how big.
 *
 * The human iris is very nearly the same width in every adult, about 11.7 mm, so its width in the
 * photo tells how many pixels a millimetre is at the face. Pieces are then drawn at their real size.
 */
export const IRIS_MM = 11.7;

export interface Point {
  x: number;
  y: number;
}

/** Indexes into the model's 478 face landmarks. */
const LANDMARK = {
  forehead: 151,
  brow: 9,
  chin: 152,
  noseTip: 1,
  // The corners of the eyes farthest from the nose, for the tilt of the head.
  eyeA: 33,
  eyeB: 263,
  // Where the jaw meets each ear, at the height of the lobe.
  lobeA: 132,
  lobeB: 361,
  sideA: 234,
  sideB: 454,
  // The left and right edges of each iris.
  irisA: [469, 471],
  irisB: [474, 476],
} as const;

export interface FaceAnchors {
  /** Pixels for one millimetre at the face. */
  pxPerMm: number;
  /** The tilt of the head, in radians, clockwise. */
  roll: number;
  /** Null when the head is turned so far that the ear is hidden. */
  lobes: [Point | null, Point | null];
  forehead: Point;
  chin: Point;
}

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

/**
 * The anchor points for one face. `landmarks` are the model's points, each 0 to 1 across the image.
 * Returns null when there are too few points or the eyes are too small to measure.
 */
export function faceAnchors(
  landmarks: readonly Point[],
  width: number,
  height: number,
): FaceAnchors | null {
  if (landmarks.length < 478) return null;
  const at = (index: number): Point => {
    const p = landmarks[index] ?? { x: 0, y: 0 };
    return { x: p.x * width, y: p.y * height };
  };
  const iris =
    (distance(at(LANDMARK.irisA[0]), at(LANDMARK.irisA[1])) +
      distance(at(LANDMARK.irisB[0]), at(LANDMARK.irisB[1]))) /
    2;
  if (!(iris >= 2)) return null;
  const pxPerMm = iris / IRIS_MM;
  const eyeA = at(LANDMARK.eyeA);
  const eyeB = at(LANDMARK.eyeB);
  const roll = Math.atan2(eyeB.y - eyeA.y, eyeB.x - eyeA.x);
  // A turned head brings one side of the face close to the nose; that ear is out of sight.
  const nose = at(LANDMARK.noseTip);
  const toA = distance(nose, at(LANDMARK.sideA));
  const toB = distance(nose, at(LANDMARK.sideB));
  const hidden = (near: number, far: number) => near / far < 0.45;
  const forehead = at(LANDMARK.forehead);
  const brow = at(LANDMARK.brow);
  return {
    pxPerMm,
    roll,
    lobes: [
      hidden(toA, toB) ? null : at(LANDMARK.lobeA),
      hidden(toB, toA) ? null : at(LANDMARK.lobeB),
    ],
    forehead: {
      x: forehead.x + (brow.x - forehead.x) * 0.3,
      y: forehead.y + (brow.y - forehead.y) * 0.3,
    },
    chin: at(LANDMARK.chin),
  };
}

export interface PieceSize {
  kind: TryOnKind;
  widthMm: number;
  heightMm: number;
}

/** Where one image of a piece is drawn: its centre, its size in pixels and its rotation. */
export interface Placement {
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
  /** The second earring is the first one mirrored. */
  mirrored: boolean;
}

/** How far below the chin the top of a necklace sits, in millimetres. */
const NECK_DROP_MM = 45;

/** The customer's own adjustment to a piece: moved by this many pixels, and scaled. */
export interface Adjustment {
  dx: number;
  dy: number;
  scale: number;
}
export const NO_ADJUSTMENT: Adjustment = { dx: 0, dy: 0, scale: 1 };

/**
 * Where a piece goes on a face, at its real size. Earrings hang from each visible lobe, a tikka
 * ends between forehead and brow, and a necklace hangs below the chin.
 */
export function placeOnFace(
  piece: PieceSize,
  face: FaceAnchors,
  adjust: Adjustment = NO_ADJUSTMENT,
): Placement[] {
  const width = piece.widthMm * face.pxPerMm * adjust.scale;
  const height = piece.heightMm * face.pxPerMm * adjust.scale;
  // "Down" follows the tilt of the head for what is fixed to it; a necklace hangs with the body.
  const down = { x: -Math.sin(face.roll), y: Math.cos(face.roll) };
  const hung = (from: Point, drop: number, mirrored: boolean): Placement => ({
    x: from.x + down.x * drop + adjust.dx,
    y: from.y + down.y * drop + adjust.dy,
    width,
    height,
    rotation: face.roll,
    mirrored,
  });
  if (piece.kind === 'EARRING') {
    return face.lobes.flatMap((lobe, index) => (lobe ? [hung(lobe, height / 2, index === 1)] : []));
  }
  if (piece.kind === 'TIKKA') return [hung(face.forehead, -height / 2, false)];
  return [
    {
      x: face.chin.x + adjust.dx,
      y: face.chin.y + NECK_DROP_MM * face.pxPerMm + height / 2 + adjust.dy,
      width,
      height,
      rotation: 0,
      mirrored: false,
    },
  ];
}

/** Where a piece goes when no face was found: in a row, for the customer to drag into place. */
export function placeFreely(
  piece: PieceSize,
  index: number,
  count: number,
  canvas: { width: number; height: number },
  adjust: Adjustment = NO_ADJUSTMENT,
): Placement[] {
  // Without a face there is no ruler, so a typical face in a portrait stands in: the photo's
  // shorter side as about 300 mm.
  const pxPerMm = Math.min(canvas.width, canvas.height) / 300;
  return [
    {
      x: (canvas.width * (index + 1)) / (count + 1) + adjust.dx,
      y: canvas.height / 2 + adjust.dy,
      width: piece.widthMm * pxPerMm * adjust.scale,
      height: piece.heightMm * pxPerMm * adjust.scale,
      rotation: 0,
      mirrored: false,
    },
  ];
}

/** Whether a point on the canvas is on a placement, for picking a piece up. */
export function hits(placement: Placement, point: Point): boolean {
  const cos = Math.cos(-placement.rotation);
  const sin = Math.sin(-placement.rotation);
  const dx = point.x - placement.x;
  const dy = point.y - placement.y;
  const localX = dx * cos - dy * sin;
  const localY = dx * sin + dy * cos;
  // A little slack, so thin pieces can still be grabbed with a finger.
  const slack = 12;
  return (
    Math.abs(localX) <= placement.width / 2 + slack &&
    Math.abs(localY) <= placement.height / 2 + slack
  );
}

// ---- Styled board ---------------------------------------------------------------------------------

export interface BoardBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Board {
  width: number;
  height: number;
  dress: BoardBox;
  pieces: BoardBox[];
  /** Pixels for one millimetre: the same for every piece, so they are true to each other. */
  pxPerMm: number;
}

const BOARD = { width: 1200, height: 900, margin: 40, gap: 28, label: 34 };

/**
 * A board with the dress on one side and the pieces beside it. Every piece is drawn at the same
 * scale, so a 40 mm earring is half the height of an 80 mm one, whatever their images' sizes.
 */
export function layoutBoard(
  dress: { width: number; height: number },
  pieces: readonly { widthMm: number; heightMm: number }[],
): Board {
  const { width, height, margin, gap, label } = BOARD;
  const dressArea = { width: width * 0.5 - margin * 1.5, height: height - margin * 2 };
  const dressScale = Math.min(dressArea.width / dress.width, dressArea.height / dress.height);
  const dressBox = {
    width: dress.width * dressScale,
    height: dress.height * dressScale,
    x: margin + (dressArea.width - dress.width * dressScale) / 2,
    y: margin + (dressArea.height - dress.height * dressScale) / 2,
  };
  const area = {
    x: width * 0.5 + margin / 2,
    y: margin,
    width: width * 0.5 - margin * 1.5,
    height: height - margin * 2,
  };
  const count = pieces.length;
  if (count === 0) return { ...BOARD, dress: dressBox, pieces: [], pxPerMm: 0 };
  const columns = count <= 2 ? 1 : 2;
  const rows = Math.ceil(count / columns);
  const cell = {
    width: (area.width - gap * (columns - 1)) / columns,
    height: (area.height - gap * (rows - 1)) / rows,
  };
  // One scale for all: the largest piece just fits its cell.
  const pxPerMm = Math.min(
    ...pieces.map((p) => Math.min(cell.width / p.widthMm, (cell.height - label) / p.heightMm)),
  );
  return {
    width,
    height,
    dress: dressBox,
    pxPerMm,
    pieces: pieces.map((p, index) => {
      const column = index % columns;
      const row = Math.floor(index / columns);
      const w = p.widthMm * pxPerMm;
      const h = p.heightMm * pxPerMm;
      return {
        width: w,
        height: h,
        x: area.x + column * (cell.width + gap) + (cell.width - w) / 2,
        y: area.y + row * (cell.height + gap) + (cell.height - label - h) / 2,
      };
    }),
  };
}
