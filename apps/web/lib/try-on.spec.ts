import { describe, expect, it } from 'vitest';
import { removeBackground, type Pixels } from './cut-out';
import {
  IRIS_MM,
  faceAnchors,
  hits,
  layoutBoard,
  placeFreely,
  placeOnFace,
  type Point,
} from './try-on';

/** A white photo with shapes painted on it. */
function photo(
  width: number,
  height: number,
): Pixels & { paint: typeof paint; alpha: typeof alpha } {
  const data = new Uint8ClampedArray(width * height * 4).fill(255);
  function paint(box: [number, number, number, number], rgb: [number, number, number]) {
    for (let y = box[1]; y < box[3]; y++) {
      for (let x = box[0]; x < box[2]; x++) data.set([...rgb, 255], (y * width + x) * 4);
    }
  }
  const alpha = (x: number, y: number) => data[(y * width + x) * 4 + 3];
  return { width, height, data, paint, alpha };
}

describe('cutting a piece out of a photo', () => {
  it('clears the plain background and keeps the piece', () => {
    const p = photo(40, 40);
    p.paint([10, 10, 30, 30], [200, 160, 40]);
    const cleared = removeBackground(p, 30);
    expect(cleared).toBeCloseTo(0.75, 2);
    expect(p.alpha(0, 0)).toBe(0);
    expect(p.alpha(39, 39)).toBe(0);
    expect(p.alpha(20, 20)).toBe(255);
  });

  it('keeps background-coloured parts inside the piece, unless asked to clear them too', () => {
    const ring = () => {
      const p = photo(40, 40);
      p.paint([8, 8, 32, 32], [200, 160, 40]);
      p.paint([16, 16, 24, 24], [255, 255, 255]);
      return p;
    };
    const kept = ring();
    removeBackground(kept, 30);
    // A white pearl stays white.
    expect(kept.alpha(20, 20)).toBe(255);
    const hollow = ring();
    removeBackground(hollow, 30, true);
    expect(hollow.alpha(20, 20)).toBe(0);
    expect(hollow.alpha(10, 10)).toBe(255);
  });

  it('follows the tolerance: an off-white wall needs a looser setting', () => {
    const wall = () => {
      const p = photo(40, 40);
      // A shadow on the wall, a little darker than the rest.
      p.paint([0, 30, 40, 40], [225, 225, 225]);
      p.paint([15, 5, 25, 20], [120, 20, 30]);
      return p;
    };
    const strict = wall();
    removeBackground(strict, 10);
    expect(strict.alpha(20, 35)).toBe(255);
    const loose = wall();
    removeBackground(loose, 40);
    expect(loose.alpha(20, 35)).toBe(0);
    expect(loose.alpha(20, 10)).toBe(255);
  });
});

/** A face looking straight at the camera in a 1000 by 1000 photo, with an iris 40 px wide. */
function face(change: (points: Point[]) => void = () => undefined): Point[] {
  const points: Point[] = Array.from({ length: 478 }, () => ({ x: 0.5, y: 0.5 }));
  const set = (index: number, x: number, y: number) => {
    points[index] = { x: x / 1000, y: y / 1000 };
  };
  set(33, 400, 400); // eye corners
  set(263, 600, 400);
  set(469, 410, 400); // iris edges, 40 px apart
  set(471, 450, 400);
  set(474, 550, 400);
  set(476, 590, 400);
  set(1, 500, 480); // nose tip
  set(234, 350, 430); // sides of the face
  set(454, 650, 430);
  set(132, 360, 520); // lobes
  set(361, 640, 520);
  set(151, 500, 300); // forehead
  set(9, 500, 360); // between the brows
  set(152, 500, 650); // chin
  change(points);
  return points;
}

