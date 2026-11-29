// Procedural texture baking. Everything visual in the static set is painted here into offscreen canvases,
// so the app ships with zero image assets.
//
// Background bake produces two canvases:
//   albedo   — display-space base colour (full render resolution)
//   material — R: height, G: material id * 28, B: ambient occlusion (half resolution; the GPU's bilinear
//              filtering softens it into smooth bumps that the lighting shader turns into normals)
//
// Logs bake (front layer in front of the flames) produces:
//   logAlbedo   — colour + alpha
//   logEmissive — R: ember glow, G: per-region pulse seed, B: rim-light mask (opaque, black elsewhere)

import { G, Layout } from "@/engine/layout";
import { lerp, rng } from "@/engine/math";

export const MAT = {
  plaster: 0,
  stone: 1,
  stoneTop: 2,
  wood: 3,
  woodTop: 4,
  brick: 5,
  ash: 6,
  endgrain: 7,
  iron: 8,
} as const;

type Ctx = CanvasRenderingContext2D;

export function makeCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
}
export function ctx2d(c: HTMLCanvasElement): Ctx {
  return c.getContext("2d", { willReadFrequently: false }) as Ctx;
}

const M = (h: number, id: number, ao = 1) =>
  `rgb(${Math.round(Math.max(0, Math.min(1, h)) * 255)},${id * 28},${Math.round(Math.max(0, Math.min(1, ao)) * 255)})`;

const hsl = (h: number, s: number, l: number, a = 1) => `hsla(${h},${s}%,${l}%,${a})`;

type Poly = { x: number; y: number }[];
function poly(c: Ctx, p: Poly) {
  c.beginPath();
  c.moveTo(p[0].x, p[0].y);
  for (let i = 1; i < p.length; i++) c.lineTo(p[i].x, p[i].y);
  c.closePath();
}
/** Rounded irregular polygon (stone outline). */
function roundPoly(c: Ctx, p: Poly, r: number) {
  c.beginPath();
  const n = p.length;
  for (let i = 0; i < n; i++) {
    const a = p[(i + n - 1) % n], b = p[i], d = p[(i + 1) % n];
    const m1 = { x: lerp(a.x, b.x, 0.5), y: lerp(a.y, b.y, 0.5) };
    if (i === 0) c.moveTo(m1.x, m1.y);
    c.arcTo(b.x, b.y, (b.x + d.x) / 2, (b.y + d.y) / 2, r);
  }
  c.closePath();
}

export type BackgroundBake = { albedo: HTMLCanvasElement; material: HTMLCanvasElement };
export type LogBake = { albedo: HTMLCanvasElement; emissive: HTMLCanvasElement };

/** Draw into both canvases with unit transform. */
class Painter {
  a: Ctx;
  m: Ctx;
  constructor(public L: Layout, public albedo: HTMLCanvasElement, public material: HTMLCanvasElement) {
    this.a = ctx2d(albedo);
    this.m = ctx2d(material);
    L.apply(this.a);
    const k = material.width / albedo.width;
    this.m.setTransform(L.s * k, 0, 0, L.s * k, (L.w / 2) * k, (L.h / 2) * k);
  }
  both(fn: (c: Ctx, isMat: boolean) => void) {
    this.a.save(); fn(this.a, false); this.a.restore();
    this.m.save(); fn(this.m, true); this.m.restore();
  }
}

// ---------------------------------------------------------------------------------------------
// Background
// ---------------------------------------------------------------------------------------------

export function bakeBackground(L: Layout): BackgroundBake {
  const albedo = makeCanvas(L.w, L.h);
  const material = makeCanvas(Math.ceil(L.w / 2), Math.ceil(L.h / 2));
  const P = new Painter(L, albedo, material);
  const R = rng(20241224);

  paintWall(P, R);
  paintFloor(P, R);
  paintHearth(P, R);
  paintSurround(P, R);
  paintFirebox(P, R);
  paintMantel(P, R);
  paintLogStack(P, R);
  return { albedo, material };
}

function paintWall(P: Painter, R: () => number) {
  const { L } = P;
  const x0 = L.left - 10, x1 = L.right + 10, y0 = L.top - 10, y1 = G.floorY + 2;
  // Old lime plaster, dark umber, with large soft mottling and faint trowel sweeps.
  P.a.fillStyle = "#2b211b";
  P.a.fillRect(x0, y0, x1 - x0, y1 - y0);
  P.m.fillStyle = M(0.35, MAT.plaster);
  P.m.fillRect(x0, y0, x1 - x0, y1 - y0);
  for (let i = 0; i < 260; i++) {
    const x = lerp(x0, x1, R()), y = lerp(y0, y1, R()), r = 40 + R() * 220;
    const g = P.a.createRadialGradient(x, y, 0, x, y, r);
    const l = 9 + R() * 9;
    g.addColorStop(0, hsl(22 + R() * 10, 18 + R() * 10, l, 0.18));
    g.addColorStop(1, hsl(22, 18, l, 0));
    P.a.fillStyle = g;
    P.a.fillRect(x - r, y - r, r * 2, r * 2);
  }
  // trowel sweeps in height
  P.m.globalCompositeOperation = "lighter";
  for (let i = 0; i < 180; i++) {
    const x = lerp(x0, x1, R()), y = lerp(y0, y1, R());
    P.m.strokeStyle = `rgba(${Math.round(4 + R() * 7)},0,0,1)`;
    P.m.lineWidth = 6 + R() * 18;
    P.m.beginPath();
    P.m.arc(x, y + 60, 60 + R() * 90, -Math.PI * (0.65 + R() * 0.1), -Math.PI * (0.35 - R() * 0.1));
    P.m.stroke();
  }
  P.m.globalCompositeOperation = "source-over";

  // Upper wall darker (light falls off toward the ceiling); also baked AO into the corners
  const g = P.a.createLinearGradient(0, y0, 0, -300);
  g.addColorStop(0, "rgba(0,0,0,0.55)");
  g.addColorStop(1, "rgba(0,0,0,0)");
  P.a.fillStyle = g;
  P.a.fillRect(x0, y0, x1 - x0, -300 - y0);

  // Skirting board along the wall, either side of the hearth
  P.both((c, m) => {
    c.fillStyle = m ? M(0.55, MAT.wood) : "#24150c";
    c.fillRect(x0, 352, x1 - x0, 48);
    c.fillStyle = m ? M(0.7, MAT.wood) : "#3a2414";
    c.fillRect(x0, 352, x1 - x0, 7);
    c.fillStyle = m ? M(0.3, MAT.wood, 0.6) : "#110a06";
    c.fillRect(x0, 397, x1 - x0, 3);
  });
}

