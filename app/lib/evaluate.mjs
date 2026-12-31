// Evaluate a saved job with Claude, using career-ops' own rubric files and
// helpers, then save the report and fill in the row's Score and Report cells.
import { renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { captureSlug } from '../../jd-capture.mjs';
import { assembleEvalModeText, resolveEvalModeFiles } from '../../lib/eval-mode-files.mjs';
import { NO_INVENTED_PAY_RULE, normalizeEvaluationText } from '../../lib/eval-evidence.mjs';
import { JD_HEADING_RE, NEXT_REPORT_SECTION_RE } from '../../lib/jd-archive-section.mjs';
import { normalizedTrackerScore, parseScoreSummary, slugifyCompany } from '../../lib/tracker-addition.mjs';
import { untrustedInput } from '../../lib/untrusted-input.mjs';
import { resolveTrackerPath } from '../../path-resolver.mjs';
import { guardPosting, withIntegrityLine } from '../../posting-guard.mjs';
import { outputLanguageInstruction, parseModesDir, parseOutputLanguage } from '../../profile-language.mjs';
import { formatReportNumber, releaseReportNumbers, reserveReportNumbers } from '../../reserve-report-num.mjs';
import { normalizeReportLink } from '../../tracker-links.mjs';
import { extractCellUrl } from '../../tracker-parse.mjs';
import { descriptionOf } from '../public/shared.js';
import { askClaude, EvaluationError } from './claude.mjs';
import { CODE, readText, today } from './core.mjs';
import { editTracker, findRow, readRowDocument, setCell } from './tracker.mjs';

export function systemPrompt(root) {
  const user = (name) => readText(path.join(root, name));
  const cv = user('cv.md');
  if (!cv) throw new EvaluationError('cv.md is missing, so there is nothing to compare the job with.');
  const profile = user('config/profile.yml');
  const modes = assembleEvalModeText(resolveEvalModeFiles(CODE, parseModesDir(profile)), (rel) => readText(path.join(CODE, rel)));
  const parts = [
    ['EVALUATION RULES', modes.sharedContent],
    ['EVALUATION METHOD', modes.evaluationContent],
    ["CANDIDATE'S CV (cv.md)", cv],
    ['PROFILE (config/profile.yml)', profile],
    ["CANDIDATE'S PROFILE NOTES (modes/_profile.md)", user('modes/_profile.md')],
    ['HOUSE RULES (modes/_custom.md)', user('modes/_custom.md')],
    ['PROOF POINTS (article-digest.md)', user('article-digest.md')],
  ].filter(([, text]) => text);
  return `You are career-ops, an AI-powered job search assistant. Evaluate the job offer against the candidate's CV, following the method below exactly.

${parts.map(([title, text]) => `=== ${title} ===\n\n${text}`).join('\n\n')}

=== RULES FOR THIS SESSION ===
1. You have no web search, browser or file tools. ${NO_INVENTED_PAY_RULE} For Block G, judge the job description's text only.
2. Do NOT copy the job description into the report, and write no "Job Description" section. It is already saved in its own file.
3. ${outputLanguageInstruction(parseOutputLanguage(profile))}
4. Generate Blocks A through G in full. Saving the report is done for you.
5. End with exactly this block:

---SCORE_SUMMARY---
COMPANY: <company name>
ROLE: <role title>
SCORE: <global score as a decimal, e.g. 3.8>
ARCHETYPE: <detected archetype>
LEGITIMACY: <High Confidence | Proceed with Caution | Suspicious>
---END_SUMMARY---`;
}

/** Remove a job description the model copied in despite being told not to. */
export function withoutDescription(report) {
  let body = report;
  for (let m; (m = JD_HEADING_RE.exec(body));) {
    const rest = body.slice(m.index + m[0].length);
    const next = rest.search(NEXT_REPORT_SECTION_RE);
    body = body.slice(0, m.index) + (next === -1 ? '' : rest.slice(next));
  }
  return body.trim();
}

/** Why this row cannot be evaluated, or '' if it can. */
export function blocker(root, id) {
  const row = findRow(root, id);
  if (!row) return 'That job is no longer in your tracker.';
  if (String(row.Report).includes('reports/')) return 'This job already has an evaluation.';
  if (!readRowDocument(root, id, 'jd')) return 'There is no saved job description to evaluate.';
  return '';
}

export async function evaluateJob(root, id, deps) {
  const why = blocker(root, id);
  if (why) throw new EvaluationError(why);
  const row = findRow(root, id);
  const url = String(row.URL || '').includes('http') ? extractCellUrl(row.URL) : '';
  const saved = descriptionOf(readRowDocument(root, id, 'jd'));
  const posting = guardPosting(saved);
  const content = `Company: ${row.Company}\nRole: ${row.Role}\nAddress: ${url || 'unknown'}\n\n${posting.blockG}${untrustedInput(posting.clean)}`;
  const answer = await askClaude(systemPrompt(root), content, deps);

  const summary = parseScoreSummary(answer.text);
  const score = normalizedTrackerScore(summary?.score);
  if (!summary || score === 'N/A') throw new EvaluationError('Claude’s answer had no score, so nothing was saved.');
  const body = withIntegrityLine(
    normalizeEvaluationText(withoutDescription(answer.text.replace(/---SCORE_SUMMARY---[\s\S]*?---END_SUMMARY---/, '')), posting.clean),
    posting.findings,
  );
  await save(root, row, { url, summary, score, body, model: answer.model });
}

async function save(root, row, { url, summary, score, body, model }) {
  const reportsDir = path.join(root, 'reports');
  const reserved = await reserveReportNumbers(1, { rootDir: root, reportsDir });
  const num = formatReportNumber(reserved[0]);
  const date = today();
  const file = `${num}-${slugifyCompany(row.Company)}-${date}.md`;
  const report = path.join(reportsDir, file);
  try {
    writeFileSync(report, `# Evaluation: ${row.Company} — ${row.Role}

**Date:** ${date}
**Archetype:** ${summary.archetype || 'unknown'}
**Score:** ${score}
**URL:** ${url || '(pasted)'}
**Legitimacy:** ${summary.legitimacy || 'unknown'}
**PDF:** pending
**Tool:** job tracker app (${model})

---

${body}
`);
    const tracker = resolveTrackerPath(root);
    const link = normalizeReportLink(`[${num}](reports/${file})`, path.dirname(tracker), root);
    await editTracker(root, (text) => {
      if (findRow(root, row['#'])?.URL !== row.URL) throw new EvaluationError('The job changed while it was being evaluated. Nothing was saved.');
      let next = setCell(setCell(text, row['#'], 'Score', score), row['#'], 'Report', link);
      // check-jd-archive.mjs finds a report's description by the number its file name starts with.
      const old = String(row.JD).match(/jds\/([^/]+\.md)/)?.[1];
      const name = `${num}-${captureSlug(row.Company) || 'company'}_${old.replace(/^\d{4}-\d\d-\d\d_[^_]*_/, '')}`;
      renameSync(path.join(root, 'jds', old), path.join(root, 'jds', name));
      return setCell(next, row['#'], 'JD', `local:jds/${name}`);
    });
  } catch (e) {
    rmSync(report, { force: true });
    throw e;
  } finally {
    await releaseReportNumbers(reserved, { reportsDir }).catch((e) => console.error(`app: ${e.message}`));
  }
}

const running = new Map(); // job number -> true while Claude is working
const failed = new Map(); // job number -> message of the last failed try

export const evaluations = () => ({ evaluating: [...running.keys()], failed: Object.fromEntries(failed) });

/** Start in the background: a report takes minutes, longer than a phone keeps a request open. */
export function startEvaluation(root, id, evaluate = evaluateJob) {
  const key = `${id}`;
  if (running.has(key)) return;
  failed.delete(key);
  running.set(key, true);
  Promise.resolve().then(() => evaluate(root, key)).catch((e) => {
    console.error(`app: evaluation ${key} failed: ${e.message}`);
    failed.set(key, e instanceof EvaluationError ? e.message : 'The evaluation failed. Try again.');
  }).finally(() => running.delete(key));
}
