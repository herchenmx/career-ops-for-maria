/** modes/_profile.md reaches the model along with the CV and profile.yml. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const root = mkdtempSync(join(tmpdir(), 'profile-note-'));
mkdirSync(join(root, 'modes'), { recursive: true });
process.env.CAREER_OPS_ROOT = root;
const { bundleProjectContext } = await import('../server/lib/prompts.mjs');
test.after(() => rmSync(root, { recursive: true, force: true }));

test('the context carries modes/_profile.md when it exists, and omits it otherwise', () => {
  writeFileSync(join(root, 'cv.md'), '# CV');
  assert.doesNotMatch(bundleProjectContext({}), /modes\/_profile\.md/);
  writeFileSync(join(root, 'modes', '_profile.md'), 'FRAMING-MARKER');
  assert.match(bundleProjectContext({ modeSlugs: ['_shared', 'oferta'] }), /--- modes\/_profile\.md ---\nFRAMING-MARKER/);
});