function paintFloor(P: Painter, R: () => number) {
  const { L } = P;
  const y0 = G.floorY, y1 = L.bottom + 10;
  const x0 = L.left - 10, x1 = L.right + 10;
  P.a.fillStyle = "#2e1b10";
  P.a.fillRect(x0, y0, x1 - x0, y1 - y0);
  P.m.fillStyle = M(0.5, MAT.woodTop);
  P.m.fillRect(x0, y0, x1 - x0, y1 - y0);

  // Planks converge toward a vanishing point above the mantel for a slight top-down perspective.
  const vp = { x: 0, y: -1400 };
  const spacing = 62;
  const kAt = (y: number) => (y - vp.y) / (y0 - vp.y);
  const n0 = Math.floor(x0 / spacing) - 6, n1 = Math.ceil(x1 / spacing) + 6;
  for (let n = n0; n <= n1; n++) {
    const xa = n * spacing, xb = (n + 1) * spacing;
    const top = (x: number) => ({ x, y: y0 });
    const at = (x: number, y: number) => ({ x: vp.x + (x - vp.x) * kAt(y), y });
    const tone = 12 + R() * 9;
    // plank boards with random end joints
    let y = y0;
    while (y < y1) {
      const len = 160 + R() * 380;
      const yb = Math.min(y1, y + len * kAt(y));
      const quad = [at(xa, y), at(xb, y), at(xb, yb), at(xa, yb)];
      const t = tone + (R() - 0.5) * 4;
      P.a.fillStyle = hsl(24 + R() * 6, 38 + R() * 10, t);
      poly(P.a, quad); P.a.fill();
      // grain streaks
      P.a.save(); poly(P.a, quad); P.a.clip();
      for (let s = 0; s < 22; s++) {
        const u = R();
        const p0 = at(lerp(xa, xb, u), y), p1 = at(lerp(xa, xb, u + (R() - 0.5) * 0.08), yb);
        P.a.strokeStyle = R() < 0.5 ? hsl(22, 40, t - 5, 0.35) : hsl(28, 40, t + 6, 0.22);
        P.a.lineWidth = 0.6 + R() * 2.2;
        P.a.beginPath(); P.a.moveTo(p0.x, p0.y); P.a.lineTo(p1.x, p1.y); P.a.stroke();
      }
      // a knot or two
      if (R() < 0.35) {
        const kp = at(lerp(xa, xb, 0.2 + R() * 0.6), lerp(y, yb, R()));
        P.a.fillStyle = hsl(20, 40, t - 6, 0.7);
        P.a.beginPath(); P.a.ellipse(kp.x, kp.y, 4 + R() * 5, 2 + R() * 3, 0, 0, Math.PI * 2); P.a.fill();
      }
      P.a.restore();
      // end joint seam
      P.both((c, m) => {
        c.strokeStyle = m ? M(0.15, MAT.woodTop, 0.6) : "#0d0703";
        c.lineWidth = 2;
        c.beginPath(); const p = at(xa, yb), q = at(xb, yb); c.moveTo(p.x, p.y); c.lineTo(q.x, q.y); c.stroke();
      });
      y = yb;
    }
    // long seam
    P.both((c, m) => {
      c.strokeStyle = m ? M(0.1, MAT.woodTop, 0.55) : "#0a0502";
      c.lineWidth = 2.6;
      const p = top(xa), q = at(xa, y1);
      c.beginPath(); c.moveTo(p.x, p.y); c.lineTo(q.x, q.y); c.stroke();
    });
  }
  // Floor gets darker toward the viewer (out of the fire's reach) and occluded at the hearth base.
  const g = P.a.createLinearGradient(0, y0, 0, y1);
  g.addColorStop(0, "rgba(0,0,0,0)");
  g.addColorStop(1, "rgba(0,0,0,0.35)");
  P.a.fillStyle = g; P.a.fillRect(x0, y0, x1 - x0, y1 - y0);
  P.m.globalCompositeOperation = "multiply";
  const ao = P.m.createLinearGradient(0, y0, 0, y0 + 30);
  ao.addColorStop(0, "rgb(255,255,90)");
  ao.addColorStop(1, "rgb(255,255,255)");
  P.m.fillStyle = ao; P.m.fillRect(x0, y0, x1 - x0, 30);
  P.m.globalCompositeOperation = "source-over";
}

function stoneColor(R: () => number, l = 0) {
  const pal = [
    [30, 10, 36], [28, 14, 40], [35, 12, 33], [24, 8, 30], [32, 16, 44], [20, 6, 38], [38, 18, 30],
  ];
  const p = pal[Math.floor(R() * pal.length)];
  return { h: p[0] + (R() - 0.5) * 6, s: p[1], l: p[2] + l + (R() - 0.5) * 6 };
}

/** Lay irregular ashlar courses inside a rectangle. */
function layStones(P: Painter, R: () => number, x0: number, x1: number, yTop: number, yBot: number, opts: { soot?: (x: number, y: number) => number; mat?: number } = {}) {
  const mortar = 5;
  let y = yBot;
  while (y > yTop) {
    const hgt = Math.min(y - yTop, 40 + R() * 30);
    let x = x0 - R() * 60;
    while (x < x1) {
      const w = Math.min(x1 - x, 64 + R() * 110);
      if (w < 8) break;
      const jit = () => (R() - 0.5) * 7;
      const sx0 = Math.max(x0, x) + mortar / 2, sx1 = Math.min(x1, x + w) - mortar / 2;
      const sy0 = y - hgt + mortar / 2, sy1 = y - mortar / 2;
      if (sx1 - sx0 > 6) {
        const pts: Poly = [
          { x: sx0 + jit(), y: sy0 + jit() },
          { x: lerp(sx0, sx1, 0.3 + R() * 0.4), y: sy0 + jit() * 0.6 },
          { x: sx1 + jit(), y: sy0 + jit() },
          { x: sx1 + jit() * 0.6, y: lerp(sy0, sy1, 0.5) + jit() },
          { x: sx1 + jit(), y: sy1 + jit() },
          { x: lerp(sx0, sx1, 0.3 + R() * 0.4), y: sy1 + jit() * 0.6 },
          { x: sx0 + jit(), y: sy1 + jit() },
          { x: sx0 + jit() * 0.6, y: lerp(sy0, sy1, 0.5) + jit() },
        ];
        stone(P, R, pts, (sx0 + sx1) / 2, (sy0 + sy1) / 2, sx1 - sx0, sy1 - sy0, opts);
      }
      x += w;
    }
    y -= hgt;
  }
}

function stone(P: Painter, R: () => number, pts: Poly, cx: number, cy: number, w: number, h: number, opts: { soot?: (x: number, y: number) => number; mat?: number }) {
  const col = stoneColor(R);
  const soot = opts.soot ? opts.soot(cx, cy) : 0;
  const a = P.a;
  roundPoly(a, pts, 6);
  a.fillStyle = hsl(col.h, col.s, col.l * (1 - soot * 0.75));
  a.fill();
  a.save();
  roundPoly(a, pts, 6);
  a.clip();
  // lichen-free, slightly weathered surface: tonal blotches and chisel streaks
  for (let i = 0; i < 6; i++) {
    const x = cx + (R() - 0.5) * w, y = cy + (R() - 0.5) * h, r = 8 + R() * Math.max(w, h) * 0.5;
    const g = a.createRadialGradient(x, y, 0, x, y, r);
    const l = col.l + (R() - 0.5) * 14;
    g.addColorStop(0, hsl(col.h + (R() - 0.5) * 10, col.s, l * (1 - soot * 0.7), 0.35));
    g.addColorStop(1, hsl(col.h, col.s, l, 0));
    a.fillStyle = g;
    a.fillRect(x - r, y - r, r * 2, r * 2);
  }
  a.globalAlpha = 0.12;
  for (let i = 0; i < 10; i++) {
    a.strokeStyle = R() < 0.5 ? "#000" : "#fff6e8";
    a.lineWidth = 0.6 + R();
    const x = cx + (R() - 0.5) * w, y = cy + (R() - 0.5) * h;
    a.beginPath(); a.moveTo(x, y); a.lineTo(x + (R() - 0.5) * 16, y + 6 + R() * 10); a.stroke();
  }
  a.globalAlpha = 1;
  // edge darkening (dirt in the arrises)
  a.strokeStyle = "rgba(0,0,0,0.35)";
  a.lineWidth = 5;
  roundPoly(a, pts, 6); a.stroke();
  a.restore();

  // height: domed face
  const m = P.m;
  const g = m.createRadialGradient(cx - w * 0.1, cy - h * 0.15, 0, cx, cy, Math.max(w, h) * 0.62);
  const id = opts.mat ?? MAT.stone;
  g.addColorStop(0, M(0.78 + R() * 0.1, id));
  g.addColorStop(1, M(0.5, id));
  m.fillStyle = g;
  roundPoly(m, pts, 6);
  m.fill();
}

