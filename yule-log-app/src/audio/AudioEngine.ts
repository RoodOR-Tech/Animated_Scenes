// Fully synthesised fireplace soundscape (Web Audio API, no audio files).
//
//   bed      brown-noise roar (low-passed) + mid "breath" band + faint hiss, all modulated by the
//            same flicker value that drives the flames
//   crackle  scheduler firing short band-passed noise grains in clusters (density = Crackle slider)
//   wind     occasional chimney gusts: resonant band-pass swept over brown noise
//   events   thuds, paper, sleigh bells, chuckles, chains, crunches, slaps, whooshes … each panned
//            to where it happens on screen, with a light procedural room reverb

import { clamp, rand } from "@/engine/math";

export class AudioEngine {
  ctx: AudioContext | null = null;
  private master!: GainNode;
  private fx!: GainNode;
  private roar!: GainNode;
  private roarLP!: BiquadFilterNode;
  private breath!: GainNode;
  private hiss!: GainNode;
  private wind!: GainNode;
  private windBP!: BiquadFilterNode;
  private white!: AudioBuffer;
  private brown!: AudioBuffer;
  private timer: number | null = null;
  private nextCrackle = 0;
  private nextGust = 0;
  volume = 0.7;
  crackle = 0.6;
  muted = false;

  get running() { return !!this.ctx && this.ctx.state === "running"; }

  async start() {
    if (!this.ctx) this.build();
    if (this.ctx!.state !== "running") await this.ctx!.resume();
  }

  private build() {
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new AC({ latencyHint: "playback" });
    this.ctx = ctx;
    const sr = ctx.sampleRate;

    // noise buffers
    this.white = ctx.createBuffer(1, sr * 2, sr);
    const w = this.white.getChannelData(0);
    for (let i = 0; i < w.length; i++) w[i] = Math.random() * 2 - 1;
    this.brown = ctx.createBuffer(2, sr * 9, sr);
    for (let ch = 0; ch < 2; ch++) {
      const b = this.brown.getChannelData(ch);
      let last = 0;
      for (let i = 0; i < b.length; i++) {
        last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02;
        b[i] = last * 3.5;
      }
    }

    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16; comp.ratio.value = 4; comp.attack.value = 0.005; comp.release.value = 0.2;
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : this.volume;
    this.master.connect(comp).connect(ctx.destination);

    // room reverb (procedural impulse response)
    const ir = ctx.createBuffer(2, sr * 1.6, sr);
    for (let ch = 0; ch < 2; ch++) {
      const d = ir.getChannelData(ch);
      for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, 3.2) * (i < sr * 0.01 ? i / (sr * 0.01) : 1);
    }
    const verb = ctx.createConvolver(); verb.buffer = ir;
    const wet = ctx.createGain(); wet.gain.value = 0.22;
    this.fx = ctx.createGain();
    this.fx.connect(this.master);
    this.fx.connect(verb).connect(wet).connect(this.master);

    // roar bed
    const roarSrc = ctx.createBufferSource(); roarSrc.buffer = this.brown; roarSrc.loop = true;
    this.roarLP = ctx.createBiquadFilter(); this.roarLP.type = "lowpass"; this.roarLP.frequency.value = 320; this.roarLP.Q.value = 0.6;
    this.roar = ctx.createGain(); this.roar.gain.value = 0.32;
    roarSrc.connect(this.roarLP).connect(this.roar).connect(this.master);
    roarSrc.start(0, rand(0, 8));

    const breathSrc = ctx.createBufferSource(); breathSrc.buffer = this.brown; breathSrc.loop = true; breathSrc.playbackRate.value = 2.7;
    const bp = ctx.createBiquadFilter(); bp.type = "bandpass"; bp.frequency.value = 850; bp.Q.value = 0.6;
    this.breath = ctx.createGain(); this.breath.gain.value = 0.12;
    breathSrc.connect(bp).connect(this.breath).connect(this.master);
    breathSrc.start(0, rand(0, 3));

    const hissSrc = ctx.createBufferSource(); hissSrc.buffer = this.white; hissSrc.loop = true; hissSrc.playbackRate.value = 0.93;
    const hp = ctx.createBiquadFilter(); hp.type = "highpass"; hp.frequency.value = 5200;
    this.hiss = ctx.createGain(); this.hiss.gain.value = 0.012;
    hissSrc.connect(hp).connect(this.hiss).connect(this.master);
    hissSrc.start();

