# Leonida Springs — project notes

Playable Three.js recreation of the Florida-spring boat footage in `../reference.mp4` and `../new refrence.mp4`.

## Run / build / verify
- Dev server: `npx vite --host 127.0.0.1` (port 5210, see `vite.config.js`). `?demo` starts the autopilot lap, `?shoot` is for capture tools.
- Build: `npx vite build`
- Capture fixed viewpoints: `node tools/shoot.mjs <tag> [stop,stop]` -> `shots/<tag>/`. Stops are in `tools/shoot.mjs` (`s*` = reference.mp4 seconds, `n*` = new reference seconds, `r*` = return river).
- Frame rate at six spots: `node tools/fps.mjs`. Triangle budget by object: `node tools/tris.mjs <x> <z> [yaw]`.
- Full autopilot lap: `node tools/lap.mjs`. Real session smoke test: `node tools/play.mjs`. Driver animation check: `node tools/motion.mjs`.
- Tree LOD colour match: `node tools/lodcheck.mjs <tag>` then `python tools/lodstats.py <tag>` (impostor vs LOD1 vs LOD0 mean foliage colour; keep them within a few levels).
- Water look calibration vs the 4K reference: `node tools/watercal.mjs <tag> ['{"scatter":[r,g,b],"turb":0.28}']` then `python tools/waterstats.py <tag>`. The target is CALM glassy jade water (see `../artifacts/water_study/`), not waves.
- Water motion check: `node tools/flowtest.mjs` (surface pattern shift + leaf drift speed vs the flow field).
- What costs frame time: `node tools/perf.mjs [x z yaw]`. Helm geometry map: `node tools/helm.mjs`.
- Frame-for-frame check against the long reference: `node tools/run.mjs <tag> [t1,t2,..]` runs the autopilot and captures at those run seconds, `python tools/pairs.py <tag>` pairs them with `../artifacts/ref_a/t<sec>.jpg` (extract more reference frames with ffmpeg `-ss <sec>`).
- Impostor lighting fit: `node tools/impfit.mjs --fit "<gain r,g,b, p0..p3, thr, lee0..lee2>"` (coordinate descent against LOD1 on ALL tree pixels, 5 views). `python tools/lodfair.py <tag>` is the fair version of lodstats; `lodstats.py` only compares saturated green pixels, so a grey impostor passes it.
- A/B debugging at one spot: `node tools/dbgshot.mjs <tag> "<x z yaw>" "<js A>" "<js B>"` (js sees `g`). ASCII map of water + route: `node tools/map.mjs x0 x1 z0 z1 [step]`.
- The reference run takes 436 s of game time (`lap.mjs` warps 462 s and prints position + read-out every 22 s). Stops in `shoot.mjs` downstream of the cove are STALE (v2 coordinates): use `run.mjs` + `pairs.py`.
- Evaluate an expression in the running game: `node tools/eval.mjs "<x> <z> <yaw>" "<js using g>"`.

## Sound
- All audio is synthesised offline: `python tools/audio/synth.py` -> `leonida/public/audio/` (then `ffmpeg -c:a libopus` for the two `amb_*.ogg` beds). Targets come from the reference sound track (engine firing 38 Hz idle / 116 Hz cruise / ~150 Hz flat out). Check the running graph with `node tools/audiotest.mjs`.

## World layout (v3) and the reference's map
- The reference's real map and the boat's track were reconstructed from its minimap: `python ../tools/mapper.py badge` (N badge -> camera bearing), `... metric` (frame registration),
  `python ../tools/mapper2.py` (metric track + water mosaic, scale fitted to the distance read-out). Outputs in `../artifacts/mm/`: `track_m.npy` [t, east m, south m, bearing rad, m/px, m/s],
  `metric.png`. The reference is ONE river running south (about 220 m east-west by 1250 m north-south down to the road bridge), not a loop.
