// The companies and keywords career-ops' scanner reads from portals.yml.
// Edited line by line so the file's comments survive.
import { execFile } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { loadYaml } from '../../lib/yaml-document.mjs';
import { writeFileAtomic } from '../../tracker-utils.mjs';

const CODE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const run = promisify(execFile);

export class PortalProblem extends Error {}

const fileOf = (root) => path.join(root, 'portals.yml');

function read(root) {
  if (!existsSync(fileOf(root))) throw new PortalProblem('There is no portals.yml yet.');
  const text = readFileSync(fileOf(root), 'utf8');
  return { text, data: loadYaml(text) || {} };
}

function write(root, text) {
  loadYaml(text); // never leave a file that cannot be read
  writeFileAtomic(realpathSync(fileOf(root)), text);
}

export function readPortals(root) {
  const { data } = read(root);
  return {
    companies: (data.tracked_companies || []).map((c) => ({ name: String(c.name), url: String(c.careers_url || ''), enabled: c.enabled !== false }))
      .sort((a, b) => a.name.localeCompare(b.name)),
    keywords: { positive: data.title_filter?.positive || [], negative: data.title_filter?.negative || [] },
  };
}

// The lines of a top-level section, as [first line after its key, line after its end].
function section(lines, key) {
  const start = lines.findIndex((l) => l.startsWith(`${key}:`));
  if (start < 0) throw new PortalProblem(`portals.yml has no ${key} section.`);
  let end = start + 1;
  while (end < lines.length && !/^[A-Za-z_]/.test(lines[end])) end++;
  return [start + 1, end];
}

export function setEnabled(root, name, enabled) {
  const { text, data } = read(root);
  const lines = text.split('\n');
  const [from, to] = section(lines, 'tracked_companies');
  const items = [];
  for (let i = from; i < to; i++) if (/^ {2}-( |$)/.test(lines[i])) items.push(i);
  const companies = data.tracked_companies || [];
  const at = companies.findIndex((c) => String(c.name) === name);
  if (at < 0 || items.length !== companies.length) throw new PortalProblem('That company could not be changed.');
  const end = items[at + 1] ?? to;
  const own = lines.slice(items[at], end).findIndex((l) => /^ {4}enabled:/.test(l));
  if (own >= 0) lines[items[at] + own] = `    enabled: ${Boolean(enabled)}`;
  else lines.splice(items[at] + 1, 0, `    enabled: ${Boolean(enabled)}`);
  write(root, lines.join('\n'));
}

// A link to one posting becomes the link to the company's board.
export function boardUrl(input) {
  let url;
  const text = String(input || '').trim();
  try { url = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`); } catch { throw new PortalProblem('That is not a web link.'); }
  const host = url.hostname.toLowerCase();
  const parts = url.pathname.split('/').filter(Boolean);
  if (/^(jobs\.ashbyhq\.com|jobs(\.eu)?\.lever\.co|job-boards(\.eu)?\.greenhouse\.io|boards\.greenhouse\.io|(jobs|careers)\.smartrecruiters\.com)$/.test(host) && parts.length) return `https://${host}/${parts[0]}`;
  if (host === 'join.com' && parts[0] === 'companies' && parts[1]) return `https://join.com/companies/${parts[1]}`;
  if (/\.jobs\.personio\.(de|com)$/.test(host)) return `https://${host}`;
  if (/\.(careers\.hibob|teamtailor)\.com$/.test(host)) return `https://${host}/jobs`;
  return `https://${host}${url.pathname.replace(/\/$/, '')}`;
}

let providers;
async function supported(entry) {
  providers ??= await Promise.all(readdirSync(path.join(CODE, 'providers'))
    .filter((f) => f.endsWith('.mjs') && !f.startsWith('_'))
    .map(async (f) => (await import(pathToFileURL(path.join(CODE, 'providers', f)))).default));
  return providers.some((p) => { try { return Boolean(p?.detect?.(entry)); } catch { return false; } });
}

// The scanner itself, saving nothing: it fails when the board cannot be read.
const tryBoard = (root, name) => run(process.execPath, [path.join(CODE, 'scan.mjs'), '--company', name, '--dry-run', '--quiet'], {
  env: { ...process.env, CAREER_OPS_ROOT: root }, timeout: 90_000, maxBuffer: 10_000_000,
});

export async function addCompany(root, { name, url }, check = tryBoard) {
  name = String(name || '').replace(/\s+/g, ' ').trim().slice(0, 100);
  if (!name) throw new PortalProblem('Type the company name.');
  const careers = boardUrl(url);
  const { companies } = readPortals(root);
  const same = companies.find((c) => c.name.toLowerCase() === name.toLowerCase() || (c.url && boardUrlOrNone(c.url) === careers));
  if (same) throw new PortalProblem(`${same.name} is already on the list${same.enabled ? '' : ', switched off'}.`);
  if (!await supported({ name, careers_url: careers })) throw new PortalProblem('That is not a job board career-ops can read, so it was not added.');
  const before = read(root).text;
  if (!/^tracked_companies:[ \t]*$/m.test(before)) throw new PortalProblem('portals.yml has no tracked_companies list.');
  write(root, before.replace(/^tracked_companies:[ \t]*$/m, (key) => `${key}\n\n  - name: ${JSON.stringify(name)}\n    careers_url: ${JSON.stringify(careers)}\n    enabled: true`));
  try {
    await check(root, name);
  } catch {
    write(root, before);
    throw new PortalProblem('The job board could not be read, so it was not added. Check the link.');
  }
}

function boardUrlOrNone(url) {
  try { return boardUrl(url); } catch { return ''; }
}

export function setKeywords(root, keywords) {
  const lines = read(root).text.split('\n');
  for (const list of ['positive', 'negative']) {
    // Not trimmed: a trailing space is part of a keyword such as "Java ".
    const words = (keywords?.[list] || []).map(String).filter((w) => w.trim());
    if (list === 'positive' && !words.length) throw new PortalProblem('Keep at least one keyword to match.');
    const [from, to] = section(lines, 'title_filter');
    let head = -1;
    for (let i = from; i < to; i++) if (lines[i].startsWith(`  ${list}:`)) head = i;
    const items = words.map((w) => `    - ${JSON.stringify(w)}`);
    if (head < 0) { lines.splice(from, 0, `  ${list}:`, ...items); continue; }
    let end = head + 1;
    const kept = [];
    for (; end < to && !/^ {0,2}[A-Za-z_]/.test(lines[end]); end++) if (!/^\s*-/.test(lines[end])) kept.push(lines[end]);
    lines.splice(head, end - head, `  ${list}:${items.length ? '' : ' []'}`, ...items, ...kept);
  }
  write(root, lines.join('\n'));
}
