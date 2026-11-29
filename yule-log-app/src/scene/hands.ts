// Articulated, procedurally drawn arms: Santa's white-gloved hand in a red velvet sleeve, and Krampus's
// long clawed, furred hand with a rusted chain. Both are drawn in "albedo" (unlit) colours; the scene's
// light pass then multiplies them by the fire's light, and a rim pass adds a warm edge on the fire side.

import { bez, clamp, lerp, rng, Spring2, type Vec } from "@/engine/math";

type Ctx = CanvasRenderingContext2D;

export type HandKind = "santa" | "krampus";

type Finger = { bx: number; by: number; ang: number; segs: number[]; w: number };

const SANTA_FINGERS: Finger[] = [
  { bx: 44, by: -15, ang: -0.1, segs: [21, 14, 11], w: 12.5 },
  { bx: 46, by: -5, ang: -0.03, segs: [24, 15, 12], w: 13 },
  { bx: 45, by: 5, ang: 0.04, segs: [23, 14, 11], w: 12.5 },
  { bx: 41, by: 14.5, ang: 0.12, segs: [18, 11, 9.5], w: 11 },
];
const KRAMPUS_FINGERS: Finger[] = [
  { bx: 40, by: -13, ang: -0.16, segs: [32, 24, 17], w: 8.5 },
  { bx: 42, by: -4.5, ang: -0.04, segs: [37, 27, 19], w: 9 },
  { bx: 41, by: 4.5, ang: 0.07, segs: [34, 25, 17], w: 8.5 },
  { bx: 37, by: 12.5, ang: 0.2, segs: [27, 19, 14], w: 7.5 },
];

export type HandState = {
  wrist: Vec;
  angle: number;
  curl: number;
  pinch: number;
  spread: number;
  flip: boolean;
  root: Vec;
  /** sideways bow of the arm (units), signed */
  bow: number;
};

type Link = { x: number; y: number; px: number; py: number };

export class Hand {
  s: HandState;
  /** smoothed wrist for organic follow-through */
  private sp: Spring2;
  private chain: Link[] = [];
  private furSeed: number;
  holding: ((c: Ctx) => void) | null = null;
  /** overall scale of hand + forearm (units) */
  size: number;

  constructor(public kind: HandKind, root: Vec, wrist: Vec) {
    this.size = kind === "santa" ? 1.6 : 1.9;
    this.s = { wrist: { ...wrist }, angle: 0, curl: 0.15, pinch: 0, spread: 0.2, flip: false, root, bow: 60 };
    this.sp = new Spring2(wrist.x, wrist.y, kind === "santa" ? 90 : 55, kind === "santa" ? 16 : 11);
    this.furSeed = Math.random() * 1000;
    if (kind === "krampus") for (let i = 0; i < 9; i++) this.chain.push({ x: wrist.x, y: wrist.y + i * 7, px: wrist.x, py: wrist.y + i * 7 });
  }

  /** Smoothed wrist position (the drawn one). */
  wrist(): Vec { return { x: this.sp.x.x, y: this.sp.y.x }; }
  snap() { this.sp.set(this.s.wrist.x, this.s.wrist.y); }

  /** World-space point between thumb and fingertips where held items sit. */
  grip(): Vec {
    const w = this.wrist();
    const k = this.size;
    const reach = (this.kind === "santa" ? 62 - this.s.curl * 14 : 74 - this.s.curl * 22) * k;
    const side = this.s.flip ? -1 : 1;
    const a = this.s.angle;
    return { x: w.x + Math.cos(a) * reach - Math.sin(a) * 8 * k * side, y: w.y + Math.sin(a) * reach + Math.cos(a) * 8 * k * side };
  }

  /** Approximate fingertip point (for taps / slaps). */
  tip(): Vec {
    const w = this.wrist();
    const reach = (this.kind === "santa" ? 86 - this.s.curl * 30 : 112 - this.s.curl * 50) * this.size;
    return { x: w.x + Math.cos(this.s.angle) * reach, y: w.y + Math.sin(this.s.angle) * reach };
  }

