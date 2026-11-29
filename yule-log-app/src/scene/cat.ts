// A ginger tabby that wanders through the foreground, sits, flicks its tail and strolls off.
// Backlit by the fire: drawn as a warm-dark silhouette with an orange rim on the edges facing the flames.

import { clamp, ease, lerp, smoothstep, type Vec } from "@/engine/math";

type Ctx = CanvasRenderingContext2D;

export class Cat {
  x: number;
  y: number;
  dir: 1 | -1;
  phase = 0;
  sit = 0;
  tail = 0;
  tailFlick = 0;
  headTurn = 0;
  breath = 0;

  constructor(x: number, y: number, dir: 1 | -1) { this.x = x; this.y = y; this.dir = dir; }

  /** Builds the silhouette as a single path in cat-local space (facing +x, feet at y=0). */
  private build(c: Ctx) {
    const s = this.sit;
    const ph = this.phase;
    const walk = 1 - s;
    const bob = Math.sin(ph * 2) * 1.6 * walk;
    // key points, interpolated between walking and sitting poses
    const hip = { x: lerp(-42, -26, s), y: lerp(-50, -24, s) + bob };
    const sh = { x: lerp(38, 18, s), y: lerp(-52, -66, s) + bob + this.breath };
    const head = { x: lerp(66, 30, s) + this.headTurn * 4, y: lerp(-76, -104, s) + bob * 0.6 + this.breath };

    c.beginPath();
    // torso as a smooth hull between hip and shoulder
    const ang = Math.atan2(sh.y - hip.y, sh.x - hip.x);
    const len = Math.hypot(sh.x - hip.x, sh.y - hip.y);
    c.save();
    c.translate((hip.x + sh.x) / 2, (hip.y + sh.y) / 2);
    c.rotate(ang);
    c.ellipse(0, 2, len / 2 + 20, lerp(21, 25, s), 0, 0, Math.PI * 2);
    c.restore();
    c.moveTo(hip.x + 24, hip.y);
    c.ellipse(hip.x, hip.y + s * 6, lerp(24, 30, s), lerp(22, 24, s), 0, 0, Math.PI * 2);
    c.moveTo(sh.x + 20, sh.y);
    c.ellipse(sh.x, sh.y, 20, 19, 0, 0, Math.PI * 2);
    // neck
    c.moveTo(sh.x, sh.y - 14);
    c.quadraticCurveTo((sh.x + head.x) / 2 + 6, (sh.y + head.y) / 2 - 6, head.x + 4, head.y + 6);
    c.lineTo(head.x - 6, head.y + 14);
    c.quadraticCurveTo((sh.x + head.x) / 2 - 4, (sh.y + head.y) / 2 + 10, sh.x - 8, sh.y + 8);
    c.closePath();
    // head, muzzle, ears
    c.moveTo(head.x + 17, head.y);
    c.ellipse(head.x, head.y, 17, 15, 0, 0, Math.PI * 2);
    c.moveTo(head.x + 22, head.y + 5);
    c.ellipse(head.x + 13, head.y + 5, 9, 7, 0.1, 0, Math.PI * 2);
    c.moveTo(head.x - 12, head.y - 8); c.lineTo(head.x - 9, head.y - 27); c.lineTo(head.x + 1, head.y - 13); c.closePath();
    c.moveTo(head.x + 2, head.y - 13); c.lineTo(head.x + 10, head.y - 28); c.lineTo(head.x + 15, head.y - 8); c.closePath();

    // legs (two-segment, walk cycle); in sitting pose the hind legs fold under
    const legs: [Vec, number, number][] = [
      [{ x: sh.x + 6, y: sh.y + 8 }, 0, 1],
      [{ x: sh.x - 6, y: sh.y + 8 }, Math.PI, 1],
      [{ x: hip.x + 6, y: hip.y + 8 }, Math.PI * 0.5, 0],
      [{ x: hip.x - 6, y: hip.y + 8 }, Math.PI * 1.5, 0],
    ];
    for (const [top, off, front] of legs) {
      const sw = Math.sin(ph + off) * walk;
      const lift = Math.max(0, Math.cos(ph + off)) * walk;
      let foot: Vec = { x: top.x + sw * 18, y: -lift * 9 };
      if (!front) foot = { x: lerp(foot.x, hip.x + 22, s), y: lerp(foot.y, 0, s) };
      else foot = { x: lerp(foot.x, sh.x + 4 + (off ? -8 : 4), s), y: foot.y * walk };
      const knee = { x: (top.x + foot.x) / 2 + (front ? -4 : 8) * (1 - s * 0.5), y: (top.y + foot.y) / 2 };
      const w0 = front ? 8 : 10;
      c.moveTo(top.x - w0, top.y);
      c.quadraticCurveTo(knee.x - w0 * 0.7, knee.y, foot.x - 4, foot.y - 2);
      c.lineTo(foot.x + 7, foot.y);
      c.lineTo(foot.x + 6, foot.y - 5);
      c.quadraticCurveTo(knee.x + w0 * 0.6, knee.y, top.x + w0, top.y);
      c.closePath();
    }
  }

