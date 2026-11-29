// Rigid bodies: wrapped gifts (with a burn sequence) and Krampus's lump of coal.
// Impulse-based 2D physics against a depth-aware ground: bodies carry a pseudo-depth z (0 = back of the
// firebox, 1 = front edge of the hearth) which sets their scale and the height of the surface under them.

import { G, Layout } from "@/engine/layout";
import { clamp, lerp, rng, type Vec } from "@/engine/math";
import { logPileTop, PAPERS, type PaperStyle, ctx2d, makeCanvas } from "./textures";

type Ctx = CanvasRenderingContext2D;

export type Contact = { impulse: number; x: number; y: number };

export class RigidBody {
  x: number; y: number; a = 0;
  vx = 0; vy = 0; va = 0;
  z = 0.5; vz = 0;
  mass = 1; inertia = 1;
  restitution = 0.35; friction = 0.6;
  asleep = false;
  /** local-space hull */
  hull: Vec[] = [];
  /** when true, the body can land on the burning logs */
  onLogs = false;
  onContact: ((c: Contact) => void) | null = null;
  kinematic = false;
  private lastHit = 0;
  age = 0;

  constructor(x: number, y: number) { this.x = x; this.y = y; }

  scale() { return 0.78 + 0.22 * this.z; }

  ground(x: number): number {
    if (this.onLogs && Math.abs(x) < 215 && this.z < 0.4) return logPileTop(x);
    const h = G.hearth;
    if (this.z >= 0.55 && (x < h.x0 - 6 || x > h.x1 + 6)) return G.floorY + 34 + (this.z - 0.55) * 120; // fell off the hearth
    return lerp(282, 332, clamp(this.z));
  }

  step(dt: number) {
    this.age += dt;
    if (this.kinematic || this.asleep) return;
    const sub = 4, h = dt / sub;
    for (let s = 0; s < sub; s++) {
      this.vy += 1500 * h;
      this.z = clamp(this.z + this.vz * h, 0, 1);
      if (this.z <= 0 || this.z >= 1) this.vz = 0;
      this.x += this.vx * h; this.y += this.vy * h; this.a += this.va * h;
      this.collide(h);
    }
    this.vx *= 1 - 0.05 * dt; this.va *= 1 - 0.3 * dt;
    if (Math.abs(this.vx) + Math.abs(this.vy) < 4 && Math.abs(this.va) < 0.05 && this.restingTime() > 0.4) this.asleep = true;
  }

  private rest = 0;
  restingTime() { return this.rest; }

  private collide(dt: number) {
    const k = this.scale();
    const ca = Math.cos(this.a), sa = Math.sin(this.a);
    let deepest = -1, pen = 0;
    const world = this.hull.map((p) => ({ x: this.x + (p.x * ca - p.y * sa) * k, y: this.y + (p.x * sa + p.y * ca) * k }));
    let touching = false;
    world.forEach((w, i) => {
      const g = this.ground(w.x);
      const d = w.y - g;
      if (d > 0) { touching = true; if (d > pen) { pen = d; deepest = i; } }
    });
    if (!touching) { this.rest = 0; return; }
    // resolve each penetrating corner (up to 2) with an impulse
    const order = world.map((w, i) => ({ i, d: w.y - this.ground(w.x) })).filter((o) => o.d > 0).sort((a, b) => b.d - a.d).slice(0, 2);
    for (const o of order) {
      const w = world[o.i];
      const rx = w.x - this.x, ry = w.y - this.y;
      const vcx = this.vx - this.va * ry, vcy = this.vy + this.va * rx;
      if (vcy > 0) {
        const invI = 1 / this.inertia, invM = 1 / this.mass;
        const rn = rx; // r x n for n = (0,-1) -> -(rx), squared anyway
        const j = ((1 + this.restitution) * vcy) / (invM + rn * rn * invI);
        this.vy -= j * invM;
        this.va -= rx * j * invI;
        // friction along x
        const vt = vcx;
        let jt = -vt / (invM + ry * ry * invI);
        const maxF = this.friction * j;
        jt = clamp(jt, -maxF, maxF);
        this.vx += jt * invM;
        this.va -= ry * jt * invI;
        if (this.onLogs && this.z < 0.4 && Math.abs(this.x) < 215) {
          this.vx *= 0.3; this.va *= 0.4; this.restitution = 0.08; this.friction = 1.2;
          this.x = clamp(this.x, -150, 150);
        }
        if (j > 40 && this.age - this.lastHit > 0.12 && this.onContact) {
          this.lastHit = this.age;
          this.onContact({ impulse: j, x: w.x, y: w.y });
        }
      }
    }
    // positional correction
    this.y -= pen * 0.8;
    void deepest;
    if (Math.abs(this.vy) < 30) this.rest += dt; else this.rest = 0;
  }
}