  update(dt: number) {
    this.sp.step(this.s.wrist.x, this.s.wrist.y, dt);
    if (this.kind === "krampus") {
      // verlet chain hanging from the wrist shackle
      const w = this.wrist();
      const k = this.size;
      const anchor = { x: w.x - Math.cos(this.s.angle) * 6 * k + Math.sin(this.s.angle) * 10 * k, y: w.y - Math.sin(this.s.angle) * 6 * k + 10 * k };
      const seg = 7 * k;
      for (let i = 0; i < this.chain.length; i++) {
        const l = this.chain[i];
        if (i === 0) { l.x = anchor.x; l.y = anchor.y; l.px = l.x; l.py = l.y; continue; }
        const vx = (l.x - l.px) * 0.985, vy = (l.y - l.py) * 0.985;
        l.px = l.x; l.py = l.y;
        l.x += vx; l.y += vy + 900 * dt * dt;
      }
      for (let it = 0; it < 6; it++) {
        for (let i = 1; i < this.chain.length; i++) {
          const a = this.chain[i - 1], b = this.chain[i];
          const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 1;
          const diff = (d - seg) / d;
          if (i === 1) { b.x -= dx * diff; b.y -= dy * diff; }
          else { a.x += dx * diff * 0.5; a.y += dy * diff * 0.5; b.x -= dx * diff * 0.5; b.y -= dy * diff * 0.5; }
        }
      }
    }
  }

  /** Speed of the wrist (for rattles and whooshes). */
  speed() { return Math.hypot(this.sp.x.v, this.sp.y.v); }

  // -----------------------------------------------------------------------------------------
  draw(c: Ctx, lightDir: Vec) {
    const w = this.wrist();
    const a = this.s.angle;
    const dir = { x: Math.cos(a), y: Math.sin(a) };
    const root = this.s.root;
    const len = Math.hypot(w.x - root.x, w.y - root.y);
    const toW = { x: (w.x - root.x) / len, y: (w.y - root.y) / len };
    const nrm = { x: -toW.y, y: toW.x };
    const c1 = { x: root.x + toW.x * len * 0.35 + nrm.x * this.s.bow, y: root.y + toW.y * len * 0.35 + nrm.y * this.s.bow };
    const c2 = { x: w.x - dir.x * len * 0.3 + nrm.x * this.s.bow * 0.3, y: w.y - dir.y * len * 0.3 + nrm.y * this.s.bow * 0.3 };
    const isSanta = this.kind === "santa";
    const r0 = (isSanta ? 30 : 22) * this.size, r1 = (isSanta ? 21 : 11) * this.size;

    this.drawArm(c, root, c1, c2, w, r0, r1, lightDir);
    if (!isSanta) this.drawChain(c, true);

    c.save();
    c.translate(w.x, w.y);
    c.rotate(a);
    c.scale(this.size, this.size);
    if (this.s.flip) c.scale(1, -1);
    // light direction in hand-local space
    const ca = Math.cos(-a), sa = Math.sin(-a);
    const ll = { x: lightDir.x * ca - lightDir.y * sa, y: (lightDir.x * sa + lightDir.y * ca) * (this.s.flip ? -1 : 1) };
    if (isSanta) this.drawGlove(c, ll); else this.drawClaw(c, ll);
    c.restore();
    if (!isSanta) this.drawChain(c, false);
  }

