// Small numeric toolkit shared by the renderer, actors and audio.

export const clamp = (v: number, lo = 0, hi = 1) => (v < lo ? lo : v > hi ? hi : v);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const invLerp = (a: number, b: number, v: number) => clamp((v - a) / (b - a));
export const smoothstep = (a: number, b: number, v: number) => {
  const t = invLerp(a, b, v);
  return t * t * (3 - 2 * t);
};

/** Deterministic PRNG (mulberry32). Used for procedural textures so a layout is stable across resizes. */
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const rand = (lo = 0, hi = 1) => lo + Math.random() * (hi - lo);
export const randInt = (lo: number, hi: number) => Math.floor(rand(lo, hi + 1));
export const pick = <T,>(arr: readonly T[]): T => arr[Math.floor(Math.random() * arr.length)];
export const chance = (p: number) => Math.random() < p;

// ---------- 1D smooth value noise (for flicker, wobble) ----------
const PERM = new Uint8Array(512);
{
  const r = rng(1337);
  const p = Array.from({ length: 256 }, (_, i) => i);
  for (let i = 255; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [p[i], p[j]] = [p[j], p[i]];
  }
  for (let i = 0; i < 512; i++) PERM[i] = p[i & 255];
}
const grad1 = (h: number) => (h / 255) * 2 - 1;

export function noise1(x: number): number {
  const i = Math.floor(x);
  const f = x - i;
  const u = f * f * f * (f * (f * 6 - 15) + 10);
  const a = grad1(PERM[i & 255]);
  const b = grad1(PERM[(i + 1) & 255]);
  return a + (b - a) * u; // -1..1
}

export function fbm1(x: number, oct = 3): number {
  let s = 0, amp = 0.5, f = 1, n = 0;
  for (let o = 0; o < oct; o++) {
    s += amp * noise1(x * f + o * 17.31);
    n += amp;
    amp *= 0.5;
    f *= 2.03;
  }
  return s / n;
}

// ---------- 2D value noise (texture baking on CPU) ----------
export function noise2(x: number, y: number): number {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const h = (i: number, j: number) => PERM[(PERM[i & 255] + j) & 511] / 255;
  const a = h(xi, yi), b = h(xi + 1, yi), c = h(xi, yi + 1), d = h(xi + 1, yi + 1);
  return lerp(lerp(a, b, u), lerp(c, d, u), v);
}

// ---------- Easing ----------
export const ease = {
  inOutCubic: (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
  outCubic: (t: number) => 1 - Math.pow(1 - t, 3),
  inCubic: (t: number) => t * t * t,
  inOutSine: (t: number) => -(Math.cos(Math.PI * t) - 1) / 2,
  outBack: (t: number) => {
    const c1 = 1.4, c3 = c1 + 1;
    return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
  },
  inOutQuint: (t: number) => (t < 0.5 ? 16 * t ** 5 : 1 - Math.pow(-2 * t + 2, 5) / 2),
};

/** Critically-damped-ish spring integrator for organic follow-through. */
export class Spring {
  v = 0;
  constructor(public x = 0, public k = 60, public d = 12) {}
  step(target: number, dt: number) {
    const a = (target - this.x) * this.k - this.v * this.d;
    this.v += a * dt;
    this.x += this.v * dt;
    return this.x;
  }
}

export class Spring2 {
  x: Spring;
  y: Spring;
  constructor(x: number, y: number, k = 60, d = 12) {
    this.x = new Spring(x, k, d);
    this.y = new Spring(y, k, d);
  }
  set(x: number, y: number) {
    this.x.x = x; this.y.x = y; this.x.v = 0; this.y.v = 0;
  }
  step(tx: number, ty: number, dt: number) {
    return { x: this.x.step(tx, dt), y: this.y.step(ty, dt) };
  }
}

export type Vec = { x: number; y: number };
export const v2 = (x: number, y: number): Vec => ({ x, y });
export const dist = (a: Vec, b: Vec) => Math.hypot(a.x - b.x, a.y - b.y);

/** Cubic bezier point. */
export function bez(p0: Vec, p1: Vec, p2: Vec, p3: Vec, t: number): Vec {
  const u = 1 - t;
  const a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, d = t * t * t;
  return { x: a * p0.x + b * p1.x + c * p2.x + d * p3.x, y: a * p0.y + b * p1.y + c * p2.y + d * p3.y };
}

/**
 * Keyframe track: list of [time, value] pairs with per-segment easing.
 * Used to choreograph limbs so motion has deliberate holds and accelerations.
 */
export type Key<T> = { t: number; v: T; e?: (t: number) => number };
export function track(keys: Key<number>[], t: number): number {
  if (t <= keys[0].t) return keys[0].v;
  for (let i = 1; i < keys.length; i++) {
    const k = keys[i];
    if (t <= k.t) {
      const p = keys[i - 1];
      const u = (t - p.t) / Math.max(1e-6, k.t - p.t);
      return lerp(p.v, k.v, (k.e ?? ease.inOutCubic)(u));
    }
  }
  return keys[keys.length - 1].v;
}
export function trackV(keys: Key<Vec>[], t: number): Vec {
  if (t <= keys[0].t) return keys[0].v;
  for (let i = 1; i < keys.length; i++) {
    const k = keys[i];
    if (t <= k.t) {
      const p = keys[i - 1];
      const u = (k.e ?? ease.inOutCubic)((t - p.t) / Math.max(1e-6, k.t - p.t));
      return { x: lerp(p.v.x, k.v.x, u), y: lerp(p.v.y, k.v.y, u) };
    }
  }
  return keys[keys.length - 1].v;
}