// ------------------------------------------------------------------------------------------
// Gift
// ------------------------------------------------------------------------------------------

const patternCache = new Map<string, HTMLCanvasElement>();
function paperCanvas(p: PaperStyle) {
  let c = patternCache.get(p.name);
  if (!c) {
    c = makeCanvas(128, 128);
    p.paint(ctx2d(c), 128, 128);
    patternCache.set(p.name, c);
  }
  return c;
}

export class Gift extends RigidBody {
  w: number; h: number;
  paper: PaperStyle;
  /** 0 = pristine .. 1 = gone */
  burn = 0;
  burning = false;
  /** clip to the firebox opening while still up the chimney */
  inChimney = true;
  private seed = Math.random() * 1000;
  private charMask: number[];

  constructor(x: number, y: number, paper?: PaperStyle) {
    super(x, y);
    this.paper = paper ?? PAPERS[Math.floor(Math.random() * PAPERS.length)];
    this.w = 92 + Math.random() * 34;
    this.h = 68 + Math.random() * 26;
    const hw = this.w / 2, hh = this.h / 2;
    this.hull = [{ x: -hw, y: -hh }, { x: hw, y: -hh }, { x: hw, y: hh }, { x: -hw, y: hh }];
    this.mass = (this.w * this.h) / 2000;
    this.inertia = (this.mass * (this.w * this.w + this.h * this.h)) / 12;
    this.restitution = 0.32;
    this.friction = 0.5;
    const R = rng(this.seed | 0);
    this.charMask = Array.from({ length: 16 }, () => R());
  }

  /** Albedo draw (lit later by the scene). */
  draw(c: Ctx) {
    if (this.burn >= 1) return;
    const k = this.scale();
    const b = this.burn;
    // the box sags and shrinks as it burns away
    const sag = clamp((b - 0.45) / 0.55);
    const w = this.w, h = this.h * (1 - sag * 0.65);
    c.save();
    c.translate(this.x, this.y + (this.h - h) * 0.5 * k);
    c.rotate(this.a);
    c.scale(k, k);
    const hw = w / 2, hh = h / 2;
    const depth = 10;
    // top face (pseudo 3D)
    c.fillStyle = "#000";
    c.beginPath(); c.moveTo(-hw, -hh); c.lineTo(-hw + depth, -hh - depth * 0.7); c.lineTo(hw + depth, -hh - depth * 0.7); c.lineTo(hw, -hh); c.closePath();
    c.save(); c.clip();
    c.fillStyle = c.createPattern(paperCanvas(this.paper), "repeat")!;
    c.fillRect(-hw, -hh - depth, w + depth, depth + 1);
    c.fillStyle = "rgba(255,255,255,0.12)"; c.fillRect(-hw, -hh - depth, w + depth, depth + 1);
    c.restore();
    // right side face
    c.beginPath(); c.moveTo(hw, -hh); c.lineTo(hw + depth, -hh - depth * 0.7); c.lineTo(hw + depth, hh - depth * 0.7); c.lineTo(hw, hh); c.closePath();
    c.save(); c.clip();
    c.fillStyle = c.createPattern(paperCanvas(this.paper), "repeat")!;
    c.fillRect(hw, -hh - depth, depth + 1, h + depth);
    c.fillStyle = "rgba(0,0,0,0.35)"; c.fillRect(hw, -hh - depth, depth + 1, h + depth);
    c.restore();
    // front face
    c.save();
    c.beginPath(); c.rect(-hw, -hh, w, h); c.clip();
    c.fillStyle = c.createPattern(paperCanvas(this.paper), "repeat")!;
    c.fillRect(-hw, -hh, w, h);
    // paper folds / crease shading
    const g = c.createLinearGradient(0, -hh, 0, hh);
    g.addColorStop(0, "rgba(255,255,255,0.12)"); g.addColorStop(0.5, "rgba(0,0,0,0)"); g.addColorStop(1, "rgba(0,0,0,0.3)");
    c.fillStyle = g; c.fillRect(-hw, -hh, w, h);
    c.strokeStyle = "rgba(0,0,0,0.25)"; c.lineWidth = 1;
    c.beginPath(); c.moveTo(-hw + 3, hh - 6); c.lineTo(-hw + 12, hh - 1); c.moveTo(hw - 3, hh - 6); c.lineTo(hw - 12, hh - 1); c.stroke();
    // ribbon cross
    c.fillStyle = this.paper.ribbon;
    c.fillRect(-5, -hh, 10, h);
    c.fillRect(-hw, -4, w, 8);
    c.fillStyle = this.paper.ribbonHi; c.globalAlpha = 0.45;
    c.fillRect(-3, -hh, 2, h); c.fillRect(-hw, -3, w, 1.5);
    c.globalAlpha = 1;
    // charring creeps up from below, along a ragged front
    if (b > 0) this.drawChar(c, hw, hh, b);
    c.restore();
    // bow on top
    if (b < 0.55) {
      c.save();
      c.translate(depth * 0.4, -hh - depth * 0.4);
      c.globalAlpha = 1 - clamp((b - 0.35) / 0.2);
      c.fillStyle = this.paper.ribbon; c.strokeStyle = "rgba(0,0,0,0.35)"; c.lineWidth = 1;
      for (const s of [-1, 1]) {
        c.beginPath(); c.moveTo(0, 0);
        c.bezierCurveTo(s * 10, -18, s * 26, -12, s * 20, -2);
        c.bezierCurveTo(s * 16, 3, s * 6, 2, 0, 0);
        c.fill(); c.stroke();
        c.beginPath(); c.moveTo(0, 0); c.quadraticCurveTo(s * 8, 8, s * 12, 16); c.lineTo(s * 8, 17); c.quadraticCurveTo(s * 5, 8, 0, 2); c.fill();
      }
      c.beginPath(); c.ellipse(0, -1, 5, 4, 0, 0, Math.PI * 2); c.fill(); c.stroke();
      c.restore();
    }
    c.restore();
  }

