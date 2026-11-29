// Hanging stockings, the milk-and-cookies plate and the foreground candle.

import { G, Layout } from "@/engine/layout";
import { FireLight } from "@/engine/fireLight";
import { clamp, fbm1, rng, Spring } from "@/engine/math";
import { ctx2d, glowSprite, makeCanvas } from "./textures";

type Ctx = CanvasRenderingContext2D;

// ------------------------------------------------------------------------------------------
// Stockings
// ------------------------------------------------------------------------------------------

const STOCKING_STYLES = [
  { base: "#8a1320", dark: "#5c0b14", accent: "#efe6d4", heel: "#efe6d4", toe: "right" as const },
  { base: "#1d4a2c", dark: "#11301c", accent: "#c9a13b", heel: "#8a1320", toe: "left" as const },
  { base: "#e9e1d0", dark: "#b9ae98", accent: "#8a1320", heel: "#8a1320", toe: "right" as const },
  { base: "#5a0f1e", dark: "#3a0812", accent: "#d8c9a8", heel: "#1d4a2c", toe: "left" as const },
];

export const STOCKING_W = 120;
export const STOCKING_H = 150;

export function stockingPath(c: Ctx, toeRight: boolean) {
  const f = toeRight ? 1 : -1;
  c.beginPath();
  c.moveTo(-26 * f, 30);
  c.lineTo(-27 * f, 96);
  c.bezierCurveTo(-30 * f, 132, -14 * f, 142, 4 * f, 142);
  c.lineTo(34 * f, 142);
  c.bezierCurveTo(60 * f, 142, 64 * f, 112, 44 * f, 104);
  c.bezierCurveTo(34 * f, 100, 27 * f, 98, 26 * f, 88);
  c.lineTo(26 * f, 30);
  c.closePath();
}

