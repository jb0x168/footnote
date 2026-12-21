# Footnote

A character creator for the browser. Bodies, faces, hair, skin and clothes get the usual amount of control. Feet get everything else.

**[Try it in your browser](https://jb0x168.github.io/footnote/)**

## Run it

```bash
python3 serve.py
```

Then open <http://localhost:5196>. There is nothing to install or build. It needs a browser with WebGL 2 (current Safari, Chrome, Edge or Firefox).

## Feet

Each foot has 237 settings, and the two feet can match or differ.

- **Shape**: length, widths, arch, instep, padding, bunions, ankle bones, Achilles, tendons, and five foot types (Egyptian, Greek, Roman, Germanic, Celtic).
- **Toes**: length, width, thickness, curl, lift, angle, rotation, tip, pad and knuckle, per toe or for any group of toes, plus fan, gaps and webbing.
- **Nails**, per toe: 6 tip shapes, free edge up to 16 mm, curves, thickness, 9 finishes, 8 designs, chipping, grown-out polish, lunula, ridges, yellowing, dirt.
- **Skin**: calluses by location with build-up, yellowing and roughness, heel cracks, peeling, sole creases, print ridges, flush, veins, tan lines, dust, dirt, hair, tattoos.
- **Jewelry and pose**: anklets, toe rings, resting spread, curl, point, roll and turn.

Choosing Feet zooms in and takes the shoes off. Click a toe to edit it. "Looks" has nine starting points.

| In the 3D view | |
|---|---|
| Drag | turn |
| Right-drag or Shift-drag (two fingers on a touch screen) | pan |
| Scroll or pinch | zoom |
| Double-click the background | back to the overview |
| W S C V P F B T O K | wiggle, spread, scrunch, wave, point, flex, big toe up, tap, ankle circles, piano |
| G | grab: pull toes about with the pointer |
| 1 to 9, 0 | the ten views |
| Esc | stop |

`⌘Z` undoes, `⇧⌘Z` redoes and `⌘S` saves (Ctrl on Windows and Linux).

## Saving

**Save** keeps the character in this browser (IndexedDB); **Characters** lists them to load, duplicate, export or delete. Work in progress is also kept between visits. Browser storage goes when site data is cleared, so export a file for anything you want to keep: **Characters → Export** writes `name.footnote.json`, and dropping that file on the window loads it again. Nothing leaves your computer.

## How the skin is drawn

- Light on skin is rendered separately from its surface shine, then blurred across the skin in screen space with Burley's diffusion profile, red furthest. That is the subsurface scattering.
- A thickness value baked into every point lets light through toes, webbing and ears from behind.
- Colour comes from melanin, blood and undertone rather than a tint. Soles and palms carry less melanin.
- Pores, print ridges, creases, calluses and cracks are computed in the shader, so they stay sharp at any zoom.
- Two layers of shine (skin and oil or sweat), ambient occlusion and soft shadows. When the view is still, 64 jittered frames are averaged.
- While things move, resolution and smoothing adapt to keep the frame rate up. **Studio → Render quality** sets the ceiling.

## Code

| | |
|---|---|
| `src/schema.js` | every setting: ranges, defaults, labels, and the checks run on loaded files |
| `src/human/` | body morphs, foot shaping, nails, relief, clothes, jewelry |
| `src/render/` | materials, scattering, lighting |
| `src/engine.js` | scene, camera framing, what to rebuild when a setting changes |
| `src/ui/`, `src/main.js` | interface |
| `tests.html` | checks for saving, loading, presets and undo; open it from the running server |
| `tools/` | rebuilds `assets/` from the MakeHuman sources (Python with numpy, scipy and Pillow) |

## Credits

- Base body, morphs, skeleton, clothes, hair and skin photographs: [MakeHuman](http://www.makehumancommunity.org/) and its system asset pack, released under CC0.
- [three.js](https://threejs.org/), MIT licence, in `vendor/three` with its licence text.