function mortarFill(P: Painter, x0: number, y0: number, x1: number, y1: number, id: number = MAT.stone) {
  P.a.fillStyle = "#231d18";
  P.a.fillRect(x0, y0, x1 - x0, y1 - y0);
  P.m.fillStyle = M(0.2, id, 0.7);
  P.m.fillRect(x0, y0, x1 - x0, y1 - y0);
}

function paintSurround(P: Painter, R: () => number) {
  const { L } = P;
  const s = G.surround, b = G.breast, o = G.opening, mt = G.mantel;
  const sootAt = (x: number, y: number) => {
    // soot plume licking up from the opening's top edge
    if (y > o.top + 10 || Math.abs(x) > o.x1 + 40) return 0;
    const dy = (o.top - y) / 220, dx = Math.abs(x) / (o.x1 + 40);
    return Math.max(0, 0.85 - dy) * (1 - dx * dx) * 0.9;
  };
  // Chimney breast above the mantel
  mortarFill(P, b.x0, L.top - 10, b.x1, mt.top);
  layStones(P, R, b.x0, b.x1, L.top - 10, mt.top);
  // Breast casts AO on the wall alongside it
  P.m.globalCompositeOperation = "multiply";
  for (const side of [-1, 1]) {
    const xEdge = side < 0 ? b.x0 : b.x1;
    const g = P.m.createLinearGradient(xEdge, 0, xEdge + side * 50, 0);
    g.addColorStop(0, "rgb(255,255,120)");
    g.addColorStop(1, "rgb(255,255,255)");
    P.m.fillStyle = g;
    P.m.fillRect(Math.min(xEdge, xEdge + side * 50), L.top - 10, 50, mt.top - L.top + 10);
    const ga = P.a.createLinearGradient(xEdge, 0, xEdge + side * 70, 0);
    ga.addColorStop(0, "rgba(0,0,0,0.45)");
    ga.addColorStop(1, "rgba(0,0,0,0)");
    P.a.fillStyle = ga;
    P.a.fillRect(Math.min(xEdge, xEdge + side * 70), L.top - 10, 70, mt.top - L.top + 10);
  }
  P.m.globalCompositeOperation = "source-over";

  // Surround between mantel and hearth
  mortarFill(P, s.x0, mt.bottom, s.x1, G.hearth.top);
  layStones(P, R, s.x0, s.x1, mt.bottom, G.hearth.top, { soot: sootAt });
  // Lintel: three heavy stones with a keystone
  const lt = o.top - 52, lb = o.top + 2;
  mortarFill(P, o.x0 - 40, lt - 3, o.x1 + 40, lb);
  const segs = [o.x0 - 38, -46, 46, o.x1 + 38];
  for (let i = 0; i < 3; i++) {
    const xa = segs[i] + 3, xb = segs[i + 1] - 3;
    const key = i === 1;
    const pts: Poly = key
      ? [{ x: xa - 8, y: lt - 6 }, { x: xb + 8, y: lt - 6 }, { x: xb, y: lb }, { x: xa, y: lb }]
      : [{ x: xa, y: lt }, { x: xb, y: lt }, { x: xb, y: lb }, { x: xa, y: lb }];
    stone(P, R, pts, (xa + xb) / 2, (lt + lb) / 2, xb - xa, lb - lt, { soot: (x, y) => sootAt(x, y) * 0.8 + 0.25 });
  }
  // Heavy soot staining up the face above the opening
  const g = P.a.createRadialGradient(0, o.top, 10, 0, o.top - 40, 330);
  g.addColorStop(0, "rgba(6,4,3,0.85)");
  g.addColorStop(0.5, "rgba(6,4,3,0.35)");
  g.addColorStop(1, "rgba(6,4,3,0)");
  P.a.fillStyle = g;
  P.a.fillRect(o.x0 - 60, mt.bottom, o.x1 - o.x0 + 120, o.top - mt.bottom + 10);

  // Corbels under the mantel
  for (const x of [s.x0 + 52, s.x1 - 52]) {
    const pts: Poly = [
      { x: x - 34, y: mt.bottom - 2 }, { x: x + 34, y: mt.bottom - 2 }, { x: x + 28, y: mt.bottom + 34 },
      { x: x + 12, y: mt.bottom + 58 }, { x: x - 12, y: mt.bottom + 58 }, { x: x - 28, y: mt.bottom + 34 },
    ];
    stone(P, R, pts, x, mt.bottom + 26, 68, 60, {});
  }
}

function paintHearth(P: Painter, R: () => number) {
  const h = G.hearth;
  // Top surface: big flagstones seen at a low angle; seams lean toward a vanishing point.
  const vp = { x: 0, y: -1200 };
  const at = (x: number, y: number) => ({ x: vp.x + (x - vp.x) * ((y - vp.y) / (h.lip - vp.y)), y });
  mortarFill(P, h.x0, h.top, h.x1, h.bottom, MAT.stoneTop);
  let x = h.x0;
  while (x < h.x1) {
    const w = Math.min(h.x1 - x, 150 + R() * 140);
    const xa = x + 2.5, xb = x + w - 2.5;
    const pts: Poly = [at(xa, h.top + 2), at(xb, h.top + 2), at(xb, h.lip - 2), at(xa, h.lip - 2)];
    const col = stoneColor(R, -6);
    P.a.fillStyle = hsl(col.h, col.s - 4, col.l);
    roundPoly(P.a, pts, 3); P.a.fill();
    P.a.save(); roundPoly(P.a, pts, 3); P.a.clip();
    for (let i = 0; i < 8; i++) {
      const cx = lerp(xa, xb, R()), cy = lerp(h.top, h.lip, R()), r = 10 + R() * 50;
      const g = P.a.createRadialGradient(cx, cy, 0, cx, cy, r);
      g.addColorStop(0, hsl(col.h, col.s, col.l + (R() - 0.5) * 14, 0.4));
      g.addColorStop(1, hsl(col.h, col.s, col.l, 0));
      P.a.fillStyle = g; P.a.fillRect(cx - r, cy - r, 2 * r, 2 * r);
    }
    // wear polish & scattered ash near the firebox mouth
    if (xa < G.opening.x1 && xb > G.opening.x0) {
      const g = P.a.createLinearGradient(0, h.top, 0, h.lip);
      g.addColorStop(0, "rgba(90,84,78,0.55)");
      g.addColorStop(1, "rgba(90,84,78,0.05)");
      P.a.fillStyle = g;
      P.a.fillRect(Math.max(xa, G.opening.x0), h.top, Math.min(xb, G.opening.x1) - Math.max(xa, G.opening.x0), h.lip - h.top);
    }
    P.a.restore();
    P.m.fillStyle = M(0.62 + R() * 0.1, MAT.stoneTop);
    roundPoly(P.m, pts, 3); P.m.fill();
    x += w;
  }
  // Front face blocks
  layStones(P, R, h.x0, h.x1, h.lip, h.bottom);
  // Bullnose shadow under the lip
  const g = P.a.createLinearGradient(0, h.lip, 0, h.lip + 14);
  g.addColorStop(0, "rgba(0,0,0,0.6)");
  g.addColorStop(1, "rgba(0,0,0,0)");
  P.a.fillStyle = g; P.a.fillRect(h.x0, h.lip, h.x1 - h.x0, 14);
  P.a.fillStyle = "rgba(255,240,220,0.06)";
  P.a.fillRect(h.x0, h.lip - 3, h.x1 - h.x0, 3);
}

