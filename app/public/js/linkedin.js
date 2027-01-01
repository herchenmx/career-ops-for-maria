// Import from LinkedIn: jobs since a date, new ones and possible matches to
// tick. Nothing is added until it is ticked and "Add" is pressed.
import { get, post } from './api.js';
import { $, el, problem } from './dom.js';
import { postingLink } from './rows.js';
import { load } from './store.js';

const dialog = $('#linkedin');
const say = (text) => problem($('#linkedin .problem'), text);
const ticked = () => [...dialog.querySelectorAll('li:not(.answered) input:checked')];

function count() {
  const n = ticked().length;
  $('#linkedin-add').textContent = `Add ${n} ticked`;
  $('#linkedin-add').disabled = !n;
}

function item(job) {
  const box = el('input', { type: 'checkbox' });
  box.job = job;
  box.addEventListener('change', count);
  const line = el('li', {});
  const send = async (value) => {
    say('');
    try {
      await post('/app/api/linkedin/answer', JSON.stringify({ id: job.id, answer: value }));
      return true;
    } catch (error) { say(error.message); return false; }
  };
  // An answered job collapses to one line with "Undo".
  const answer = (value, label) => el('button', { type: 'button', className: 'cell', onclick: async () => {
    if (!await send(value)) return;
    const done = el('div', { className: 'done' }, `${value === 'same' ? 'Same job' : 'Skipped'}: ${job.company}, ${job.role} `,
      el('button', { type: 'button', className: 'cell', onclick: async () => {
        if (!await send(null)) return;
        done.remove();
        line.classList.remove('answered');
        count();
      } }, 'Undo'));
    line.classList.add('answered');
    line.append(done);
    count();
  } }, label);
  line.append(
    el('label', { className: 'check' }, box, el('span', {}, el('strong', {}, job.company), el('br'), job.role)),
    el('div', { className: 'from' }, `${job.applied ? 'Applied' : 'Saved'} ${job.date}`),
    ...(job.match ? [el('div', { className: 'from' }, `In your tracker: ${job.match.role} (${job.match.status}, ${job.match.date})`)] : []),
    el('div', { className: 'choices' }, postingLink(job.url), ...(job.match ? [answer('same', 'Same job')] : []), answer('skipped', 'Skip')));
  return line;
}

function show(found) {
  for (const [list, jobs, title] of [['fresh', found.fresh, 'New'], ['possible', found.possible, 'Possibly added']]) {
    $(`#linkedin-${list}-title`).textContent = `${title} (${jobs.length})`;
    $(`#linkedin-${list}`).replaceChildren(...jobs.map(item));
  }
  $('#linkedin-undo').textContent = `Undo all Same job and Skip (${found.hidden})`;
  $('#linkedin-undo').hidden = !found.hidden;
  $('#linkedin-note').textContent = `${found.already} already in your tracker and ${found.hidden} marked Same job or Skip, not shown.` +
    (found.unnamed ? ` ${found.unnamed} have no company or title and are not shown.` : '');
  $('#linkedin-result').hidden = false;
  count();
}

// "Connect LinkedIn" is only offered when there is no token that works.
export async function linkedinState() {
  const state = await get('/app/api/linkedin/jobs');
  $('#linkedin-connect').hidden = state.ready && !state.expired;
  return state;
}

$('#linkedin-open').addEventListener('click', async () => {
  say('');
  $('#linkedin-result').hidden = true;
  dialog.showModal();
  try {
    const state = await linkedinState();
    $('#linkedin-since').value = state.since;
    if (!state.ready) say('LINKEDIN_KEY is not set on the server.');
  } catch (error) { say(error.message); }
});

$('#linkedin-fetch').addEventListener('submit', async (e) => {
  e.preventDefault();
  const button = e.target.querySelector('button');
  button.disabled = true;
  button.textContent = 'Fetching… this takes a minute';
  say('');
  try {
    show(await post('/app/api/linkedin/jobs', JSON.stringify({ since: $('#linkedin-since').value })));
  } catch (error) {
    say(error.message);
  } finally {
    linkedinState().catch(() => {});
    button.disabled = false;
    button.textContent = 'Fetch from LinkedIn';
  }
});

$('#linkedin-undo').addEventListener('click', async () => {
  say('');
  try {
    await post('/app/api/linkedin/answer', JSON.stringify({ all: true, answer: null }));
    $('#linkedin-fetch').requestSubmit();
  } catch (error) { say(error.message); }
});

// One at a time, so a failure says which job and the rest still go in.
$('#linkedin-add').addEventListener('click', async () => {
  const boxes = ticked();
  $('#linkedin-add').disabled = true;
  const failed = [];
  for (const [i, box] of boxes.entries()) {
    $('#linkedin-add').textContent = `Adding ${i + 1} of ${boxes.length}…`;
    try {
      await post('/app/api/linkedin/add', JSON.stringify(box.job));
      box.closest('li').remove();
    } catch (error) {
      failed.push(`${box.job.company}: ${error.message}`);
      box.checked = false;
    }
  }
  say(failed.join(' '));
  count();
  load().catch(() => {});
});
