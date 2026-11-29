"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AudioEngine } from "@/audio/AudioEngine";
import { loadManifest } from "@/footage/manifest";
import ControlsOverlay, { type Settings } from "./ControlsOverlay";
import { FootageStage, ProceduralStage, type EventOption, type Stage } from "./stages";
import styles from "./yule.module.css";

declare global { interface Window { __yule?: { stage: Stage; audio: AudioEngine; step: (sec: number) => void } } }

export default function YuleLog() {
  const glRef = useRef<HTMLCanvasElement>(null);
  const ovRef = useRef<HTMLCanvasElement>(null);
  const videoRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<Stage | null>(null);
  const audioRef = useRef<AudioEngine | null>(null);
  const [mode, setMode] = useState<"loading" | "footage" | "procedural">("loading");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [soundOn, setSoundOn] = useState(false);
  const [uiVisible, setUiVisible] = useState(true);
  const [current, setCurrent] = useState<string | null>(null);
  const [events, setEvents] = useState<EventOption[]>([]);
  const [settings, setSettings] = useState<Settings>({ volume: 0.7, crackle: 0.6, frequency: "normal", muted: false });
  const hideTimer = useRef<number | null>(null);

  // ------------------------------------------------------------------ stage lifecycle
  useEffect(() => {
    let disposed = false;
    let raf = 0;
    const audio = new AudioEngine();
    audioRef.current = audio;
    const cleanups: (() => void)[] = [];

    (async () => {
      const manifest = await loadManifest();
      if (disposed) return;
      let stage: Stage;
      try {
        if (manifest) {
          stage = new FootageStage(videoRef.current!, manifest, audio, (m) => setNotice(m));
          setMode("footage");
        } else {
          stage = new ProceduralStage(glRef.current!, ovRef.current!, audio);
          setMode("procedural");
        }
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
        return;
      }
      stageRef.current = stage;
      stage.onCurrent = setCurrent;
      setEvents(stage.events);

      const step = (sec: number) => {
        if (stage instanceof ProceduralStage) stage.step(sec);
        else for (let t = 0; t < sec; t += 1 / 60) stage.frame(1 / 60);
      };
      window.__yule = { stage, audio, step };
      const qp = new URLSearchParams(window.location.search).get("event");
      if (qp && stage.events.some((e) => e.id === qp)) stage.trigger(qp);

      let rt: number | null = null;
      const onResize = () => { if (rt) window.clearTimeout(rt); rt = window.setTimeout(() => stage.resize(), 180); };
      window.addEventListener("resize", onResize);
      cleanups.push(() => window.removeEventListener("resize", onResize));

      let prev = performance.now();
      const frame = (now: number) => {
        raf = requestAnimationFrame(frame);
        const dt = Math.min(0.05, (now - prev) / 1000);
        prev = now;
        if (document.hidden) return;
        stage.frame(dt);
      };
      raf = requestAnimationFrame(frame);
      const onVis = () => { prev = performance.now(); };
      document.addEventListener("visibilitychange", onVis);
      cleanups.push(() => document.removeEventListener("visibilitychange", onVis));
      cleanups.push(() => stage.dispose());
    })();

    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
      cleanups.forEach((f) => f());
      audio.dispose();
      delete window.__yule;
    };
  }, []);

  // ------------------------------------------------------------------ settings -> engines
  useEffect(() => {
    const a = audioRef.current, s = stageRef.current;
    if (a) { a.setVolume(settings.volume); a.setMuted(settings.muted); a.setCrackle(settings.crackle); }
    if (s) { s.setCrackle(settings.crackle); s.setFrequency(settings.frequency); s.setVolume(settings.muted ? 0 : settings.volume); }
  }, [settings, mode]);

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

  const trigger = useCallback((id: string) => {
    stageRef.current?.trigger(id);
    if (!soundOn) void enableSound();
  }, [soundOn, enableSound]);

  const toggleFullscreen = useCallback(() => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void document.documentElement.requestFullscreen?.();
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "SELECT") return;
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
      <div ref={videoRef} className={styles.videoRoot} hidden={mode !== "footage"} />
      <canvas ref={glRef} className={styles.canvas} hidden={mode === "footage"} aria-hidden />
      <canvas ref={ovRef} className={styles.canvas} hidden={mode === "footage"} aria-label="A crackling Yule log fire in a stone fireplace with stockings and a plate of cookies" role="img" />
      {mode === "procedural" && <div className={styles.vignette} aria-hidden />}
      {error && (
        <div className={styles.error}>
          <h1>The fire won&rsquo;t light</h1>
          <p>This scene needs WebGL 2, which isn&rsquo;t available in this browser or is turned off. Try a current Chrome, Edge, Firefox or Safari with hardware acceleration enabled.</p>
          <p className={styles.small}>{error}</p>
        </div>
      )}
      {mode !== "loading" && !soundOn && !error && (
        <button className={styles.soundHint} style={{ opacity: uiVisible ? 1 : 0.35 }} onClick={(e) => { e.stopPropagation(); void enableSound(); }}>
          Click anywhere for sound
        </button>
      )}
      {!error && mode !== "loading" && (
        <ControlsOverlay
          visible={uiVisible}
          settings={settings}
          onChange={setSettings}
          onTrigger={trigger}
          onFullscreen={toggleFullscreen}
          current={current}
          events={events}
          note={mode === "procedural" ? "Procedural preview — add footage for the photoreal version" : notice}
        />
      )}
    </main>
  );
}
