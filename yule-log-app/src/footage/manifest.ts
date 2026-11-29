// Footage manifest: describes the real video that makes up the photoreal scene.
// Lives at public/footage/manifest.json. See FOOTAGE.md for how to produce the clips.

export type SfxName =
  | "thud" | "roofThump" | "sleighBells" | "crinkle" | "ignite" | "chuckle" | "chains" | "tap"
  | "crunch" | "slap" | "whoosh" | "magic" | "jingle" | "fwump" | "clack" | "sizzle" | "purr"
  | "scrape" | "gust" | "pop";

export type Cue = {
  /** seconds into the clip */
  t: number;
  sfx: SfxName;
  /** horizontal position on screen, -1 (left) .. 1 (right) */
  x?: number;
  /** 0..1 */
  strength?: number;
};

export type FootageEvent = {
  id: string;
  label?: string;
  src: string;
  /** "full": whole-frame clip that crossfades in from / out to the base loop (default).
   *  "overlay": clip with an alpha channel played on top of the running base loop. */
  mode?: "full" | "overlay";
  /** alternative source tried when the browser can't play `src` (e.g. HEVC-with-alpha .mov for Safari) */
  srcAlt?: string;
  fadeIn?: number;
  fadeOut?: number;
  weight?: number;
  /** play the clip's own soundtrack instead of relying only on cues */
  audio?: boolean;
  cues?: Cue[];
};

export type Manifest = {
  base: { src: string; srcAlt?: string }[];
  events: FootageEvent[];
  /** crossfade length between base loop segments (s) */
  crossfade?: number;
  /** region of the frame where the flames are, normalised [x0, y0, x1, y1]; drives audio intensity */
  fireRect?: [number, number, number, number];
};

export const BASE_PATH = process.env.NEXT_PUBLIC_BASE_PATH ?? "";

export function footageUrl(src: string) {
  if (/^(https?:)?\/\//.test(src) || src.startsWith("/")) return src;
  return `${BASE_PATH}/footage/${src}`;
}

/** Returns the manifest, or null if there is no usable footage (falls back to the procedural scene). */
export async function loadManifest(): Promise<Manifest | null> {
  try {
    const res = await fetch(`${BASE_PATH}/footage/manifest.json`, { cache: "no-cache" });
    if (!res.ok) return null;
    const m = (await res.json()) as Manifest;
    if (!m || !Array.isArray(m.base) || m.base.length === 0) return null;
    m.events = Array.isArray(m.events) ? m.events : [];
    return m;
  } catch {
    return null;
  }
}