function paintFirebox(P: Painter, R: () => number) {
  const o = G.opening, b = G.back;
  const outline: Poly = [
    { x: o.x0, y: o.top }, { x: o.x1, y: o.top }, { x: o.x1, y: o.bottom }, { x: o.x0, y: o.bottom },
  ];
  // Base: near black throat
  P.both((c, m) => {
    poly(c, outline);
    c.fillStyle = m ? M(0.0, MAT.brick, 0.35) : "#070504";
    c.fill();
  });
  const backRect: Poly = [{ x: b.x0, y: b.top }, { x: b.x1, y: b.top }, { x: b.x1, y: b.bottom }, { x: b.x0, y: b.bottom }];
  const left: Poly = [{ x: o.x0, y: o.top + 8 }, { x: b.x0, y: b.top }, { x: b.x0, y: b.bottom }, { x: o.x0, y: o.bottom }];
  const right: Poly = [{ x: o.x1, y: o.top + 8 }, { x: b.x1, y: b.top }, { x: b.x1, y: b.bottom }, { x: o.x1, y: o.bottom }];
  const floor: Poly = [{ x: b.x0, y: b.bottom }, { x: b.x1, y: b.bottom }, { x: o.x1, y: o.bottom }, { x: o.x0, y: o.bottom }];

  // Back wall: firebrick in running bond, mostly blackened
  const bw = 54, bh = 19;
  P.a.save(); poly(P.a, backRect); P.a.clip();
  P.m.save(); poly(P.m, backRect); P.m.clip();
  P.a.fillStyle = "#140a07"; P.a.fillRect(b.x0, b.top, b.x1 - b.x0, b.bottom - b.top);
  P.m.fillStyle = M(0.25, MAT.brick, 0.85); P.m.fillRect(b.x0, b.top, b.x1 - b.x0, b.bottom - b.top);
  let row = 0;
  for (let y = b.bottom; y > b.top - bh; y -= bh, row++) {
    for (let x = b.x0 - (row % 2) * bw * 0.5; x < b.x1; x += bw) {
      const l = 8 + R() * 8;
      P.a.fillStyle = hsl(12 + R() * 8, 32, l);
      P.a.fillRect(x + 1.5, y - bh + 1.5, bw - 3, bh - 3);
      P.m.fillStyle = M(0.6 + R() * 0.1, MAT.brick, 0.9);
      P.m.fillRect(x + 1.5, y - bh + 1.5, bw - 3, bh - 3);
    }
  }
  P.a.restore(); P.m.restore();

  // Side walls in perspective: brick courses converge to the back
  for (const side of [left, right]) {
    P.a.save(); poly(P.a, side); P.a.clip();
    P.m.save(); poly(P.m, side); P.m.clip();
    P.a.fillStyle = "#1b0e09"; poly(P.a, side); P.a.fill();
    P.m.fillStyle = M(0.45, MAT.brick, 0.8); poly(P.m, side); P.m.fill();
    const n = 18;
    const fx = side[0].x, bx = side[1].x;
    for (let i = 0; i <= n; i++) {
      const u = i / n;
      const yf = lerp(side[3].y, side[0].y, u), yb = lerp(side[2].y, side[1].y, u);
      P.both((c, m) => {
        c.strokeStyle = m ? M(0.15, MAT.brick, 0.8) : "#0a0503";
        c.lineWidth = lerp(2.5, 1.2, 0.5);
        c.beginPath(); c.moveTo(fx, yf); c.lineTo(bx, yb); c.stroke();
      });
      // vertical joints
      for (let k = 0; k < 3; k++) {
        const t = (k + (i % 2) * 0.5 + 0.25) / 3;
        const xj = lerp(fx, bx, t * t * 0.9);
        const yj0 = lerp(lerp(side[3].y, side[0].y, u), lerp(side[2].y, side[1].y, u), t * t * 0.9);
        const yj1 = lerp(lerp(side[3].y, side[0].y, u + 1 / n), lerp(side[2].y, side[1].y, u + 1 / n), t * t * 0.9);
        P.a.strokeStyle = "#0a0503"; P.a.lineWidth = 1.2;
        P.a.beginPath(); P.a.moveTo(xj, yj0); P.a.lineTo(xj, yj1); P.a.stroke();
      }
    }
    // inner corners darker (perspective + occlusion)
    const g = P.a.createLinearGradient(fx, 0, bx, 0);
    g.addColorStop(0, "rgba(0,0,0,0.15)");
    g.addColorStop(1, "rgba(0,0,0,0.6)");
    P.a.fillStyle = g; poly(P.a, side); P.a.fill();
    P.a.restore(); P.m.restore();
  }

  // Soot: heavy at the top, patchy lower down
  P.a.save(); poly(P.a, outline); P.a.clip();
  const sg = P.a.createLinearGradient(0, o.top, 0, o.bottom);
  sg.addColorStop(0, "rgba(3,2,2,0.97)");
  sg.addColorStop(0.35, "rgba(5,3,2,0.8)");
  sg.addColorStop(0.75, "rgba(5,3,2,0.45)");
  sg.addColorStop(1, "rgba(5,3,2,0.25)");
  P.a.fillStyle = sg; P.a.fillRect(o.x0, o.top, o.x1 - o.x0, o.bottom - o.top);
  for (let i = 0; i < 140; i++) {
    const x = lerp(o.x0, o.x1, R()), y = lerp(o.top, o.bottom - 40, R()), r = 10 + R() * 60;
    const g = P.a.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, "rgba(0,0,0,0.45)");
    g.addColorStop(1, "rgba(0,0,0,0)");
    P.a.fillStyle = g; P.a.fillRect(x - r, y - r, 2 * r, 2 * r);
  }
  // Throat / smoke shelf: pitch black
  const tg = P.a.createLinearGradient(0, o.top, 0, b.top + 30);
  tg.addColorStop(0, "rgba(0,0,0,1)");
  tg.addColorStop(1, "rgba(0,0,0,0)");
  P.a.fillStyle = tg; P.a.fillRect(o.x0, o.top, o.x1 - o.x0, b.top + 30 - o.top);
  P.a.restore();

  // Ash-covered floor
  P.both((c, m) => {
    poly(c, floor);
    c.fillStyle = m ? M(0.45, MAT.ash) : "#4a433d";
    c.fill();
  });
  P.a.save(); poly(P.a, floor); P.a.clip();
  for (let i = 0; i < 500; i++) {
    const x = lerp(o.x0, o.x1, R()), y = lerp(b.bottom, o.bottom, R()), r = 0.8 + R() * 5;
    P.a.fillStyle = R() < 0.6 ? `rgba(20,16,14,${0.3 + R() * 0.5})` : `rgba(150,140,128,${0.2 + R() * 0.4})`;
    P.a.beginPath(); P.a.ellipse(x, y, r * 1.6, r * 0.6, 0, 0, Math.PI * 2); P.a.fill();
  }
  P.a.restore();

  // Opening reveal: the cut stone edge darkened (no light inside the jamb)
  P.a.strokeStyle = "rgba(0,0,0,0.6)";
  P.a.lineWidth = 6;
  P.a.beginPath(); P.a.moveTo(o.x0, o.bottom); P.a.lineTo(o.x0, o.top); P.a.lineTo(o.x1, o.top); P.a.lineTo(o.x1, o.bottom); P.a.stroke();
}

