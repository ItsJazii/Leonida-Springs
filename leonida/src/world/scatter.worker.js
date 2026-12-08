// background worker for the load's scatter jobs (scatter.js): one job per worker, the result goes back without copying
import { runInWorker } from './scatter.js';
self.onmessage = (e) => { try { const { result, transfer } = runInWorker(e.data.job); self.postMessage({ result }, transfer); } catch (err) { self.postMessage({ error: String(err && err.message || err) }); } };