  private tailPath(c: Ctx) {
    const s = this.sit;
    const hip = { x: lerp(-42, -26, s), y: lerp(-50, -24, s) };
    const base = { x: hip.x - 20, y: hip.y - 6 };
    const sway = Math.sin(this.tail) * 10 + this.tailFlick * 18;
    // walking: tail held up in a question-mark; sitting: wrapped along the floor round the paws
    const walkPts = [base, { x: base.x - 30, y: base.y - 40 + sway * 0.3 }, { x: base.x - 10 + sway, y: base.y - 90 }, { x: base.x + 6 + sway * 1.4, y: base.y - 96 }];
    const sitPts = [{ x: hip.x - 24, y: -6 }, { x: hip.x - 10, y: 6 }, { x: hip.x + 40, y: 4 }, { x: hip.x + 70 + sway * 0.8, y: -4 - Math.abs(sway) * 0.6 }];
    const p = walkPts.map((w, i) => ({ x: lerp(w.x, sitPts[i].x, s), y: lerp(w.y, sitPts[i].y, s) }));
    c.beginPath();
    c.moveTo(p[0].x, p[0].y);
    c.bezierCurveTo(p[1].x, p[1].y, p[2].x, p[2].y, p[3].x, p[3].y);
  }

  draw(c: Ctx, fireCol: { r: number; g: number; b: number }, fireBright: number, rimDir: Vec) {
    c.save();
    c.translate(this.x, this.y);
    c.scale(this.dir * 1.5, 1.5);
    const rim = clamp(fireBright, 0.2, 1.6);
    const rr = Math.round(clamp(fireCol.r * 255 * 0.95)), rg = Math.round(clamp(fireCol.g * 255 * 0.9 + 30, 0, 255)), rb = Math.round(clamp(fireCol.b * 255 * 0.6));
    // contact shadow on the boards
    c.fillStyle = "rgba(0,0,0,0.45)";
    c.beginPath(); c.ellipse(0, 2, 70, 7, 0, 0, Math.PI * 2); c.fill();

    // 1. warm rim: the whole silhouette in fire colour ...
    const offX = -rimDir.x * 2.6 * this.dir, offY = -rimDir.y * 2.6;
    c.fillStyle = `rgba(${rr},${Math.round(rg * 0.75)},${rb},${0.55 * rim})`;
    this.build(c); c.fill();
    c.strokeStyle = c.fillStyle; c.lineWidth = 12; c.lineCap = "round";
    this.tailPath(c); c.stroke();
    // 2. ... then the dark body shifted away from the light, leaving a thin lit edge on the fire side
    c.save();
    c.translate(offX, offY);
    c.fillStyle = "#1b0f08";
    this.build(c); c.fill();
    c.strokeStyle = "#1b0f08"; c.lineWidth = 11;
    this.tailPath(c); c.stroke();
    // faint tabby stripes catching a little light
    c.save(); this.build(c); c.clip();
    c.strokeStyle = `rgba(150,70,20,${0.1 * rim})`; c.lineWidth = 3;
    for (let i = -5; i < 6; i++) {
      c.beginPath(); c.moveTo(i * 12 - 4, -80); c.quadraticCurveTo(i * 12 + 4, -55, i * 12 - 2, -30); c.stroke();
    }
    // fur on the back edge glows where light grazes it
    const g = c.createLinearGradient(0, -110, 0, -20);
    g.addColorStop(0, `rgba(${rr},${Math.round(rg * 0.6)},${rb},${0.22 * rim})`);
    g.addColorStop(1, "rgba(0,0,0,0)");
    c.fillStyle = g; c.fillRect(-120, -130, 240, 130);
    c.restore();
    c.restore();
    // eye glint when the head is turned toward the viewer
    if (this.headTurn > 0.3) {
      const s = this.sit;
      const head = { x: lerp(66, 30, s) + this.headTurn * 4, y: lerp(-76, -104, s) };
      c.globalCompositeOperation = "lighter";
      const a = smoothstep(0.3, 1, this.headTurn) * 0.8;
      c.fillStyle = `rgba(255,190,80,${a})`;
      c.beginPath(); c.ellipse(head.x + 7, head.y - 1, 2.6, 1.6, 0, 0, Math.PI * 2); c.fill();
      c.beginPath(); c.ellipse(head.x - 2, head.y - 1, 2.4, 1.5, 0, 0, Math.PI * 2); c.fill();
      c.globalCompositeOperation = "source-over";
    }
    c.restore();
  }
}

export { ease };
