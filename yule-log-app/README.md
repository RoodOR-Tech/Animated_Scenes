# Yule Log — Santa & Krampus Edition

A full-screen, procedurally generated Christmas fireplace in Next.js + TypeScript. No image or audio files: every texture is painted into offscreen canvases at load, the fire is a WebGL2 shader, and all sound is synthesised with the Web Audio API.

## Run

```bash
npm install
npm run dev        # http://localhost:3000
```

`npm run build && npm start` for a production server. `npm run export:site` writes a static build to `../yule-log` (base path `/Animated_Scenes/yule-log`, override with `BASE_PATH=...`).

## Controls

Move the mouse to show the panel (it hides after 3 s): volume, crackle intensity, event frequency (Chill / Normal / Chaotic), and a trigger for any event. Keys: **M** mute, **F** fullscreen, **E** random event. Click once to enable sound (browser autoplay rules). `?event=<id>` triggers an event on load, e.g. `?event=presentBurn`.

## Architecture

| Module | Role |
| --- | --- |
| `src/engine/fireLight.ts` | Single flicker/heat model shared by shaders, sprite lighting and audio |
| `src/engine/layout.ts` | Scene geometry in "core units"; scales to any aspect ratio, extends wall/floor |
| `src/scene/textures.ts` | Procedural bakes: stone, firebrick, oak mantel, floorboards, log stack, burning logs (albedo + height/material + emissive), wrapping papers |
| `src/scene/FireShaderCanvas.ts` | WebGL2: normal-mapped lit background (5 flickering lights), domain-warped fbm flames, ember-glow logs, front tongues |
| `src/scene/HearthScene.ts` | Frame composition: 2D overlay actors lit by a fire light-map, smoke, additive glows |
| `src/scene/hands.ts`, `bodies.ts`, `cat.ts`, `props.ts`, `particles.ts` | Articulated hands, rigid-body gifts/coal with burn sequence, cat, stockings/plate/candle, particles |
| `src/audio/AudioEngine.ts` | Roar/hiss bed, crackle scheduler, chimney gusts, event SFX with panning and procedural reverb |
| `src/events/EventDirector.ts`, `events.ts` | Weighted, non-repeating, non-overlapping event scheduler and the event timelines |

Events: safe chimney gift, incinerated gift (coloured dye flames), Santa's cookie heist, Krampus lurks (taps the hearth / steals a stocking / shoves a gift into the fire), swat, ginger tabby, Floo flare, soot puff, lump of coal, plus Santa restocking cookies and rehanging a stolen stocking so the scene repairs itself.

## Known limits

- Requires WebGL2; shows a message otherwise.
- Hands, cat and gifts are 2D procedural drawings with light-map shading; they are stylised rather than photographic.
- Tested in headless Chromium with a software GL renderer; frame rate on real TVs/GPUs not measured here. Resolution is capped at 2560×1440 and drops automatically if frames run long.
