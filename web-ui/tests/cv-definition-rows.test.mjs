/** Definition blocks separated by a blank line render as separate rows. */
import test from 'node:test';
import assert from 'node:assert/strict';
const { cvBodyHtml } = await import('../server/lib/cv-markdown.mjs');

test('each term gets its own <dl> row, keeping its definitions', () => {
  const html = cvBodyHtml('A\n: b\n: c\n\nD\n: e\n: f\n');
  const rows = html.match(/<dl>[\s\S]*?<\/dl>/g);
  assert.equal(rows.length, 2);
  for (const row of rows) assert.equal(row.match(/<dd>/g).length, 2);
});
