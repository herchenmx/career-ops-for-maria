// A job's note.
import { jobPath, post } from './api.js';
import { $, busy, problem } from './dom.js';
import { blank } from './rows.js';
import { load, redraw } from './store.js';

export function editNotes(row, after) {
  const form = $('#note-form');
  const was = blank(row.Notes) ? '' : row.Notes;
  $('#notes h2').textContent = `Notes · ${row.Company}`;
  form.notes.value = form.notes.defaultValue = was;
  problem(form.querySelector('.problem'), '');
  form.onsubmit = (e) => {
    e.preventDefault();
    busy(form, 'Saving…', async () => {
      try {
        const saved = await post(jobPath(row['#'], 'notes'), JSON.stringify({ was, notes: form.notes.value }));
        row.Notes = saved.notes;
      } catch (error) {
        return problem(form.querySelector('.problem'), error.message);
      }
      $('#notes').close();
      redraw();
      after?.();
      load().catch(() => {});
    });
  };
  $('#notes').showModal();
}