function bakeStocking(idx: number, scale: number): HTMLCanvasElement {
  const st = STOCKING_STYLES[idx % STOCKING_STYLES.length];
  const W = STOCKING_W, H = STOCKING_H;
  const cv = makeCanvas(W * scale, H * scale);
  const c = ctx2d(cv);
  c.scale(scale, scale);
  c.translate(W / 2, 4);
  const R = rng(300 + idx * 17);
  const toeRight = st.toe === "right";
  const f = toeRight ? 1 : -1;

  // hanging loop
  c.strokeStyle = "#c9b48a"; c.lineWidth = 2.2;
  c.beginPath(); c.moveTo(0, 0); c.quadraticCurveTo(-10, 4, -14, 14); c.moveTo(0, 0); c.quadraticCurveTo(8, 4, 10, 14); c.stroke();

  c.save();
  stockingPath(c, toeRight);
  c.fillStyle = st.base; c.fill();
  c.clip();
  // heel and toe patches
  c.fillStyle = st.heel;
  c.beginPath(); c.ellipse(-20 * f, 128, 18, 18, 0, 0, Math.PI * 2); c.fill();
  c.beginPath(); c.ellipse(52 * f, 124, 18, 24, 0, 0, Math.PI * 2); c.fill();
  // fair-isle band
  c.fillStyle = st.dark; c.fillRect(-40, 54, 80, 22);
  c.fillStyle = st.accent;
  for (let x = -36; x < 36; x += 4) {
    for (let y = 56; y < 74; y += 4) {
      const u = Math.abs(((x + 40) % 16) - 8), v = Math.abs(y - 65);
      if (u + v / 1.5 < 6 && (u + v / 1.5) > 2.5) c.fillRect(x, y, 3, 3);
    }
  }
  c.fillRect(-40, 50, 80, 2.5); c.fillRect(-40, 78, 80, 2.5);
  // knit stitches: rows of tiny V's
  for (let y = 30; y < 146; y += 4.2) {
    for (let x = -46; x < 72; x += 5) {
      const o = (Math.floor(y / 4.2) % 2) * 2.5;
      c.strokeStyle = R() < 0.5 ? "rgba(0,0,0,0.22)" : "rgba(255,255,255,0.1)";
      c.lineWidth = 0.9;
      c.beginPath(); c.moveTo(x + o - 2, y - 1.6); c.lineTo(x + o, y + 1.6); c.lineTo(x + o + 2, y - 1.6); c.stroke();
    }
  }
  // cylindrical shading across the leg, darker underside of the foot
  const g = c.createLinearGradient(-30, 0, 30, 0);
  g.addColorStop(0, "rgba(0,0,0,0.45)"); g.addColorStop(0.35, "rgba(0,0,0,0)"); g.addColorStop(0.7, "rgba(255,255,255,0.05)"); g.addColorStop(1, "rgba(0,0,0,0.4)");
  c.fillStyle = g; c.fillRect(-70, 0, 140, 150);
  const g2 = c.createLinearGradient(0, 110, 0, 145);
  g2.addColorStop(0, "rgba(0,0,0,0)"); g2.addColorStop(1, "rgba(0,0,0,0.45)");
  c.fillStyle = g2; c.fillRect(-70, 100, 140, 50);
  // gentle bulge: something is inside
  const g3 = c.createRadialGradient(10 * f, 112, 2, 10 * f, 112, 40);
  g3.addColorStop(0, "rgba(255,255,255,0.07)"); g3.addColorStop(1, "rgba(255,255,255,0)");
  c.fillStyle = g3; c.fillRect(-70, 70, 140, 80);
  c.restore();

  // faux-fur cuff
  c.fillStyle = "#e6dfd2";
  c.beginPath(); c.roundRect(-33, 10, 66, 30, 9); c.fill();
  for (let i = 0; i < 260; i++) {
    const x = -34 + R() * 68, y = 9 + R() * 32;
    const edge = Math.min(y - 9, 41 - y, x + 34, 34 - x);
    const r = 1.5 + R() * 3;
    c.fillStyle = R() < 0.5 ? `rgba(255,252,246,${0.5 + R() * 0.5})` : `rgba(150,140,128,${0.25 + R() * 0.3})`;
    c.beginPath(); c.arc(x + (edge < 3 ? (R() - 0.5) * 4 : 0), y + (edge < 3 ? (R() - 0.5) * 4 : 0), r, 0, Math.PI * 2); c.fill();
  }
  const cg = c.createLinearGradient(0, 10, 0, 40);
  cg.addColorStop(0, "rgba(255,255,255,0.1)"); cg.addColorStop(0.6, "rgba(0,0,0,0)"); cg.addColorStop(1, "rgba(0,0,0,0.35)");
  c.fillStyle = cg; c.beginPath(); c.roundRect(-35, 8, 70, 34, 10); c.fill();
  return cv;
}

function bellSprite(scale: number) {
  const cv = makeCanvas(20 * scale, 20 * scale);
  const c = ctx2d(cv);
  c.scale(scale, scale);
  const g = c.createRadialGradient(8, 8, 1, 10, 10, 9);
  g.addColorStop(0, "#fff3c0"); g.addColorStop(0.3, "#d9b04a"); g.addColorStop(0.8, "#7a5a1a"); g.addColorStop(1, "#3a2a0a");
  c.fillStyle = g; c.beginPath(); c.arc(10, 10, 8, 0, Math.PI * 2); c.fill();
  c.strokeStyle = "#2a1c06"; c.lineWidth = 1.4;
  c.beginPath(); c.moveTo(4, 12); c.lineTo(16, 12); c.stroke();
  c.fillStyle = "#2a1c06"; c.beginPath(); c.arc(10, 15, 1.6, 0, Math.PI * 2); c.fill();
  return cv;
}

export type StockingState = "hanging" | "held" | "gone";