function paintMantel(P: Painter, R: () => number) {
  const m = G.mantel;
  const x0 = m.x0, x1 = m.x1;
  // shadow cast onto the stone below/above the beam
  const sh = P.a.createLinearGradient(0, m.bottom, 0, m.bottom + 36);
  sh.addColorStop(0, "rgba(0,0,0,0.75)");
  sh.addColorStop(1, "rgba(0,0,0,0)");
  P.a.fillStyle = sh; P.a.fillRect(x0 + 10, m.bottom, x1 - x0 - 20, 36);
  P.m.globalCompositeOperation = "multiply";
  const ao = P.m.createLinearGradient(0, m.bottom, 0, m.bottom + 36);
  ao.addColorStop(0, "rgb(255,255,60)");
  ao.addColorStop(1, "rgb(255,255,255)");
  P.m.fillStyle = ao; P.m.fillRect(x0 + 10, m.bottom, x1 - x0 - 20, 36);
  P.m.globalCompositeOperation = "source-over";

  // Rough-hewn oak beam front face
  const face: Poly = [
    { x: x0 + 4, y: m.front }, { x: x1 - 3, y: m.front + 1 }, { x: x1, y: m.bottom - 2 }, { x: x0, y: m.bottom },
  ];
  P.a.fillStyle = "#4b2d18"; roundPoly(P.a, face, 5); P.a.fill();
  P.m.fillStyle = M(0.6, MAT.wood); roundPoly(P.m, face, 5); P.m.fill();
  P.a.save(); roundPoly(P.a, face, 5); P.a.clip();
  P.m.save(); roundPoly(P.m, face, 5); P.m.clip();
  // adze scallops in the height map
  for (let x = x0; x < x1; x += 26 + R() * 20) {
    const g = P.m.createLinearGradient(x, 0, x + 40, 0);
    g.addColorStop(0, M(0.5, MAT.wood));
    g.addColorStop(0.6, M(0.72, MAT.wood));
    g.addColorStop(1, M(0.5, MAT.wood));
    P.m.fillStyle = g; P.m.fillRect(x, m.front, 40, m.bottom - m.front);
  }
  // grain: long wavering strokes
  for (let i = 0; i < 140; i++) {
    const y = lerp(m.front, m.bottom, R());
    const l = 10 + R() * 14;
    P.a.strokeStyle = hsl(24 + R() * 8, 45, l, 0.5);
    P.a.lineWidth = 0.6 + R() * 1.8;
    P.a.beginPath();
    let x = x0 + R() * 200 - 100;
    P.a.moveTo(x, y);
    let yy = y;
    while (x < x1 + 20) {
      x += 30 + R() * 50;
      yy += (R() - 0.5) * 2.4;
      P.a.lineTo(x, yy);
    }
    P.a.stroke();
  }
  // seasoning checks (cracks)
  for (let i = 0; i < 9; i++) {
    const y = lerp(m.front + 10, m.bottom - 10, R());
    let x = lerp(x0 + 40, x1 - 200, R());
    const len = 80 + R() * 260;
    P.both((c, mm) => {
      c.strokeStyle = mm ? M(0.1, MAT.wood, 0.6) : "#0c0603";
      c.lineWidth = 1.2 + R() * 1.6;
      c.beginPath(); c.moveTo(x, y);
      let yy = y;
      for (let s = 0; s < len; s += 14) { yy += (R() - 0.5) * 1.8; c.lineTo(x + s, yy); }
      c.stroke();
    });
    x = 0;
  }
  // top-lit edge + bottom shading
  const g = P.a.createLinearGradient(0, m.front, 0, m.bottom);
  g.addColorStop(0, "rgba(255,210,160,0.08)");
  g.addColorStop(0.15, "rgba(0,0,0,0)");
  g.addColorStop(0.8, "rgba(0,0,0,0.12)");
  g.addColorStop(1, "rgba(0,0,0,0.4)");
  P.a.fillStyle = g; P.a.fillRect(x0, m.front, x1 - x0, m.bottom - m.front);
  P.a.restore(); P.m.restore();

  // top surface
  const top: Poly = [{ x: x0 + 14, y: m.top }, { x: x1 - 14, y: m.top }, { x: x1 - 2, y: m.front + 1 }, { x: x0 + 3, y: m.front }];
  P.a.fillStyle = "#5c3a20"; poly(P.a, top); P.a.fill();
  P.m.fillStyle = M(0.75, MAT.woodTop); poly(P.m, top); P.m.fill();
  P.a.strokeStyle = "rgba(255,220,180,0.12)"; P.a.lineWidth = 1.5;
  P.a.beginPath(); P.a.moveTo(x0 + 3, m.front); P.a.lineTo(x1 - 2, m.front + 1); P.a.stroke();

  // pine garland shadow line on top (dark needles) — a little greenery on the mantel
  for (let i = 0; i < 520; i++) {
    const u = R();
    const x = lerp(x0 + 30, x1 - 30, u);
    const y = m.top - 4 - Math.abs(Math.sin(u * 9)) * 4 - R() * 22;
    const len = 8 + R() * 14, a = -Math.PI / 2 + (R() - 0.5) * 2.6;
    P.a.strokeStyle = hsl(110 + R() * 30, 30 + R() * 20, 9 + R() * 12, 0.95);
    P.a.lineWidth = 1.4;
    P.a.beginPath(); P.a.moveTo(x, y + 10); P.a.lineTo(x + Math.cos(a) * len, y + 10 + Math.sin(a) * len); P.a.stroke();
    if (i % 4 === 0) {
      P.m.strokeStyle = M(0.75, MAT.wood);
      P.m.lineWidth = 2;
      P.m.beginPath(); P.m.moveTo(x, y + 10); P.m.lineTo(x + Math.cos(a) * len, y + 10 + Math.sin(a) * len); P.m.stroke();
    }
  }
  // a few red berries and pine cones nestled in it
  for (let i = 0; i < 26; i++) {
    const x = lerp(x0 + 50, x1 - 50, R()), y = m.top - 6 - R() * 12;
    if (R() < 0.6) {
      for (let k = 0; k < 3; k++) {
        const bx = x + (R() - 0.5) * 10, by = y + (R() - 0.5) * 8;
        P.a.fillStyle = hsl(355, 75, 26 + R() * 10);
        P.a.beginPath(); P.a.arc(bx, by, 3.2, 0, Math.PI * 2); P.a.fill();
        P.a.fillStyle = "rgba(255,230,220,0.5)";
        P.a.beginPath(); P.a.arc(bx - 1, by - 1, 0.9, 0, Math.PI * 2); P.a.fill();
      }
    } else {
      P.a.fillStyle = "#3a2312";
      P.a.beginPath(); P.a.ellipse(x, y, 8, 12, (R() - 0.5) * 1.2, 0, Math.PI * 2); P.a.fill();
      P.a.strokeStyle = "rgba(0,0,0,0.6)"; P.a.lineWidth = 1;
      for (let k = -2; k <= 2; k++) { P.a.beginPath(); P.a.moveTo(x - 7, y + k * 4); P.a.lineTo(x + 7, y + k * 4 - 2); P.a.stroke(); }
    }
  }
}