describe('placing pieces on a face', () => {
  const pxPerMm = 40 / IRIS_MM;

  it('measures the face by the iris', () => {
    const anchors = faceAnchors(face(), 1000, 1000);
    expect(anchors?.pxPerMm).toBeCloseTo(pxPerMm, 5);
    expect(anchors?.roll).toBeCloseTo(0, 5);
    expect(anchors?.chin).toEqual({ x: 500, y: 650 });
    expect(faceAnchors([], 1000, 1000)).toBeNull();
    // Eyes too small to measure: no guess is made.
    expect(faceAnchors(face(), 20, 20)).toBeNull();
  });

  it('hangs an earring from each lobe at its real size, the second one mirrored', () => {
    const anchors = faceAnchors(face(), 1000, 1000);
    if (!anchors) throw new Error('no face');
    const [left, right] = placeOnFace({ kind: 'EARRING', widthMm: 20, heightMm: 40 }, anchors);
    expect(left?.width).toBeCloseTo(20 * pxPerMm, 5);
    expect(left?.height).toBeCloseTo(40 * pxPerMm, 5);
    // Its top is at the lobe.
    expect(left?.x).toBeCloseTo(360, 5);
    expect((left?.y ?? 0) - (left?.height ?? 0) / 2).toBeCloseTo(520, 5);
    expect(right?.x).toBeCloseTo(640, 5);
    expect([left?.mirrored, right?.mirrored]).toEqual([false, true]);
  });

  it('leaves out the earring on an ear the turned head hides', () => {
    const turned = face((points) => {
      points[1] = { x: 0.38, y: 0.48 };
    });
    const anchors = faceAnchors(turned, 1000, 1000);
    if (!anchors) throw new Error('no face');
    const placed = placeOnFace({ kind: 'EARRING', widthMm: 20, heightMm: 40 }, anchors);
    expect(placed).toHaveLength(1);
    expect(placed[0]?.x).toBeCloseTo(640, 5);
  });

  it('ends a tikka on the forehead and hangs a necklace below the chin', () => {
    const anchors = faceAnchors(face(), 1000, 1000);
    if (!anchors) throw new Error('no face');
    const [tikka] = placeOnFace({ kind: 'TIKKA', widthMm: 25, heightMm: 60 }, anchors);
    expect(tikka?.x).toBeCloseTo(500, 5);
    // Its bottom is 30% of the way from forehead to brow.
    expect((tikka?.y ?? 0) + (tikka?.height ?? 0) / 2).toBeCloseTo(318, 5);
    const [necklace] = placeOnFace({ kind: 'NECKLACE', widthMm: 150, heightMm: 120 }, anchors);
    expect(necklace?.x).toBeCloseTo(500, 5);
    expect((necklace?.y ?? 0) - (necklace?.height ?? 0) / 2).toBeCloseTo(650 + 45 * pxPerMm, 5);
    expect(necklace?.width).toBeCloseTo(150 * pxPerMm, 5);
  });

  it('follows a tilted head', () => {
    const tilted = face((points) => {
      points[263] = { x: 0.6, y: 0.5 };
    });
    const anchors = faceAnchors(tilted, 1000, 1000);
    if (!anchors) throw new Error('no face');
    expect(anchors.roll).toBeCloseTo(Math.atan2(100, 200), 5);
    const [left] = placeOnFace({ kind: 'EARRING', widthMm: 20, heightMm: 40 }, anchors);
    expect(left?.rotation).toBeCloseTo(anchors.roll, 5);
    // It hangs along the head's own "down", so it moves sideways as well.
    expect(left?.x).toBeLessThan(360);
  });

  it('applies the customer’s own move and size', () => {
    const anchors = faceAnchors(face(), 1000, 1000);
    if (!anchors) throw new Error('no face');
    const piece = { kind: 'NECKLACE', widthMm: 150, heightMm: 120 } as const;
    const [plain] = placeOnFace(piece, anchors);
    const [moved] = placeOnFace(piece, anchors, { dx: 30, dy: -10, scale: 1.2 });
    if (!plain || !moved) throw new Error('not placed');
    expect(moved.width).toBeCloseTo(plain.width * 1.2, 5);
    expect(moved.x).toBeCloseTo(plain.x + 30, 5);
    expect(hits(moved, { x: moved.x, y: moved.y })).toBe(true);
    expect(hits(moved, { x: 5, y: 5 })).toBe(false);
  });

  it('lays pieces out in a row when there is no face to go by', () => {
    const canvas = { width: 900, height: 600 };
    const piece = { kind: 'EARRING', widthMm: 20, heightMm: 40 } as const;
    const first = placeFreely(piece, 0, 2, canvas)[0];
    const second = placeFreely(piece, 1, 2, canvas)[0];
    expect([first?.x, second?.x]).toEqual([300, 600]);
    expect(first?.height).toBeCloseTo(80, 5);
  });
});

describe('the styled board', () => {
  it('draws every piece at the same scale, inside the board and apart from the dress', () => {
    const pieces = [
      { widthMm: 20, heightMm: 40 },
      { widthMm: 40, heightMm: 80 },
      { widthMm: 160, heightMm: 120 },
    ];
    const board = layoutBoard({ width: 600, height: 1200 }, pieces);
    board.pieces.forEach((box, index) => {
      expect(box.width / (pieces[index]?.widthMm ?? 1)).toBeCloseTo(board.pxPerMm, 5);
      expect(box.height / (pieces[index]?.heightMm ?? 1)).toBeCloseTo(board.pxPerMm, 5);
      expect(box.x).toBeGreaterThanOrEqual(board.dress.x + board.dress.width);
      expect(box.x + box.width).toBeLessThanOrEqual(board.width);
      expect(box.y).toBeGreaterThanOrEqual(0);
      expect(box.y + box.height).toBeLessThanOrEqual(board.height);
    });
    // The small earring is half the height of the large one, whatever their photos' sizes.
    expect((board.pieces[0]?.height ?? 0) * 2).toBeCloseTo(board.pieces[1]?.height ?? 0, 5);
    // The dress keeps its shape.
    expect(board.dress.height / board.dress.width).toBeCloseTo(2, 5);
    expect(layoutBoard({ width: 600, height: 1200 }, []).pieces).toEqual([]);
  });
});
