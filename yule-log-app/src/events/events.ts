// The event pool. Each event is a small timeline that spawns actors into the HearthScene, choreographs
// them with eased keyframes (springs add follow-through), fires sounds where they happen, and leaves
// the world in a consistent state (cookies eaten stay eaten, a stolen stocking stays gone until Santa
// brings it back, a burnt gift leaves ash).

import { G } from "@/engine/layout";
import { chance, clamp, ease, lerp, pick, rand, smoothstep, type Vec } from "@/engine/math";
import type { Actor, HearthScene } from "@/scene/HearthScene";
import { Hand, type HandKind } from "@/scene/hands";
import { Coal, Gift } from "@/scene/bodies";
import { Cat } from "@/scene/cat";
import { drawCookie, type Stocking } from "@/scene/props";
import { glowSprite } from "@/scene/textures";

type Ctx = CanvasRenderingContext2D;

export type EventId =
  | "presentSafe" | "presentBurn" | "cookieHeist" | "krampusLurk" | "swat"
  | "cat" | "floo" | "soot" | "coal" | "santaRestock" | "santaRehang";

export const EVENT_LABELS: Record<EventId, string> = {
  presentSafe: "Chimney present (safe)",
  presentBurn: "Chimney present (incinerated)",
  cookieHeist: "Santa's cookie heist",
  krampusLurk: "Krampus lurks",
  swat: "Tug-of-war / swat",
  cat: "Ginger tabby cameo",
  floo: "Floo ember flare",
  soot: "Stocking twitch & soot puff",
  coal: "Lump of coal",
  santaRestock: "Santa restocks cookies",
  santaRehang: "Santa rehangs a stocking",
};

export interface SceneEvent {
  id: EventId;
  /** returns true when finished */
  update(dt: number): boolean;
  abort?(): void;
}

const pan = (x: number) => clamp(x / 700, -1, 1);

// ------------------------------------------------------------------------------------------------
// Actor wrappers
// ------------------------------------------------------------------------------------------------

export class HandActor implements Actor {
  layer = 4;
  done = false;
  clip: ((c: Ctx) => void) | null = null;
  extra: ((c: Ctx) => void) | null = null; // drawn under the hand, same clip (e.g. carried stocking)
  constructor(public hand: Hand) {}
  update(dt: number) { this.hand.update(dt); }
  drawAlbedo(c: Ctx, S: HearthScene) {
    if (this.clip) this.clip(c);
    this.extra?.(c);
    const w = this.hand.wrist();
    const L = S.F.at(w.x, w.y);
    this.hand.draw(c, { x: L.dx, y: L.dy });
  }
}

export class GiftActor implements Actor {
  layer = 0;
  done = false;
  clip: ((c: Ctx) => void) | null = null;
  constructor(public gift: Gift) {}
  update(dt: number, S: HearthScene) {
    const g = this.gift;
    g.step(dt);
    if (g.inChimney && g.y - g.h / 2 > G.opening.top + 4) g.inChimney = false;
    this.layer = g.z < 0.5 ? 0 : 2;
    if (g.x < S.L.left - 160 || g.x > S.L.right + 160 || g.y > S.L.bottom + 200) this.done = true;
  }
  drawAlbedo(c: Ctx) {
    const o = G.opening;
    if (this.gift.inChimney) { c.beginPath(); c.rect(o.x0, o.top, o.x1 - o.x0, o.bottom - o.top + 80); c.clip(); }
    if (this.clip) this.clip(c);
    this.gift.draw(c);
  }
  drawGlow(c: Ctx, S: HearthScene) { this.gift.drawGlow(c, S.F.t); }
}

class CoalActor implements Actor {
  layer = 2;
  done = false;
  fade = 1;
  life = 0;
  clip: ((c: Ctx) => void) | null = null;
  constructor(public coal: Coal) {}
  update(dt: number, S: HearthScene) {
    this.life += dt;
    const k = this.coal;
    k.step(dt);
    k.heat = Math.max(0, k.heat - dt / 9);
    if (k.heat > 0.05 && Math.random() < dt * 6 * k.heat) {
      S.particles.spawn({ type: "smoke", x: k.x + rand(-6, 6), y: k.y - 8, vx: rand(-6, 6), vy: rand(-30, -15), max: rand(2, 4), size: rand(6, 12), r: 90, g: 85, b: 80 });
    }
    if (this.life > 30) this.fade -= dt / 4;
    if (this.fade <= 0) this.done = true;
  }
  drawAlbedo(c: Ctx) {
    if (this.clip) this.clip(c);
    c.globalAlpha = clamp(this.fade);
    this.coal.draw(c);
  }
  drawGlow(c: Ctx, S: HearthScene) { c.globalAlpha = clamp(this.fade); this.coal.drawGlow(c, S.F.t); }
}

class CatActor implements Actor {
  layer = 5;
  done = false;
  constructor(public cat: Cat) {}
  update() {}
  drawAlbedo(c: Ctx, S: HearthScene) {
    const L = S.F.at(this.cat.x, this.cat.y - 60);
    const col = S.F.color();
    // light comes from the fire behind/above the cat
    this.cat.draw(c, col, L.lum * 1.6, { x: L.dx, y: -1 });
  }
}