function paintLogStack(P: Painter, R: () => number) {
  const s = G.stack;
  const x0 = s.x0, x1 = s.x1;
  // deep shadow behind the stack
  P.both((c, m) => {
    c.fillStyle = m ? M(0.0, MAT.endgrain, 0.3) : "#0c0805";
    c.fillRect(x0 - 2, s.top, x1 - x0 + 2, s.bottom - s.top);
  });
  // circle packing: greedy random placement, bottom-up bias
  const circles: { x: number; y: number; r: number }[] = [];
  for (let attempt = 0; attempt < 12000 && circles.length < 140; attempt++) {
    const r = attempt < 3000 ? 30 + R() * 24 : 14 + R() * 18;
    const x = lerp(x0 + r - 6, x1 - r + 4, R());
    const y = lerp(s.top + r - 4, s.bottom - r - 2, Math.pow(R(), 0.8));
    let ok = true;
    for (const c of circles) {
      if (Math.hypot(c.x - x, c.y - y) < c.r + r - 3) { ok = false; break; }
    }
    if (ok) circles.push({ x, y, r });
  }
  for (const c of circles) logEnd(P, R, c.x, c.y, c.r);
  // occlusion falloff into the depths of the stack top + side
  const g = P.a.createLinearGradient(0, s.top, 0, s.top + 120);
  g.addColorStop(0, "rgba(0,0,0,0.5)");
  g.addColorStop(1, "rgba(0,0,0,0)");
  P.a.fillStyle = g; P.a.fillRect(x0, s.top, x1 - x0, 120);
}

function logEnd(P: Painter, R: () => number, x: number, y: number, r: number) {
  const a = P.a;
  const aged = R();
  // bark ring
  a.fillStyle = hsl(22, 30, 8 + R() * 5);
  a.beginPath(); a.arc(x, y, r, 0, Math.PI * 2); a.fill();
  // bark texture: chunky dark bits around the rim
  for (let i = 0; i < 26; i++) {
    const t = R() * Math.PI * 2;
    a.fillStyle = hsl(20, 25, 4 + R() * 8);
    a.beginPath(); a.arc(x + Math.cos(t) * r * 0.95, y + Math.sin(t) * r * 0.95, 2 + R() * 3.5, 0, Math.PI * 2); a.fill();
  }
  const ir = r * (0.82 + R() * 0.06);
  const wood = aged < 0.5 ? { h: 30, s: 30, l: 38 + R() * 10 } : { h: 32, s: 42, l: 48 + R() * 10 };
  const cxo = (R() - 0.5) * r * 0.25, cyo = (R() - 0.5) * r * 0.25;
  const g = a.createRadialGradient(x + cxo, y + cyo, 0, x, y, ir);
  g.addColorStop(0, hsl(wood.h - 4, wood.s + 5, wood.l - 12));
  g.addColorStop(0.55, hsl(wood.h, wood.s, wood.l - 4));
  g.addColorStop(0.85, hsl(wood.h + 2, wood.s, wood.l + 4));
  g.addColorStop(1, hsl(wood.h, wood.s, wood.l - 10));
  a.fillStyle = g;
  a.beginPath(); a.arc(x, y, ir, 0, Math.PI * 2); a.fill();
  // growth rings
  const rings = 8 + Math.floor(R() * 10);
  for (let i = 1; i <= rings; i++) {
    const rr = (ir * i) / (rings + 1);
    a.strokeStyle = hsl(24, 40, wood.l - 22, 0.25 + R() * 0.15);
    a.lineWidth = 0.5 + R() * 0.9;
    a.beginPath();
    a.ellipse(x + cxo * (1 - i / rings), y + cyo * (1 - i / rings), rr, rr * (0.95 + R() * 0.08), R(), 0, Math.PI * 2);
    a.stroke();
  }
  // checks: radial cracks
  const checks = R() < 0.45 ? 0 : 1 + Math.floor(R() * 2);
  for (let i = 0; i < checks; i++) {
    // seasoning checks run from the bark inward and stop short of the pith
    const t = R() * Math.PI * 2, l0 = ir * (0.98), l1 = ir * (0.35 + R() * 0.35);
    a.strokeStyle = "rgba(20,10,4,0.75)";
    a.lineWidth = 0.6 + R() * 0.7;
    a.beginPath();
    a.moveTo(x + Math.cos(t) * l0, y + Math.sin(t) * l0);
    const tm = t + (R() - 0.5) * 0.12;
    a.lineTo(x + Math.cos(tm) * (l0 + l1) / 2, y + Math.sin(tm) * (l0 + l1) / 2);
    a.lineTo(x + Math.cos(t + (R() - 0.5) * 0.15) * l1, y + Math.sin(t) * l1);
    a.stroke();
  }
  // weathering: grey cast on aged ends
  if (aged < 0.5) {
    a.fillStyle = `rgba(110,100,92,${0.15 + R() * 0.2})`;
    a.beginPath(); a.arc(x, y, ir, 0, Math.PI * 2); a.fill();
  }
  // pith
  a.fillStyle = "rgba(30,15,6,0.8)";
  a.beginPath(); a.arc(x + cxo, y + cyo, 1.6, 0, Math.PI * 2); a.fill();

  const m = P.m;
  const hg = m.createRadialGradient(x - r * 0.2, y - r * 0.2, 0, x, y, r);
  hg.addColorStop(0, M(0.8, MAT.endgrain));
  hg.addColorStop(0.85, M(0.72, MAT.endgrain));
  hg.addColorStop(1, M(0.45, MAT.endgrain, 0.7));
  m.fillStyle = hg;
  m.beginPath(); m.arc(x, y, r, 0, Math.PI * 2); m.fill();
}

// ---------------------------------------------------------------------------------------------
// Burning logs + ember bed + andirons (drawn in front of the back flames)
// ---------------------------------------------------------------------------------------------

type LogSpec = { x0: number; y0: number; x1: number; y1: number; r: number; split?: boolean };

export const BURN_LOGS: LogSpec[] = [
  { x0: -208, y0: 246, x1: 196, y1: 236, r: 30 },
  { x0: -150, y0: 214, x1: 170, y1: 192, r: 23, split: true },
  { x0: -196, y0: 273, x1: 210, y1: 270, r: 25 },
];

