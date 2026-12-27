# Working on Animated Scenes

Read [Interactive Scene Design Pattern](Interactive-Scene-Design-Pattern.md) before building or extending a scene. Its [implementation guide](Interactive-Scene-Design-Pattern.md#build-with-the-rood-hill-systems) maps the reference code to new settings.

- Start with the requested place, mood and discovery. Pick systems that help tell that story. Rood Hill’s horror theme, timing, scale and weather are specific to that scene.
- For a new gallery entry, use a separate HTML file and thumbnail. Add a card to [index.html](index.html). Keep existing scene URLs working. The current [manifest](manifest.webmanifest) launches Rood Hill.
- Look up functions by name in [rood-hill-cemetery.html](rood-hill-cemetery.html). It contains large embedded assets. Keep edits targeted and avoid reformatting generated data.
- [tools/stonework.mjs](tools/stonework.mjs) targets Rood Hill only. Give new scenes their own generator target and check command. Keep the browser experience independent of the modeling tools.
- Verify the visitor route, event timing, accessibility settings and supported renderers. Record what ran, any untested paths and how to launch the result. Use the guide’s [review checklist](Interactive-Scene-Design-Pattern.md#review-before-calling-the-scene-finished).
