// Event scheduler for footage mode: same rules as the procedural EventDirector (randomised interval by
// frequency, one event at a time, no immediate repeats, manual triggers queue), driving FootagePlayer.

import { rand } from "@/engine/math";
import type { Frequency } from "@/events/EventDirector";
import type { FootageEvent } from "./manifest";
import type { FootagePlayer } from "./FootagePlayer";

const INTERVALS: Record<Frequency, [number, number]> = { chill: [35, 75], normal: [15, 45], chaotic: [5, 14] };

export class ClipDirector {
  frequency: Frequency = "normal";
  private timer = rand(8, 14);
  private queue: string[] = [];
  private history: string[] = [];
  private busy = false;
  onChange: ((label: string | null) => void) | null = null;

  constructor(private player: FootagePlayer) {
    player.onEventEnd = () => {
      this.busy = false;
      this.onChange?.(null);
      const [lo, hi] = INTERVALS[this.frequency];
      this.timer = this.queue.length ? 1.2 : rand(lo, hi);
    };
  }

  get events() { return this.player.manifest.events; }

  setFrequency(f: Frequency) {
    this.frequency = f;
    const [lo, hi] = INTERVALS[f];
    if (!this.busy) this.timer = Math.min(this.timer, rand(lo, hi));
  }

  trigger(id: string = "random") {
    this.queue.push(id);
    if (!this.busy) this.timer = Math.min(this.timer, 0.2);
  }

  private pickRandom(): FootageEvent | null {
    const last = this.history[this.history.length - 1];
    const recent = this.history.slice(-3);
    const w = this.events.map((e) => ({ e, w: e.id === last && this.events.length > 1 ? 0 : (e.weight ?? 1) * (recent.includes(e.id) ? 0.35 : 1) }));
    const total = w.reduce((s, x) => s + x.w, 0);
    if (total <= 0) return null;
    let r = Math.random() * total;
    for (const x of w) { r -= x.w; if (r <= 0) return x.e; }
    return w[w.length - 1].e;
  }

  update(dt: number) {
    if (this.busy || !this.events.length) return;
    this.timer -= dt;
    if (this.timer > 0) return;
    const id = this.queue.shift() ?? "random";
    const ev = id === "random" ? this.pickRandom() : this.events.find((e) => e.id === id) ?? null;
    if (!ev) { this.timer = 5; return; }
    if (this.player.play(ev)) {
      this.busy = true;
      this.history.push(ev.id);
      if (this.history.length > 10) this.history.shift();
      this.onChange?.(ev.label ?? ev.id);
    }
  }
}