/** Top surface of the burning pile at x (used to land gifts on the logs). */
export function logPileTop(x: number) {
  const ax = Math.abs(x);
  if (ax > 210) return 285;
  return 176 + Math.pow(ax / 210, 2) * 70 + (x > 0 ? -6 : 4);
}

export function bakeLogs(L: Layout): LogBake {
  const albedo = makeCanvas(L.w, L.h);
  const emissive = makeCanvas(L.w, L.h);
  const a = ctx2d(albedo), e = ctx2d(emissive);
  e.fillStyle = "#000"; e.fillRect(0, 0, emissive.width, emissive.height);
  L.apply(a); L.apply(e);
  const R = rng(777);

  // Ember bed under the logs
  for (let i = 0; i < 520; i++) {
    const x = (R() - 0.5) * 2 * 238 * Math.sqrt(R());
    const y = 300 - R() * 30 * (1 - Math.abs(x) / 260);
    const r = 2 + R() * 7;
    const hot = R();
    a.fillStyle = hot < 0.3 ? hsl(20, 10, 55 + R() * 20) : hsl(10, 30, 5 + R() * 8);
    a.beginPath(); a.ellipse(x, y, r * 1.3, r * 0.8, R() * 3, 0, Math.PI * 2); a.fill();
    const glow = hot < 0.3 ? 0.15 : 0.45 + R() * 0.55;
    e.fillStyle = `rgb(${Math.round(glow * 255)},${Math.round(R() * 255)},0)`;
    e.beginPath(); e.ellipse(x, y, r * 1.1, r * 0.6, R() * 3, 0, Math.PI * 2); e.fill();
  }

  // Andiron back bar (behind the logs)
  a.fillStyle = "#141110";
  a.fillRect(-230, 276, 460, 7);

  for (const spec of BURN_LOGS) drawBurningLog(a, e, R, spec);

  // Andirons in front: two cast iron dogs with ball finials
  for (const x of [-175, 175]) {
    a.fillStyle = "#121010";
    a.beginPath();
    a.moveTo(x - 7, 300); a.lineTo(x - 5, 222); a.lineTo(x + 5, 222); a.lineTo(x + 7, 300); a.closePath(); a.fill();
    a.beginPath(); a.moveTo(x - 22, 302); a.quadraticCurveTo(x, 280, x + 22, 302); a.lineTo(x + 16, 302); a.quadraticCurveTo(x, 290, x - 16, 302); a.closePath(); a.fill();
    const g = a.createRadialGradient(x - 3, 212, 1, x, 215, 12);
    g.addColorStop(0, "#5a4a40"); g.addColorStop(0.4, "#221c19"); g.addColorStop(1, "#0b0909");
    a.fillStyle = g; a.beginPath(); a.arc(x, 214, 11, 0, Math.PI * 2); a.fill();
    // rim mask so the finial catches the flame light
    e.fillStyle = "rgb(0,0,200)";
    e.beginPath(); e.arc(x, 208, 6, Math.PI, 0); e.fill();
    e.fillStyle = "rgb(0,0,120)";
    e.fillRect(x - 3, 222, 2, 70);
  }
  return { albedo, emissive };
}

function drawBurningLog(a: Ctx, e: Ctx, R: () => number, s: LogSpec) {
  const dx = s.x1 - s.x0, dy = s.y1 - s.y0;
  const len = Math.hypot(dx, dy), ang = Math.atan2(dy, dx);
  const r = s.r;
  const ex = r * 0.3; // end-cap ellipse radius (log seen almost side-on)
  for (const c of [a, e]) { c.save(); c.translate(s.x0, s.y0); c.rotate(ang); }
  const body = (c: Ctx) => {
    c.beginPath();
    c.moveTo(0, -r);
    for (let u = 0; u <= len; u += 18) c.lineTo(u, -r + Math.sin(u * 0.07 + r) * 1.5);
    c.ellipse(len, 0, ex, r, 0, -Math.PI / 2, Math.PI / 2);
    c.lineTo(0, r);
    c.ellipse(0, 0, ex, r, 0, Math.PI / 2, Math.PI * 1.5);
    c.closePath();
  };
  body(a); a.fillStyle = "#17110d"; a.fill();
  body(e); e.fillStyle = "#000"; e.fill();

  a.save(); body(a); a.clip();
  e.save(); body(e); e.clip();
  // underside heat band (glow seeping from the embers beneath)
  const ug = e.createLinearGradient(0, r * 0.35, 0, r);
  ug.addColorStop(0, "rgba(0,0,0,0)");
  ug.addColorStop(1, "rgb(120,0,0)");
  e.fillStyle = ug; e.fillRect(-r, -r, len + 2 * r, 2 * r);

  // bark ridges: long wavering strips along the log, compressed toward the silhouette
  const vAt = (th: number) => r * Math.sin(th);
  for (let i = 0; i < 70; i++) {
    const th = -Math.PI / 2 + R() * Math.PI;
    const v = vAt(th);
    const vm = v / r;
    const top = Math.max(0, -vm);
    const u0 = -ex + R() * len, l = 12 + R() * 50;
    const wdt = (1.2 + R() * 3.2) * Math.cos(th) + 0.4;
    const ash = top > 0.3 && R() < 0.25 + top * 0.5;
    a.strokeStyle = ash ? hsl(30, 4, 26 + R() * 26, 0.85) : hsl(20, 12, 9 + R() * 9 + top * 6, 0.9);
    a.lineWidth = wdt;
    a.lineCap = "round";
    a.beginPath(); a.moveTo(u0, v);
    a.quadraticCurveTo(u0 + l / 2, v + (R() - 0.5) * 3, u0 + l, v + (R() - 0.5) * 3);
    a.stroke();
  }
  // crocodile cracks: transverse fissures crossing the ridges
  for (let u = -ex + R() * 6; u < len + ex; u += 5 + R() * 9) {
    const th0 = -Math.PI / 2 + R() * Math.PI, th1 = th0 + 0.25 + R() * 0.5;
    const v0 = vAt(th0), v1 = vAt(Math.min(th1, Math.PI / 2));
    const vm = (v0 + v1) / 2 / r;
    a.strokeStyle = "rgba(4,2,1,0.95)"; a.lineWidth = 1 + R() * 0.8;
    const ju = (R() - 0.5) * 4;
    a.beginPath(); a.moveTo(u, v0); a.lineTo(u + ju, v1); a.stroke();
    const pGlow = 0.04 + Math.pow((vm + 1) / 2, 2.2) * 0.8;
    if (R() < pGlow) {
      e.strokeStyle = `rgb(${Math.round(110 + R() * 145)},${Math.round(R() * 255)},0)`;
      e.lineWidth = 0.9 + R() * 0.8;
      e.beginPath(); e.moveTo(u, v0); e.lineTo(u + ju, v1); e.stroke();
    }
  }
  // a few long splits along the grain, glowing deep inside
  for (let i = 0; i < 3; i++) {
    const v = vAt(-0.2 + R() * 1.4);
    const u0 = R() * len * 0.6, l = 40 + R() * 90;
    a.strokeStyle = "rgba(3,1,0,1)"; a.lineWidth = 1.6;
    a.beginPath(); a.moveTo(u0, v); a.lineTo(u0 + l, v + (R() - 0.5) * 4); a.stroke();
    e.strokeStyle = `rgb(${Math.round(160 + R() * 90)},${Math.round(R() * 255)},0)`; e.lineWidth = 1.2;
    e.beginPath(); e.moveTo(u0 + 3, v); e.lineTo(u0 + l - 3, v + (R() - 0.5) * 4); e.stroke();
  }
  const sg = a.createLinearGradient(0, -r, 0, r);
  sg.addColorStop(0, "rgba(255,240,220,0.08)");
  sg.addColorStop(0.3, "rgba(0,0,0,0)");
  sg.addColorStop(1, "rgba(0,0,0,0.65)");
  a.fillStyle = sg; a.fillRect(-r, -r, len + 2 * r, 2 * r);
  a.restore(); e.restore();

  // sawn end grain at one end: charred toward the rim, faint rings, a radial check
  const endX = s.split ? len : 0;
  a.save();
  a.translate(endX, 0); a.scale(ex / r, 1);
  const eg = a.createRadialGradient(0, 0, 0, 0, 0, r);
  eg.addColorStop(0, "#4a3426"); eg.addColorStop(0.6, "#33241a"); eg.addColorStop(0.85, "#1a120d"); eg.addColorStop(1, "#0d0907");
  a.fillStyle = eg;
  a.beginPath(); a.arc(0, 0, r, 0, Math.PI * 2); a.fill();
  for (let i = 2; i < 9; i++) {
    a.strokeStyle = `rgba(15,8,4,${0.25 + R() * 0.25})`; a.lineWidth = 1.6;
    a.beginPath(); a.arc((R() - 0.5) * 2, (R() - 0.5) * 2, (r * i) / 9, 0, Math.PI * 2); a.stroke();
  }
  a.strokeStyle = "rgba(10,6,3,0.9)"; a.lineWidth = 3;
  a.beginPath(); a.moveTo(0, 0); a.lineTo(r * 0.85, r * 0.3); a.stroke();
  a.restore();
  e.save();
  e.translate(endX, 0); e.scale(ex / r, 1);
  e.strokeStyle = "rgb(190,120,0)"; e.lineWidth = 3;
  e.beginPath(); e.arc(0, 0, r * 0.93, Math.PI * 0.15, Math.PI * 0.75); e.stroke();
  e.restore();
  // rim light along the top edge (fire is behind and above) in B
  e.globalCompositeOperation = "lighter";
  e.strokeStyle = "rgb(0,0,255)";
  e.lineWidth = 2.5;
  e.beginPath(); e.moveTo(ex, -r + 1.2); e.lineTo(len - ex, -r + 1.2); e.stroke();
  e.globalCompositeOperation = "source-over";

  a.restore(); e.restore();
}