  private charFront(hw: number, hh: number, b: number) {
    // y of the burn front at x (local); rises with b, ragged
    const p = clamp(b / 0.55);
    return (x: number) => {
      const u = (x + hw) / (2 * hw);
      const i = Math.floor(u * 15), f = u * 15 - i;
      const n = lerp(this.charMask[i] ?? 0.5, this.charMask[i + 1] ?? 0.5, f);
      return hh - p * (2 * hh + 30) + n * 18 - 6;
    };
  }

  private drawChar(c: Ctx, hw: number, hh: number, b: number) {
    const front = this.charFront(hw, hh, b);
    c.beginPath();
    c.moveTo(-hw - 2, hh + 2);
    for (let x = -hw; x <= hw; x += 4) c.lineTo(x, front(x));
    c.lineTo(hw + 2, hh + 2);
    c.closePath();
    c.fillStyle = "#120c09";
    c.fill();
    // scorched brown band ahead of the char line
    c.beginPath();
    for (let x = -hw; x <= hw; x += 4) c.lineTo(x, front(x) - 8);
    for (let x = hw; x >= -hw; x -= 4) c.lineTo(x, front(x));
    c.closePath();
    c.fillStyle = "rgba(70,35,12,0.75)";
    c.fill();
  }

  /** Emissive: glowing burn front + ember speckles. */
  drawGlow(c: Ctx, t: number) {
    if (this.burn <= 0 || this.burn >= 1) return;
    const k = this.scale();
    const b = this.burn;
    const sag = clamp((b - 0.45) / 0.55);
    const w = this.w, h = this.h * (1 - sag * 0.65);
    const hw = w / 2, hh = h / 2;
    const front = this.charFront(hw, hh, b);
    c.save();
    c.translate(this.x, this.y + (this.h - h) * 0.5 * k);
    c.rotate(this.a);
    c.scale(k, k);
    c.beginPath(); c.rect(-hw - 2, -hh - 12, w + 14, h + 14); c.clip();
    c.globalCompositeOperation = "lighter";
    c.lineJoin = "round";
    const fl = 0.7 + 0.3 * Math.sin(t * 23 + this.seed);
    for (const [wid, col] of [[7, `rgba(255,90,20,${0.35 * fl})`], [3, `rgba(255,170,60,${0.8 * fl})`], [1.2, `rgba(255,240,200,${0.9 * fl})`]] as const) {
      c.strokeStyle = col; c.lineWidth = wid;
      c.beginPath();
      for (let x = -hw; x <= hw; x += 4) c.lineTo(x, front(x));
      c.stroke();
    }
    // smouldering speckles inside the charred area
    const R = rng((this.seed * 7) | 0);
    for (let i = 0; i < 26; i++) {
      const x = -hw + R() * w, y = front(x) + 4 + R() * (hh - front(x));
      if (y > hh) continue;
      const a = (0.4 + 0.6 * Math.sin(t * (3 + R() * 6) + R() * 10)) * (1 - sag * 0.5);
      c.fillStyle = `rgba(255,${80 + R() * 80},20,${clamp(a)})`;
      c.beginPath(); c.arc(x, y, 1 + R() * 1.8, 0, Math.PI * 2); c.fill();
    }
    c.restore();
  }

