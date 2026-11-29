import { clamp, fbm1, lerp, noise1 } from "./math";
import { G } from "./layout";

export type PointLight = { x: number; y: number; z: number; r: number; g: number; b: number; radius: number };
export type Lit = { r: number; g: number; b: number; dx: number; dy: number; lum: number };

const AMBIENT = { r: 0.03, g: 0.034, b: 0.048 };

/**
 * One source of truth for "how bright is the fire right now". The WebGL fire shader, the background
 * lighting shader, the 2D actor shading and the audio roar all read from this, so they flicker in sync.
 */
export class FireLight {
  t = 0;
  /** user-facing heat (1 = normal roaring fire) */
  heat = 1;
  /** transient boosts (incinerating gift, pops) decay toward 0 */
  flare = 0;
  /** 0..1 mix toward a magic colour (Floo dust) */
  magic = 0;
  /** 0 = emerald, 1 = violet */
  magicHue = 0;
  /** gust from downdraft: pushes flames down / sideways briefly */
  downdraft = 0;
  /** colourful flame contribution from burning dyed paper */
  dye = { r: 0, g: 0, b: 0 };

  flicker = 1;
  lights: PointLight[] = [];
  candleFlicker = 1;

  update(dt: number) {
    this.t += dt;
    const t = this.t;
    this.flare = Math.max(0, this.flare - dt * 0.6);
    this.downdraft = Math.max(0, this.downdraft - dt * 0.8);

    // Multi-rate flicker: slow breathing + mid surges + fast shimmer.
    const slow = fbm1(t * 0.35, 2);
    const mid = fbm1(t * 2.1 + 40, 3);
    const fast = noise1(t * 11.3 + 7);
    this.flicker = clamp(0.86 + slow * 0.12 + mid * 0.16 + fast * 0.05 + this.flare * 0.5 - this.downdraft * 0.35, 0.45, 2.2);

    const I = this.heat * this.flicker;
    const base = this.color();
    const fl = (seed: number) => clamp(0.8 + fbm1(t * 2.7 + seed, 3) * 0.45, 0.4, 1.4);
    const cx = G.logs.cx;
    const sway = fbm1(t * 0.9 + 3, 2) * 30;

    this.candleFlicker = clamp(0.9 + fbm1(t * 4.2 + 99, 3) * 0.18 + noise1(t * 17) * 0.04, 0.6, 1.2);

    this.lights = [
      // main body of flame, slightly above the logs
      { x: cx + sway, y: 120, z: 120, ...mul(base, 2.4 * I), radius: 380 },
      { x: cx - 120 + sway * 0.5, y: 170, z: 70, ...mul(base, 1.1 * I * fl(11)), radius: 260 },
      { x: cx + 125 + sway * 0.5, y: 165, z: 70, ...mul(base, 1.1 * I * fl(23)), radius: 260 },
      // ember bed: deep, slow pulse
      { x: cx, y: 282, z: 60, r: 1.4 * this.heat * (0.9 + slow * 0.1), g: 0.32 * this.heat, b: 0.05, radius: 220 },
      // candle in the foreground
      { x: G.candle.x, y: G.candle.y - G.candle.h / 2 - 30, z: 40, r: 0.55 * this.candleFlicker, g: 0.33 * this.candleFlicker, b: 0.12 * this.candleFlicker, radius: 170 },
    ];
  }

  /** Current flame colour (linear) including magic and dye tints. */
  color() {
    const warm = { r: 1.0, g: 0.48, b: 0.16 };
    const magicCol = this.magicHue < 0.5 ? { r: 0.15, g: 1.0, b: 0.45 } : { r: 0.6, g: 0.25, b: 1.0 };
    const m = this.magic;
    return {
      r: lerp(warm.r, magicCol.r, m) + this.dye.r * 0.6,
      g: lerp(warm.g, magicCol.g, m) + this.dye.g * 0.6,
      b: lerp(warm.b, magicCol.b, m) + this.dye.b * 0.6,
    };
  }

  /** Light arriving at a point in the room (units). Returns linear RGB plus the dominant light direction. */
  at(x: number, y: number, z = 20): Lit {
    let r = AMBIENT.r, g = AMBIENT.g, b = AMBIENT.b, dx = 0, dy = 0;
    for (const L of this.lights) {
      const ddx = L.x - x, ddy = L.y - y, ddz = L.z - z;
      const d2 = ddx * ddx + ddy * ddy + ddz * ddz;
      const att = 1 / (1 + d2 / (L.radius * L.radius));
      r += L.r * att; g += L.g * att; b += L.b * att;
      const w = (L.r + L.g) * att;
      const d = Math.sqrt(d2) || 1;
      dx += (ddx / d) * w; dy += (ddy / d) * w;
    }
    const dl = Math.hypot(dx, dy) || 1;
    return { r, g, b, dx: dx / dl, dy: dy / dl, lum: 0.3 * r + 0.6 * g + 0.1 * b };
  }
}

function mul(c: { r: number; g: number; b: number }, k: number) {
  return { r: c.r * k, g: c.g * k, b: c.b * k };
}

/** Linear -> display (simple filmic-ish curve), returns 0..255 */
export function toDisplay(v: number) {
  const x = v / (1 + v * 0.55); // soft shoulder
  return Math.round(255 * Math.pow(clamp(x * 1.25), 1 / 2.2));
}

/** Shade an sRGB base colour by a Lit value; returns css rgb() */
export function shade(hex: string, L: Lit, k = 1): string {
  const [r, g, b] = hexToLinear(hex);
  return `rgb(${toDisplay(r * L.r * k)},${toDisplay(g * L.g * k)},${toDisplay(b * L.b * k)})`;
}

const cache = new Map<string, [number, number, number]>();
export function hexToLinear(hex: string): [number, number, number] {
  let c = cache.get(hex);
  if (!c) {
    const n = parseInt(hex.slice(1), 16);
    c = [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255].map((v) => Math.pow(v, 2.2)) as [number, number, number];
    cache.set(hex, c);
  }
  return c;
}