/** Glowing figures dancing in the smoke for the Floo flare. */
class SpiritActor implements Actor {
  layer = 0;
  done = false;
  t = 0;
  alpha = 0;
  constructor(public color: [number, number, number], public x: number, public phase: number) {}
  update(dt: number) { this.t += dt; }
  drawGlow(c: Ctx) {
    if (this.alpha <= 0.01) return;
    const t = this.t + this.phase;
    const o = G.opening;
    c.save();
    c.beginPath(); c.rect(o.x0, o.top, o.x1 - o.x0, o.bottom - o.top); c.clip();
    c.globalCompositeOperation = "lighter";
    const spr = glowSprite(this.color[0], this.color[1], this.color[2], 64, 0.15);
    const bx = this.x + Math.sin(t * 1.3) * 30, by = 40 - t * 9 + Math.sin(t * 2.1) * 8;
    const dance = Math.sin(t * 3.2);
    const stamp = (x: number, y: number, r: number, a: number) => { c.globalAlpha = clamp(a * this.alpha); c.drawImage(spr, x - r, y - r, 2 * r, 2 * r); };
    // head, torso, arms raised and swaying, legs kicking — all as soft glowing stamps
    stamp(bx, by - 70, 16, 0.5);
    for (let i = 0; i < 6; i++) stamp(bx + dance * i * 1.5, by - 50 + i * 10, 18 - i, 0.32);
    for (const s of [-1, 1]) {
      for (let i = 1; i <= 5; i++) {
        const ang = -Math.PI / 2 + s * (0.9 + dance * 0.5 * s) ;
        stamp(bx + s * 8 + Math.cos(ang) * i * 9 * s * s, by - 48 + Math.sin(ang) * i * 9, 7, 0.25);
      }
      for (let i = 1; i <= 5; i++) {
        const kick = Math.sin(t * 6.4 + (s > 0 ? 0 : Math.PI)) * 0.5;
        stamp(bx + s * 6 + Math.sin(kick * s) * i * 8, by + 8 + i * 9, 7, 0.22);
      }
    }
    c.restore();
  }
}

// ------------------------------------------------------------------------------------------------
// Choreography helpers
// ------------------------------------------------------------------------------------------------

type HK = { t: number; x: number; y: number; a?: number; curl?: number; pinch?: number; spread?: number; e?: (t: number) => number };

function fillKeys(keys: HK[]): Required<Omit<HK, "e">>[] & { e?: (t: number) => number }[] {
  let a = 0, curl = 0.15, pinch = 0, spread = 0.2;
  return keys.map((k) => {
    a = k.a ?? a; curl = k.curl ?? curl; pinch = k.pinch ?? pinch; spread = k.spread ?? spread;
    return { ...k, a, curl, pinch, spread };
  }) as never;
}

function pose(hand: Hand, raw: HK[], t: number, filled?: ReturnType<typeof fillKeys>) {
  const keys = (filled ?? fillKeys(raw)) as (Required<Omit<HK, "e">> & { e?: (t: number) => number })[];
  let i = 1;
  while (i < keys.length && keys[i].t < t) i++;
  const k1 = keys[Math.min(i, keys.length - 1)], k0 = keys[Math.max(0, Math.min(i, keys.length - 1) - 1)];
  const u = k1.t === k0.t ? 1 : clamp((t - k0.t) / (k1.t - k0.t));
  const e = (k1.e ?? ease.inOutCubic)(u);
  hand.s.wrist.x = lerp(k0.x, k1.x, e);
  hand.s.wrist.y = lerp(k0.y, k1.y, e);
  // angle & fingers use a softer curve so they lead/lag the travel a little
  const f = ease.inOutSine(u);
  let da = k1.a - k0.a;
  while (da > Math.PI) da -= Math.PI * 2;
  while (da < -Math.PI) da += Math.PI * 2;
  hand.s.angle = k0.a + da * f;
  hand.s.curl = lerp(k0.curl, k1.curl, f);
  hand.s.pinch = lerp(k0.pinch, k1.pinch, f);
  hand.s.spread = lerp(k0.spread, k1.spread, f);
}

/** Keyframes that end with the hand's grip landing on target point p. */
function wristFor(kind: HandKind, p: Vec, angle: number, curl: number, flip = false): Vec {
  const h = new Hand(kind, p, p);
  h.s.angle = angle; h.s.curl = curl; h.s.flip = flip;
  h.s.wrist = { x: 0, y: 0 }; h.snap();
  const g = h.grip();
  return { x: p.x - g.x, y: p.y - g.y };
}

/** Everything behind the log stack is hidden: clip out the stack rectangle. */
function clipStack(S: HearthScene) {
  return (c: Ctx) => {
    const s = G.stack, L = S.L;
    c.beginPath();
    c.rect(L.left - 400, L.top - 400, L.right - L.left + 800, L.bottom - L.top + 800);
    c.rect(s.x0 - 400, s.top, s.x1 - (s.x0 - 400) - 2, s.bottom - s.top);
    c.clip("evenodd");
  };
}

abstract class Timeline implements SceneEvent {
  t = 0;
  private cues: { t: number; fn: () => void; done?: boolean }[] = [];
  constructor(public id: EventId, protected S: HearthScene) {}
  protected at(t: number, fn: () => void) { this.cues.push({ t, fn }); }
  update(dt: number): boolean {
    this.t += dt;
    for (const c of this.cues) if (!c.done && this.t >= c.t) { c.done = true; c.fn(); }
    return this.step(dt);
  }
  protected abstract step(dt: number): boolean;
  get A() { return this.S.audio; }
}

// ------------------------------------------------------------------------------------------------
// Gift burning (shared by the incinerated drop and Krampus's nudge)
// ------------------------------------------------------------------------------------------------

