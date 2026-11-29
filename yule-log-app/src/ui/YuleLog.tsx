"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { HearthScene } from "@/scene/HearthScene";
import { AudioEngine } from "@/audio/AudioEngine";
import { EventDirector, type Frequency } from "@/events/EventDirector";
import { EVENT_LABELS, type EventId } from "@/events/events";
import ControlsOverlay, { type Settings } from "./ControlsOverlay";
import styles from "./yule.module.css";

const MAX_PIXELS = 2560 * 1440;

type Debug = { scene: HearthScene; director: EventDirector; audio: AudioEngine; step: (sec: number) => void };
declare global { interface Window { __yule?: Debug } }

export default function YuleLog() {
  const glRef = useRef<HTMLCanvasElement>(null);
  const ovRef = useRef<HTMLCanvasElement>(null);
  const sceneRef = useRef<HearthScene | null>(null);
  const directorRef = useRef<EventDirector | null>(null);
  const audioRef = useRef<AudioEngine | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [soundOn, setSoundOn] = useState(false);
  const [uiVisible, setUiVisible] = useState(true);
  const [current, setCurrent] = useState<EventId | null>(null);
  const [settings, setSettings] = useState<Settings>({ volume: 0.7, crackle: 0.6, frequency: "normal", muted: false });
  const hideTimer = useRef<number | null>(null);

  // ------------------------------------------------------------------ scene lifecycle
  useEffect(() => {
    const gl = glRef.current!, ov = ovRef.current!;
    let scene: HearthScene;
    try {
      scene = new HearthScene(gl, ov);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      return;
    }
    const audio = new AudioEngine();
    scene.audio = audio;
    const director = new EventDirector(scene);
    director.onChange = (id) => setCurrent(id);
    sceneRef.current = scene; directorRef.current = director; audioRef.current = audio;

    let renderScale = 1;
    const size = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5) * renderScale;
      let w = Math.round(window.innerWidth * dpr), h = Math.round(window.innerHeight * dpr);
      const px = w * h;
      if (px > MAX_PIXELS) { const k = Math.sqrt(MAX_PIXELS / px); w = Math.round(w * k); h = Math.round(h * k); }
      return { w: Math.max(2, w), h: Math.max(2, h) };
    };
    let last = { w: 0, h: 0 };
    const doResize = () => {
      const s = size();
      if (s.w === last.w && s.h === last.h) return;
      last = s;
      scene.resize(s.w, s.h);
    };
    doResize();
    setReady(true);
    let rt: number | null = null;
    const onResize = () => { if (rt) window.clearTimeout(rt); rt = window.setTimeout(doResize, 180); };
    window.addEventListener("resize", onResize);

    // deterministic stepping for tests/screenshots: window.__yule.step(seconds)
    const step = (sec: number) => { for (let t = 0; t < sec; t += 1 / 60) { scene.update(1 / 60); director.update(1 / 60); } scene.render(); };
    window.__yule = { scene, director, audio, step };

    // optional ?event=<id> to trigger an event right away (handy for testing)
    const qp = new URLSearchParams(window.location.search).get("event");
    if (qp && qp in EVENT_LABELS) director.trigger(qp as EventId);

    let raf = 0, prev = performance.now(), slowFor = 0, avg = 16;
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const dt = Math.min(0.05, (now - prev) / 1000);
      prev = now;
      if (document.hidden) return;
      scene.update(dt);
      director.update(dt);
      scene.render();
      // adaptive resolution: if we keep missing frames, drop render scale and re-bake
      avg = avg * 0.95 + dt * 1000 * 0.05;
      if (avg > 24) slowFor += dt; else slowFor = Math.max(0, slowFor - dt);
      if (slowFor > 3 && renderScale > 0.55) { renderScale -= 0.15; slowFor = 0; avg = 16; doResize(); }
    };
    raf = requestAnimationFrame(frame);
    const onVis = () => { prev = performance.now(); };
    document.addEventListener("visibilitychange", onVis);

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", onResize);
      document.removeEventListener("visibilitychange", onVis);
      director.dispose(); audio.dispose(); scene.dispose();
      delete window.__yule;
    };
  }, []);

  // ------------------------------------------------------------------ settings -> engines
  useEffect(() => {
    const a = audioRef.current, s = sceneRef.current, d = directorRef.current;
    if (a) { a.setVolume(settings.volume); a.setMuted(settings.muted); a.setCrackle(settings.crackle); }
    if (s) s.crackle = settings.crackle;
    if (d) d.setFrequency(settings.frequency as Frequency);
  }, [settings]);

  // ------------------------------------------------------------------ auto-hiding UI
  const poke = useCallback(() => {
    setUiVisible(true);
    if (hideTimer.current) window.clearTimeout(hideTimer.current);
    hideTimer.current = window.setTimeout(() => setUiVisible(false), 3000);
  }, []);
  useEffect(() => {
    poke();
    const ev = ["mousemove", "mousedown", "touchstart", "keydown", "wheel"] as const;
    ev.forEach((e) => window.addEventListener(e, poke, { passive: true }));
    return () => ev.forEach((e) => window.removeEventListener(e, poke));
  }, [poke]);

  const enableSound = useCallback(async () => {
    const a = audioRef.current;
    if (!a) return;
    await a.start();
    a.setVolume(settings.volume); a.setMuted(settings.muted); a.setCrackle(settings.crackle);
    setSoundOn(true);
  }, [settings]);

  const trigger = useCallback((id: EventId | "random") => {
    directorRef.current?.trigger(id);
    if (!soundOn) void enableSound();
  }, [soundOn, enableSound]);

  const toggleFullscreen = useCallback(() => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void document.documentElement.requestFullscreen?.();
  }, []);

  // keyboard shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.tagName === "INPUT" || (e.target as HTMLElement)?.tagName === "SELECT") return;
      const k = e.key.toLowerCase();
      if (k === "m") setSettings((s) => ({ ...s, muted: !s.muted }));
      else if (k === "f") toggleFullscreen();
      else if (k === "e") trigger("random");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [toggleFullscreen, trigger]);

  return (
    <main
      className={styles.stage}
      style={{ cursor: uiVisible ? "default" : "none" }}
      onPointerDown={() => { if (!soundOn) void enableSound(); }}
    >
      <canvas ref={glRef} className={styles.canvas} aria-hidden />
      <canvas ref={ovRef} className={styles.canvas} aria-label="A crackling Yule log fire in a stone fireplace with stockings and a plate of cookies" role="img" />
      <div className={styles.vignette} aria-hidden />
      {error && (
        <div className={styles.error}>
          <h1>The fire won&rsquo;t light</h1>
          <p>This scene needs WebGL 2, which isn&rsquo;t available in this browser or is turned off. Try a current Chrome, Edge, Firefox or Safari with hardware acceleration enabled.</p>
          <p className={styles.small}>{error}</p>
        </div>
      )}
      {ready && !soundOn && !error && (
        <button className={styles.soundHint} style={{ opacity: uiVisible ? 1 : 0.35 }} onClick={(e) => { e.stopPropagation(); void enableSound(); }}>
          Click anywhere for sound
        </button>
      )}
      {!error && (
        <ControlsOverlay
          visible={uiVisible}
          settings={settings}
          onChange={setSettings}
          onTrigger={trigger}
          onFullscreen={toggleFullscreen}
          current={current ? EVENT_LABELS[current] : null}
        />
      )}
    </main>
  );
}
