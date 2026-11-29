// The two ways the scene can be rendered, behind one small interface the UI talks to.
//   FootageStage    — photoreal: real video base loop + event clips (when public/footage/manifest.json exists)
//   ProceduralStage — fallback: the fully procedural WebGL/canvas scene

import { HearthScene } from "@/scene/HearthScene";
import type { AudioEngine } from "@/audio/AudioEngine";
import { EventDirector, type Frequency } from "@/events/EventDirector";
import { EVENT_LABELS, type EventId } from "@/events/events";
import { FootagePlayer } from "@/footage/FootagePlayer";
import { ClipDirector } from "@/footage/ClipDirector";
import type { Cue, Manifest } from "@/footage/manifest";
import { rand } from "@/engine/math";

export type EventOption = { id: string; label: string };

export interface Stage {
  readonly kind: "footage" | "procedural";
  events: EventOption[];
  onCurrent: ((label: string | null) => void) | null;
  trigger(id: string): void;
  setFrequency(f: Frequency): void;
  setCrackle(c: number): void;
  setVolume(v: number): void;
  frame(dt: number): void;
  resize(): void;
  dispose(): void;
}

const MAX_PIXELS = 2560 * 1440;

// ------------------------------------------------------------------------------------------------

export class ProceduralStage implements Stage {
  readonly kind = "procedural";
  scene: HearthScene;
  director: EventDirector;
  onCurrent: ((label: string | null) => void) | null = null;
  events: EventOption[] = (Object.keys(EVENT_LABELS) as EventId[]).map((id) => ({ id, label: EVENT_LABELS[id] }));
  private renderScale = 1;
  private last = { w: 0, h: 0 };
  private slowFor = 0;
  private avg = 16;

  constructor(glCanvas: HTMLCanvasElement, overlay: HTMLCanvasElement, audio: AudioEngine) {
    this.scene = new HearthScene(glCanvas, overlay);
    this.scene.audio = audio;
    this.director = new EventDirector(this.scene);
    this.director.onChange = (id) => this.onCurrent?.(id ? EVENT_LABELS[id] : null);
    this.resize();
  }
  private size() {
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5) * this.renderScale;
    let w = Math.round(window.innerWidth * dpr), h = Math.round(window.innerHeight * dpr);
    const px = w * h;
    if (px > MAX_PIXELS) { const k = Math.sqrt(MAX_PIXELS / px); w = Math.round(w * k); h = Math.round(h * k); }
    return { w: Math.max(2, w), h: Math.max(2, h) };
  }
  resize() {
    const s = this.size();
    if (s.w === this.last.w && s.h === this.last.h) return;
    this.last = s;
    this.scene.resize(s.w, s.h);
  }
  trigger(id: string) { this.director.trigger(id as EventId | "random"); }
  setFrequency(f: Frequency) { this.director.setFrequency(f); }
  setCrackle(c: number) { this.scene.crackle = c; }
  setVolume() {}
  step(sec: number) { for (let t = 0; t < sec; t += 1 / 60) { this.scene.update(1 / 60); this.director.update(1 / 60); } this.scene.render(); }
  frame(dt: number) {
    this.scene.update(dt);
    this.director.update(dt);
    this.scene.render();
    this.avg = this.avg * 0.95 + dt * 1000 * 0.05;
    if (this.avg > 24) this.slowFor += dt; else this.slowFor = Math.max(0, this.slowFor - dt);
    if (this.slowFor > 3 && this.renderScale > 0.55) { this.renderScale -= 0.15; this.slowFor = 0; this.avg = 16; this.resize(); }
  }
  dispose() { this.director.dispose(); this.scene.dispose(); }
}

// ------------------------------------------------------------------------------------------------

export class FootageStage implements Stage {
  readonly kind = "footage";
  player: FootagePlayer;
  director: ClipDirector;
  onCurrent: ((label: string | null) => void) | null = null;
  events: EventOption[];
  private crackle = 0.6;
  private popTimer = 1;

  constructor(root: HTMLElement, manifest: Manifest, private audio: AudioEngine, onError: (m: string) => void) {
    this.player = new FootagePlayer(root, manifest);
    this.player.onError = onError;
    this.player.onCue = (c) => this.cue(c);
    this.director = new ClipDirector(this.player);
    this.director.onChange = (l) => this.onCurrent?.(l);
    this.events = manifest.events.map((e) => ({ id: e.id, label: e.label ?? e.id }));
    this.player.start();
  }
  trigger(id: string) { this.director.trigger(id); }
  setFrequency(f: Frequency) { this.director.setFrequency(f); }
  setCrackle(c: number) { this.crackle = c; }
  setVolume(v: number) { this.player.setVolume(v); }
  resize() {}
  frame(dt: number) {
    this.player.update(dt);
    this.director.update(dt);
    const lvl = this.player.level;
    this.audio.setFire(lvl, Math.max(0, lvl - 1.15));
    // wood pops on top of the steady crackle bed
    this.popTimer -= dt;
    if (this.popTimer <= 0) {
      this.audio.pop(Math.pow(Math.random(), 2.2) * (0.4 + this.crackle * 0.9), rand(-0.25, 0.25));
      this.popTimer = rand(0.4, 3.5) / (0.35 + this.crackle * 1.3);
    }
  }
  private cue(c: Cue) {
    const a = this.audio, x = c.x ?? 0, s = c.strength ?? 0.7;
    switch (c.sfx) {
      case "thud": a.thud(s, x); break;
      case "roofThump": a.roofThump(); break;
      case "sleighBells": a.sleighBells(1 - s * 0.6); break;
      case "crinkle": a.crinkle(0.6 + s, x, s); break;
      case "ignite": a.ignite(x); break;
      case "chuckle": a.chuckle(x); break;
      case "chains": a.chains(x, 0.8, s); break;
      case "tap": a.tap(x); break;
      case "crunch": a.crunch(x); break;
      case "slap": a.slap(x); break;
      case "whoosh": a.whoosh(x, 0.6, s * 0.6); break;
      case "magic": a.magic(x); break;
      case "jingle": a.jingle(x, Math.round(3 + s * 6)); break;
      case "fwump": a.fwump(x); break;
      case "clack": a.clack(x, s); break;
      case "sizzle": a.sizzle(x, 2.5); break;
      case "purr": a.purr(x, 3 + s * 2); break;
      case "scrape": a.scrape(x, 1 + s * 3); break;
      case "gust": a.gust(s, 4); break;
      case "pop": a.pop(s, x); break;
    }
  }
  dispose() { this.player.dispose(); }
}