export class Stocking {
  angle = new Spring(0, 9, 1.4);
  state: StockingState = "hanging";
  heldX = 0; heldY = 0; heldAngle = 0;
  /** stretch factor when tugged */
  tug = 0;
  bellAngle = new Spring(0, 30, 2.5);
  constructor(public idx: number, public hookX: number, public hookY: number) {}
  impulse(v: number) { this.angle.v += v; this.bellAngle.v += v * 3; }
  get toeRight() { return STOCKING_STYLES[this.idx % STOCKING_STYLES.length].toe === "right"; }
  /** world position of the toe (for grabbing) */
  toe() { const f = this.toeRight ? 1 : -1; return { x: this.hookX + 30 * f, y: this.hookY + 132 }; }
}

export class Stockings {
  items: Stocking[];
  private sprites: HTMLCanvasElement[] = [];
  private bell: HTMLCanvasElement | null = null;
  constructor() {
    this.items = G.stockingHooks.map((x, i) => new Stocking(i, x, G.stockingTop));
  }
  bake(L: Layout) {
    const sc = Math.min(3, L.s * 1.5);
    this.sprites = this.items.map((_, i) => bakeStocking(i, sc));
    this.bell = bellSprite(sc);
  }
  update(dt: number, F: FireLight) {
    for (const s of this.items) {
      // heat draft makes the stockings breathe ever so slightly
      const draft = fbm1(F.t * 0.4 + s.idx * 9.1, 2) * 0.012 + F.downdraft * 0.05 * Math.sin(F.t * 9 + s.idx);
      s.angle.step(draft, dt);
      s.bellAngle.step(s.angle.x * 1.5, dt);
      s.tug *= 1 - 3 * dt;
    }
  }
  /** Draw a single stocking (used for hanging ones and ones carried by a hand). */
  drawOne(c: Ctx, s: Stocking, x: number, y: number, ang: number, stretch = 0) {
    const spr = this.sprites[s.idx];
    if (!spr) return;
    c.save();
    c.translate(x, y);
    c.rotate(ang);
    c.scale(1 - stretch * 0.08, 1 + stretch * 0.12);
    c.drawImage(spr, -STOCKING_W / 2, -4, STOCKING_W, STOCKING_H);
    if (this.bell) {
      const bx = s.toeRight ? 28 : -28;
      c.translate(bx, 40);
      c.rotate(s.bellAngle.x - ang * 0.5);
      c.drawImage(this.bell, -7, -1, 14, 14);
    }
    c.restore();
  }
  drawHanging(c: Ctx) {
    for (const s of this.items) if (s.state === "hanging") this.drawOne(c, s, s.hookX, s.hookY, s.angle.x, s.tug);
    // brass hooks
    for (const s of this.items) {
      c.fillStyle = "#6b5222";
      c.beginPath(); c.roundRect(s.hookX - 5, G.mantel.bottom - 12, 10, 12, 2); c.fill();
      c.strokeStyle = "#8a6c2c"; c.lineWidth = 2.4;
      c.beginPath(); c.arc(s.hookX, G.stockingTop + 2, 4, Math.PI * 0.1, Math.PI * 1.1); c.stroke();
    }
  }
}

// ------------------------------------------------------------------------------------------
// Cookies & milk
// ------------------------------------------------------------------------------------------