  private drawArm(c: Ctx, p0: Vec, p1: Vec, p2: Vec, p3: Vec, r0: number, r1: number, L: Vec) {
    const N = 28;
    const pts: Vec[] = [], nor: Vec[] = [], rad: number[] = [];
    for (let i = 0; i <= N; i++) {
      const t = i / N;
      const p = bez(p0, p1, p2, p3, t);
      const q = bez(p0, p1, p2, p3, Math.min(1, t + 0.01));
      const o = bez(p0, p1, p2, p3, Math.max(0, t - 0.01));
      const d = Math.hypot(q.x - o.x, q.y - o.y) || 1;
      pts.push(p);
      nor.push({ x: -(q.y - o.y) / d, y: (q.x - o.x) / d });
      rad.push(lerp(r0, r1, t * t * 0.6 + t * 0.4));
    }
    const outline = () => {
      c.beginPath();
      for (let i = 0; i <= N; i++) c.lineTo(pts[i].x + nor[i].x * rad[i], pts[i].y + nor[i].y * rad[i]);
      for (let i = N; i >= 0; i--) c.lineTo(pts[i].x - nor[i].x * rad[i], pts[i].y - nor[i].y * rad[i]);
      c.closePath();
    };
    // which side faces the light
    const side = Math.sign(nor[N >> 1].x * L.x + nor[N >> 1].y * L.y) || 1;
    const stroke = (off: number, width: number, col: string) => {
      c.strokeStyle = col; c.lineWidth = width; c.lineCap = "round"; c.lineJoin = "round";
      c.beginPath();
      for (let i = 0; i <= N; i++) c.lineTo(pts[i].x + nor[i].x * rad[i] * off * side, pts[i].y + nor[i].y * rad[i] * off * side);
      c.stroke();
    };

    if (this.kind === "santa") {
      outline(); c.fillStyle = "#6e0b12"; c.fill();
      c.save(); outline(); c.clip();
      stroke(-0.75, r0 * 0.9, "rgba(30,0,4,0.55)");
      stroke(0.2, r0 * 0.9, "rgba(170,22,34,0.6)");
      stroke(0.45, r0 * 0.35, "rgba(214,60,66,0.45)");
      // velvet sheen at the silhouette
      stroke(0.95, 3, "rgba(230,110,110,0.35)");
      // bunching folds near the cuff
      for (let k = 0; k < 6; k++) {
        const i = N - 2 - k * 3;
        if (i < 1) break;
        const p = pts[i], n = nor[i], r = rad[i];
        c.strokeStyle = `rgba(35,0,6,${0.45 - k * 0.05})`;
        c.lineWidth = 2.5;
        c.beginPath();
        c.moveTo(p.x + n.x * r, p.y + n.y * r);
        c.quadraticCurveTo(p.x + (pts[i + 1].x - p.x) * 2.5, p.y + (pts[i + 1].y - p.y) * 2.5, p.x - n.x * r * 0.7, p.y - n.y * r * 0.7);
        c.stroke();
      }
      c.restore();
      // white fur cuff at the wrist
      const p = pts[N], n = nor[N];
      const t = { x: n.y, y: -n.x };
      const R = rng(42);
      c.save();
      c.translate(p.x - t.x * 4, p.y - t.y * 4);
      c.rotate(Math.atan2(t.y, t.x));
      c.fillStyle = "#d8d0c2";
      c.beginPath(); c.ellipse(-6, 0, 15, r1 + 9, 0, 0, Math.PI * 2); c.fill();
      for (let i = 0; i < 140; i++) {
        const u = R() * Math.PI * 2, rr = Math.sqrt(R());
        const x = -6 + Math.cos(u) * 15 * rr, y = Math.sin(u) * (r1 + 9) * rr;
        c.fillStyle = R() < 0.55 ? `rgba(255,252,245,${0.6 + R() * 0.4})` : `rgba(140,130,118,${0.3 + R() * 0.3})`;
        c.beginPath(); c.arc(x + (rr > 0.85 ? (R() - 0.5) * 5 : 0), y, 1.6 + R() * 2.8, 0, Math.PI * 2); c.fill();
      }
      c.restore();
    } else {
      // Krampus: sinewy forearm buried in matted fur
      outline(); c.fillStyle = "#1c1410"; c.fill();
      c.save(); outline(); c.clip();
      stroke(-0.7, r0, "rgba(0,0,0,0.5)");
      stroke(0.35, r0 * 0.5, "rgba(80,62,48,0.35)");
      c.restore();
      const R = rng(this.furSeed | 0);
      c.lineCap = "round";
      for (let i = 0; i < N; i++) {
        const p = pts[i], n = nor[i], r = rad[i];
        const tdir = { x: pts[i + 1].x - p.x, y: pts[i + 1].y - p.y };
        const tl = Math.hypot(tdir.x, tdir.y) || 1;
        for (let k = 0; k < 9; k++) {
          const s = (R() * 2 - 1);
          const base = { x: p.x + n.x * r * s, y: p.y + n.y * r * s };
          const out = Math.abs(s) > 0.75 ? s * 7 : 0;
          const L2 = 9 + R() * 14;
          c.strokeStyle = R() < 0.7 ? `rgba(${28 + R() * 20},${20 + R() * 12},${14 + R() * 8},0.9)` : "rgba(70,55,42,0.7)";
          c.lineWidth = 1 + R() * 1.6;
          c.beginPath();
          c.moveTo(base.x, base.y);
          c.quadraticCurveTo(
            base.x + (tdir.x / tl) * L2 * 0.6 + n.x * out * 0.5,
            base.y + (tdir.y / tl) * L2 * 0.6 + n.y * out * 0.5,
            base.x + (tdir.x / tl) * L2 + n.x * (out + (R() - 0.5) * 6),
            base.y + (tdir.y / tl) * L2 + n.y * (out + (R() - 0.5) * 6),
          );
          c.stroke();
        }
      }
    }
  }

