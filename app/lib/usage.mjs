// How long the app was in use, from the log of when it was opened and closed.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

const clock = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});
function berlin(ms) {
  const p = Object.fromEntries(clock.formatToParts(ms).map((x) => [x.type, x.value]));
  return { day: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}`, hour: Number(p.hour) };
}

/** Each use from open to close, newest first. `seconds` is null when the close never arrived. */
export function usageStats(root) {
  const file = path.join(root, 'data', 'app-usage.csv');
  const open = new Map(); // window id -> the session not yet closed
  const found = [];
  for (const line of (existsSync(file) ? readFileSync(file, 'utf8') : '').split('\n')) {
    const [at, event, id = ''] = line.trim().split(',');
    const ms = Date.parse(at);
    if (Number.isNaN(ms)) continue;
    if (event === 'open') {
      const session = { start: ms, end: null };
      found.push(session);
      open.set(id, session);
    } else if (event === 'close' && open.has(id)) {
      open.get(id).end = ms;
      open.delete(id);
    }
  }
  found.sort((a, b) => a.start - b.start);
  const daysByHour = Array.from({ length: 24 }, () => new Set());
  for (const { start, end } of found) {
    // Every clock hour the use touched.
    for (let t = start; ; t += 3_600_000) {
      const { day, hour } = berlin(Math.min(t, end ?? start));
      daysByHour[hour].add(day);
      if (t >= (end ?? start)) break;
    }
  }
  return {
    days: new Set(found.map((s) => berlin(s.start).day)).size,
    hours: daysByHour.map((days, hour) => ({ hour, days: days.size })).filter((h) => h.days),
    sessions: found.reverse().map(({ start, end }) => ({
      day: berlin(start).day,
      from: berlin(start).time,
      to: end === null ? null : berlin(end).time,
      seconds: end === null ? null : Math.round((end - start) / 1000),
    })),
  };
}