class GiftBurner {
  t = 0;
  started = false;
  constructor(private S: HearthScene, private ga: GiftActor) {}
  /** returns true when the gift has fully burned away */
  update(dt: number): boolean {
    const S = this.S, g = this.ga.gift;
    this.t += dt;
    if (!this.started) {
      if (this.t > 0.7) {
        this.started = true;
        g.kinematic = true;
        S.audio?.ignite(pan(g.x));
      }
      return false;
    }
    const prev = g.burn;
    g.burn = Math.min(1, g.burn + dt / 5.2);
    g.burning = true;
    const b = g.burn;
    const dyeAmt = smoothstep(0.08, 0.3, b) * (1 - smoothstep(0.75, 1, b));
    const [dr, dg, db] = g.paper.dye;
    S.F.dye = { r: dr * dyeAmt * 0.9, g: dg * dyeAmt * 0.9, b: db * dyeAmt * 0.9 };
    S.F.flare = Math.max(S.F.flare, dyeAmt * 0.7);
    // coloured flames from the burning front
    const rate = 70 * dyeAmt + 6;
    const n = Math.floor(rate * dt + Math.random());
    for (const p of g.frontPoints(n)) {
      const mix = Math.random();
      const col = mix < 0.55 ? [dr * 255, dg * 255, db * 255] : [255, 140, 40];
      S.particles.spawn({ type: "dyeflame", x: p.x, y: p.y, vx: rand(-20, 20), vy: rand(-90, -40), max: rand(0.4, 0.9), size: rand(10, 22) * (0.6 + dyeAmt), r: Math.round(clamp(col[0], 30, 255)), g: Math.round(clamp(col[1], 30, 255)), b: Math.round(clamp(col[2], 30, 255)) });
    }
    if (Math.random() < dt * 14 * (b > 0.2 ? 1 : 0.2)) {
      const p = g.frontPoints(1)[0];
      S.particles.spawn({ type: "char", x: p.x, y: p.y, vx: rand(-30, 30), vy: rand(-80, -40), max: rand(1.2, 2.6), size: rand(2, 5), vr: rand(-6, 6) });
    }
    if (prev < 0.5 && b >= 0.5) { S.audio?.crinkle(1.2, pan(g.x), 0.7); S.burst(g.x, g.y, 24, 1.1); }
    if (prev < 0.85 && b >= 0.85) {
      for (let i = 0; i < 30; i++) S.particles.spawn({ type: "ash", x: g.x + rand(-30, 30), y: g.y + rand(-15, 10), vx: rand(-20, 20), vy: rand(-90, -30), max: rand(2, 4), size: rand(2, 4), vr: rand(-5, 5) });
    }
    if (b >= 1) {
      S.F.dye = { r: 0, g: 0, b: 0 };
      this.ga.done = true;
      return true;
    }
    return false;
  }
}

function sootSprinkle(S: HearthScene, x: number, n = 18) {
  for (let i = 0; i < n; i++) {
    S.particles.spawn({ type: "soot", x: x + rand(-40, 40), y: G.opening.top + rand(0, 20), vx: rand(-20, 20), vy: rand(30, 90), max: rand(1.2, 2.4), size: rand(6, 14), r: 30, g: 26, b: 24 });
  }
}

function spawnGift(S: HearthScene, x: number, onLogs: boolean) {
  const g = new Gift(x, G.opening.top - 140);
  g.z = 0.08;
  g.onLogs = onLogs;
  g.vx = rand(-30, 30);
  g.vy = rand(40, 120);
  g.va = rand(-2.5, 2.5);
  g.a = rand(-0.4, 0.4);
  return g;
}

// ------------------------------------------------------------------------------------------------
// Events
// ------------------------------------------------------------------------------------------------

class PresentDrop extends Timeline {
  ga: GiftActor | null = null;
  burner: GiftBurner | null = null;
  bounced = 0;
  side = chance(0.5) ? -1 : 1;
  stuck = 0;
  constructor(S: HearthScene, private burn: boolean) {
    super(burn ? "presentBurn" : "presentSafe", S);
    this.at(0, () => this.A?.sleighBells(1, 3.4));
    this.at(1.6, () => this.A?.roofThump());
    this.at(2.5, () => { this.A?.fwump(0); sootSprinkle(this.S, burn ? 0 : this.side * 200, 10); });
    this.at(2.9, () => this.drop());
  }
  private drop() {
    const S = this.S;
    const x = this.burn ? rand(-50, 50) : this.side * rand(205, 240);
    const g = spawnGift(S, x, this.burn);
    if (!this.burn) { g.friction = 0.28; g.restitution = 0.38; }
    g.onContact = (c) => {
      this.bounced++;
      const s = clamp(c.impulse / 500);
      S.audio?.thud(s * (this.burn ? 0.7 : 1), pan(c.x));
      if (this.burn && this.bounced === 1) {
        S.burst(c.x, c.y, 40, 1.3);
        S.F.flare = Math.min(1.4, S.F.flare + 0.5);
        for (let i = 0; i < 14; i++) S.particles.spawn({ type: "ash", x: c.x + rand(-30, 30), y: c.y, vx: rand(-60, 60), vy: rand(-120, -40), max: rand(1.5, 3), size: rand(2, 3.5), vr: rand(-5, 5) });
      }
      if (!this.burn && this.bounced === 1) {
        // the first bounce on the firebox floor kicks it out onto the hearth
        g.vz = 1.5;
        g.vx += this.side * rand(240, 320);
        g.va += this.side * rand(3, 6);
      }
    };
    this.ga = S.add(new GiftActor(g));
  }
  protected step(dt: number) {
    if (!this.ga) return false;
    const g = this.ga.gift;
    if (this.burn) {
      if (this.bounced > 0 && !this.burner && (g.asleep || this.t > 6.5)) this.burner = new GiftBurner(this.S, this.ga);
      if (this.burner) return this.burner.update(dt);
      return this.t > 25;
    }
    // safe: keep it moving if it comes to rest on screen (a nudge of momentum, like a tumble)
    if (g.asleep) {
      this.stuck += dt;
      if (this.stuck > 1.2) { g.asleep = false; g.vx = this.side * 260; g.vy = -160; g.va = this.side * 5; this.stuck = 0; }
    }
    return this.ga.done || this.t > 22;
  }
}

