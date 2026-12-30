const $ = (selector) => document.querySelector(selector);
const el = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
};
let data = { columns: [], rows: [], statuses: [] };

async function api(path) {
  const res = await fetch(path);
  if (res.status === 401) { location.href = '/app/login.html'; throw new Error('Signed out'); }
  if (!res.ok) throw new Error(`Request failed (${res.status})`);
  return res.json();
}

async function showDocument(row, kind, title) {
  const dialog = $('#doc');
  const body = dialog.querySelector('.doc-body');
  dialog.querySelector('h2').textContent = `${title} · ${row.Company}`;
  body.textContent = 'Loading…';
  dialog.showModal();
  try {
    body.textContent = (await api(`/app/api/jobs/${encodeURIComponent(row['#'])}/${kind}`)).text;
  } catch {
    body.textContent = 'This file could not be opened.';
  }
}

// Markdown links become real links; only http(s) targets are clickable.
function richText(value) {
  const out = [];
  let last = 0;
  for (const m of value.matchAll(/\[([^\]]*)\]\(([^)\s]+)\)|https?:\/\/[^\s)|]+/g)) {
    out.push(value.slice(last, m.index));
    const href = m[2] || m[0];
    const label = m[1] || m[0];
    out.push(/^https?:\/\//.test(href) ? el('a', { href, target: '_blank', rel: 'noopener noreferrer' }, label) : label);
    last = m.index + m[0].length;
  }
  out.push(value.slice(last));
  return out;
}

const blank = (value) => !value || value === '—';
const button = (label, onclick) => el('button', { type: 'button', className: 'cell', onclick }, label);

function cell(row, column) {
  const value = row[column] || '';
  if (column === 'JD' && value.includes('jds/')) return [button('View', () => showDocument(row, 'jd', 'Job description'))];
  if (column === 'Score') {
    return [button(value || '—', () => {
      if (String(row.Report).includes('reports/')) return showDocument(row, 'report', 'Evaluation');
      const dialog = $('#doc');
      dialog.querySelector('h2').textContent = `Evaluation · ${row.Company}`;
      dialog.querySelector('.doc-body').textContent = 'No evaluation yet. Running one from here is coming in a later step.';
      dialog.showModal();
    })];
  }
  if (column === 'Status') return [el('span', { className: 'status' }, value)];
  return blank(value) ? ['—'] : richText(value);
}

function render() {
  const query = $('#search').value.trim().toLowerCase();
  const status = $('#status').value;
  const shown = data.rows.filter((row) =>
    (!status || row.Status === status) &&
    (!query || `${row.Company}\n${row.Role}`.toLowerCase().includes(query)));
  $('tbody').replaceChildren(...shown.map((row) => el('tr', {}, ...data.columns.map((column) => {
    const td = el('td', {}, ...cell(row, column));
    td.dataset.column = column;
    if (blank(row[column]) && column !== 'Score') td.dataset.blank = '';
    return td;
  }))));
  $('#count').textContent = `${shown.length} of ${data.rows.length}`;
  $('#empty').hidden = shown.length > 0;
  $('#empty').textContent = data.rows.length ? 'No job matches.' : 'No jobs yet.';
}

async function load() {
  data = await api('/app/api/jobs');
  $('thead tr').replaceChildren(...data.columns.map((c) => el('th', {}, c)));
  const select = $('#status');
  const chosen = select.value;
  const statuses = [...new Set([...data.statuses, ...data.rows.map((r) => r.Status).filter(Boolean)])];
  select.replaceChildren(el('option', { value: '' }, 'All statuses'), ...statuses.map((s) => el('option', { value: s }, s)));
  select.value = chosen;
  $('#warning').textContent = data.warning;
  $('#warning').hidden = !data.warning;
  render();
}

const logUsage = (event) => navigator.sendBeacon('/app/api/usage', event);

$('#search').addEventListener('input', render);
$('#status').addEventListener('change', render);
document.addEventListener('visibilitychange', () => {
  logUsage(document.hidden ? 'close' : 'open');
  if (!document.hidden) load().catch(() => {});
});
logUsage('open');
load().catch(() => { $('#empty').hidden = false; $('#empty').textContent = 'Could not load your jobs. Reload to try again.'; });
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/app/sw.js');