export function drawCookie(c: Ctx, x: number, y: number, r: number, seed: number, squash = 0.42, bitten = 0) {
  const R = rng(seed);
  c.save();
  c.translate(x, y);
  // body: lumpy edge
  c.beginPath();
  const n = 18;
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * Math.PI * 2;
    let rr = r * (0.94 + R() * 0.1);
    if (bitten > 0 && Math.cos(a - 0.6) > 0.7) rr *= 1 - bitten * 0.4 * (Math.cos(a - 0.6) - 0.7) / 0.3;
    const px = Math.cos(a) * rr, py = Math.sin(a) * rr * squash;
    if (i === 0) c.moveTo(px, py); else c.lineTo(px, py);
  }
  c.closePath();
  c.fillStyle = "#8b5a2b"; c.fill();
  c.save(); c.clip();
  const g = c.createRadialGradient(-r * 0.2, -r * 0.2 * squash, 1, 0, 0, r);
  g.addColorStop(0, "#d39a55"); g.addColorStop(0.7, "#b37838"); g.addColorStop(1, "#7a4a20");
  c.fillStyle = g; c.fillRect(-r, -r, 2 * r, 2 * r);
  // chocolate chips
  for (let i = 0; i < 7; i++) {
    const a = R() * Math.PI * 2, d = R() * r * 0.75;
    c.fillStyle = "#2a160a";
    c.beginPath(); c.ellipse(Math.cos(a) * d, Math.sin(a) * d * squash, r * 0.13, r * 0.09, R(), 0, Math.PI * 2); c.fill();
    c.fillStyle = "rgba(255,230,200,0.25)";
    c.beginPath(); c.arc(Math.cos(a) * d - 1, Math.sin(a) * d * squash - 1, r * 0.035, 0, Math.PI * 2); c.fill();
  }
  // baked cracks
  c.strokeStyle = "rgba(90,50,20,0.6)"; c.lineWidth = 0.8;
  for (let i = 0; i < 4; i++) {
    const a = R() * 6.28, d = R() * r * 0.6;
    c.beginPath(); c.moveTo(Math.cos(a) * d, Math.sin(a) * d * squash); c.lineTo(Math.cos(a) * d + 6, Math.sin(a) * d * squash + 1); c.stroke();
  }
  c.restore();
  // edge thickness
  c.fillStyle = "rgba(70,40,15,0.9)";
  c.beginPath(); c.ellipse(0, r * squash * 0.35, r * 0.98, r * squash, 0, 0, Math.PI); c.ellipse(0, 0, r * 0.98, r * squash, 0, Math.PI, 0, true); c.fill();
  c.restore();
}

/** Cookie slots on the plate in plate-local coordinates (draw order back to front). */
export type Slot = { x: number; y: number; r: number; seed: number; lift?: number };
export const COOKIE_SLOTS: Slot[] = [
  { x: -34, y: -6, r: 24, seed: 11 },
  { x: 12, y: -9, r: 25, seed: 12 },
  { x: 40, y: -1, r: 23, seed: 13 },
  { x: -12, y: 2, r: 24, seed: 14 },
  { x: 14, y: -14, r: 23, seed: 15, lift: 9 },
];

export type Crumb = { x: number; y: number; r: number; c: string };

