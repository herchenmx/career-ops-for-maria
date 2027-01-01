// Start the app. Each screen is in js/, and sets itself up when imported.
import './js/android.js';
import './js/dialogs.js';
import './js/files.js';
import { linkedinState } from './js/linkedin.js';
import './js/list.js';
import { openAdd } from './js/add.js';
import { $ } from './js/dom.js';
import { render } from './js/list.js';
import { loadMail } from './js/mail.js';
import { openScan } from './js/scan.js';
import { load } from './js/store.js';
import { logUsage } from './js/usage.js';

const opened = new URLSearchParams(location.search);
// Opened from a notification.
if (opened.has('scan')) {
  history.replaceState(null, '', '/app/');
  openScan();
}

document.addEventListener('visibilitychange', () => {
  logUsage(document.hidden ? 'close' : 'open');
  if (!document.hidden) load().then(loadMail).catch(() => {});
});
logUsage('open');

// A link shared to the installed app arrives in the address.
const sharedText = ['url', 'text', 'title'].map((k) => opened.get(k) || '').join(' ').match(/https?:\/\/\S+/)?.[0];
load().then(() => {
  loadMail().catch(() => {});
  linkedinState().catch(() => {});
  // Opened from the daily reminder: show only the jobs with that status.
  const wanted = opened.get('status');
  if (wanted) {
    history.replaceState(null, '', '/app/');
    $('#status').value = wanted;
    render();
  }
  if (!sharedText) return;
  history.replaceState(null, '', '/app/');
  openAdd(sharedText);
}).catch(() => { $('#empty').hidden = false; $('#empty').textContent = 'Could not load your jobs. Reload to try again.'; });

if ('serviceWorker' in navigator) navigator.serviceWorker.register('/app/sw.js');