class CookieHeist extends Timeline {
  ha: HandActor;
  keys: HK[];
  took = false;
  constructor(S: HearthScene) {
    super("cookieHeist", S);
    const L = S.L;
    const target = S.plate.topCookie();
    const A = 2.55; // pointing down-left
    const grab = wristFor("santa", target, A, 0.38, true);
    const hover = { x: grab.x + 40, y: grab.y - 70 };
    const off = { x: L.right + 120, y: grab.y - 260 };
    const hand = new Hand("santa", { x: L.right + 200, y: grab.y - 520 }, off);
    hand.s.bow = -70;
    hand.s.flip = true;
    this.ha = S.add(new HandActor(hand));
    this.keys = [
      { t: 0, ...off, a: A - 0.3, curl: 0.25, pinch: 0 },
      { t: 1.8, ...hover, a: A, curl: 0.1, spread: 0.4, e: ease.inOutCubic },
      { t: 2.5, x: hover.x + 14, y: hover.y - 10, a: A - 0.08, e: ease.inOutSine }, // hesitate
      { t: 3.1, x: hover.x - 4, y: hover.y + 6, a: A + 0.05, e: ease.inOutSine },
      { t: 3.9, ...grab, a: A, curl: 0.15, pinch: 0.1, e: ease.inOutCubic },
      { t: 4.3, ...grab, curl: 0.38, pinch: 1, spread: 0.1, e: ease.outCubic },
      { t: 4.9, x: grab.x + 10, y: grab.y - 70, e: ease.inOutCubic },
      { t: 5.5, x: grab.x + 30, y: grab.y - 90, e: ease.inOutSine },
      { t: 6.4, ...off, a: A - 0.4, e: ease.inCubic },
    ];
    this.at(4.2, () => {
      const s = S.plate.take();
      if (!s) return;
      this.took = true;
      this.ha.hand.holding = (c) => drawCookie(c, 6, 0, s.r * 0.95, s.seed, 0.9);
      const p = target;
      S.plate.addCrumbs(p.x, p.y + 4, 10);
      for (let i = 0; i < 8; i++) S.particles.spawn({ type: "crumb", x: p.x + rand(-12, 12), y: p.y - 4, vx: rand(-40, 40), vy: rand(-80, -10), max: 2.2, size: rand(1.2, 2.6), floor: G.plate.y + rand(-4, 6), r: 160, g: 110, b: 60, vr: rand(-8, 8) });
      S.audio?.clack(pan(p.x), 0.4);
    });
    this.at(6.8, () => { if (this.took) this.A?.crunch(0.95); });
  }
  protected step() {
    pose(this.ha.hand, this.keys, this.t);
    if (this.t > 4.4 && this.t < 5.5 && this.took && Math.random() < 0.15) {
      const g = this.ha.hand.grip();
      this.S.particles.spawn({ type: "crumb", x: g.x, y: g.y + 6, vx: rand(-10, 10), vy: 0, max: 2, size: rand(1, 2), floor: G.hearth.top + rand(8, 30), r: 160, g: 110, b: 60, vr: rand(-8, 8) });
    }
    if (this.t > 6.6) { this.ha.done = true; return this.t > 7.8; }
    return false;
  }
  abort() { this.ha.done = true; }
}

