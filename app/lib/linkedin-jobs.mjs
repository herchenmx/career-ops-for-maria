// The user's saved and applied jobs from LinkedIn's data portability API, and
// which of them the tracker already has. Plain text matching only; no AI.
import { extractCellUrl } from '../../tracker-parse.mjs';

const API = 'https://api.linkedin.com/rest/memberSnapshotData';
const DOMAINS = [['JOB_APPLICATIONS', 'Application Date', true], ['SAVED_JOBS', 'Saved Date', false]];

/** "1/31/27, 9:05 PM" as 2027-01-31; '' if it is not a date. */
export function linkedinDate(text) {
  const m = String(text || '').match(/^(\d{1,2})\/(\d{1,2})\/(\d{2}),/);
  return m ? `20${m[3]}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}` : '';
}

/** The same with the time of day, to put a day's jobs in order: 2027-01-31T21:05. */
export function linkedinTime(text) {
  const m = String(text || '').match(/, (\d{1,2}):(\d\d)\s*([AP])M/);
  const day = linkedinDate(text);
  if (!day || !m) return day;
  return `${day}T${String((Number(m[1]) % 12) + (m[3] === 'P' ? 12 : 0)).padStart(2, '0')}:${m[2]}`;
}

export const jobId = (url) => String(url || '').match(/linkedin\.com\/(?:comm\/)?jobs\/view\/(?:[^/?\s)\]]*?-)?(\d+)/)?.[1] || '';

export class Rejected extends Error {}

// Every page of both lists: the API cannot filter or sort, so all of it is read.
async function readList(domain, token, request) {
  const rows = [];
  for (let start = 0; start < 500; start += 1) {
    const res = await request(`${API}?q=criteria&domain=${domain}&start=${start}&count=10`, {
      headers: { Authorization: `Bearer ${token}`, 'Linkedin-Version': '202312', 'X-Restli-Protocol-Version': '2.0.0' },
      signal: AbortSignal.timeout(30_000),
    });
    if (res.status === 404) break; // no data, or past the last page
    if (res.status === 401) throw new Rejected('LinkedIn no longer accepts the token. Use Connect LinkedIn and update LINKEDIN_KEY in Render.');
    if (!res.ok) throw new Error(`LinkedIn answered ${res.status}. Try again later.`);
    const page = await res.json();
    rows.push(...(page.elements || []).flatMap((e) => e.snapshotData || []));
    if (!page.paging?.links?.some((l) => l.rel === 'next')) break;
  }
  return rows;
}

/** One entry per LinkedIn job from `since` on; applied wins over saved, then the latest date. */
export async function fetchLinkedinJobs(token, since, request = fetch) {
  const jobs = new Map();
  let unnamed = 0;
  for (const [domain, dateKey, applied] of DOMAINS) {
    for (const row of await readList(domain, token, request)) {
      const id = jobId(row['Job Url']);
      const date = linkedinDate(row[dateKey]);
      if (!id || !date || date < since) continue;
      const known = jobs.get(id);
      if (known && (known.applied > applied || (known.applied === applied && known.at >= linkedinTime(row[dateKey])))) continue;
      jobs.set(id, { id, date, at: linkedinTime(row[dateKey]), applied, company: String(row['Company Name'] || '').trim(), role: String(row['Job Title'] || '').trim(), url: `https://www.linkedin.com/jobs/view/${id}` });
    }
  }
  const all = [...jobs.values()].filter((j) => (j.company && j.role) || !++unnamed);
  return { jobs: all.sort((a, b) => b.at.localeCompare(a.at)), unnamed };
}

const LEGAL = new Set(['gmbh', 'mbh', 'ag', 'se', 'kg', 'co', 'inc', 'ltd', 'llc', 'bv', 'sa', 'ug', 'plc', 'the']);
const SHORT = { sr: 'senior', snr: 'senior', jr: 'junior', pm: 'product manager', po: 'product owner' };
const words = (text) => String(text || '').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()
  .replace(/[^\p{L}\p{N}]+/gu, ' ').trim().split(' ').filter(Boolean);
const companyKey = (name) => words(name).filter((w) => !LEGAL.has(w)).join(' ');
const titleWords = (role) => words(String(role || '').replace(/\([^)]*\)/g, ' ')).flatMap((w) => (SHORT[w] || w).split(' '));

// Shared words as a share of all words in either title.
function alike(a, b) {
  const one = new Set(a);
  const two = new Set(b);
  const shared = [...one].filter((w) => two.has(w)).length;
  return shared / (one.size + two.size - shared || 1);
}

/**
 * Splits jobs into new ones and ones the tracker possibly has (with that row).
 * Jobs with a link already in the tracker, or answered before, are left out.
 */
export function compare(jobs, rows, { same = [], skipped = [] } = {}) {
  const linked = new Set(rows.map((r) => jobId(extractCellUrl(r.URL || ''))).filter(Boolean));
  const answered = new Set([...same, ...skipped]);
  const fresh = [];
  const possible = [];
  let already = 0;
  let hidden = 0; // of those, the ones hidden by an answer, which can be undone
  for (const job of jobs) {
    if (linked.has(job.id)) { already += 1; continue; }
    if (answered.has(job.id)) { hidden += 1; continue; }
    const company = companyKey(job.company);
    const title = titleWords(job.role);
    const best = rows.filter((r) => companyKey(r.Company) === company)
      .map((r) => ({ r, score: alike(title, titleWords(r.Role)) }))
      .sort((a, b) => b.score - a.score)[0];
    if (best && best.score >= 0.6) possible.push({ ...job, match: { company: best.r.Company, role: best.r.Role, date: best.r.Date, status: best.r.Status } });
    else fresh.push(job);
  }
  return { fresh, possible, already, hidden };
}
