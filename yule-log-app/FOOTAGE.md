# Making the photoreal footage

The app is a player for real video. Put the clips and a `manifest.json` in `public/footage/` and the app switches from the procedural preview to the footage. Until then it runs the procedural scene.

How it works at runtime:

- A **base loop** of the fireplace plays forever. The app cross-dissolves each segment into a new one before it ends, so no loop point is visible.
- Events are **short clips of the same locked-off shot**. Each one dissolves in from the base, plays, and dissolves back to a new base segment.
- Fire is chaotic, so a 0.6–1 s dissolve between two fire shots is invisible to the eye. Everything else in frame must match exactly: mantel, stockings, plate, framing and exposure. Consistency is the whole job.
- Sound is synthesised by the app and timed with **cue points** you set in the manifest. You can also let a clip play its own soundtrack.

## 1. Lock the hero frame

Everything starts from one still: the **hero frame**. Every clip must start and end on it, so make it once and reuse it.

- **Best:** film a real fireplace. Use a tripod, manual exposure, manual white balance and manual focus, at 4K (3840×2160) and 24 or 30 fps. Shoot 2–5 minutes of fire as the base loop. Export one frame as the hero still.
- **AI alternative:** generate the still with an image model, then make every clip from it with image-to-video.

Hero still prompt (adapt freely):

> Photograph, locked-off wide shot of a rustic fieldstone fireplace at night, Christmas Eve. A roaring fire of split oak logs on iron andirons, glowing ember bed, sparks. A thick rough-hewn oak mantel with a pine garland, red berries and pine cones. Four hand-knitted stockings hanging from brass hooks: red with cream Fair Isle band, forest green, cream, burgundy, each with a white faux-fur cuff. Stacked firewood with round cut ends filling a niche on the left. A cream porcelain plate of chocolate-chip cookies and a glass of milk on the right edge of the stone hearth. A cream pillar candle out of focus in the foreground. The only light is warm firelight. Shallow depth of field, 35mm lens at f/2.8, 4K, photorealistic, no people.

## 2. Make the base loop

- **Filmed:** use 60–300 s of continuous fire. Longer means less repetition. No edits are needed; the app handles looping.
- **AI:** generate several 8–10 s image-to-video clips from the hero still. Use first frame = hero and last frame = hero, with the prompt "the fire burns steadily, embers glow, sparks rise, static camera, nothing else moves". List them all under `base`; the app picks one at random each time.

## 3. Make each event clip

Use image-to-video with **first frame = hero still and last frame = hero still** (Veo, Runway, Kling and Luma all support start and end frames). Use a locked camera and 5–12 s per clip. Always end the prompt with: *"static locked-off camera, no camera movement, photorealistic, the scene returns exactly to its starting state"*. That last part only applies to events that leave nothing behind; see the note on persistent changes below.

| id | Prompt core |
| --- | --- |
| `presentSafe` | A small wrapped Christmas gift in red paper with gold ribbon drops down the chimney into the side of the firebox, bounces once on the stone hearth and tumbles out of frame to the right. The fire is undisturbed. |
| `presentBurn` | A wrapped gift falls down the chimney and lands on top of the burning logs. Its wrapping paper chars, curls and catches fire with brief blue-green and orange flames, then collapses into glowing ash. |
| `cookieHeist` | A hand in a white cotton glove and a red velvet sleeve with a white fur cuff slowly reaches in from the upper right. It hesitates above the cookie plate, takes one cookie leaving crumbs, and withdraws out of frame. |
| `krampusLurk` | A long gnarled hand with dark fur, black claws and a rusted iron chain around the wrist creeps out from behind the stacked firewood on the left. It taps its claws on the hearth stone three times, then slowly slinks back. |
| `swat` | A gnarled clawed hand with dark fur reaches up from the bottom of frame toward the cookie plate. A white-gloved hand in a red velvet sleeve swoops in from the upper right and slaps it away. The clawed hand recoils and retreats. |
| `cat` | A ginger tabby cat walks into the foreground from the left, silhouetted by the firelight. It sits, flicks its tail, glances at the camera and strolls out of frame to the right. |
| `floo` | A pinch of glittering dust falls down the chimney. The flames flare and turn emerald green for several seconds, with faint glowing figures dancing in the smoke, then return to normal orange. |
| `soot` | A sudden downdraft pushes the flames down and blows a small puff of black soot out of the fireplace. The stockings sway and their bells jingle, then everything settles. |
| `coal` | A clawed, furry hand flicks a smoking lump of coal out from behind the firewood on the left. It bounces across the hearth, rolls, and fizzles out with a wisp of smoke. |

**Persistent changes:** a missing cookie or a stolen stocking can't persist with crossfades back to the base, because the base still shows them. Either keep events self-resetting (Santa takes a cookie, then a second clip shows him restocking), or accept that the base restores the scene. The prompts above are written so most events end where they started.