class KrampusLurk extends Timeline {
  ha: HandActor;
  keys: HK[] = [];
  mode: "tap" | "stocking" | "nudge";
  stocking: Stocking | null = null;
  ga: GiftActor | null = null;
  burner: GiftBurner | null = null;
  shoved = false;
  constructor(S: HearthScene, forceMode?: "tap" | "stocking" | "nudge") {
    super("krampusLurk", S);
    const candidates = S.stockings.items.filter((s) => s.state === "hanging" && s.idx <= 1);
    const modes: ("tap" | "stocking" | "nudge")[] = ["tap", "nudge"];
    if (candidates.length) modes.push("stocking", "stocking");
    this.mode = forceMode && (forceMode !== "stocking" || candidates.length) ? forceMode : pick(modes);
    const root = { x: G.stack.x0 + 30, y: 120 };
    const hidden = { x: G.stack.x0 + 120, y: 200 };
    const hand = new Hand("krampus", root, hidden);
    hand.s.bow = 40;
    this.ha = S.add(new HandActor(hand));
    this.ha.clip = clipStack(S);
    const P = pan(G.stack.x1);
    this.at(0.2, () => this.A?.chains(P, 0.6, 0.4));

    if (this.mode === "tap") {
      const y = G.hearth.top - 8;
      const tapW = wristFor("krampus", { x: -430, y }, 0.35, 0.55);
      const lift = { x: tapW.x - 4, y: tapW.y - 16 };
      hand.s.root = { x: G.stack.x0 + 10, y: 330 };
      hand.s.wrist = { x: G.stack.x0 + 80, y: 290 }; hand.snap();
      this.keys = [
        { t: 0, x: G.stack.x0 + 80, y: 290, a: 0.1, curl: 0.5 },
        { t: 3.2, ...lift, a: 0.35, curl: 0.45, e: ease.inOutSine },
        { t: 3.8, ...lift, curl: 0.55 },
      ];
      let tt = 3.8;
      for (let i = 0; i < 4; i++) {
        this.keys.push({ t: tt + 0.14, ...tapW, curl: 0.62, e: ease.inCubic });
        this.at(tt + 0.14, () => this.A?.tap(pan(-430)));
        this.keys.push({ t: tt + 0.42, ...lift, curl: 0.5, e: ease.outCubic });
        tt += i === 1 ? 0.9 : 0.42;
      }
      this.keys.push({ t: tt + 0.6, x: lift.x - 20, y: lift.y - 6, curl: 0.4 });
      this.keys.push({ t: tt + 3.6, x: G.stack.x0 + 70, y: 300, a: 0.1, curl: 0.6, e: ease.inOutSine });
      this.at(tt + 0.8, () => this.A?.chuckle(pan(-500)));
      this.at(tt + 1.2, () => this.A?.chains(pan(-520), 0.7, 0.5));
    } else if (this.mode === "stocking") {
      const st = pick(candidates);
      this.stocking = st;
      const toe = st.toe();
      const A = -0.55;
      const grab = wristFor("krampus", { x: toe.x, y: toe.y - 4 }, A, 0.75);
      const near = { x: grab.x - 40, y: grab.y + 30 };
      hand.s.root = { x: G.stack.x0 + 20, y: 40 };
      hand.s.wrist = { x: G.stack.x0 + 90, y: 30 }; hand.snap();
      this.keys = [
        { t: 0, x: G.stack.x0 + 90, y: 30, a: -0.2, curl: 0.3, spread: 0.5 },
        { t: 3.2, ...near, a: A, curl: 0.2, spread: 0.6, e: ease.inOutSine },
        { t: 4.0, x: near.x + 6, y: near.y - 4, e: ease.inOutSine },
        { t: 4.8, ...grab, curl: 0.3, e: ease.inOutCubic },
        { t: 5.2, ...grab, curl: 0.78, pinch: 0.6, spread: 0.1, e: ease.outCubic },
        { t: 5.6, x: grab.x - 4, y: grab.y + 18, e: ease.inOutSine }, // tug
        { t: 6.0, ...grab },
        { t: 6.5, x: grab.x - 8, y: grab.y + 26, e: ease.inCubic }, // yank
        { t: 7.4, x: grab.x - 90, y: grab.y + 90, a: -0.1, e: ease.inOutSine },
        { t: 9.0, x: G.stack.x0 + 60, y: 80, a: 0.0, e: ease.inCubic },
      ];
      this.at(5.55, () => { st.tug = 1; st.impulse(-0.6); this.A?.jingle(pan(toe.x), 4); });
      this.at(6.45, () => {
        st.state = "held";
        this.A?.jingle(pan(toe.x), 7);
        this.ha.extra = (c) => {
          const g = this.ha.hand.grip();
          const sw = Math.sin(this.t * 5) * 0.12 * Math.max(0, 1 - (this.t - 6.5) / 2);
          // carried upside-down by the toe
          const f = st.toeRight ? 1 : -1;
          const ang = Math.PI + sw;
          const ca = Math.cos(ang), sa = Math.sin(ang);
          const tl = { x: 30 * f, y: 132 };
          S.stockings.drawOne(c, st, g.x - (tl.x * ca - tl.y * sa), g.y - (tl.x * sa + tl.y * ca), ang);
        };
      });
      this.at(7.6, () => this.A?.chuckle(pan(-520)));
      this.at(8.9, () => { st.state = "gone"; });
    } else {
      // nudge a gift out from behind the woodpile and shove it into the fire
      const g = new Gift(G.stack.x0 + 140, 300);
      g.z = 0.82;
      g.kinematic = true;
      g.inChimney = false;
      g.y = g.ground(g.x) - (g.h / 2) * g.scale();
      g.a = 0;
      this.ga = S.add(new GiftActor(g));
      this.ga.clip = clipStack(S);
      const gy = g.y;
      const behind = (gx: number) => wristFor("krampus", { x: gx - (g.w / 2) * g.scale() - 4, y: gy + 4 }, 0.05, 0.55);
      const w0 = behind(G.stack.x0 + 140), w1 = behind(-320);
      hand.s.root = { x: G.stack.x0, y: 320 };
      hand.s.wrist = { x: w0.x - 40, y: w0.y }; hand.snap();
      this.keys = [
        { t: 0, x: w0.x - 40, y: w0.y, a: 0.05, curl: 0.5 },
        { t: 1.2, ...w0, curl: 0.55, e: ease.inOutSine },
        { t: 5.2, ...w1, e: ease.inOutSine },
        { t: 5.6, x: w1.x - 30, y: w1.y - 6, curl: 0.4, e: ease.inOutSine },
        { t: 5.85, x: w1.x + 40, y: w1.y - 14, curl: 0.6, e: ease.inCubic }, // shove
        { t: 7.2, x: w1.x - 60, y: w1.y, e: ease.inOutSine },
        { t: 10.5, x: G.stack.x0 + 40, y: 330, e: ease.inOutSine },
      ];
      this.at(1.3, () => this.A?.scrape(pan(-500), 3.8));
      this.at(5.75, () => {
        g.kinematic = false; g.vx = 380; g.vy = -430; g.vz = -2.4; g.va = 3.5; g.onLogs = true;
        g.onContact = (c) => { S.audio?.thud(clamp(c.impulse / 600), pan(c.x)); if (!this.burner) { S.burst(c.x, c.y, 36, 1.2); S.F.flare += 0.4; } };
        this.shoved = true;
        this.A?.whoosh(pan(-300), 0.4, 0.3);
      });
      this.at(7.0, () => this.A?.chuckle(pan(-500)));
    }
  }
  protected step(dt: number) {
    const hand = this.ha.hand;
    pose(hand, this.keys, this.t);
    if (this.mode === "nudge" && this.ga) {
      const g = this.ga.gift;
      if (!this.shoved) {
        // the gift is pushed by the claws
        const tip = hand.tip();
        const want = tip.x + (g.w / 2) * g.scale() - 8;
        if (want > g.x) g.x = want;
      } else {
        if (g.x > -260) this.ga.clip = null;
        if (!this.burner && g.onLogs && g.z < 0.4 && (g.asleep || (g.age > 2 && Math.abs(g.vy) < 20))) this.burner = new GiftBurner(this.S, this.ga);
        if (g.x > 220 || g.y > 400) { // missed the fire somehow: let it go
          this.ga.done = true;
        }
      }
      if (this.burner) {
        const done = this.burner.update(dt);
        if (this.t > 10.6) this.ha.done = true;
        return done && this.t > 10.6;
      }
      if (this.t > 10.6) this.ha.done = true;
      return this.t > 24 || (this.ga.done && this.t > 10.6);
    }
    const end = this.keys[this.keys.length - 1].t;
    if (hand.speed() > 400 && Math.random() < 0.1) this.A?.chains(pan(hand.wrist().x), 0.2, 0.3);
    if (this.t > end) { this.ha.done = true; return true; }
    return false;
  }
  abort() { this.ha.done = true; if (this.stocking && this.stocking.state === "held") this.stocking.state = "gone"; }
}

