// Randomised event scheduler (state machine): idle -> waiting -> running -> cooldown -> waiting …
// Only one event runs at a time, the same event never fires twice in a row, recently used events are
// down-weighted, and manual triggers queue behind whatever is currently playing.

import { rand } from "@/engine/math";
import type { HearthScene } from "@/scene/HearthScene";
import { EVENTS, type EventId, type SceneEvent } from "./events";

export type Frequency = "chill" | "normal" | "chaotic";

const INTERVALS: Record<Frequency, [number, number]> = {
  chill: [35, 75],
  normal: [15, 45],
  chaotic: [5, 14],
};

export type DirectorState = "waiting" | "running" | "cooldown";

export class EventDirector {
  frequency: Frequency = "normal";
  state: DirectorState = "waiting";
  current: SceneEvent | null = null;
  private timer: number;
  private queue: (EventId | "random")[] = [];
  private history: EventId[] = [];
  onChange: ((current: EventId | null) => void) | null = null;

  constructor(private S: HearthScene) {
    // first event comes a little sooner so a new viewer sees something happen
    this.timer = rand(8, 14);
  }

  setFrequency(f: Frequency) {
    this.frequency = f;
    const [lo, hi] = INTERVALS[f];
    if (this.state === "waiting") this.timer = Math.min(this.timer, rand(lo, hi));
  }

  /** Queue an event (or a random pick). Starts as soon as the stage is free. */
  trigger(id: EventId | "random" = "random") {
    this.queue.push(id);
    if (this.state !== "running") this.timer = Math.min(this.timer, 0.3);
  }

  private pickRandom(): EventId {
    const recent = this.history.slice(-4);
    const last = this.history[this.history.length - 1];
    const weighted = EVENTS.map((e) => {
      let w = e.weight(this.S);
      if (e.id === last) w = 0;
      else if (recent.includes(e.id)) w *= 0.35;
      return { id: e.id, w };
    }).filter((e) => e.w > 0);
    let total = weighted.reduce((s, e) => s + e.w, 0);
    let r = Math.random() * total;
    for (const e of weighted) { r -= e.w; if (r <= 0) return e.id; }
    total = 0;
    return weighted[0]?.id ?? "soot";
  }

  private start(id: EventId) {
    const def = EVENTS.find((e) => e.id === id)!;
    // respect preconditions for manual triggers too (e.g. no cookies left -> restock instead)
    let chosen = def;
    if (def.weight(this.S) <= 0) {
      if (id === "cookieHeist" || id === "swat") chosen = EVENTS.find((e) => e.id === "santaRestock")!;
      else if (id === "santaRehang") chosen = EVENTS.find((e) => e.id === "soot")!;
      else if (id === "santaRestock") chosen = EVENTS.find((e) => e.id === "cookieHeist")!;
    }
    this.current = chosen.create(this.S);
    this.history.push(chosen.id);
    if (this.history.length > 12) this.history.shift();
    this.state = "running";
    this.onChange?.(chosen.id);
  }

  update(dt: number) {
    if (this.state === "running" && this.current) {
      if (this.current.update(dt)) {
        this.current = null;
        this.state = "cooldown";
        this.timer = this.queue.length ? 1.5 : 3;
        this.onChange?.(null);
      }
      return;
    }
    this.timer -= dt;
    if (this.timer > 0) return;
    if (this.state === "cooldown" && !this.queue.length) {
      const [lo, hi] = INTERVALS[this.frequency];
      this.state = "waiting";
      this.timer = rand(lo, hi);
      return;
    }
    const next = this.queue.shift() ?? "random";
    this.start(next === "random" ? this.pickRandom() : next);
  }

  dispose() {
    this.current?.abort?.();
    this.current = null;
  }
}
