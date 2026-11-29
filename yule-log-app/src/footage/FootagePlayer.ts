// Plays the photoreal scene from real video: an endless base loop (seamless crossfaded segments) with
// event clips cut in on top. Full-frame event clips crossfade in from the base and back out to a fresh
// base segment; overlay clips (alpha video) play over the running base. Opacity is driven from the
// animation frame so timing is exact, and cue points fire synthesised sound effects in sync.

import { clamp, pick, rand } from "@/engine/math";
import { footageUrl, type Cue, type FootageEvent, type Manifest } from "./manifest";

type Fade = { el: HTMLVideoElement; from: number; to: number; t: number; dur: number; done?: () => void };

export type PlayerState = "base" | "preparing" | "event" | "returning";

export class FootagePlayer {
  state: PlayerState = "base";
  current: FootageEvent | null = null;
  private base: HTMLVideoElement | null = null;
  private nextBase: HTMLVideoElement | null = null;
  private eventEl: HTMLVideoElement | null = null;
  private fades: Fade[] = [];
  private cueIdx = 0;
  private prepTimer = 0;
  private z = 1;
  private sampler: CanvasRenderingContext2D;
  private sampleT = 0;
  private lumAvg = -1;
  /** fire brightness relative to its running average (≈1) */
  level = 1;
  onCue: ((c: Cue) => void) | null = null;
  onEventEnd: ((ev: FootageEvent) => void) | null = null;
  onError: ((msg: string) => void) | null = null;
  volume = 0;

  constructor(private root: HTMLElement, public manifest: Manifest) {
    const c = document.createElement("canvas");
    c.width = 32; c.height = 18;
    this.sampler = c.getContext("2d", { willReadFrequently: true })!;
  }

  get xf() { return this.manifest.crossfade ?? 1.2; }

  private makeVideo(src: { src: string; srcAlt?: string }, withAudio = false): HTMLVideoElement {
    const v = document.createElement("video");
    v.muted = !withAudio;
    v.volume = withAudio ? this.volume : 0;
    v.playsInline = true;
    v.preload = "auto";
    v.crossOrigin = "anonymous";
    v.setAttribute("playsinline", "");
    v.setAttribute("aria-hidden", "true");
    Object.assign(v.style, { position: "absolute", inset: "0", width: "100%", height: "100%", objectFit: "cover", opacity: "0", zIndex: String(this.z++) });
    const primary = footageUrl(src.src);
    if (src.srcAlt && v.canPlayType(guessType(src.srcAlt)) && !v.canPlayType(guessType(src.src))) v.src = footageUrl(src.srcAlt);
    else v.src = primary;
    v.addEventListener("error", () => {
      if (src.srcAlt && !v.src.endsWith(src.srcAlt)) { v.src = footageUrl(src.srcAlt); v.load(); return; }
      this.onError?.(`Could not play ${v.src}`);
    });
    this.root.appendChild(v);
    return v;
  }

  private fade(el: HTMLVideoElement, to: number, dur: number, done?: () => void) {
    this.fades = this.fades.filter((f) => f.el !== el);
    const from = Number(el.style.opacity || 0);
    if (dur <= 0) { el.style.opacity = String(to); done?.(); return; }
    this.fades.push({ el, from, to, t: 0, dur, done });
  }

  private remove(el: HTMLVideoElement | null) {
    if (!el) return;
    el.pause();
    el.removeAttribute("src");
    el.load();
    el.remove();
  }

  /** Start (or restart) a base segment; it fades in over `dur` above whatever is showing. */
  private startBase(dur: number, randomOffset: boolean) {
    const b = pick(this.manifest.base);
    const v = this.makeVideo(b);
    const go = () => {
      if (randomOffset && isFinite(v.duration) && v.duration > this.xf * 4) v.currentTime = rand(0, v.duration * 0.6);
      void v.play().catch(() => {});
      this.fade(v, 1, dur, () => { if (this.base && this.base !== v) this.remove(this.base); this.base = v; this.nextBase = null; });
    };
    if (v.readyState >= 1) go(); else v.addEventListener("loadedmetadata", go, { once: true });
    this.nextBase = v;
    return v;
  }

  start() { this.startBase(1.5, true); }

  /** Queue an event clip. Returns false if one is already in progress. */
  play(ev: FootageEvent): boolean {
    if (this.state !== "base") return false;
    this.current = ev;
    this.state = "preparing";
    this.prepTimer = 0;
    this.cueIdx = 0;
    const v = this.makeVideo(ev, !!ev.audio);
    v.loop = false;
    this.eventEl = v;
    v.load();
    return true;
  }

  private beginEvent() {
    const v = this.eventEl!, ev = this.current!;
    const overlay = ev.mode === "overlay";
    v.style.zIndex = String(this.z++);
    void v.play().catch(() => {});
    this.fade(v, 1, overlay ? (ev.fadeIn ?? 0.25) : (ev.fadeIn ?? 0.6), () => {
      // nothing underneath is visible during a full-frame clip: stop decoding the base
      if (!overlay && this.base) { this.remove(this.base); this.base = null; }
    });
    this.state = "event";
  }