class Swat extends Timeline {
  k: HandActor; s: HandActor;
  kKeys: HK[]; sKeys: HK[];
  constructor(S: HearthScene) {
    super("swat", S);
    const L = S.L;
    const cookie = S.plate.topCookie();
    const kA = -1.05;
    const reach = wristFor("krampus", { x: cookie.x - 6, y: cookie.y + 2 }, kA, 0.3);
    const kStart = { x: reach.x - 60, y: L.bottom + 90 };
    const kh = new Hand("krampus", { x: reach.x - 160, y: L.bottom + 260 }, kStart);
    kh.s.bow = -30;
    this.k = S.add(new HandActor(kh));
    this.kKeys = [
      { t: 0, ...kStart, a: kA, curl: 0.4, spread: 0.4 },
      { t: 2.6, x: reach.x - 20, y: reach.y + 40, a: kA, curl: 0.15, spread: 0.7, e: ease.inOutSine },
      { t: 3.4, x: reach.x - 10, y: reach.y + 18, e: ease.inOutSine },
      { t: 3.75, x: reach.x - 2, y: reach.y + 6, e: ease.inOutSine },
      // slapped! recoil
      { t: 3.95, x: reach.x - 70, y: reach.y + 110, a: kA - 0.5, curl: 0.8, spread: 0.1, e: ease.outCubic },
      { t: 4.4, x: reach.x - 80, y: reach.y + 140, a: kA - 0.3, e: ease.inOutSine },
      { t: 5.6, ...kStart, e: ease.inCubic },
    ];
    const sA = 2.35;
    const hit = { x: reach.x + 10, y: reach.y - 10 };
    const sOff = { x: L.right + 120, y: hit.y - 260 };
    const sh = new Hand("santa", { x: L.right + 200, y: hit.y - 520 }, sOff);
    sh.s.bow = -40;
    sh.s.flip = true;
    this.s = S.add(new HandActor(sh));
    this.sKeys = [
      { t: 0, ...sOff, a: sA, curl: 0.0, spread: 0.3 },
      { t: 3.2, ...sOff },
      { t: 3.5, x: hit.x + 120, y: hit.y - 80, a: sA - 0.2, e: ease.inCubic },
      { t: 3.75, ...hit, a: sA + 0.15, curl: 0.0, spread: 0.1, e: ease.inCubic },
      { t: 4.3, x: hit.x + 60, y: hit.y - 60, a: sA - 0.3, e: ease.outCubic },
      // a wagging finger: stern little side-to-side
      { t: 4.6, x: hit.x + 70, y: hit.y - 60, a: sA - 0.5, curl: 0.5 },
      { t: 4.85, x: hit.x + 52, y: hit.y - 66, a: sA - 0.3 },
      { t: 5.1, x: hit.x + 70, y: hit.y - 60, a: sA - 0.5 },
      { t: 5.35, x: hit.x + 52, y: hit.y - 66, a: sA - 0.3 },
      { t: 6.6, ...sOff, a: sA - 0.4, curl: 0.2, e: ease.inCubic },
    ];
    this.at(0.4, () => this.A?.chains(pan(reach.x), 0.5, 0.4));
    this.at(3.0, () => this.A?.whoosh(0.8, 0.5, 0.35));
    this.at(3.74, () => { this.A?.slap(pan(hit.x)); this.A?.chains(pan(hit.x), 0.6, 0.8); S.stockings.items.forEach((s) => s.impulse(rand(-0.05, 0.05))); });
    this.at(4.6, () => this.A?.jingle(0.7, 3));
    this.at(5.3, () => this.A?.chuckle(pan(reach.x - 100)));
  }
  protected step() {
    pose(this.k.hand, this.kKeys, this.t);
    pose(this.s.hand, this.sKeys, this.t);
    if (this.t > 5.7) this.k.done = true;
    if (this.t > 6.8) { this.s.done = true; return true; }
    return false;
  }
  abort() { this.k.done = true; this.s.done = true; }
}

class CatCameo extends Timeline {
  cat: Cat; ca: CatActor;
  dir: 1 | -1;
  x0: number; x1: number; sitX: number;
  phase = 0;
  constructor(S: HearthScene) {
    super("cat", S);
    this.dir = chance(0.5) ? 1 : -1;
    const L = S.L;
    const y = Math.min(532, L.bottom - 6);
    this.x0 = -this.dir * (L.right + 220);
    this.x1 = this.dir * (L.right + 240);
    this.sitX = rand(-60, 160);
    this.cat = new Cat(this.x0, y, this.dir);
    this.ca = S.add(new CatActor(this.cat));
    this.at(9.5, () => this.A?.purr(pan(this.sitX), 4));
  }
  protected step(dt: number) {
    const c = this.cat, t = this.t;
    const speed = 95;
    const tWalk = Math.abs(this.sitX - this.x0) / speed;
    const tSit0 = tWalk + 0.2, tSit1 = tSit0 + 1.0, tStand0 = tSit1 + 7.5, tStand1 = tStand0 + 0.9;
    let v = 0;
    if (t < tWalk) {
      const u = t / tWalk;
      // decelerate into the sit spot
      c.x = lerp(this.x0, this.sitX, ease.outCubic(u) * 0.35 + u * 0.65);
      v = speed * (1 - smoothstep(0.85, 1, u) * 0.8);
    } else if (t < tStand1) {
      c.sit = t < tSit1 ? ease.inOutCubic(clamp((t - tSit0) / (tSit1 - tSit0))) : 1 - ease.inOutCubic(clamp((t - tStand0) / (tStand1 - tStand0)));
      // flicks and a look at the camera
      if (t > tSit1 + 1 && t < tStand0) {
        c.headTurn = smoothstep(tSit1 + 2, tSit1 + 2.6, t) * (1 - smoothstep(tSit1 + 4.5, tSit1 + 5.1, t));
        if (Math.random() < dt * 0.9) c.tailFlick = 1;
      }
    } else {
      const u = (t - tStand1);
      c.x = this.sitX + this.dir * (u * u * 30 + u * speed * 0.6);
      v = speed;
    }
    c.tailFlick *= 1 - dt * 3.5;
    c.tail += dt * (v > 0 ? 2.2 : 1.1);
    c.breath = Math.sin(t * 2.2) * 0.8 * c.sit;
    this.phase += (v / 52) * dt * 2.2;
    c.phase = this.phase;
    if ((t > tStand1 && Math.abs(c.x) > this.S.L.right + 230) || t > 40) { this.ca.done = true; return true; }
    return false;
  }
  abort() { this.ca.done = true; }
}

