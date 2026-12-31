// The tracker as last loaded, and telling the screens when it changes.
import { get } from './api.js';

export let data = { columns: [], rows: [], statuses: [] };

const changed = new Set(); // redraw after any change
const finished = new Set(); // something Claude was working on is done
export const onChange = (listener) => changed.add(listener);
export const onFinished = (listener) => finished.add(listener);
export const redraw = () => changed.forEach((listener) => listener());

export async function load() {
  data = await get('/app/api/jobs');
  redraw();
  watch();
}

export const rowById = (id) => data.rows.find((r) => r['#'] === id);

// While Claude is working, look every few seconds whether it has finished.
let watching = null;
function watch() {
  clearTimeout(watching);
  const busyNow = (d) => `${d.evaluating}|${d.writing}`;
  if (!data.evaluating?.length && !data.writing?.length) return;
  watching = setTimeout(async () => {
    try {
      const next = await get('/app/api/jobs');
      if (busyNow(next) === busyNow(data)) return watch();
      await load();
      for (const listener of finished) await listener();
    } catch {
      watch();
    }
  }, 5000);
}
