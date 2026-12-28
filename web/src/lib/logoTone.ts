// A dark logo with a transparent background disappears on the dark plate (ACI Sport, Sport1,
// FREEDOM), a white one would disappear on a light plate. So each logo is measured once when
// it loads (it comes from our own relay, a canvas may read it) and gets the plate it reads on.
const tones = new Map<string, boolean>();
const W = 48, H = 27;
let ctx: CanvasRenderingContext2D | null | undefined;

/** Share of dark ink that calls for a light plate; pure, so it can be tested. */
export function needsLightPlate(px: ArrayLike<number>): boolean {
  let ink = 0, dark = 0, light = 0;
  const total = px.length / 4;
  for (let i = 0; i < px.length; i += 4) {
    if (px[i + 3] < 128) continue;
    ink++;
    const lin = (v: number) => (v / 255) ** 2.2;
    const y = 0.2126 * lin(px[i]) + 0.7152 * lin(px[i + 1]) + 0.0722 * lin(px[i + 2]);
    if (y < 0.06) dark++;
    else if (y > 0.6) light++;
  }
  // A logo that fills its own rectangle brings its own background.
  if (!ink || ink / total > 0.92) return false;
  return dark / ink > 0.45 && light / ink < 0.2;
}

/** The answer already known for this address (no flash when a card comes back). */
export const knownTone = (src: string) => tones.get(src) ?? false;

export function toneOf(img: HTMLImageElement): boolean {
  const known = tones.get(img.src);
  if (known !== undefined) return known;
  let light = false;
  try {
    if (ctx === undefined) {
      const c = document.createElement('canvas');
      c.width = W;
      c.height = H;
      ctx = c.getContext('2d', { willReadFrequently: true });
    }
    if (ctx && img.naturalWidth) {
      const k = Math.min(W / img.naturalWidth, H / img.naturalHeight);
      const w = Math.max(1, Math.round(img.naturalWidth * k)), h = Math.max(1, Math.round(img.naturalHeight * k));
      ctx.clearRect(0, 0, W, H);
      ctx.drawImage(img, 0, 0, w, h);
      light = needsLightPlate(ctx.getImageData(0, 0, w, h).data);
    }
  } catch {
    light = false; // an image from another site cannot be read: keep the dark plate
  }
  if (tones.size > 3000) tones.clear();
  tones.set(img.src, light);
  return light;
}