class FlooFlare extends Timeline {
  hue = chance(0.6) ? 0 : 1;
  spirits: SpiritActor[] = [];
  constructor(S: HearthScene) {
    super("floo", S);
    const col: [number, number, number] = this.hue === 0 ? [80, 255, 150] : [190, 110, 255];
    this.at(0.3, () => this.A?.magic(0));
    this.at(1.2, () => {
      S.burst(0, 220, 50, 1.5);
      this.A?.whoosh(0, 0.8, 0.6);
      for (let i = 0; i < 3; i++) this.spirits.push(S.add(new SpiritActor(col, -120 + i * 120 + rand(-20, 20), rand(0, 6))));
    });
  }
  protected step(dt: number) {
    const S = this.S, t = this.t, F = S.F;
    F.magicHue = this.hue;
    if (t < 1.2) {
      const col = this.hue === 0 ? [120, 255, 170] : [210, 150, 255];
      if (Math.random() < dt * 60) S.particles.spawn({ type: "dust", x: rand(-80, 80), y: G.opening.top + rand(0, 30), vx: rand(-20, 20), vy: rand(40, 120), max: rand(1, 1.8), size: rand(1, 2.2), r: col[0], g: col[1], b: col[2] });
    }
    const up = smoothstep(1.1, 1.7, t), down = 1 - smoothstep(8.5, 10.5, t);
    F.magic = up * down;
    F.flare = Math.max(F.flare, 0.35 * up * down);
    for (const s of this.spirits) s.alpha = smoothstep(1.6, 2.8, t) * (1 - smoothstep(7.5, 9.5, t));
    if (t > 11) { F.magic = 0; this.spirits.forEach((s) => (s.done = true)); return true; }
    return false;
  }
  abort() { this.S.F.magic = 0; this.spirits.forEach((s) => (s.done = true)); }
}

class SootPuff extends Timeline {
  constructor(S: HearthScene) {
    super("soot", S);
    this.at(0, () => this.A?.gust(1.0, 3.5));
    this.at(1.1, () => {
      this.A?.fwump(0);
      S.F.downdraft = 1;
      for (let i = 0; i < 60; i++) {
        const x = rand(G.opening.x0 + 20, G.opening.x1 - 20);
        S.particles.spawn({ type: "soot", x, y: G.opening.top + rand(-4, 40), vx: (x / 300) * rand(40, 160), vy: rand(60, 220), max: rand(1.8, 3.6), size: rand(8, 20), r: 34, g: 30, b: 28 });
      }
      for (let i = 0; i < 18; i++) S.particles.spawn({ type: "ash", x: rand(-200, 200), y: rand(0, 150), vx: rand(-90, 90), vy: rand(20, 120), max: rand(2, 3.5), size: rand(2, 3.5), vr: rand(-5, 5) });
      S.stockings.items.forEach((s, i) => s.impulse((i % 2 ? 1 : -1) * rand(0.5, 0.9)));
      this.A?.jingle(0, 9);
    });
    this.at(1.8, () => S.stockings.items.forEach((s) => s.impulse(rand(-0.3, 0.3))));
  }
  protected step() { return this.t > 5; }
}

class LumpOfCoal extends Timeline {
  ha: HandActor;
  keys: HK[];
  coal: Coal | null = null;
  constructor(S: HearthScene) {
    super("coal", S);
    const root = { x: G.stack.x0, y: 160 };
    const start = { x: G.stack.x0 + 110, y: 150 };
    const hand = new Hand("krampus", root, start);
    hand.s.bow = 50;
    this.ha = S.add(new HandActor(hand));
    this.ha.clip = clipStack(S);
    const peek = { x: G.stack.x1 - 30, y: 120 };
    this.keys = [
      { t: 0, ...start, a: -0.3, curl: 0.7, pinch: 0.5 },
      { t: 1.8, ...peek, a: -0.5, e: ease.inOutSine },
      { t: 2.3, x: peek.x - 70, y: peek.y + 30, a: -0.9, e: ease.inOutCubic }, // wind up
      { t: 2.55, x: peek.x + 70, y: peek.y - 40, a: 0.1, curl: 0.1, pinch: 0, spread: 0.7, e: ease.inCubic }, // throw
      { t: 3.4, x: peek.x + 40, y: peek.y - 20, e: ease.outCubic },
      { t: 5.2, ...start, curl: 0.6, e: ease.inOutSine },
    ];
    this.at(0, () => {
      this.ha.hand.holding = (c) => {
        c.fillStyle = "#111";
        c.beginPath(); c.ellipse(4, 0, 13, 10, 0.3, 0, Math.PI * 2); c.fill();
        c.fillStyle = "rgba(255,90,20,0.6)"; c.fillRect(0, -2, 6, 2);
      };
    });
    this.at(0.4, () => this.A?.chains(pan(-520), 0.5, 0.4));
    this.at(2.5, () => {
      this.ha.hand.holding = null;
      const g = this.ha.hand.grip();
      const coal = new Coal(g.x, g.y);
      coal.vx = rand(380, 520); coal.vy = rand(-380, -260); coal.va = rand(6, 12); coal.z = 0.88;
      coal.onContact = (cn) => { S.audio?.clack(pan(cn.x), clamp(cn.impulse / 200)); if (coal.heat > 0.3 && cn.impulse > 120) S.burst(cn.x, cn.y, 6, 0.4); };
      this.coal = coal;
      S.add(new CoalActor(coal));
      this.A?.whoosh(pan(-400), 0.3, 0.25);
    });
    this.at(3.3, () => this.A?.chuckle(pan(-520)));
    this.at(4.2, () => this.A?.sizzle(pan(this.coal?.x ?? 0), 3));
  }
  protected step() {
    pose(this.ha.hand, this.keys, this.t);
    if (this.t > 5.4) { this.ha.done = true; return this.t > 6.5; }
    return false;
  }
  abort() { this.ha.done = true; }
}