  private endEvent() {
    const v = this.eventEl!, ev = this.current!;
    const overlay = ev.mode === "overlay";
    const out = overlay ? (ev.fadeOut ?? 0.25) : (ev.fadeOut ?? 0.8);
    this.state = "returning";
    if (!overlay) {
      // fresh base segment underneath, then dissolve the event clip away
      const b = this.startBase(0, true);
      b.style.zIndex = String(Number(v.style.zIndex) - 1);
      b.style.opacity = "1";
      this.base = b; this.nextBase = null;
    }
    this.fade(v, 0, out, () => {
      this.remove(v);
      this.eventEl = null;
      this.state = "base";
      const done = this.current!;
      this.current = null;
      this.onEventEnd?.(done);
    });
  }

  abortEvent() {
    if (!this.eventEl) return;
    if (this.state === "preparing") {
      const ev = this.current!;
      this.remove(this.eventEl); this.eventEl = null; this.state = "base"; this.current = null;
      this.onEventEnd?.(ev);
      return;
    }
    this.endEvent();
  }

  setVolume(v: number) {
    this.volume = v;
    if (this.eventEl && this.current?.audio) this.eventEl.volume = clamp(v);
  }

  update(dt: number) {
    // fades
    for (const f of [...this.fades]) {
      f.t += dt;
      const u = clamp(f.t / f.dur);
      const e = u * u * (3 - 2 * u);
      f.el.style.opacity = String(f.from + (f.to - f.from) * e);
      if (u >= 1) { this.fades.splice(this.fades.indexOf(f), 1); f.done?.(); }
    }

    // base loop: cross-dissolve into a new segment before the current one runs out
    const b = this.base;
    if (b && !this.nextBase && this.state !== "event" && isFinite(b.duration) && b.duration > 0) {
      if (b.currentTime > b.duration - this.xf - 0.15 || b.ended) {
        const nb = this.startBase(this.xf, false);
        nb.style.zIndex = String(this.z++);
      }
    }
    // overlay clips ride on the base, so keep the base rolling during them too
    if (b && !this.nextBase && this.state === "event" && this.current?.mode === "overlay" && isFinite(b.duration) && b.currentTime > b.duration - this.xf - 0.15) {
      this.startBase(this.xf, false).style.zIndex = String(Number(this.eventEl!.style.zIndex) - 1);
    }

    // event clip lifecycle
    const v = this.eventEl, ev = this.current;
    if (v && ev) {
      if (this.state === "preparing") {
        this.prepTimer += dt;
        if (v.readyState >= 3) this.beginEvent();
        else if (this.prepTimer > 10) { this.onError?.(`Timed out loading ${ev.src}`); this.abortEvent(); }
      } else if (this.state === "event") {
        const cues = ev.cues ?? [];
        while (this.cueIdx < cues.length && v.currentTime >= cues[this.cueIdx].t) this.onCue?.(cues[this.cueIdx++]);
        const out = ev.mode === "overlay" ? (ev.fadeOut ?? 0.25) : (ev.fadeOut ?? 0.8);
        if (v.ended || (isFinite(v.duration) && v.currentTime >= v.duration - out)) this.endEvent();
      }
    }

    // measure the visible fire's brightness for the audio bed
    this.sampleT += dt;
    if (this.sampleT > 0.1) { this.sampleT = 0; this.measure(); }
  }

  private visible(): HTMLVideoElement | null {
    if (this.eventEl && this.state === "event" && this.current?.mode !== "overlay") return this.eventEl;
    return this.base ?? this.nextBase;
  }

  private measure() {
    const v = this.visible();
    if (!v || v.readyState < 2) return;
    const [x0, y0, x1, y1] = this.manifest.fireRect ?? [0.3, 0.45, 0.7, 0.85];
    try {
      const vw = v.videoWidth, vh = v.videoHeight;
      this.sampler.drawImage(v, x0 * vw, y0 * vh, (x1 - x0) * vw, (y1 - y0) * vh, 0, 0, 32, 18);
      const d = this.sampler.getImageData(0, 0, 32, 18).data;
      let s = 0;
      for (let i = 0; i < d.length; i += 4) s += d[i] * 0.3 + d[i + 1] * 0.6 + d[i + 2] * 0.1;
      const lum = s / (d.length / 4) / 255;
      this.lumAvg = this.lumAvg < 0 ? lum : this.lumAvg * 0.97 + lum * 0.03;
      this.level = clamp(lum / Math.max(0.02, this.lumAvg), 0.5, 1.8);
    } catch {
      // cross-origin footage without CORS headers: keep a neutral level
      this.level = 1;
    }
  }

  dispose() {
    for (const el of [this.base, this.nextBase, this.eventEl]) this.remove(el);
    this.root.querySelectorAll("video").forEach((v) => v.remove());
  }
}

function guessType(src: string) {
  const ext = src.split("?")[0].split(".").pop()?.toLowerCase();
  if (ext === "webm") return "video/webm";
  if (ext === "mov") return 'video/mp4; codecs="hvc1"';
  return "video/mp4";
}