  private seg(c: Ctx, x0: number, y0: number, x1: number, y1: number, w: number, base: string, dark: string, hi: string, ll: Vec) {
    c.lineCap = "round";
    c.strokeStyle = dark; c.lineWidth = w + 2.2;
    c.beginPath(); c.moveTo(x0, y0); c.lineTo(x1, y1); c.stroke();
    c.strokeStyle = base; c.lineWidth = w;
    c.beginPath(); c.moveTo(x0, y0); c.lineTo(x1, y1); c.stroke();
    c.strokeStyle = hi; c.lineWidth = w * 0.38;
    const ox = ll.x * w * 0.22, oy = ll.y * w * 0.22;
    c.beginPath(); c.moveTo(x0 + ox, y0 + oy); c.lineTo(x1 + ox, y1 + oy); c.stroke();
  }

  /** Forward kinematics for one finger; returns joint list. Curl foreshortens (fingers fold into the palm). */
  private fingerJoints(f: Finger, curl: number, spread: number, extraCurl = 0) {
    const pts: Vec[] = [{ x: f.bx, y: f.by * (1 + spread * 0.25) }];
    let ang = f.ang * (1 + spread * 1.5);
    const k = clamp(curl + extraCurl, 0, 1.2);
    const bends = [0.65, 1.15, 0.85];
    let fold = 0;
    for (let i = 0; i < f.segs.length; i++) {
      fold += bends[i] * k;
      const proj = f.segs[i] * Math.cos(Math.min(fold, 2.6));
      ang += 0.12 * k; // fingers drift toward the palm side as they curl
      const p = pts[pts.length - 1];
      pts.push({ x: p.x + Math.cos(ang) * proj, y: p.y + Math.sin(ang) * proj });
    }
    return pts;
  }

