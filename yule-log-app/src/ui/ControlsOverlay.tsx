"use client";

import { useState } from "react";
import type { Frequency } from "@/events/EventDirector";
import type { EventOption } from "./stages";
import styles from "./yule.module.css";

export type Settings = { volume: number; crackle: number; frequency: Frequency; muted: boolean };

type Props = {
  visible: boolean;
  settings: Settings;
  onChange: (s: Settings) => void;
  onTrigger: (id: string) => void;
  onFullscreen: () => void;
  current: string | null;
  events: EventOption[];
  note?: string | null;
};

const FREQS: { id: Frequency; label: string }[] = [
  { id: "chill", label: "Chill" },
  { id: "normal", label: "Normal" },
  { id: "chaotic", label: "Chaotic" },
];

export default function ControlsOverlay({ visible, settings, onChange, onTrigger, onFullscreen, current, events, note }: Props) {
  const [pick, setPick] = useState<string>("random");
  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => onChange({ ...settings, [k]: v });
  return (
    <aside
      className={styles.panel}
      data-visible={visible}
      aria-label="Fireplace controls"
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div className={styles.row}>
        <label htmlFor="vol">Volume</label>
        <input id="vol" type="range" min={0} max={1} step={0.01} value={settings.volume}
          onChange={(e) => set("volume", Number(e.target.value))} />
        <button className={styles.iconBtn} onClick={() => set("muted", !settings.muted)} aria-pressed={settings.muted} title="Mute (M)">
          {settings.muted ? "Unmute" : "Mute"}
        </button>
      </div>
      <div className={styles.row}>
        <label htmlFor="crk">Crackle</label>
        <input id="crk" type="range" min={0} max={1} step={0.01} value={settings.crackle}
          onChange={(e) => set("crackle", Number(e.target.value))} />
      </div>
      <div className={styles.row}>
        <span className={styles.lbl}>Events</span>
        <div className={styles.seg} role="radiogroup" aria-label="Event frequency">
          {FREQS.map((f) => (
            <button key={f.id} role="radio" aria-checked={settings.frequency === f.id}
              className={settings.frequency === f.id ? styles.on : ""} onClick={() => set("frequency", f.id)}>
              {f.label}
            </button>
          ))}
        </div>
      </div>
      <div className={styles.row}>
        <select aria-label="Event to trigger" value={pick} onChange={(e) => setPick(e.target.value)} disabled={!events.length}>
          <option value="random">{events.length ? "Random event" : "No event clips yet"}</option>
          {events.map((e) => (
            <option key={e.id} value={e.id}>{e.label}</option>
          ))}
        </select>
        <button className={styles.primary} onClick={() => onTrigger(pick)} disabled={!events.length} title="Trigger (E for random)">Trigger</button>
      </div>
      {note && <p className={styles.note}>{note}</p>}
      <div className={styles.foot}>
        <span>{current ? `Now: ${current}` : "Waiting for mischief…"}</span>
        <button className={styles.iconBtn} onClick={onFullscreen} title="Fullscreen (F)">Fullscreen</button>
      </div>
    </aside>
  );
}
