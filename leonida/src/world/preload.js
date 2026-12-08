// Models start loading (download, parse, texture decoding in the background) the moment the page opens, while the main thread is busy building the world.
// Whoever needs a model later asks glb(url) and gets the load that is already under way.
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
const loader = new GLTFLoader(), queue = new Map();
export const MODELS = ['boat-hull', 'boat-hull', 'outboard-motor', 'driver-anim', 'lakeside-cabin', 'gondola-tower', 'boardwalk-gazebo', 'great-blue-heron', 'limestone-rock', 'pontoon',
  'road-bridge', 'covered-dock', 'stilt-boathouse', 'dock-shelter', 'lakeside-hut', 'pier-segment',
  'env/rock_moss_set_01', 'env/dead_tree_trunk', 'env/dry_branches_medium_01', 'env/coast_land_rocks_02', 'env/coast_land_rocks_03', 'env/turtle_lo', 'env/bass_lo', 'env/manatee_lo'].map((n) => `/models/${n}.glb`);
export function preload(urls = MODELS) { for (const u of urls) { const p = loader.loadAsync(u); p.catch(() => {}); (queue.get(u) || queue.set(u, []).get(u)).push(p); } }
/** the parsed glTF of a model: one load per call (two callers of the same file get two separate copies, as before) */
export function glb(url) { const q = queue.get(url); return q && q.length ? q.shift() : loader.loadAsync(url); }
