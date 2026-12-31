// Made-up data for a test copy of the app (APP_TEST_MODE=1). Nothing here is real.
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const root = process.argv[2];
if (!root) throw new Error('Give the folder to fill.');
rmSync(root, { recursive: true, force: true });
const write = (file, text) => {
  mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
  writeFileSync(path.join(root, file), text);
};

const jobs = [
  ['Northwind Test', 'Product Manager', 'Speculative'],
  ['Example Labs', 'Senior Product Manager', 'Speculative'],
  ['Sample & Co', 'Product Owner', 'Evaluated'],
  ['Demo GmbH', 'Product Lead', 'Applied'],
  ['Placeholder AG', 'Head of Product', 'Interview'],
  ['Fiction Works', 'Product Manager', 'Rejected'],
];
// Two jobs come with a score and an evaluation to open.
const scores = { 1: '4.2/5', 3: '3.6/5' };
for (const [i, score] of Object.entries(scores)) {
  write(`reports/00${i}-test.md`, `# Evaluation: ${jobs[i][0]}\n\n**Score:** ${score}\n\n## A) Role Summary\n\nA made-up evaluation for testing.\n`);
}

const rows = jobs.map(([company, role, status], i) => {
  const jd = `2026-01-0${i + 1}_test-${i + 1}.md`;
  write(`jds/${jd}`, `# ${company} — ${role}\n\n## Job description\n\nA made-up posting for testing.\n\n${'You will plan, build and measure a product that does not exist.\n\n'.repeat(12)}`);
  const link = `[example.com](https://example.com/jobs/${i + 1})`;
  return `| ${i + 1} | 2026-01-0${i + 1} | ${company} | ${role} | ${scores[i] || 'N/A'} | ${status} | ❌ | ${scores[i] ? `[00${i}](reports/00${i}-test.md)` : '—'} | ${i === 3 ? 'Made-up note' : '—'} | ${link} | local:jds/${jd} |`;
});
write('data/applications.md', `# Applications Tracker\n\n| # | Date | Company | Role | Score | Status | PDF | Report | Notes | URL | JD |\n|---|---|---|---|---|---|---|---|---|---|---|\n${rows.join('\n')}\n`);
write('cv.md', '# Alex Example\n\nalex@example.com · Berlin\n\n## Summary\n\nA made-up product manager.\n\n## Experience\n\n### Product Manager, Example Co\n\n- Shipped a pretend feature.\n');
write('config/profile.yml', 'candidate:\n  full_name: Alex Example\n  email: alex@example.com\n');
write('portals.yml', 'title_filter:\n  positive:\n    - "Product Manager"\n  negative: []\ntracked_companies:\n\njob_boards: []\n');