class SantaRestock extends Timeline {
  ha: HandActor;
  keys: HK[];
  placed = 0;
  constructor(S: HearthScene) {
    super("santaRestock", S);
    const L = S.L;
    const A = 2.5;
    const spot = { x: G.plate.x + 4, y: G.plate.y - 10 };
    const place = wristFor("santa", spot, A, 0.38, true);
    const off = { x: L.right + 120, y: place.y - 260 };
    const hand = new Hand("santa", { x: L.right + 200, y: place.y - 520 }, off);
    hand.s.bow = -70; hand.s.flip = true;
    hand.holding = (c) => { drawCookie(c, 2, 6, 22, 77, 0.9); drawCookie(c, 8, -4, 22, 78, 0.9); };
    this.ha = S.add(new HandActor(hand));
    this.keys = [
      { t: 0, ...off, a: A - 0.3, curl: 0.38, pinch: 1 },
      { t: 1.8, x: place.x + 20, y: place.y - 60, a: A, e: ease.inOutCubic },
      { t: 2.6, ...place, e: ease.inOutSine },
      { t: 3.0, ...place, curl: 0.12, pinch: 0.1, spread: 0.5 },
      { t: 3.3, x: place.x + 4, y: place.y - 4 }, // little pat
      { t: 3.55, ...place },
      { t: 4.2, x: place.x + 30, y: place.y - 80, e: ease.inOutSine },
      { t: 5.2, ...off, e: ease.inCubic },
    ];
    this.at(0.2, () => this.A?.sleighBells(0.6, 1.5));
    this.at(2.95, () => {
      this.ha.hand.holding = null;
      const need = Math.min(2, 5 - S.plate.cookies);
      for (let i = 0; i < Math.max(1, need); i++) S.plate.give();
      S.audio?.clack(pan(spot.x), 0.5);
    });
  }
  protected step() {
    pose(this.ha.hand, this.keys, this.t);
    if (this.t > 5.3) { this.ha.done = true; return true; }
    return false;
  }
  abort() { this.ha.done = true; }
}

class SantaRehang extends Timeline {
  ha: HandActor;
  keys: HK[];
  st: Stocking;
  constructor(S: HearthScene) {
    super("santaRehang", S);
    const L = S.L;
    this.st = S.stockings.items.find((s) => s.state === "gone")!;
    const st = this.st;
    const A = Math.PI / 2 + 0.25;
    const hook = { x: st.hookX, y: st.hookY };
    const place = wristFor("santa", hook, A, 0.35, true);
    const off = { x: place.x + 60, y: L.top - 120 };
    const hand = new Hand("santa", { x: place.x + 190, y: L.top - 300 }, off);
    hand.s.bow = 40; hand.s.flip = true;
    this.ha = S.add(new HandActor(hand));
    this.ha.extra = (c) => {
      if (st.state === "hanging") return;
      const g = this.ha.hand.grip();
      S.stockings.drawOne(c, st, g.x, g.y, Math.sin(this.t * 2.6) * 0.08);
    };
    this.keys = [
      { t: 0, ...off, a: A, curl: 0.4, pinch: 1 },
      { t: 2.4, x: place.x + 8, y: place.y - 30, e: ease.inOutCubic },
      { t: 3.2, ...place, e: ease.inOutSine },
      { t: 3.6, ...place, curl: 0.1, pinch: 0, spread: 0.5 },
      { t: 4.0, x: place.x + 30, y: place.y - 20, curl: 0.25 }, // straighten it
      { t: 5.6, ...off, e: ease.inCubic },
    ];
    this.at(0.3, () => this.A?.sleighBells(0.7, 1.6));
    this.at(3.55, () => { st.state = "hanging"; st.impulse(0.6); this.A?.jingle(pan(st.hookX), 6); });
    this.at(3.95, () => st.impulse(-0.3));
  }
  protected step() {
    pose(this.ha.hand, this.keys, this.t);
    if (this.t > 5.7) { this.ha.done = true; return true; }
    return false;
  }
  abort() { this.ha.done = true; if (this.st.state !== "hanging") this.st.state = "hanging"; }
}

// ------------------------------------------------------------------------------------------------

export type EventDef = { id: EventId; weight: (S: HearthScene) => number; create: (S: HearthScene) => SceneEvent };

export const EVENTS: EventDef[] = [
  { id: "presentSafe", weight: () => 1.0, create: (S) => new PresentDrop(S, false) },
  { id: "presentBurn", weight: () => 0.85, create: (S) => new PresentDrop(S, true) },
  { id: "cookieHeist", weight: (S) => (S.plate.cookies > 0 ? 1.0 : 0), create: (S) => new CookieHeist(S) },
  { id: "krampusLurk", weight: () => 1.1, create: (S) => new KrampusLurk(S) },
  { id: "swat", weight: (S) => (S.plate.cookies > 0 ? 0.7 : 0), create: (S) => new Swat(S) },
  { id: "cat", weight: () => 0.6, create: (S) => new CatCameo(S) },
  { id: "floo", weight: () => 0.5, create: (S) => new FlooFlare(S) },
  { id: "soot", weight: () => 0.7, create: (S) => new SootPuff(S) },
  { id: "coal", weight: () => 0.55, create: (S) => new LumpOfCoal(S) },
  { id: "santaRestock", weight: (S) => (S.plate.cookies <= 1 ? 3 : S.plate.cookies <= 2 ? 0.8 : 0), create: (S) => new SantaRestock(S) },
  { id: "santaRehang", weight: (S) => (S.stockings.items.some((s) => s.state === "gone") ? 2.5 : 0), create: (S) => new SantaRehang(S) },
];

export { KrampusLurk };