  private drawGlove(c: Ctx, ll: Vec) {
    const { curl, pinch, spread } = this.s;
    const base = "#ebe6dc", dark = "#8f8a80", hi = "#ffffff";
    // fingers behind palm when curled (back of the hand towards viewer)
    const fingers = SANTA_FINGERS.map((f, i) => this.fingerJoints(f, curl, spread, i === 0 ? -pinch * 0.3 : pinch * 0.15));
    // palm / back of hand
    c.fillStyle = base;
    c.strokeStyle = dark; c.lineWidth = 2;
    c.beginPath();
    c.moveTo(-6, -17); c.quadraticCurveTo(22, -24, 46, -21); c.quadraticCurveTo(54, 0, 44, 21);
    c.quadraticCurveTo(20, 24, -6, 17); c.quadraticCurveTo(-10, 0, -6, -17);
    c.closePath(); c.fill(); c.stroke();
    // form shading
    const g = c.createLinearGradient(0, -22, 0, 22);
    g.addColorStop(0, ll.y < 0 ? "rgba(255,255,255,0.35)" : "rgba(0,0,0,0.18)");
    g.addColorStop(0.5, "rgba(0,0,0,0)");
    g.addColorStop(1, ll.y < 0 ? "rgba(0,0,0,0.22)" : "rgba(255,255,255,0.25)");
    c.fillStyle = g; c.fill();
    // glove "points" stitching on the back of the hand
    c.strokeStyle = "rgba(120,112,100,0.7)"; c.lineWidth = 1;
    for (const y of [-9, 0, 9]) { c.beginPath(); c.moveTo(6, y * 0.9); c.quadraticCurveTo(22, y, 36, y * 1.15); c.stroke(); }
    // fingers
    for (let i = fingers.length - 1; i >= 0; i--) {
      const j = fingers[i], f = SANTA_FINGERS[i];
      for (let s = 0; s < j.length - 1; s++) this.seg(c, j[s].x, j[s].y, j[s + 1].x, j[s + 1].y, f.w * (1 - s * 0.06), base, dark, hi, ll);
      // knuckle crease
      c.strokeStyle = "rgba(110,100,90,0.55)"; c.lineWidth = 1;
      const k = j[1];
      c.beginPath(); c.arc(k.x, k.y, f.w * 0.35, -0.8, 0.8); c.stroke();
    }
    // held item sits in the grip between thumb and fingers
    if (this.holding) {
      c.save();
      c.translate(56 - curl * 14, 10);
      c.scale(1 / this.size, 1 / this.size);
      this.holding(c);
      c.restore();
    }
    // thumb (on the palm side, swings in for a pinch)
    const ta = lerp(1.05, 0.25, pinch) - curl * 0.25;
    const t0 = { x: 10, y: 17 };
    const t1 = { x: t0.x + Math.cos(ta) * 21, y: t0.y + Math.sin(ta) * 21 };
    const ta2 = ta - 0.45 - pinch * 0.4;
    const t2 = { x: t1.x + Math.cos(ta2) * 16, y: t1.y + Math.sin(ta2) * 16 };
    this.seg(c, t0.x, t0.y, t1.x, t1.y, 15, base, dark, hi, ll);
    this.seg(c, t1.x, t1.y, t2.x, t2.y, 13, base, dark, hi, ll);
  }