- The world frame IS the true compass frame: x = east, z = south (`NORTH_DEG = 0`, `PRE_DEG = 0` in `layout.js`). Reference metres (east, south) - (164, 158) = world (x, z).
  The sun stands at compass 162, elevation 50 (`sky.js`), measured from the boat's shadow on the bed against the camera bearings.
- Geography (all in `layout.js`): oak run -> pavilion bridge -> flats (covered dock) -> algae channel -> footbridge -> cove (these are written in "v1" coordinates and go through
  `preT` / `preInv`, an identity now; the oak run has its own inner frame `runT` / `runInv`) -> `PASSAGE` -> `LAGOON` (cabins on the east shore, park + tower on the south shore,
  grassy `NPOINT`) -> `SWREACH` past the gazebo `HEADLAND` -> `BASIN` with the pine island -> `RIVER` south: lawn bank (`PLACES.lawn2`), stilt gazebo (`PLACES.stilt`), ruined
  boathouse, tree islands (`ISLES`), limestone ledges (`PLACES.ledge`), road bridge (`PLACES.bridge`), power line (`PLACES.power`), marsh. `REACH` runs down the west side of the island.
  `marshMask` (z > 925-985) turns the water brown and the sky overcast; `water.js` has the same threshold in GLSL (`marsh()`), keep them in step.
- `node tools/mapimg.mjs [m per px]` writes a plan of the world to `shots/map.ppm` and prints the route's clearance from the banks. `shore(x, z, dx, dz)` walks to the first dry point;
  `farFromWater(x, z, m)` is a cheap pre-test for scatter loops (the world is 560 x 1700 m: never loop over it with the exact SDF only).
- `ROUTE` is the line the reference's boat took (1882 m). The HUD read-out is the straight-line distance to the GPS pin `PLACES.dest` (feet under 0.1 mi), as in the reference.
- The reference run (`?demo`, key T) is on the video's clock for all 436 s: `TIMELINE` in `src/game/hud.js` (0-100 s, hand-matched: [second, metres past the pavilion bridge, camera yaw
  offset, pitch, distance, look-at lift]) then `src/game/refrun.js` (GENERATED by `python tools/refrun.py` from the minimap track: [second, x, z, camera compass bearing, pitch,
  distance, lift]; edit the `CAM` table in `refrun.py` for framing). Two tour boats meet the player at 247 s and 293 s (`loop.js`, `G.tourClock`).
- Reference frames with bearing / position / speed stamped on them: `../artifacts/ref_a/sheet_c1-3.jpg` (100-160 s), `sheet_d1-3.jpg` (164-436 s). Single frames `t<sec>.jpg`.
- Backups: `../artifacts/_src_v2/` (the looping v2 world), `../artifacts/_layout_before_relay.js`.

## Lighting and look
- Tune the look in ONE place: `G.look` in `src/main.js` (saturation, exposure, tint, contrast, haze, sky gain, bloom, lift, warm). `life.js` blends it towards the overcast marsh river.
- Check against the reference with numbers: `node tools/run.mjs <tag> 1,12,28,40,56,72,84,96` then `python tools/lightstats.py <tag>` (luminance percentiles, mean colour, saturation,
  colour per tonal band, share of open sky, reference vs game). `node tools/lookfit.mjs '<json array of partial looks>'` tries several looks in one run.
  Last check (14 frames, 1-408 s, v6 trees): reference p10/50/90 = 34/85/167, rgb 88,97,73, sat 0.37; game 33/81/158, rgb 82,92,69, sat 0.43 (then exposure 1.16 -> 1.2, sat 1.0 -> 0.96).
