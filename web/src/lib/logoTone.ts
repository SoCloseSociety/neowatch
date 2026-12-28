// A dark logo with a transparent background disappears on the dark plate (ACI Sport, Sport1,
// FREEDOM), a white one would disappear on a light plate. So each logo is measured once when
// it loads (it comes from our own relay, a canvas may read it) and gets the plate it reads on.
const tones = new Map<string, string>();
const W = 48, H = 27;
let ctx: CanvasRenderingContext2D | null | undefined;

/** '' = the dark plate, 'light' = the light one, '#rrggbb' = the logo brings its own plain
 * rectangle and the plate extends it. Same rule as the Sentinel TV app. Pure, so it can be tested. */
export function plateFor(px: ArrayLike<number>, w: number): string {
  let ink = 0, dark = 0, light = 0, edge = 0;
  const total = px.length / 4, h = total / w;
  const sum = [0, 0, 0], sq = [0, 0, 0];
  const lin = (v: number) => (v / 255) ** 2.2;
  for (let k = 0; k < total; k++) {
    const i = k * 4, x = k % w, y = Math.floor(k / w);
    if (px[i + 3] < 128) continue;
    ink++;
    const lum = 0.2126 * lin(px[i]) + 0.7152 * lin(px[i + 1]) + 0.0722 * lin(px[i + 2]);
    if (lum < 0.1) dark++;
    else if (lum > 0.6) light++;
    if (x === 0 || y === 0 || x === w - 1 || y === h - 1) {
      edge++;
      for (let c = 0; c < 3; c++) { sum[c] += px[i + c]; sq[c] += px[i + c] ** 2; }
    }
  }
  if (!ink) return '';
  if (ink / total > 0.92) {
    if (edge / (2 * (w + h) - 4) <= 0.9) return '';
    const mean = sum.map((v) => v / edge);
    const spread = Math.max(...sq.map((v, c) => Math.sqrt(Math.max(0, v / edge - mean[c] ** 2))));
    return spread < 14 ? `#${mean.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}` : '';
  }
  return dark / ink > 0.45 && light / ink < 0.2 ? 'light' : '';
}

export const plateColor = (plate: string) => (plate === 'light' ? 'var(--plaque-claire)' : plate);
/** Is this plate a light one (what is drawn on it must then be dark)? */
export function isLightPlate(plate: string): boolean {
  if (plate === 'light') return true;
  const n = parseInt(plate.slice(1), 16);
  return plate.startsWith('#') && 0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255) > 150;
}

/** The answer already known for this address (no flash when a card comes back). */
export const knownTone = (src: string) => tones.get(src) ?? '';

export function toneOf(img: HTMLImageElement): string {
  const known = tones.get(img.src);
  if (known !== undefined) return known;
  let plate = '';
  try {
    if (ctx === undefined) {
      const c = document.createElement('canvas');
      c.width = W;
      c.height = H;
      ctx = c.getContext('2d', { willReadFrequently: true });
    }
    if (ctx && img.naturalWidth) {
      const k = Math.min(W / img.naturalWidth, H / img.naturalHeight);
      const w = Math.max(2, Math.round(img.naturalWidth * k)), h = Math.max(2, Math.round(img.naturalHeight * k));
      ctx.clearRect(0, 0, W, H);
      ctx.drawImage(img, 0, 0, w, h);
      plate = plateFor(ctx.getImageData(0, 0, w, h).data, w);
    }
  } catch {
    plate = ''; // an image from another site cannot be read: keep the dark plate
  }
  if (tones.size > 3000) tones.clear();
  tones.set(img.src, plate);
  return plate;
}