  private drawClaw(c: Ctx, ll: Vec) {
    const { curl, pinch, spread } = this.s;
    const skin = "#3a332c", dark = "#120e0b", hi = "#6a5d50";
    const fingers = KRAMPUS_FINGERS.map((f, i) => this.fingerJoints(f, curl, spread, i === 0 ? -pinch * 0.2 : 0));
    // gnarled back of hand
    c.fillStyle = skin; c.strokeStyle = dark; c.lineWidth = 2;
    c.beginPath();
    c.moveTo(-4, -12); c.quadraticCurveTo(20, -20, 42, -16); c.quadraticCurveTo(50, 0, 40, 16);
    c.quadraticCurveTo(18, 20, -4, 12); c.closePath(); c.fill(); c.stroke();
    // tendons
    c.strokeStyle = "rgba(110,96,82,0.55)"; c.lineWidth = 1.6;
    for (const f of KRAMPUS_FINGERS) { c.beginPath(); c.moveTo(4, f.by * 0.5); c.quadraticCurveTo(24, f.by * 0.8, f.bx - 2, f.by); c.stroke(); }
    // coarse hair tufts on the back of the hand
    const R = rng((this.furSeed * 3) | 0);
    c.lineCap = "round";
    for (let i = 0; i < 40; i++) {
      const x = R() * 22 - 4, y = (R() - 0.5) * 22;
      c.strokeStyle = `rgba(${22 + R() * 18},${16 + R() * 10},10,0.9)`; c.lineWidth = 1 + R();
      c.beginPath(); c.moveTo(x, y); c.lineTo(x + 8 + R() * 8, y + (R() - 0.5) * 5); c.stroke();
    }
    for (let i = fingers.length - 1; i >= 0; i--) {
      const j = fingers[i], f = KRAMPUS_FINGERS[i];
      for (let s = 0; s < j.length - 1; s++) this.seg(c, j[s].x, j[s].y, j[s + 1].x, j[s + 1].y, f.w * (1 - s * 0.12), skin, dark, hi, ll);
      // knobbly knuckles + wrinkles
      for (let s = 1; s < j.length - 1; s++) {
        c.fillStyle = "#463d35";
        c.beginPath(); c.arc(j[s].x, j[s].y, f.w * 0.62, 0, Math.PI * 2); c.fill();
        c.strokeStyle = "rgba(10,8,6,0.8)"; c.lineWidth = 0.9;
        for (let k = -1; k <= 1; k++) { c.beginPath(); c.arc(j[s].x + k * 2.2, j[s].y, f.w * 0.42, -1.1, 1.1); c.stroke(); }
      }
      // claw: curved, tapering horn
      const a = j[j.length - 2], b = j[j.length - 1];
      const ang = Math.atan2(b.y - a.y, b.x - a.x);
      c.save();
      c.translate(b.x, b.y);
      c.rotate(ang);
      c.fillStyle = "#0d0a08";
      c.beginPath();
      c.moveTo(-2, -f.w * 0.45);
      c.quadraticCurveTo(12, -f.w * 0.5, 20, 6 + curl * 4);
      c.quadraticCurveTo(10, f.w * 0.2, -2, f.w * 0.45);
      c.closePath(); c.fill();
      c.strokeStyle = "rgba(200,190,170,0.45)"; c.lineWidth = 1;
      c.beginPath(); c.moveTo(1, -f.w * 0.3); c.quadraticCurveTo(11, -f.w * 0.35, 18, 4); c.stroke();
      c.restore();
    }
    if (this.holding) {
      c.save(); c.translate(64 - curl * 20, 8); c.scale(1 / this.size, 1 / this.size); this.holding(c); c.restore();
    }
    // thumb with its own claw
    const ta = lerp(1.15, 0.35, pinch) - curl * 0.2;
    const t0 = { x: 8, y: 12 };
    const t1 = { x: t0.x + Math.cos(ta) * 24, y: t0.y + Math.sin(ta) * 24 };
    const t2 = { x: t1.x + Math.cos(ta - 0.5) * 18, y: t1.y + Math.sin(ta - 0.5) * 18 };
    this.seg(c, t0.x, t0.y, t1.x, t1.y, 10, skin, dark, hi, ll);
    this.seg(c, t1.x, t1.y, t2.x, t2.y, 8, skin, dark, hi, ll);
    c.save(); c.translate(t2.x, t2.y); c.rotate(ta - 0.5);
    c.fillStyle = "#0d0a08";
    c.beginPath(); c.moveTo(-1, -4); c.quadraticCurveTo(10, -4, 15, 5); c.quadraticCurveTo(7, 2, -1, 4); c.closePath(); c.fill();
    c.restore();
    // rusted shackle around the wrist
    c.fillStyle = "#3a2516"; c.strokeStyle = "#140b05"; c.lineWidth = 1.5;
    c.beginPath(); c.roundRect(-12, -16, 10, 32, 3); c.fill(); c.stroke();
    c.fillStyle = "rgba(170,85,30,0.6)";
    for (let i = 0; i < 6; i++) { c.beginPath(); c.arc(-7 + (R() - 0.5) * 6, -12 + R() * 24, 1.2 + R() * 1.6, 0, Math.PI * 2); c.fill(); }
  }

  private drawChain(c: Ctx, back: boolean) {
    const ch = this.chain;
    for (let i = 1; i < ch.length; i++) {
      if ((i % 2 === 0) !== back) continue;
      const a = ch[i - 1], b = ch[i];
      const ang = Math.atan2(b.y - a.y, b.x - a.x);
      c.save();
      c.translate((a.x + b.x) / 2, (a.y + b.y) / 2);
      c.rotate(ang);
      c.scale(this.size, this.size);
      c.strokeStyle = back ? "#2a1a10" : "#4a2e18";
      c.lineWidth = 2.6;
      c.beginPath();
      if (back) c.ellipse(0, 0, 6.5, 2.2, 0, 0, Math.PI * 2);
      else c.ellipse(0, 0, 6.5, 3.8, 0, 0, Math.PI * 2);
      c.stroke();
      c.strokeStyle = "rgba(190,100,40,0.55)"; c.lineWidth = 1;
      c.beginPath(); c.ellipse(0, 0, 6.5, back ? 2.2 : 3.8, 0, Math.PI * 1.1, Math.PI * 1.6); c.stroke();
      c.restore();
    }
  }
}