- `src/world/canopy.js`: crown-cover map built from every placed tree; every MeshStandardMaterial is patched (`sweepCanopy`) so sky light fades under the trees (deep shade under oaks).
- Leaves glow when the sun shines through them only where the shadow map says the sun reaches them (`sunLit` in `flora.js` / `groundcover.js`).
- Banks are open woodland (`OPEN` zones in `vegetation.js`: wider tree spacing, no 26 m wall strips), so sky and sun get through as in the reference.
- `LEAF` colours in `flora.js` differ from `GAME` in `tools/bl/trees.py` on purpose; the impostor gain absorbs the difference. After changing either, refit with `impfit.mjs --fit`.
- FOLIAGE TARGET, measured on the reference's foliage pixels near and far: olive-khaki, r = g at every tone, b/g 0.6-0.68 in the shade and 0.66-0.79 in the sun. Not lime green.
  `node tools/farfit.mjs <tag> <second> <y0> <y1> '<json>'` prints the same numbers for a band of a game frame and lets you try `LOD.imp.far` / `form` / `imp` / look settings.
  Far shore at 112 s (y 215-345): reference dark 41,41,28 | mid 69,66,42 | lit 108,103,68 | top 147,141,108.
- Far trees: a crown shades its own lee side (`leeK` in `flora.js`; on impostors the sun comes through only where the crown is thin, `LOD.imp.form` adds sun on the tops of
  leaf masses), cards boost alpha with the mip level so far crowns stay full, and every shore seen across open water gets a forest-wall strip + a thicket band + dense planting
  (`pre(x, z)` in `vegetation.js` keeps the open woodland only before the cove). Far tree line is 16-20 m tall as in the reference (tower = 41 m).
- Sky: `skyGain` 1.0 (higher washes the sky out by 30-40 levels), light veil only; the long reference's sky is blue with bright cumulus.