  /** Points along the burn front in world space (to emit coloured flames from). */
  frontPoints(n: number): Vec[] {
    const k = this.scale();
    const sag = clamp((this.burn - 0.45) / 0.55);
    const h = this.h * (1 - sag * 0.65);
    const hw = this.w / 2, hh = h / 2;
    const front = this.charFront(hw, hh, this.burn);
    const ca = Math.cos(this.a), sa = Math.sin(this.a);
    const out: Vec[] = [];
    for (let i = 0; i < n; i++) {
      const lx = -hw + Math.random() * this.w;
      const ly = Math.max(-hh - 6, front(lx));
      out.push({ x: this.x + (lx * ca - ly * sa) * k, y: this.y + (this.h - h) * 0.5 * k + (lx * sa + ly * ca) * k });
    }
    return out;
  }
}

// ------------------------------------------------------------------------------------------
// Coal
// ------------------------------------------------------------------------------------------

export class Coal extends RigidBody {
  heat = 1;
  private shape: Vec[];
  private seed = Math.random() * 1000;
  constructor(x: number, y: number) {
    super(x, y);
    const R = rng((Math.random() * 1e6) | 0);
    const n = 9;
    this.shape = Array.from({ length: n }, (_, i) => {
      const a = (i / n) * Math.PI * 2, r = 21 + R() * 10;
      return { x: Math.cos(a) * r * 1.15, y: Math.sin(a) * r };
    });
    this.hull = this.shape;
    this.mass = 0.9; this.inertia = 0.9 * 25 * 25 * 0.5;
    this.restitution = 0.25; this.friction = 0.45;
    this.z = 0.85;
  }
  draw(c: Ctx) {
    const k = this.scale();
    c.save(); c.translate(this.x, this.y); c.rotate(this.a); c.scale(k, k);
    c.beginPath(); this.shape.forEach((p, i) => (i ? c.lineTo(p.x, p.y) : c.moveTo(p.x, p.y))); c.closePath();
    c.fillStyle = "#121111"; c.fill();
    // faceted glassy facets
    const R = rng(this.seed | 0);
    for (let i = 0; i < this.shape.length; i++) {
      const p = this.shape[i], q = this.shape[(i + 1) % this.shape.length];
      c.fillStyle = `rgba(${90 + R() * 60},${90 + R() * 60},${100 + R() * 60},${0.15 + R() * 0.25})`;
      c.beginPath(); c.moveTo(0, 0); c.lineTo(p.x * 0.9, p.y * 0.9); c.lineTo(q.x * 0.9, q.y * 0.9); c.closePath(); c.fill();
    }
    c.restore();
  }
  drawGlow(c: Ctx, t: number) {
    if (this.heat <= 0.01) return;
    const k = this.scale();
    c.save(); c.translate(this.x, this.y); c.rotate(this.a); c.scale(k, k);
    c.globalCompositeOperation = "lighter";
    const R = rng((this.seed * 3) | 0);
    for (let i = 0; i < 5; i++) {
      const a = R() * 6.28, r = R() * 8;
      const fl = 0.6 + 0.4 * Math.sin(t * (2 + R() * 4) + R() * 6);
      c.strokeStyle = `rgba(255,${70 + R() * 60},20,${clamp(this.heat * fl * 0.9)})`;
      c.lineWidth = 1.4;
      c.beginPath(); c.moveTo(Math.cos(a) * r, Math.sin(a) * r); c.lineTo(Math.cos(a) * r + (R() - 0.5) * 14, Math.sin(a) * r + (R() - 0.5) * 10); c.stroke();
    }
    const g = c.createRadialGradient(0, 0, 0, 0, 0, 52);
    g.addColorStop(0, `rgba(255,80,20,${0.35 * this.heat})`); g.addColorStop(1, "rgba(255,60,10,0)");
    c.fillStyle = g; c.fillRect(-52, -52, 104, 104);
    c.restore();
  }
}

/** Offscreen scratch canvas helper (reused). */
export function scratch(L: Layout) { return makeCanvas(L.w, L.h); }