export class CookiePlate {
  cookies = COOKIE_SLOTS.length;
  crumbs: Crumb[] = [];
  milk = 1;
  sprite: HTMLCanvasElement | null = null;
  private dirty = true;
  private L: Layout | null = null;
  bake(L: Layout) { this.L = L; this.dirty = true; }
  take(): Slot | null {
    if (this.cookies <= 0) return null;
    this.cookies--;
    this.dirty = true;
    return COOKIE_SLOTS[this.cookies];
  }
  give() { if (this.cookies < COOKIE_SLOTS.length) { this.cookies++; this.dirty = true; } }
  /** world position of the next cookie to be taken */
  topCookie() {
    const s = COOKIE_SLOTS[Math.max(0, this.cookies - 1)];
    return { x: G.plate.x + s.x, y: G.plate.y + s.y - (s.lift ?? 0) };
  }
  addCrumbs(x: number, y: number, n: number) {
    const R = Math.random;
    for (let i = 0; i < n; i++) {
      this.crumbs.push({ x: x - G.plate.x + (R() - 0.5) * 30, y: y - G.plate.y + (R() - 0.5) * 8, r: 0.8 + R() * 1.8, c: R() < 0.3 ? "#2a160a" : "#b37838" });
    }
    if (this.crumbs.length > 120) this.crumbs.splice(0, this.crumbs.length - 120);
    this.dirty = true;
  }
  private rebake() {
    const L = this.L!;
    // Bake at reduced resolution: when scaled up it reads as shallow depth-of-field blur.
    const W = 260, H = 190, k = Math.max(0.35, L.s * 0.55);
    const cv = makeCanvas(W * k, H * k);
    const c = ctx2d(cv);
    c.scale(k, k);
    c.translate(W / 2 - 25, 120);
    const p = G.plate;
    // contact shadow
    c.fillStyle = "rgba(0,0,0,0.45)";
    c.beginPath(); c.ellipse(4, 10, p.rx + 8, p.ry + 6, 0, 0, Math.PI * 2); c.fill();
    // plate: porcelain with holly-red rim band
    c.fillStyle = "#d9d2c4";
    c.beginPath(); c.ellipse(0, 0, p.rx, p.ry, 0, 0, Math.PI * 2); c.fill();
    c.strokeStyle = "#8f1a1e"; c.lineWidth = 3.2;
    c.beginPath(); c.ellipse(0, 0, p.rx - 7, p.ry - 3, 0, 0, Math.PI * 2); c.stroke();
    c.fillStyle = "#eae5da";
    c.beginPath(); c.ellipse(0, 1, p.rx - 14, p.ry - 6, 0, 0, Math.PI * 2); c.fill();
    c.fillStyle = "#a9a196";
    c.beginPath(); c.ellipse(0, 3, p.rx, p.ry, 0, 0.05, Math.PI - 0.05); c.ellipse(0, 0, p.rx, p.ry, 0, Math.PI - 0.05, 0.05, true); c.fill();
    // crumbs
    for (const cr of this.crumbs) { c.fillStyle = cr.c; c.fillRect(cr.x - cr.r / 2, cr.y - cr.r / 2, cr.r, cr.r * 0.8); }
    for (let i = 0; i < this.cookies; i++) {
      const s = COOKIE_SLOTS[i];
      drawCookie(c, s.x, s.y - (s.lift ?? 0), s.r, s.seed);
    }
    // glass of milk
    const mx = G.milk.x - p.x, my = G.milk.y - p.y;
    c.fillStyle = "rgba(0,0,0,0.4)";
    c.beginPath(); c.ellipse(mx + 4, my + 4, 26, 8, 0, 0, Math.PI * 2); c.fill();
    const gh = 96, top = my - gh;
    const level = top + 14 + (1 - this.milk) * 60;
    c.fillStyle = "#f1ede4";
    c.beginPath(); c.moveTo(mx - 21, level); c.lineTo(mx - 19, my); c.lineTo(mx + 19, my); c.lineTo(mx + 21, level); c.closePath(); c.fill();
    const mg = c.createLinearGradient(mx - 21, 0, mx + 21, 0);
    mg.addColorStop(0, "rgba(120,110,100,0.5)"); mg.addColorStop(0.4, "rgba(255,255,255,0)"); mg.addColorStop(1, "rgba(100,90,80,0.55)");
    c.fillStyle = mg; c.fillRect(mx - 22, level, 44, my - level);
    c.fillStyle = "#fbf8f2"; c.beginPath(); c.ellipse(mx, level, 21, 5, 0, 0, Math.PI * 2); c.fill();
    c.strokeStyle = "rgba(230,240,255,0.35)"; c.lineWidth = 1.6;
    c.beginPath(); c.moveTo(mx - 23, top); c.lineTo(mx - 20, my); c.moveTo(mx + 23, top); c.lineTo(mx + 20, my); c.stroke();
    c.beginPath(); c.ellipse(mx, top, 23, 6, 0, 0, Math.PI * 2); c.stroke();
    c.strokeStyle = "rgba(255,255,255,0.5)"; c.lineWidth = 2.5;
    c.beginPath(); c.moveTo(mx - 14, top + 10); c.lineTo(mx - 12, my - 8); c.stroke();
    this.sprite = cv;
    this.dirty = false;
  }
  draw(c: Ctx) {
    if (!this.L) return;
    if (this.dirty) this.rebake();
    const W = 260, H = 190;
    c.drawImage(this.sprite!, G.plate.x - W / 2 + 25, G.plate.y - 120, W, H);
  }
}

// ------------------------------------------------------------------------------------------
// Foreground candle (strong depth-of-field blur)
// ------------------------------------------------------------------------------------------

