# Leonida Springs

A playable boat ride through a Florida spring, built in the browser with three.js. It is a fan recreation of a nine-minute boating clip from GTA 6 footage: the same river, the same route and set pieces in the same order, with a mode that replays the clip's run on its own clock.

Made with [Devin](https://devin.ai) running Fable 5.2, [Tripo](https://www.tripo3d.ai) for the 3D models and Blender for the plant textures and model preparation.

![The oak run at the start of the ride](docs/oak-run.jpg)

| | |
|---|---|
| ![Open reach with the covered dock](docs/open-reach.jpg) | ![The lagoon](docs/lagoon.jpg) |
| ![The river south of the lagoon](docs/river.jpg) | ![Banks seen from the boat](docs/banks.jpg) |

## Run it

You need Node 20.19 or newer.

```
cd leonida
npm install
npm run dev
```

Then open http://127.0.0.1:5210. A desktop GPU is recommended: the scene is several million triangles a frame.

| Key | What it does |
|---|---|
| `W` `S` | Throttle forward / back |
| `A` `D` | Steer |
| `Shift` | Full power |
| Mouse drag, wheel | Look around, zoom |
| `T` | Watch the reference run (autopilot on the clip's timing and camera) |
| `L` | Time of day: day, golden hour, dusk, night |
| `F` | Frame-rate read-out |
| `R` `M` `H` | Restart, mute, hide the tips |

Address options: `?demo` starts the reference run, `?tod=night` (or `golden`, `dusk`) starts at that hour, `?fps` shows the frame rate.

## What is in it

- **One river, 1.9 km long.** Oak run, pavilion bridge, covered dock, manatee flats, algae channel, footbridge, cove, lagoon with cabins and a tower, gazebo channel, pine island, stilt boathouse, limestone ledges, road bridge and the brown marsh river with a power line. The reference run takes 436 seconds.
- **Water you can see through.** The bed is drawn first, then refracted, tinted and dimmed by the depth of water over it, with a planar reflection, a wake behind the boat, caustics on the bed and tannin-brown water in the marsh.
- **Trees grown in the browser.** 49 tree and shrub models (live oak, laurel oak, bald cypress, pine, cabbage palm, wax myrtle, saw palmetto, saplings) are grown from seeds when the game loads, in about a second. Around 20,000 plants are placed; each is a full 3D model near the boat, a reduced one further off and a picture of itself in the distance, baked from the same geometry at load.
- **18 Tripo models.** The boat, outboard motor, the rigged and animated driver, the pontoon tour boat, cabin, tower, gazebo, road bridge, covered dock, dock shelter, boathouse, hut, pier, heron, manatee, turtle, bass and limestone rock.
- **Life.** Manatees that surface to breathe, fish schools, turtles, coots, egrets, birds overhead, tourists on the bridge and the tour boats.
- **Four times of day.** The sun or moon, sky, haze, ambient light, water and grade all change together.
- **Sound made in code.** The engine, water, birds and insects are synthesised by `tools/audio/synth.py`; there are no recorded samples.

![Day, golden hour, dusk and night](docs/time-of-day.jpg)

## How it was made

The whole thing was built by an AI coding agent (Devin on Fable 5.2) working from the footage, over about nine days of sessions with a person reviewing the result and saying what looked wrong.

1. **Study the footage.** A frame was pulled every few seconds and logged: what appears, in what order, where the camera is.
2. **Recover the map.** The clip has a GTA-style minimap in the corner. `tools/mapper.py` and `tools/mapper2.py` read the "N" badge for the camera bearing, register the minimap frames against each other and rebuild the river's shape and the boat's track in metres. The world is laid out on that map (`leonida/src/world/layout.js`).
3. **Generate the hero models with Tripo.** The boat, motor and driver were made from cleaned-up crops of the footage (image to 3D), then the driver was rigged and given idle, walk and dive clips by Tripo. Buildings, animals and the tour boat followed; the bridge, docks, huts and pier came later from text prompts. Models were decimated and given 1-2K textures in Blender (`tools/bl/struct_prep.py`, `tools/bl/model_inspect.py`).
4. **Make the plants.** Twig, frond, moss, fern and grass geometry was modelled and rendered to texture atlases in headless Blender (`tools/bl/atlas.py`). Trees were first generated in Blender too (`tools/bl/trees.py`); that generator was later ported to JavaScript so the game grows them itself (`leonida/src/world/treegen.js`).
5. **Write the rest in code.** Terrain and riverbed, water, lighting, the boat's physics, the camera, the minimap, wildlife and sound.
6. **Compare, fix the biggest difference, repeat.** `leonida/tools/run.mjs` drives the autopilot and captures the game at given seconds of the run; the frames were put side by side with the footage at the same seconds, and measured (brightness percentiles, mean colour, foliage tones). Most of the project was this loop.

![The boat, driver and motor as Tripo made them, rendered in Blender](docs/tripo-boat-driver-motor.jpg)

![Structures generated with Tripo](docs/tripo-structures.jpg)

![The same structures in the game](docs/structures.jpg)

### Things that went wrong on the way

- **Leaf colour fitted to numbers.** Leaves were tuned to match colour statistics measured on the footage, but those "leaf" pixels included bright sky showing through the crowns. Every tree drifted to pale grey. The fix was a new leaf lighting model judged by eye in side-by-side crops, with the numbers kept only as a sanity check.
- **Flat forest pictures.** Gaps in the forest were first closed with flat pictures of trees behind the bank. They read as walls from the boat. They were all removed; the forest is closed by real young trees, palms and bushes.
- **Black shade.** Nothing bounced light up from the ground and water, so the underside of the bridge and the shaded side of huts came out black. The ambient light now includes that bounce, and the Tripo textures were brought up to the brightness of real concrete and weathered wood, measured against the footage.
- **A 44-second blank screen.** Loading froze on the first frame while the browser compiled about 80 shaders one after another. They are now compiled in the background before the first frame, the plant scattering and the minimap run on other CPU cores, and every model starts loading at once. Loading takes about 20 seconds behind a loading screen, and the frames are identical to the pixel.
- **Frame rate without cutting quality.** Speed came only from not drawing what cannot be seen (plants behind the camera, shadows that cannot reach the view). Each change was checked by comparing frames pixel by pixel before and after, along the whole route (`leonida/tools/sweep.mjs`, `still.mjs`).

## What still differs from the footage

- The trees are closer in shape than they were, but the footage's crowns are finer, and tree-by-tree placement is not copied.
- The road bridge has round columns; the footage has square pier frames and grassy embankments.
- The pavilion bridge, the arched footbridge, the stilt gazebo and the plain docks are still built from boxes in code, not Tripo models.
- Seen from above, the water is greener and shows less sandy bed than the footage.
- It is heavy: 2-8 million triangles a frame depending on the view.

## Repository layout

```
leonida/                the game (Vite project)
  src/main.js             boot, frame loop, debug API (window.__game)
  src/world/              layout, terrain, water, sky, time of day, trees, plants, structures, wildlife
  src/boat/               boat physics, helm, driver animation
  src/game/               controls, HUD and minimap, autopilot timeline, audio
  src/engine/pipeline.js  render passes: reflection, scene, water, bloom, tone map and grade
  public/                 models (GLB), textures, HDRI sky, audio
  tools/                  capture and measurement tools (Playwright + Python)
  AGENTS.md               working notes: how each system is built and how to check it
tools/                  asset pipeline
  bl/                     Blender scripts: plant atlases, plank textures, model preparation, studio renders
  audio/synth.py          every sound, synthesised with numpy
  mapper.py, mapper2.py   rebuild the map and the boat's track from the footage's minimap
docs/                   pictures for this page
```

Not in the repository: the footage itself and frames cut from it, the original 1.4-million-triangle Tripo downloads, and the earlier Blender-built tree files that the game no longer loads. The comparison tools in `leonida/tools` that mention `../artifacts/ref_a` expect your own reference frames there.

### Useful tools

Run these from `leonida/` with the dev server up.

| Command | What it shows |
|---|---|
| `node tools/lap.mjs` | The full reference run, with any page errors |
| `node tools/run.mjs <tag> 12,40,112` | Screenshots at those seconds of the run, in `shots/<tag>/` |
| `node tools/banks.mjs <tag> [hour]` | Twelve views of the banks, boat side-on to the shore |
| `node tools/todshots.mjs <tag> 12,112,268` | The four hours at those seconds |
| `node tools/budget.mjs "<x> <z> <yaw>"` | Triangles and draw calls by kind of object |
| `node tools/sweep.mjs` | Checks along the route that culling changes no pixel |
| `node tools/assets.mjs` | Which files in `public/` the game loads |
| `node tools/boottime.mjs` | How long the load takes, stage by stage |

## Credits and licences

- **Code:** MIT, see [LICENSE](LICENSE).
- **Models:** generated with [Tripo](https://www.tripo3d.ai) for this project. Rocks, the dead trunk and branches under `public/models/env/` are from [Poly Haven](https://polyhaven.com) (CC0).
- **Sky and ground textures:** [Poly Haven](https://polyhaven.com) (CC0): the `kloofendal_48d_partly_cloudy_puresky` HDRI, and the sand, forest-floor, grass and bark textures.
- **Plant atlases, plank textures, sounds:** made for this project with the scripts in `tools/`.
- **Engine:** [three.js](https://threejs.org), built with [Vite](https://vite.dev).

This is a fan project. It is not affiliated with or endorsed by Rockstar Games or Take-Two Interactive, and it contains no assets or footage from their games.
