// Composes the whole fireplace: WebGL set + flames underneath, a 2D overlay for everything that moves.
//
// Overlay pipeline per frame:
//   albedo layer  — stockings, gifts, plate, hands, cat, candle body … drawn in base colours
//   lit layer     — albedo x fire light map (multiply), alpha restored with destination-in
//   overlay       — lit layer, then smoke/soot, then emissive glows (sparks, flames, candle) additively

import { G, Layout } from "@/engine/layout";
import { FireLight, toDisplay } from "@/engine/fireLight";
import { chance, clamp, rand } from "@/engine/math";
import { FireShaderCanvas } from "./FireShaderCanvas";
import { bakeBackground, bakeLogs, ctx2d, makeCanvas } from "./textures";
import { Particles } from "./particles";
import { Candle, CookiePlate, Stockings } from "./props";
import type { AudioEngine } from "@/audio/AudioEngine";

type Ctx = CanvasRenderingContext2D;

export interface Actor {
  /** 0 firebox · 1 behind stockings · 2 hearth · 4 hands · 5 floor/cat · 7 foreground */
  layer: number;
  done: boolean;
  update(dt: number, scene: HearthScene): void;
  drawAlbedo?(c: Ctx, scene: HearthScene): void;
  drawGlow?(c: Ctx, scene: HearthScene): void;
}

export class HearthScene {
  L = new Layout();
  F = new FireLight();
  gl: FireShaderCanvas;
  overlay: Ctx;
  private albedo: HTMLCanvasElement;
  private lit: HTMLCanvasElement;
  private aCtx: Ctx;
  private lCtx: Ctx;
  particles = new Particles();
  stockings = new Stockings();
  plate = new CookiePlate();
  candle = new Candle();
  actors: Actor[] = [];
  audio: AudioEngine | null = null;
  /** 0..1 user crackle intensity: scales pops and sparks */
  crackle = 0.6;
  private popTimer = 0.5;
  private sparkAcc = 0;
  private ashAcc = 0;
  baked = false;

  constructor(public glCanvas: HTMLCanvasElement, public overlayCanvas: HTMLCanvasElement) {
    this.gl = new FireShaderCanvas(glCanvas);
    this.overlay = overlayCanvas.getContext("2d")!;
    this.albedo = makeCanvas(1, 1);
    this.lit = makeCanvas(1, 1);
    this.aCtx = ctx2d(this.albedo);
    this.lCtx = ctx2d(this.lit);
  }

  resize(w: number, h: number) {
    this.L.resize(w, h);
    for (const c of [this.glCanvas, this.overlayCanvas, this.albedo, this.lit]) { c.width = w; c.height = h; }
    const bg = bakeBackground(this.L);
    const logs = bakeLogs(this.L);
    this.gl.setTextures(bg, logs);
    this.stockings.bake(this.L);
    this.plate.bake(this.L);
    this.candle.bake(this.L);
    this.baked = true;
  }

  add<T extends Actor>(a: T): T { this.actors.push(a); return a; }

  /** Spark burst from a point in the fire. */
  burst(x: number, y: number, n: number, power = 1) {
    for (let i = 0; i < n; i++) {
      const a = -Math.PI / 2 + rand(-0.9, 0.9);
      const sp = rand(80, 340) * power;
      this.particles.spawn({ type: chance(0.2) ? "ember" : "spark", x: x + rand(-8, 8), y: y + rand(-6, 6), vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, max: rand(0.6, 2.2), size: rand(0.8, 2.2) });
    }
  }

  /** A sharp wood pop: sound + sparks + a brief brightening. */
  pop(strength = 1) {
    const x = rand(-170, 170), y = rand(190, 260);
    this.burst(x, y, Math.round(6 + 18 * strength), 0.8 + strength * 0.7);
    this.F.flare = Math.min(1.2, this.F.flare + 0.12 * strength);
    this.audio?.pop(strength, x / 600);
  }

