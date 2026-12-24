/**
 * v1.54.1 (F-V54-A) — the CV page must keep exactly one <h1>, its title.
 * The preview lives in an iframe (cv-preview.js), a separate document.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const __d = dirname(fileURLToPath(import.meta.url));
const CV = readFileSync(resolve(__d, '..', 'public', 'js', 'views', 'cv.js'), 'utf8');

test('CV markdown is never injected into the page document', () => {
  // The preview is the server-made CV page inside a sandboxed iframe, so the
  // CV's own `# Name` cannot become a second <h1> of the CV page.
  assert.doesNotMatch(CV, /\bUI\.md\(/);
  assert.doesNotMatch(CV, /\.innerHTML = .*(markdown|ta\.value)/);
});

test('every CV-preview write goes through CvPreview', () => {
  assert.match(CV, /CvPreview\.create\(data\.markdown/);
  assert.match(CV, /CvPreview\.update\(p, payload\.markdown\)/);
  assert.match(CV, /CvPreview\.update\(p, ta\.value\)/);
});

test('page-title <h1> is still the single top-level heading source', () => {
  // v1.58.21 (U-1) — supersedes v1.56.0 UX-9: the breadcrumb chip is gone,
  // the H1 is back to the standard `.page-title` style with a visible
  // `.page-subtitle` paragraph like every other page. F-V54-A invariant
  // unchanged: still exactly ONE <h1>, still the page title.
  // CAR-137 — the page-title <h1> is now built via HelpHint.title() (title
  // span + the `?` affordance); the single-h1 contract moves with it.
  assert.match(CV, /HelpHint\.title\(\s*t\('cv\.title'\)\s*,\s*'help\.hint\.cvEditor'\)/,
    'cv.js builds its page H1 via HelpHint.title bound to help.hint.cvEditor');
  assert.doesNotMatch(CV, /c\('h1'/, 'no bare c(\'h1\') constructions remain');
});