    // chimney wind
    const windSrc = ctx.createBufferSource(); windSrc.buffer = this.brown; windSrc.loop = true; windSrc.playbackRate.value = 1.6;
    this.windBP = ctx.createBiquadFilter(); this.windBP.type = "bandpass"; this.windBP.frequency.value = 260; this.windBP.Q.value = 3.5;
    this.wind = ctx.createGain(); this.wind.gain.value = 0.0;
    windSrc.connect(this.windBP).connect(this.wind).connect(this.master);
    windSrc.start(0, rand(0, 8));

    this.nextCrackle = ctx.currentTime + 0.1;
    this.nextGust = ctx.currentTime + rand(15, 40);
    this.timer = window.setInterval(() => this.schedule(), 50);
  }

  setVolume(v: number) {
    this.volume = v;
    if (this.ctx) this.master.gain.setTargetAtTime(this.muted ? 0 : v, this.ctx.currentTime, 0.05);
  }
  setMuted(m: boolean) { this.muted = m; this.setVolume(this.volume); }
  setCrackle(v: number) { this.crackle = v; }

  /** Called each frame with the flame level so the roar breathes with the visuals. */
  setFire(level: number, flare: number) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.roar.gain.setTargetAtTime(0.22 + 0.14 * level + flare * 0.15, t, 0.08);
    this.roarLP.frequency.setTargetAtTime(240 + 140 * level + flare * 300, t, 0.1);
    this.breath.gain.setTargetAtTime(0.05 + 0.08 * level + flare * 0.1, t, 0.06);
  }

  private schedule() {
    const ctx = this.ctx!;
    if (ctx.state !== "running") return;
    const horizon = ctx.currentTime + 0.15;
    const rate = 4 + 38 * this.crackle * this.crackle; // grains per second
    while (this.nextCrackle < horizon) {
      const t = this.nextCrackle;
      // clusters: occasionally fire a quick run of grains
      if (Math.random() < 0.18) {
        const n = 2 + Math.floor(Math.random() * 6);
        for (let i = 0; i < n; i++) this.grain(t + i * rand(0.006, 0.03), rand(0.15, 0.55), rand(-0.6, 0.6));
      } else this.grain(t, rand(0.08, 0.45), rand(-0.6, 0.6));
      this.nextCrackle += -Math.log(1 - Math.random()) / rate;
    }
    if (ctx.currentTime > this.nextGust) {
      this.gust(rand(0.3, 0.7));
      this.nextGust = ctx.currentTime + rand(20, 70);
    }
  }

  // ---------------------------------------------------------------- primitives
  private noise(t: number, dur: number, opts: { type?: BiquadFilterType; f?: number; q?: number; gain: number; attack?: number; pan?: number; rate?: number; buf?: AudioBuffer; dest?: AudioNode; f2?: number }) {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = opts.buf ?? this.white;
    if (opts.rate) src.playbackRate.value = opts.rate;
    const f = ctx.createBiquadFilter();
    f.type = opts.type ?? "bandpass";
    f.frequency.setValueAtTime(opts.f ?? 2000, t);
    if (opts.f2) f.frequency.exponentialRampToValueAtTime(opts.f2, t + dur);
    f.Q.value = opts.q ?? 1;
    const g = ctx.createGain();
    const atk = opts.attack ?? 0.001;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, opts.gain), t + atk);
    g.gain.exponentialRampToValueAtTime(0.0001, t + Math.max(atk + 0.002, dur));
    const p = ctx.createStereoPanner(); p.pan.value = clamp(opts.pan ?? 0, -1, 1);
    src.connect(f).connect(g).connect(p).connect(opts.dest ?? this.fx);
    src.start(t, Math.random() * Math.max(0, src.buffer!.duration - dur - 0.1), dur + 0.05);
    src.onended = () => { src.disconnect(); p.disconnect(); };
  }

  private tone(t: number, dur: number, opts: { f: number; f2?: number; type?: OscillatorType; gain: number; attack?: number; pan?: number; dest?: AudioNode }) {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    o.type = opts.type ?? "sine";
    o.frequency.setValueAtTime(opts.f, t);
    if (opts.f2) o.frequency.exponentialRampToValueAtTime(opts.f2, t + dur);
    const g = ctx.createGain();
    const atk = opts.attack ?? 0.003;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(opts.gain, t + atk);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    const p = ctx.createStereoPanner(); p.pan.value = clamp(opts.pan ?? 0, -1, 1);
    o.connect(g).connect(p).connect(opts.dest ?? this.fx);
    o.start(t); o.stop(t + dur + 0.05);
    o.onended = () => { o.disconnect(); p.disconnect(); };
  }

  private grain(t: number, amp: number, pan: number) {
    this.noise(t, rand(0.004, 0.03), { type: "bandpass", f: rand(1200, 7500), q: rand(0.7, 3), gain: amp * 0.5, pan, dest: this.master });
  }

  private now(d = 0) { return this.ctx!.currentTime + d; }
  private ok() { return !!this.ctx && this.ctx.state === "running"; }

  // ---------------------------------------------------------------- fire
  pop(strength: number, pan: number) {
    if (!this.ok()) return;
    const t = this.now(0.01);
    this.noise(t, 0.05 + strength * 0.04, { type: "bandpass", f: rand(700, 2200), q: 0.9, gain: 0.35 + strength * 0.6, pan, dest: this.master });
    this.tone(t, 0.09, { f: rand(90, 140), f2: 45, gain: 0.15 + strength * 0.35, pan, dest: this.master });
    const n = 2 + Math.floor(strength * 6);
    for (let i = 0; i < n; i++) this.grain(t + 0.02 + Math.random() * 0.25, rand(0.1, 0.4) * (0.5 + strength), pan + rand(-0.1, 0.1));
  }

  gust(strength: number, dur = 5) {
    if (!this.ok()) return;
    const t = this.now(), g = this.wind.gain, f = this.windBP.frequency;
    g.cancelScheduledValues(t);
    g.setValueAtTime(g.value, t);
    g.linearRampToValueAtTime(0.35 * strength, t + dur * 0.35);
    g.linearRampToValueAtTime(0.0, t + dur);
    f.cancelScheduledValues(t);
    f.setValueAtTime(220, t);
    f.exponentialRampToValueAtTime(380 + strength * 260, t + dur * 0.4);
    f.exponentialRampToValueAtTime(210, t + dur);
  }

  // ---------------------------------------------------------------- events
  roofThump() {
    if (!this.ok()) return;
    const t = this.now();
    this.noise(t, 0.35, { type: "lowpass", f: 180, gain: 0.5, buf: this.brown, attack: 0.01 });
    this.tone(t, 0.3, { f: 55, f2: 35, gain: 0.35 });
    this.noise(t + 0.22, 0.25, { type: "lowpass", f: 160, gain: 0.3, buf: this.brown, attack: 0.01 });
  }

  sleighBells(distance = 1, dur = 3.2) {
    if (!this.ok()) return;
    const t0 = this.now();
    const lp = this.ctx!.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 5500 - distance * 2500;
    const g = this.ctx!.createGain(); g.gain.value = 0.55 - distance * 0.25;
    lp.connect(g).connect(this.fx);
    const pan0 = rand(-0.8, -0.3);
    let t = 0;
    while (t < dur) {
      const env = Math.sin((Math.PI * t) / dur);
      const hits = 2 + Math.floor(Math.random() * 3);
      for (let h = 0; h < hits; h++) {
        const tt = t0 + t + h * rand(0.008, 0.03);
        const base = rand(2200, 3200);
        for (const m of [1, 1.47, 2.09, 2.76]) this.tone(tt, rand(0.12, 0.3), { f: base * m, gain: 0.05 * env / m, pan: pan0 + (t / dur) * 1.1, dest: lp });
      }
      t += rand(0.07, 0.14);
    }
    window.setTimeout(() => lp.disconnect(), (dur + 1) * 1000);
  }

  thud(strength: number, pan: number) {
    if (!this.ok()) return;
    const t = this.now();
    const s = clamp(strength);
    this.tone(t, 0.16, { f: 120, f2: 55, gain: 0.25 + s * 0.45, pan });
    this.noise(t, 0.09, { type: "lowpass", f: 900, gain: 0.25 + s * 0.4, pan });
    this.noise(t, 0.04, { type: "bandpass", f: 420, q: 2, gain: 0.2 + s * 0.3, pan }); // cardboard knock
    this.crinkle(0.25 + s * 0.2, pan, 0.4);
  }

  crinkle(dur: number, pan: number, level = 1) {
    if (!this.ok()) return;
    const t0 = this.now();
    const n = Math.floor(dur * 110);
    for (let i = 0; i < n; i++) {
      this.noise(t0 + Math.random() * dur, rand(0.002, 0.012), { type: "highpass", f: rand(2500, 6000), q: 0.7, gain: rand(0.03, 0.18) * level, pan: pan + rand(-0.05, 0.05) });
    }
  }

  ignite(pan: number) {
    if (!this.ok()) return;
    const t = this.now();
    this.noise(t, 1.4, { type: "lowpass", f: 200, f2: 2600, q: 0.8, gain: 0.5, attack: 0.25, pan, buf: this.brown, rate: 2 });
    this.crinkle(2.2, pan, 0.8);
    for (let i = 0; i < 30; i++) this.grain(t + Math.random() * 3, rand(0.2, 0.6), pan);
  }

  chuckle(pan: number) {
    if (!this.ok()) return;
    const ctx = this.ctx!;
    const t0 = this.now(0.05);
    const shaper = ctx.createWaveShaper();
    const curve = new Float32Array(256);
    for (let i = 0; i < 256; i++) { const x = (i / 128) - 1; curve[i] = Math.tanh(x * 2.5); }
    shaper.curve = curve;
    const f1 = ctx.createBiquadFilter(); f1.type = "bandpass"; f1.frequency.value = 480; f1.Q.value = 5;
    const f2 = ctx.createBiquadFilter(); f2.type = "bandpass"; f2.frequency.value = 1350; f2.Q.value = 7;
    const out = ctx.createGain(); out.gain.value = 1.4;
    const p = ctx.createStereoPanner(); p.pan.value = clamp(pan, -1, 1);
    shaper.connect(f1).connect(out); shaper.connect(f2).connect(out);
    out.connect(p).connect(this.fx);
    const syll = 5;
    for (let i = 0; i < syll; i++) {
      const t = t0 + i * 0.2 + rand(-0.02, 0.02);
      const o = ctx.createOscillator(); o.type = "sawtooth";
      o.frequency.setValueAtTime(78 - i * 3, t);
      o.frequency.exponentialRampToValueAtTime(58 - i * 3, t + 0.16);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.5 * (1 - i * 0.12), t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.17);
      o.connect(g).connect(shaper);
      o.start(t); o.stop(t + 0.2);
      this.noise(t, 0.1, { type: "bandpass", f: 1800, q: 1, gain: 0.05, pan }); // breathy "h"
    }
    window.setTimeout(() => p.disconnect(), 2500);
  }

  chains(pan: number, dur = 0.9, level = 1) {
    if (!this.ok()) return;
    const t0 = this.now();
    const n = Math.floor(8 + dur * 14);
    for (let i = 0; i < n; i++) {
      const t = t0 + Math.pow(Math.random(), 0.8) * dur;
      for (const f of [rand(2200, 2800), rand(3800, 4600), rand(5900, 7000)]) {
        this.noise(t, rand(0.04, 0.1), { type: "bandpass", f, q: 18, gain: rand(0.15, 0.4) * level, pan });
      }
      this.noise(t, 0.008, { type: "highpass", f: 3000, gain: 0.12 * level, pan });
    }
  }

  tap(pan: number) {
    if (!this.ok()) return;
    const t = this.now();
    this.noise(t, 0.012, { type: "highpass", f: 2500, gain: 0.35, pan });
    this.noise(t, 0.05, { type: "bandpass", f: 1900, q: 9, gain: 0.18, pan });
  }

  crunch(pan: number) {
    if (!this.ok()) return;
    const t0 = this.now(0.3);
    for (let k = 0; k < 4; k++) {
      const t = t0 + k * rand(0.28, 0.4);
      for (let i = 0; i < 14; i++) this.noise(t + Math.random() * 0.12, rand(0.005, 0.02), { type: "bandpass", f: rand(1200, 4200), q: 1.2, gain: rand(0.08, 0.3) * (1 - k * 0.18), pan });
    }
  }

  slap(pan: number) {
    if (!this.ok()) return;
    const t = this.now();
    this.noise(t, 0.05, { type: "bandpass", f: 1800, q: 0.8, gain: 0.9, pan });
    this.tone(t, 0.08, { f: 190, f2: 90, gain: 0.35, pan });
  }

  whoosh(pan: number, dur = 0.6, level = 0.5) {
    if (!this.ok()) return;
    this.noise(this.now(), dur, { type: "bandpass", f: 300, f2: 1600, q: 1.2, gain: level, attack: dur * 0.5, pan, buf: this.brown, rate: 2 });
  }

  magic(pan: number) {
    if (!this.ok()) return;
    const t = this.now();
    this.whoosh(pan, 1.2, 0.6);
    const notes = [880, 1108.7, 1318.5, 1760, 2217.5, 2637];
    notes.forEach((f, i) => this.tone(t + 0.1 + i * 0.08, 1.4, { f, gain: 0.06, pan: pan + rand(-0.3, 0.3), attack: 0.01 }));
    for (let i = 0; i < 40; i++) this.tone(t + Math.random() * 2.5, 0.3, { f: rand(3000, 6500), gain: 0.015, pan: rand(-0.5, 0.5) });
  }

  jingle(pan: number, n = 6) {
    if (!this.ok()) return;
    const t0 = this.now();
    for (let i = 0; i < n; i++) {
      const t = t0 + i * rand(0.05, 0.15);
      const base = rand(3000, 3800);
      for (const m of [1, 1.51, 2.2]) this.tone(t, rand(0.15, 0.35), { f: base * m, gain: (0.05 / m) * (1 - i / n), pan: pan + rand(-0.3, 0.3) });
    }
  }

  scrape(pan: number, dur = 2) {
    if (!this.ok()) return;
    const t0 = this.now();
    this.noise(t0, dur, { type: "bandpass", f: 700, q: 1.5, gain: 0.12, attack: 0.2, pan, buf: this.brown, rate: 3 });
    for (let i = 0; i < dur * 25; i++) this.noise(t0 + Math.random() * dur, rand(0.005, 0.02), { type: "bandpass", f: rand(800, 2400), q: 2, gain: rand(0.03, 0.09), pan });
  }

  fwump(pan: number) {
    if (!this.ok()) return;
    this.noise(this.now(), 0.5, { type: "lowpass", f: 400, f2: 120, gain: 0.5, attack: 0.03, pan, buf: this.brown, rate: 1.5 });
  }

  clack(pan: number, strength = 1) {
    if (!this.ok()) return;
    const t = this.now();
    this.noise(t, 0.03, { type: "bandpass", f: rand(1400, 2600), q: 4, gain: 0.3 * strength, pan });
    this.noise(t, 0.015, { type: "highpass", f: 3500, gain: 0.15 * strength, pan });
  }

  sizzle(pan: number, dur = 2.5) {
    if (!this.ok()) return;
    const t = this.now();
    this.noise(t, dur, { type: "highpass", f: 4500, gain: 0.06, attack: 0.05, pan });
    for (let i = 0; i < dur * 12; i++) this.grain(t + Math.random() * dur, rand(0.05, 0.2), pan);
  }

  purr(pan: number, dur = 3) {
    if (!this.ok()) return;
    const ctx = this.ctx!;
    const t = this.now();
    const src = ctx.createBufferSource(); src.buffer = this.brown; src.loop = true;
    const lp = ctx.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 220;
    const am = ctx.createGain(); am.gain.value = 0;
    const lfo = ctx.createOscillator(); lfo.frequency.value = 24;
    const lfoG = ctx.createGain(); lfoG.gain.value = 0.5;
    lfo.connect(lfoG).connect(am.gain);
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, t);
    env.gain.exponentialRampToValueAtTime(0.35, t + 0.6);
    env.gain.setValueAtTime(0.35, t + dur - 0.8);
    env.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    const p = ctx.createStereoPanner(); p.pan.value = clamp(pan, -1, 1);
    src.connect(lp).connect(am).connect(env).connect(p).connect(this.fx);
    src.start(t, rand(0, 5)); lfo.start(t);
    src.stop(t + dur + 0.1); lfo.stop(t + dur + 0.1);
    src.onended = () => { src.disconnect(); p.disconnect(); };
  }

  dispose() {
    if (this.timer) window.clearInterval(this.timer);
    this.ctx?.close();
    this.ctx = null;
  }
}