  update(dt: number) {
    dt = Math.min(dt, 1 / 20);
    const F = this.F;
    F.update(dt);
    // spontaneous pops: Poisson process scaled by crackle intensity
    this.popTimer -= dt;
    if (this.popTimer <= 0) {
      const strength = Math.pow(Math.random(), 2.2) * (0.4 + this.crackle * 0.9);
      this.pop(strength);
      this.popTimer = rand(0.4, 3.5) / (0.35 + this.crackle * 1.3);
    }
    // steady trickle of sparks and drifting ash
    this.sparkAcc += dt * (3 + 10 * this.crackle) * F.flicker;
    while (this.sparkAcc > 1) {
      this.sparkAcc--;
      const x = rand(-150, 150);
      this.particles.spawn({ type: chance(0.15) ? "ember" : "spark", x, y: rand(140, 230), vx: rand(-30, 30), vy: rand(-180, -60), max: rand(0.8, 2.6), size: rand(0.6, 1.6) });
    }
    this.ashAcc += dt * 1.2;
    while (this.ashAcc > 1) {
      this.ashAcc--;
      this.particles.spawn({ type: "ash", x: rand(-140, 140), y: rand(150, 230), vx: rand(-10, 10), vy: rand(-70, -30), max: rand(2.5, 5), size: rand(1.5, 3.5), vr: rand(-4, 4) });
    }
    // particles leaving the firebox above the lintel are swallowed by the flue
    this.particles.update(dt, F.t, F.downdraft);
    for (const p of this.particles.list) {
      if ((p.type === "spark" || p.type === "ember" || p.type === "ash") && p.y < G.opening.top + 8 && Math.abs(p.x) < G.opening.x1) p.life = p.max;
    }
    this.stockings.update(dt, F);
    for (const a of this.actors) a.update(dt, this);
    this.actors = this.actors.filter((a) => !a.done);
    this.audio?.setFire(F.heat * F.flicker, F.flare);
  }

  /** Fire light map used to shade overlay sprites: radial falloff from the flames, per channel. */
  private lightMap(c: Ctx) {
    const F = this.F;
    const cx = 0, cy = 170;
    const R = Math.max(this.L.halfW, this.L.halfH) * 1.6;
    const g = c.createRadialGradient(cx, cy, 0, cx, cy, R);
    const stops = [0, 0.05, 0.12, 0.2, 0.3, 0.45, 0.65, 1];
    for (const s of stops) {
      const d = s * R;
      // average light over a few directions (left, right, down) at this distance
      let r = 0, gg = 0, b = 0;
      for (const [dx, dy] of [[0.9, 0.44], [-0.9, 0.44], [0, 1], [0.7, -0.7]]) {
        const l = F.at(cx + dx * d, cy + dy * d, 40);
        r += l.r; gg += l.g; b += l.b;
      }
      g.addColorStop(s, `rgb(${toDisplay(r / 4)},${toDisplay(gg / 4)},${toDisplay(b / 4)})`);
    }
    return g;
  }

  render() {
    if (!this.baked) return;
    const L = this.L, F = this.F;
    this.gl.render(L, F);

    const a = this.aCtx;
    a.setTransform(1, 0, 0, 1, 0, 0);
    a.clearRect(0, 0, L.w, L.h);
    L.apply(a);
    const byLayer = (lo: number, hi: number) => {
      for (const act of this.actors) if (act.layer >= lo && act.layer < hi && act.drawAlbedo) { a.save(); act.drawAlbedo(a, this); a.restore(); }
    };
    byLayer(0, 1);
    this.stockings.drawHanging(a);
    byLayer(1, 3);
    this.plate.draw(a);
    byLayer(3, 7);
    this.particles.drawAlbedo(a);
    this.candle.drawBody(a);
    byLayer(7, 99);

    // light it
    const l = this.lCtx;
    l.setTransform(1, 0, 0, 1, 0, 0);
    l.globalCompositeOperation = "source-over";
    l.clearRect(0, 0, L.w, L.h);
    l.drawImage(this.albedo, 0, 0);
    l.globalCompositeOperation = "multiply";
    L.apply(l);
    l.fillStyle = this.lightMap(l);
    l.fillRect(L.left, L.top, L.right - L.left, L.bottom - L.top);
    l.setTransform(1, 0, 0, 1, 0, 0);
    l.globalCompositeOperation = "destination-in";
    l.drawImage(this.albedo, 0, 0);
    l.globalCompositeOperation = "source-over";

    const o = this.overlay;
    o.setTransform(1, 0, 0, 1, 0, 0);
    o.clearRect(0, 0, L.w, L.h);
    o.drawImage(this.lit, 0, 0);
    L.apply(o);
    this.particles.drawSmoke(o);
    for (const act of this.actors) if (act.drawGlow) { o.save(); act.drawGlow(o, this); o.restore(); }
    this.particles.drawGlow(o, F.t);
    this.candle.drawFlame(o, F);
    // overall warm bloom over the room, breathing with the fire
    o.globalCompositeOperation = "lighter";
    const col = F.color();
    const k = clamp(F.flicker * F.heat * 0.07 + F.flare * 0.06, 0, 0.25);
    const g = o.createRadialGradient(0, 180, 20, 0, 180, 700);
    g.addColorStop(0, `rgba(${Math.round(255 * clamp(col.r))},${Math.round(200 * clamp(col.g))},${Math.round(160 * clamp(col.b))},${k})`);
    g.addColorStop(1, "rgba(0,0,0,0)");
    o.fillStyle = g;
    o.fillRect(-700, -520, 1400, 1400);
    o.globalCompositeOperation = "source-over";
  }

  dispose() { this.gl.dispose(); }
}