// ---------------------------------------------------------------------------------------------
// Small sprites
// ---------------------------------------------------------------------------------------------

export type PaperStyle = { name: string; paint: (c: Ctx, w: number, h: number) => void; ribbon: string; ribbonHi: string; dye: [number, number, number] };

export const PAPERS: PaperStyle[] = [
  {
    name: "crimson-gold",
    ribbon: "#c9a13b", ribbonHi: "#f3dc8a", dye: [0.1, 0.9, 0.5], // copper-green flames
    paint: (c, w, h) => {
      c.fillStyle = "#8c1119"; c.fillRect(0, 0, w, h);
      c.strokeStyle = "rgba(230,190,90,0.75)"; c.lineWidth = 2.2;
      for (let x = -h; x < w; x += 16) { c.beginPath(); c.moveTo(x, 0); c.lineTo(x + h, h); c.stroke(); }
      c.strokeStyle = "rgba(255,255,255,0.12)"; c.lineWidth = 0.8;
      for (let x = -h + 6; x < w; x += 16) { c.beginPath(); c.moveTo(x, 0); c.lineTo(x + h, h); c.stroke(); }
    },
  },
  {
    name: "forest-plaid",
    ribbon: "#b3122a", ribbonHi: "#ff6a6a", dye: [0.2, 0.4, 1.0], // blue flames
    paint: (c, w, h) => {
      c.fillStyle = "#123d27"; c.fillRect(0, 0, w, h);
      c.globalAlpha = 0.5;
      for (let x = 0; x < w; x += 22) { c.fillStyle = "#0a2416"; c.fillRect(x, 0, 9, h); c.fillStyle = "#a8222e"; c.fillRect(x + 13, 0, 2, h); }
      for (let y = 0; y < h; y += 22) { c.fillStyle = "#0a2416"; c.fillRect(0, y, w, 9); c.fillStyle = "#d8c27a"; c.fillRect(0, y + 13, w, 1.5); }
      c.globalAlpha = 1;
    },
  },
  {
    name: "kraft-snow",
    ribbon: "#f2efe8", ribbonHi: "#ffffff", dye: [1.0, 0.45, 0.1], // bright orange
    paint: (c, w, h) => {
      c.fillStyle = "#a47a4e"; c.fillRect(0, 0, w, h);
      const R = rng(5);
      for (let i = 0; i < (w * h) / 140; i++) {
        const x = R() * w, y = R() * h;
        c.strokeStyle = "rgba(255,255,255,0.85)"; c.lineWidth = 1;
        for (let k = 0; k < 3; k++) {
          const a = (k * Math.PI) / 3;
          c.beginPath(); c.moveTo(x - Math.cos(a) * 3.5, y - Math.sin(a) * 3.5); c.lineTo(x + Math.cos(a) * 3.5, y + Math.sin(a) * 3.5); c.stroke();
        }
      }
    },
  },
  {
    name: "midnight-stars",
    ribbon: "#c7ccd6", ribbonHi: "#ffffff", dye: [0.15, 1.0, 0.35], // emerald
    paint: (c, w, h) => {
      c.fillStyle = "#14234f"; c.fillRect(0, 0, w, h);
      const R = rng(9);
      for (let i = 0; i < (w * h) / 90; i++) {
        const x = R() * w, y = R() * h, s = 1.5 + R() * 2.5;
        c.fillStyle = `rgba(220,225,235,${0.5 + R() * 0.5})`;
        c.beginPath();
        for (let k = 0; k < 10; k++) {
          const rr = k % 2 ? s * 0.45 : s, a = (k * Math.PI) / 5 - Math.PI / 2;
          c.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
        }
        c.fill();
      }
    },
  },
];

/** Glow sprite cache for additive particles. */
const glowCache = new Map<string, HTMLCanvasElement>();
export function glowSprite(r: number, g: number, b: number, size = 64, hardness = 0.25): HTMLCanvasElement {
  const key = `${r},${g},${b},${size},${hardness}`;
  let c = glowCache.get(key);
  if (!c) {
    c = makeCanvas(size, size);
    const x = ctx2d(c);
    const gr = x.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    gr.addColorStop(0, `rgba(${r},${g},${b},1)`);
    gr.addColorStop(hardness, `rgba(${r},${g},${b},0.55)`);
    gr.addColorStop(1, `rgba(${r},${g},${b},0)`);
    x.fillStyle = gr;
    x.fillRect(0, 0, size, size);
    glowCache.set(key, c);
  }
  return c;
}
