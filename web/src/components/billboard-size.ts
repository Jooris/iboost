/** Standard billboard sizes, width × height in cm; anything else is a custom size. */
export const BILLBOARD_SIZES: [number, number][] = [
  [60, 40],
  [80, 60],
  [100, 70],
  [120, 80],
  [150, 100],
  [200, 100],
  [240, 120],
];

export const sizeText = (b: { widthCm: number | null; heightCm: number | null }) => (b.widthCm && b.heightCm ? `${b.widthCm} × ${b.heightCm} cm` : '');
