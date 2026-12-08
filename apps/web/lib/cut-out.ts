/**
 * Cuts a piece out of a product photo, in the seller's browser. It works on photos taken against a
 * plain background: the background colour is read from the edges of the photo, and everything of
 * that colour that touches an edge becomes transparent.
 */

export interface Pixels {
  width: number;
  height: number;
  /** RGBA, four bytes a pixel, as a canvas gives them. */
  data: Uint8ClampedArray;
}

const median = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? 0;
};

/** The background colour: the median of the pixels along all four edges. */
export function edgeColour({ width, height, data }: Pixels): [number, number, number] {
  const r: number[] = [];
  const g: number[] = [];
  const b: number[] = [];
  const take = (x: number, y: number) => {
    const i = (y * width + x) * 4;
    r.push(data[i] ?? 0);
    g.push(data[i + 1] ?? 0);
    b.push(data[i + 2] ?? 0);
  };
  for (let x = 0; x < width; x++) {
    take(x, 0);
    take(x, height - 1);
  }
  for (let y = 0; y < height; y++) {
    take(0, y);
    take(width - 1, y);
  }
  return [median(r), median(g), median(b)];
}

/**
 * Makes the background transparent, in place, and returns the share of the photo that was cleared.
 * `tolerance` is how far a colour may be from the background and still count as background (0 to
 * 255). With `insideToo`, background colour enclosed by the piece, such as the middle of a necklace
 * or a bangle, is cleared as well.
 */
export function removeBackground(pixels: Pixels, tolerance: number, insideToo = false): number {
  const { width, height, data } = pixels;
  const [br, bg, bb] = edgeColour(pixels);
  const limit = tolerance * tolerance * 3;
  const isBackground = (index: number) => {
    const i = index * 4;
    const dr = (data[i] ?? 0) - br;
    const dg = (data[i + 1] ?? 0) - bg;
    const db = (data[i + 2] ?? 0) - bb;
    return dr * dr + dg * dg + db * db <= limit;
  };
  const total = width * height;
  let cleared = 0;
  if (insideToo) {
    for (let index = 0; index < total; index++) {
      if (!isBackground(index)) continue;
      data[index * 4 + 3] = 0;
      cleared += 1;
    }
    return cleared / total;
  }
  // Flood from every edge pixel, so only background that reaches an edge is removed.
  const seen = new Uint8Array(total);
  const stack = new Int32Array(total);
  let top = 0;
  const push = (index: number) => {
    if (seen[index] === 1) return;
    seen[index] = 1;
    if (isBackground(index)) stack[top++] = index;
  };
  for (let x = 0; x < width; x++) {
    push(x);
    push((height - 1) * width + x);
  }
  for (let y = 0; y < height; y++) {
    push(y * width);
    push(y * width + width - 1);
  }
  while (top > 0) {
    const index = stack[--top] ?? 0;
    data[index * 4 + 3] = 0;
    cleared += 1;
    const x = index % width;
    if (x > 0) push(index - 1);
    if (x < width - 1) push(index + 1);
    if (index >= width) push(index - width);
    if (index < total - width) push(index + width);
  }
  return cleared / total;
}