export class Candle {
  sprite: HTMLCanvasElement | null = null;
  bake(L: Layout) {
    const { w, h } = G.candle;
    const W = w + 60, H = h + 40;
    const k = Math.max(0.18, L.s * 0.22); // very low res -> heavy blur when scaled
    const cv = makeCanvas(W * k, H * k);
    const c = ctx2d(cv);
    c.scale(k, k);
    c.translate(W / 2, H - 10);
    // brass dish
    c.fillStyle = "#4a3414";
    c.beginPath(); c.ellipse(0, 0, w * 0.75, 12, 0, 0, Math.PI * 2); c.fill();
    c.fillStyle = "#7a5a24";
    c.beginPath(); c.ellipse(0, -3, w * 0.7, 9, 0, 0, Math.PI * 2); c.fill();
    // pillar
    const g = c.createLinearGradient(-w / 2, 0, w / 2, 0);
    g.addColorStop(0, "#6e5e4c"); g.addColorStop(0.3, "#d8c8ae"); g.addColorStop(0.55, "#efe2c8"); g.addColorStop(1, "#5a4a3a");
    c.fillStyle = g;
    c.beginPath(); c.moveTo(-w / 2, -6); c.lineTo(-w / 2, -h + 12); c.quadraticCurveTo(0, -h - 2, w / 2, -h + 12); c.lineTo(w / 2, -6); c.closePath(); c.fill();
    // drips
    c.fillStyle = "#e9dcc2";
    for (const [dx, len] of [[-26, 40], [-8, 22], [18, 55], [30, 18]]) {
      c.beginPath(); c.roundRect(dx - 4, -h + 8, 8, len, 4); c.fill();
    }
    // melt pool
    c.fillStyle = "#f5ead2";
    c.beginPath(); c.ellipse(0, -h + 12, w / 2 - 6, 7, 0, 0, Math.PI * 2); c.fill();
    c.strokeStyle = "#1a120a"; c.lineWidth = 2;
    c.beginPath(); c.moveTo(0, -h + 12); c.quadraticCurveTo(1, -h + 4, 2, -h); c.stroke();
    this.sprite = cv;
  }
  drawBody(c: Ctx) {
    if (!this.sprite) return;
    const { x, y, w, h } = G.candle;
    const W = w + 60, H = h + 40;
    c.drawImage(this.sprite, x - W / 2, y - H + 10, W, H);
  }
  drawFlame(c: Ctx, F: FireLight) {
    const { x, y, h } = G.candle;
    const fy = y - h - 2;
    const f = F.candleFlicker;
    const sway = fbm1(F.t * 1.7 + 50, 2) * 4;
    c.globalCompositeOperation = "lighter";
    // wax translucency glow just under the flame
    c.globalAlpha = 0.35 * f;
    c.drawImage(glowSprite(255, 150, 60, 64, 0.1), x - 46, fy - 10, 92, 50);
    // outer halo
    c.globalAlpha = 0.28 * f;
    c.drawImage(glowSprite(255, 140, 50, 64, 0.05), x - 70 + sway, fy - 110, 140, 150);
    // flame body (blurred: drawn as stacked glow sprites)
    const hgt = 46 * f;
    for (let i = 0; i < 6; i++) {
      const u = i / 5;
      const yy = fy - u * hgt;
      const r = (1 - u * 0.8) * 10;
      c.globalAlpha = clamp(0.55 * (1 - u * 0.5));
      const col = u < 0.25 ? [255, 235, 190] : [255, 170 - u * 60, 60];
      c.drawImage(glowSprite(col[0], Math.round(col[1]), col[2], 32, 0.35), x + sway * u - r * 1.6, yy - r * 1.6, r * 3.2, r * 3.2);
    }
    // blue root
    c.globalAlpha = 0.25;
    c.drawImage(glowSprite(90, 120, 255, 32, 0.3), x - 7, fy - 6, 14, 12);
    c.globalAlpha = 1;
    c.globalCompositeOperation = "source-over";
  }
}