Tips:

- Generate 3–6 takes per event and keep the best. Reject any take where the camera drifts, the exposure shifts or the stockings change.
- If a generator can't hold the end frame, trim the clip and lengthen `fadeOut` to 1–1.5 s.
- Characters must enter from outside the frame or from behind something, and leave the same way. Nothing should pop in.

## 4. Encode

H.264 MP4 plays everywhere. Strip the audio unless you set `"audio": true`.

```bash
ffmpeg -i in.mov -c:v libx264 -crf 19 -preset slow -pix_fmt yuv420p -movflags +faststart -an out.mp4
```

Size budget: 4K at CRF 19 runs about 25–40 MB per minute. GitHub Pages rejects files over 100 MB and dislikes repositories over 1 GB. For Pages, use 1440p:

```bash
ffmpeg -i in.mov -vf scale=2560:-2 -c:v libx264 -crf 20 -preset slow -pix_fmt yuv420p -movflags +faststart -an out.mp4
```

Alternatively, host 4K files on a CDN and put absolute URLs in the manifest. The CDN must send CORS headers, or the audio-intensity tracking falls back to neutral.

**Optional overlay clips** (`"mode": "overlay"`) are videos with transparency, played on top of the running base. They're useful for small foreground actions such as the cat. They need VP9-with-alpha WebM for Chrome, Edge and Firefox. Add HEVC-with-alpha `.mov` as `srcAlt` for Safari:

```bash
ffmpeg -i cat_prores4444.mov -c:v libvpx-vp9 -pix_fmt yuva420p -b:v 4M -auto-alt-ref 0 cat.webm
```

## 5. Write `public/footage/manifest.json`

```json
{
  "crossfade": 1.2,
  "fireRect": [0.33, 0.45, 0.67, 0.85],
  "base": [
    { "src": "base-1.mp4" },
    { "src": "base-2.mp4" }
  ],
  "events": [
    { "id": "presentSafe", "label": "Chimney present (safe)", "src": "present-safe.mp4",
      "cues": [{ "t": 0.2, "sfx": "sleighBells" }, { "t": 2.1, "sfx": "thud", "x": 0.2, "strength": 0.8 }, { "t": 2.9, "sfx": "thud", "x": 0.6, "strength": 0.4 }] },
    { "id": "presentBurn", "label": "Chimney present (incinerated)", "src": "present-burn.mp4",
      "cues": [{ "t": 1.8, "sfx": "thud", "strength": 0.6 }, { "t": 2.6, "sfx": "ignite" }, { "t": 4.0, "sfx": "crinkle", "strength": 0.8 }] },
    { "id": "cookieHeist", "label": "Santa's cookie heist", "src": "cookie-heist.mp4",
      "cues": [{ "t": 4.1, "sfx": "clack", "x": 0.6, "strength": 0.4 }, { "t": 6.5, "sfx": "crunch", "x": 0.9 }] },
    { "id": "krampusLurk", "label": "Krampus lurks", "src": "krampus-tap.mp4",
      "cues": [{ "t": 0.5, "sfx": "chains", "x": -0.7, "strength": 0.4 }, { "t": 3.8, "sfx": "tap", "x": -0.6 }, { "t": 4.2, "sfx": "tap", "x": -0.6 }, { "t": 4.6, "sfx": "tap", "x": -0.6 }, { "t": 5.4, "sfx": "chuckle", "x": -0.7 }] },
    { "id": "cat", "label": "Ginger tabby cameo", "src": "cat.mp4", "weight": 0.6,
      "cues": [{ "t": 5.0, "sfx": "purr", "strength": 0.5 }] }
  ]
}
```

Field reference:

- `base`: one or more ambient loops. Required.
- `events[].id`: unique name. It appears in the trigger menu, and `?event=<id>` in the URL fires it on load.
- `mode`: `"full"` (default) or `"overlay"`.
- `fadeIn` / `fadeOut`: dissolve lengths in seconds. Defaults are 0.6 / 0.8 for full clips and 0.25 / 0.25 for overlays.
- `weight`: relative likelihood of the event being picked at random. Default 1.
- `audio`: `true` plays the clip's own soundtrack, which follows the volume slider.
- `cues`: `t` is seconds into the clip, `x` is horizontal position from -1 (left) to 1 (right), and `strength` runs 0–1. The available `sfx` names are `thud roofThump sleighBells crinkle ignite chuckle chains tap crunch slap whoosh magic jingle fwump clack sizzle purr scrape gust pop`.
- `fireRect`: where the flames are in the frame, as `[x0, y0, x1, y1]` with 0–1 coordinates. The roar and crackle follow the brightness of this region.

To find cue times, scrub the clip in any player and note the second a hand touches something.

## 6. Preview and publish

```bash
npm run dev                # http://localhost:3000, triggers in the panel
npm run export:site        # static copy into ../yule-log (footage included)
```