## Trees (v6): grown in the browser, one lighting model  (READ THIS FIRST, it supersedes the fitting notes further down)
- `src/world/treegen.js` grows every tree at boot from a seed (42 models in about 0.3 s): `SPECIES` maps a name to a recipe (`liveOak`, `laurel`, `cypress`, `pine`,
  `palm`, `shrub`, `palmetto`, `snag` with a seed and a few parameters). A new line in `SPECIES` is a new, different tree; list it in `ALT` under a hand-placed sibling
  and scattered trees start turning into it (chosen by position, so the layout's random sequence is untouched). No GLB files are loaded for trees any more.
- Each model has LOD0, LOD1 (`keep1` = share of leaf cards kept) and an impostor that `bakeImpostor` renders from the LOD0 geometry at boot (albedo + crown normals,
  leaf / wood flag in the normal's alpha). So the far tree has the near tree's shape and albedo by construction: NO impostor fitting for trees.
- ONE lighting model for leaves, `FOLIAGE_GLSL` in `vegetation.js` (`foliageSun`, `foliageSky`), used by the 3D leaf cards (`flora.js`) and the baked impostors
  (`cardMaterial`, `baked` branch): sun side reflects with a soft terminator, lee side shows light through the leaves, sky light is filtered olive.
  Dials: `LOD.fol` = leak / glow / amb / scatter / sheen (live at `g.flora.LOD.fol`), `LOD.imp.self` = [constant self-shadow of impostors and of 3D trees beyond the
  shadow map, the same at the foot of the tree]. Leaf albedo = atlas x `LEAF[atlas].color` in `treegen.js` (bark: `BARK`).
- What went wrong before (do not repeat): leaf colour was fitted to tonal statistics of reference frames. Those "foliage" pixels include bright sky seen through the
  crowns, so the fit pulled the leaves to pale khaki and flattened every crown. Judge trees by eye in side-by-side crops; use the numbers only as a sanity check.
- Check: `node tools/run.mjs <tag> 1,12,28,40,...` + `python tools/pairs.py <tag> 480`; foliage tones of one frame against a reference frame:
  `python tools/foltone2.py <ref.jpg> <x0,y0,x1,y1 ref> <x0,y0,x1,y1 game> <shot..>`. Try dials live: `node tools/farfit.mjs <tag> <sec> <y0> <y1> '[{"js":"g.flora.LOD.fol.leak.value=0.5"}]'`.
- NO FLAT FOREST PICTURES. The user rejected them outright ("fake walls"): forest-wall strips, the far ring, the dark backdrop band, far-only "fill" crowns and
  billboard-only bushes are all gone. Do not bring any of them back. A forest is closed by real plants:
  the under-layer (`vegetation.js` step 4: `sapling_*`, `palmlet_*`, wax myrtle; a jittered grid in three bands from the water's edge to 64 m back, thinned in open
  country and in the open woodland before the cove) and the big trees behind. Every one is 3D near the boat and its own impostor far away.
  Beyond the map there is a ground skirt (`skirt`, y 2.3) with a 46 m belt of the same trees as per-tree impostors (`vegfar-*`, never 3D: no boat can get near them);
  the belt is open where the river leaves the map.
- Render distance: `LOD.bands` / `LOD.base` in `vegetation.js` (trees: full model to 56 m, reduced to 150 m, impostor beyond; under-layer and bushes 32 / 72 m). The
  sun's shadow map still covers 88 m; farther 3D trees use `LOD.imp.self` instead. `flora.js` keeps plants in a 48 m grid and only looks at the cells within reach
  (20,000+ plants). Instance caps per model: `CAP` (a full bucket drops the farthest plant and logs `[flora] bucket full`: raise the cap).
- Look at the banks the way a player does (boat broadside to the shore, 12 spots): `node tools/banks.mjs <tag> [hour]`, then `python tools/sheet.py <out.jpg> <cols> <width> <files..>`.
- Boot log (tree growth / bake timings, shader warnings): `node tools/bootlog.mjs`.

## Light and materials: real-life rules (v7)
- Nothing outdoors is black by day. The ambient light's lower half is light bounced up from ground and water (`GROUND_ALBEDO` in `sky.js`, the same in `timeofday.js`
  for the other hours). Without it the underside of the bridge, hull sides, the shaded side of huts came out at 2-20 of 255 where the reference has 40-60.
- Albedo of Tripo models: their textures are far darker than the real material (concrete 0.11 linear where real concrete is 0.3-0.45; weathered timber 0.06 where it is
  0.2-0.3) and partly marked metallic (a metal has no diffuse colour, so it goes black in the shade). `props.js` sets metalness 0 and multiplies the albedo per model
  (`ALBEDO`); `structures.js` `prep(..., tint)` does it for the older ones (cabin, tower, gazebo). Check against the reference, not by taste: bridge fascia in shade at
  404 s is 59,54,45 in the reference (`python` on `../artifacts/ref_a/t404.jpg`, rows 266-274, x 600-760).
- `material.envMapIntensity` does NOTHING here (three r184 uses `scene.environmentIntensity` for `scene.environment`).
- Every vegetation card is a baked impostor of one real tree, lit by `FOLIAGE_GLSL`.
- Haze per hour (`fogK` in `TIMES`): thick haze at dusk / night turns far trees pale pink / grey, because the haze colour is the bright horizon. Keep it low there.
- Water: the hull mask only cuts the water where the thing seen through the surface is the boat itself (`water.js`); under a lifted bow the water stays (no bright hole).

## Tripo structures (v7)
- `src/world/props.js` `loadProp(name)` -> `{ size, make({ x, y, z } metres, tint) }` (model re-centred, feet at y = 0; copies share geometry and textures).
  Models: road-bridge, covered-dock, stilt-boathouse (placed in `loop.js`), dock-shelter, lakeside-hut, pier-segment (`structures.js`). Originals in
  `../artifacts/tripo_models/<name>/model.glb` (1.4 M triangles each); game versions made by `BL -b -P ../tools/bl/struct_prep.py -- <src> <out> <tris> [tex px]`.
- Anything standing in water gets timber piles down to the bed under it (`kit.pile`): Tripo's legs are short and would end in mid-water.
- Road bridge = modules of 30.8 m butted across the river, each pushed 1.2 m into its neighbour (one deck end is cut on a slant), columns 2.35 m into the water;
  the boat's line passes through the widest gap. `layout.js` `hutSpots()` is shared by `structures.js` and the tree clearings in `vegetation.js`.
- Views of every structure: `node tools/structshots.mjs <tag> [hour] [views] [js]`; four views round any point: `node tools/orbit.mjs <tag> "<x> <z>" [dist] [height] [hideVeg]`.
  Where things stand: `g.spots`. Geometry of a GLB without opening it: `python ../artifacts/_glbdeck.py <file.glb>` (deck heights, feet), `_glbinfo.py` (profile).
- A `//` comment inside a one-line `return [...]` patch comments out the rest of the line: check `node --check` AND that the page boots (`node tools/err.mjs`) after every patch.

## Frame rate: speed without touching the picture (v9)
- The user's rule: NO quality cuts (no lower resolution, MSAA, LOD distances, shadow size). Speed comes only from not drawing what cannot be seen, and every such
  change is proven invisible: `node tools/still.mjs <tag>` (6 deterministic stills) + `python tools/stilldiff.py <tagA> <tagB>` must report max 0, and
  `node tools/sweep.mjs [step m] [hour]` (the whole route, 4 camera directions, culled vs everything drawn at the same instant) must report 0 differing views.
- What is in (`flora.js`): each model + level has ONE instance buffer shared by its bark / leaf / moss meshes, rewritten before every frame (`G.onPreRender`):
  [in view and in the sun's shadow box] [in view only] [out of view, but its shadow reaches the view]. Picture passes draw the first two groups, the shadow pass all
  three (`onBeforeShadow` swaps `count`). "In view" = the plant's sphere against the camera frustum, or its mirror image (water reflection). `g.flora.cullOff = true`
  draws everything as before; `g.flora.drawn()` gives the counts. Also: terrain in 3 x 14 tiles, timber merged per 64 m cell, bed props in 220 m cells, fish only
  near the boat and on layer 1, manatees / turtles frustum-culled, far impostors out of the shadow pass while the sun is above ~36 degrees, sky drawn last, boat first.
- Tried and REJECTED by the sweep (each changed pixels somewhere): distance cut-offs for structures (seen from 600+ m down straight reaches), for things on the bed,
  and for ground tiles in the reflection pass. Do not re-add them without a sweep that reports 0.
- Result: 9.0 / 8.1 / 8.0 / 6.7 / 6.6 / 3.5 M triangles per frame at the six stills -> 3.9 / 3.5 / 5.1 / 2.7 / 2.1 / 2.2 M, same pixels. Day sweep: 152 views, 0 differ.
  Golden hour: 1 pixel in 60 views differs by 20/765 (cause not found; margins are not it). Draw calls are still about 1,000 a frame (CPU side).
- Where the rest goes: `node tools/budget.mjs "<x> <z> <yaw>"` (triangles and draw calls by kind of object), `node tools/prof.mjs` (JS time per step callback and per
  render pass). Heaviest spot is the start of the oak run: structures 2.0 M (every Tripo building down the map is inside the camera's cone), trees 2.1 M, terrain 1.1 M.
  The honest next step for structures is far LODs (decimated copies), not a distance cut.
- Which files under `public/` the game really loads (a whole run, four hours, sound on): `node tools/assets.mjs`. The repo's `.gitignore` leaves out the ones it does not.
- `tools/tris.mjs` over-counts shared-buffer meshes (it ignores draw ranges); use `budget.mjs`.
- Frame-rate read-out in the game: key F (or `?fps`). The game renders once per display refresh, so it cannot exceed the screen's refresh rate.
- Measuring fps: check the machine first (`nvidia-smi`, and the process list). Other programs using the CPU or GPU, or a second tab with the game open, make every
  reading low whatever the scene (7-48 fps was seen that way). Compare inside ONE session instead
  (`node tools/abfps.mjs "<x> <z> <yaw>" "<js A>" "<js B>"`).

## Load time (v10): 44 s -> about 20 s, same pixels
- Measure: `node tools/boottime.mjs [port]` (prints the game's own `[load]` line: milliseconds per stage, the first frames, shader programs compiled ahead).
  `node tools/bootprof.mjs` = CPU profile of the load by function; `node tools/texprof.mjs` = texture uploads by size; `node tools/loadshot.mjs <tag>` = the loading screen.
  `G.goTo` existing does NOT mean the game is loaded: tools wait for `window.__game.loaded` (set after the fourth frame).
- Loading screen: plain HTML + CSS in `index.html`, so it shows before any script runs. The bar is a CSS transition on `transform`, which keeps moving while the
  main thread is busy; its duration is the last load's time on this machine (`localStorage['leonida.load']`). `stage(text)` in `main.js` names the step.
- Where the 44 s went, and what was done (every step checked with `still.mjs` + `stilldiff.py`: max 0):
  1. First frame 21 s: three compiled ~80 shader programs synchronously. Now `pipe.precompile()` compiles them before the first frame with
     `renderer.compileAsync` (the driver works in parallel, the page stays live), one group per pass under that pass's own state: main + reflection
     (they share programs now: the main pass carries a clipping plane that cuts nothing, `noClip`), the water composite, and the shadow pass (stand-in meshes
     with the depth material set up as `WebGLShadowMap.getDepthMaterial` does). 52 programs, 47 ready ahead.
     `shadowMap.type` must be `PCFShadowMap`: three r184 swaps `PCFSoftShadowMap` for it on the first frame, which made every precompiled program useless.
  2. Scatter loops on the main thread 9 s: minimap pixels, ground cover and eelgrass now run in three workers from the first moment
     (`src/world/scatter.js` holds the loops, moved verbatim with their seeds; `scatter.worker.js`; the same functions run on the main thread if a worker fails).
     Items come back as Float64Array (not Float32: the instance matrices must come out bit-identical). `zoneOf` moved to `layout.js` for this.
  3. Models loaded one stage at a time: `src/world/preload.js` starts all 24 GLB loads when the page opens; call sites ask `glb(url)`.
- What is left (about 20 s): first frame ~8 s, of which ~6 s is sending textures to the graphics card (34 uploads of 4096 x 4096 from the Tripo models are 4.4 s),
  terrain 2.5 s, vegetation 2.4 s, sky 1.5-3 s, shader wait 1.8 s. Tried and dropped: uploading textures during the shader wait (it also uploaded textures the
  first frame never needs, and came out slower). Smaller textures or GPU-compressed ones would cut it, but they change pixels: not without the user's say-so.
- While the user has the game open in a browser, every edit under `src/` reloads their tab, which then loads for 20 s on the same GPU: wait ~40 s before timing.

## Time of day
- `src/world/timeofday.js`: `TIMES` = day / golden / dusk / night (sun or moon direction, colour, strength, sky gradient, cloud colour, haze, water light, grade
  multipliers, boat lamp). `g.time.apply('night')`, key `L`, the pill above the tips, or `?tod=golden` in the URL.
- Every custom shader reads the sun from ONE direction vector (`sky.sunDir`) and ONE radiance vector (`sky.sunRad`); never copy them into a new vector.
  The water body and foam are scaled by `uLight`; ambient light is rebuilt per hour from the sky gradient (`envOf`); the crown shade on the water is re-baked (`G.bakeWaterShade`).
- The grade applies contrast in display space, which crushes everything under ~7% to black: dark hours need `contrast` below 1 and a little `lift` (see night).
- Night must be DARK (the user rejected a bright night as "too white"): on screen the sky is about 19,24,36, trees 26,31,26, water 22,32,31, the hull about 115.
  Do not raise exposure to "see more": that turns night into a pale foggy day. Shade is kept readable with `env` (ambient gain) and `lift`, not exposure.
- Check all four at several moments of the run: `node tools/todshots.mjs <tag> 12,112,268` -> `shots/<tag>/<hour>_t<sec>.png`.

## Trees and foliage: older notes (the tone targets still hold; `LOD.imp` gain / p / thr / lee / far / form, `LOD.khaki`, `impfit.mjs` now only affect the photographic cut-outs `forestwall_*`, `understory`, `wall_*`)
- Target, measured on the reference's foliage pixels with `python tools/foltone.py <tag> [t,..]` (frames from `run.mjs`): near trees at 12 s
  dark 35,36,12 | mid 82,82,47 | lit 134,134,99 | top 168,168,132; far shore at 112 s dark 41,41,28 | mid 70,67,42 | lit 108,103,68 | top 148,142,109.
  So: r = g at every tone, shade saturated olive, sun-lit leaves pale khaki, bright and airy. Never a dark heavy mass, never lime green.
- 3D leaves (`flora.js`, uniforms in `LOOK`, live at `g.flora.LOOK`): the shadow map alone turns the inside of a crown black, so sunlight `leak`s into shaded leaves, back-lit
  leaves `glow`, green light `scatter`s inside the crown, sky light is multiplied by `amb`. Front-lit leaves get a pale sheen and are pulled to khaki, shade to olive
  (`LOD.khaki` = [lit, shade], shared with the impostors). Leaked / transmitted light is added AFTER the khaki pull so it keeps its colour.
- Impostors (`vegetation.js` `LOD.imp`): fitted to the 3D trees with the far look off (`node tools/impfit.mjs --fit "<11 numbers>"`, ~9 min; write BEST into `LOD.imp`).
  The far look (`imp.far` = [khaki pull, sun, sky light, wood], `imp.form`) fades in over `imp.range` (80-200 m) and also fades the light that comes through a crown.
  Photographic cut-outs (`forestwall_*`, `understory`) are much lighter than the Blender bakes: they are graded down in `WGRADE` and get `veil: 0.15`.
  After ANY change to leaf colour or `LOD.khaki`: refit, then check the far shore with `node tools/farfit.mjs <tag> 112 215 335 '[{}]'`.
- `tools/farfit.mjs <tag> <sec> <y0> <y1> '<json>' [x0 x1]` tries settings live at one moment of the run and prints foliage tones:
  `{far:[4], form:[2], range:[2], imp:[11], look:{..}, flora:{leak,scatter,amb,glow,khaki:[2],bark:[2]}, canopy:[4], force:'lod1'|'imp'|null}`.
- NEVER edit files under `src/` while `impfit.mjs`, `lookfit.mjs`, `farfit.mjs` or `run.mjs` is running: Vite reloads the page and the run is ruined.
- Grade: `G.look.hides` (pipeline `uHiDes`) takes colour out of the highlights, as film does. Whole-frame targets over 1-96 s: p10/50/90 = 32/79/154, mean rgb 81,91,65.
- Lagoon (reference 104-118 s): cabins on the east shore (z 40/62/84), 30 m tower at x 88 on the south shore, dark dock shelters along the SE shore, far shore = bushy
  laurels and oaks with cabbage palms poking through (`MIX.park`), a grassy tuft with one tall cypress beside the route at the cove mouth (`TUFT`, `PLACES.cypressPoint`).
- Sound: master `LEVEL` 0.55 in `game/audio.js` (the first mix was too loud); coot calls and fish splashes are rare (`life.js`).
- Tree models: see "Trees (v6)" above. The GLBs in `public/models/trees/` and the tree PNGs in `public/tex/veg/` (oak_a.png ...) are no longer loaded by the game;
  `../tools/bl/trees.py` is the generator the browser one was ported from (still used for the Blender showcase scene).
- Studio renders of any model: `BL -b -P tools/bl/beauty.py -- <out prefix> <model.glb> [name:azimuth:elevation,...]`. Asset showcase scene: `../artifacts/leonida_assets.blend`.

## Asset pipeline (Blender 5.2, headless; scripts in `../tools/bl/`)
(Steps 1-2, the leaf / moss / plant atlases, and step 4, the forest-wall strips, still feed the game. Step 3 and the tree part of step 5 are superseded by `treegen.js`.)
Everything green is modelled and rendered in Blender, in this order (BL = `"/c/Program Files/Blender Foundation/Blender 5.2/blender.exe"`, paths must be absolute Windows paths):
1. `BL -b -P tools/bl/atlas.py -- <artifacts/bl/atlas> [names]` — twig / frond / moss / fern / grass / pickerelweed / lily-pad geometry -> Cycles albedo + normal atlases.
2. `python tools/bl/post.py atlas` -> `leonida/public/tex/veg/a_*.png`, `atlas.json`.
3. `BL -b -P tools/bl/trees.py -- <atlas dir> <leonida/public/models/trees> <artifacts/bl/imp> [names]` — tree GLBs (LOD0 + LOD1) and their impostors.
4. `BL -b -P tools/bl/walls.py -- <same three dirs>` — forest-wall strips.
5. `python tools/bl/post.py imp` -> `leonida/public/tex/veg/<name>.png`, `meta.json`.
- Dock plank texture: `BL -b -P tools/bl/planks.py -- <artifacts/bl/tex>` then copy to `leonida/public/tex/planks_bl_*.jpg`.
- Decimate / inspect any model: `BL -b -P tools/bl/model_inspect.py -- <out.jpg> <src> [tris out.glb]`.

## Code map (`src/`)
- `world/layout.js` water SDF, bed height, vents, meadows, route. `world/terrain.js` ground + bed shader, algae mats. `world/water.js` water surface.
- `world/vegetation.js` places every plant + far impostors. `world/flora.js` near 3D trees (LOD). `world/groundcover.js` grass blades + plant cards (chunked).
- `world/underwater.js` eelgrass, bed rocks / logs, manatees, turtles, fish. `world/structures.js` + `world/loop.js` buildings, bridges, docks, tour boat.
- `world/drift.js` leaves riding the flow field (`G.water.flowAt`). `world/timber.js` dock / piling / rail / bulkhead kit (one merged mesh). `boat/boat.js` boat physics, helm fit (seat moved aft, real wheel), driver animation + hand grips. `game/hud.js` minimap, title, autopilot. `engine/pipeline.js` render passes + grade.

- `world/treegen.js` procedural trees + impostor bake. `world/timeofday.js` the four hours. `world/props.js` Tripo structures.
- `world/life.js` people, coots, egrets, birds, fish splashes, marsh weather, location label. `game/audio.js` sound engine. `world/loop.js` the reference's set pieces.

## Gotchas
- Long heredocs get cut off by the agent shell: write patch scripts to `../artifacts/_*.py` with the file tool and run them.
- The dev server does not survive a long pause: restart with `npx vite --host 127.0.0.1` before running the tools.
- Impostor cards receive no shadows: their direct specular is switched off in `vegetation.js` (it washed the whole lee side of the forest out to grey). Bark and leaf pixels are told apart by the green/red ratio of the impostor texture and get separate gains. Refit with `impfit.mjs` after regenerating trees.
- Camera: FOV 44, look-at lead 0.6 m, default distance 9.6 (`controls.js`); `CEILINGS` in `layout.js` keep it under bridges. Shoot stops still carry the older, tighter distances.
- The hull texture's slate band and red stripes are remapped to the reference's terracotta in `boat.js` (shader patch on the hull material).
- Foliage colour: `LEAF` in `src/world/flora.js` (3D trees) and `GAME` in `tools/bl/trees.py` (baked into impostors) no longer have to be equal; `LOD.imp` in `vegetation.js` is fitted to bridge them (`impfit.mjs --fit`). After regenerating trees: trees.py, walls.py, `post.py imp`, then refit.
- fps tools share the GPU with any open preview tab; close it for clean numbers.
- In shell heredocs a double backslash collapses to one: write shader strings as JS template literals, not `'...\n'`.
- Layer 1 = things under / on the water (skipped by the shadow-free reflection pass). Keep submerged props there.
- Hero assets (boat, driver, buildings, heron, manatee, turtle, bass, pontoon) are Tripo models; originals live in `../artifacts/tripo_models/`.
