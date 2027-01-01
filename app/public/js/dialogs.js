// Tapping outside closes a pop-up; on a phone, so does swiping it down. A phone
// shows no close button, so every sheet can be closed this way, and asks first
// when something typed would be lost. (A CV or letter draft is saved on closing.)
import { $ } from './dom.js';
import { mayDiscard } from './files.js';

const phone = () => matchMedia('(max-width: 700px)').matches;
const edited = (...fields) => fields.some((field) => field.value !== field.defaultValue);
const mayClose = {
  add: () => $('#add-job').hidden || confirm('Discard this job?'),
  notes: () => !edited($('#note-form').notes) || confirm('Discard your changes?'),
  files: mayDiscard,
  scan: () => !edited(...$('#scan').querySelectorAll('#company-form input, #keyword-form textarea')) ||
    confirm('Discard what you typed?'),
};
// On a laptop these stay open on a click outside; they have a close button.
const large = ['editor', 'files', 'scan', 'linkedin'];

// A swipe that starts in something that scrolls by itself is left to it.
const scrolls = (node, dialog) => {
  for (; node && node !== dialog; node = node.parentElement) {
    if (node.scrollHeight > node.clientHeight && getComputedStyle(node).overflowY !== 'visible') return true;
  }
  return false;
};

function closable(dialog) {
  const close = () => { if (mayClose[dialog.id]?.() ?? true) dialog.close(); };
  dialog.addEventListener('click', (e) => {
    const box = dialog.getBoundingClientRect();
    const outside = e.clientX < box.left || e.clientX > box.right || e.clientY < box.top || e.clientY > box.bottom;
    if (e.target === dialog && outside && (phone() || !large.includes(dialog.id))) close();
  });
  // Esc, or the phone's back gesture.
  dialog.addEventListener('cancel', (e) => { e.preventDefault(); close(); });
  let start = null;
  let distance = 0;
  const reset = () => { start = null; distance = 0; dialog.style.transform = ''; };
  dialog.addEventListener('touchstart', (e) => {
    reset();
    // Only from the top of the sheet, so scrolling a long description still works.
    if (phone() && dialog.scrollTop <= 0 && !scrolls(e.target, dialog)) start = e.touches[0].clientY;
  }, { passive: true });
  dialog.addEventListener('touchmove', (e) => {
    if (start === null) return;
    distance = e.touches[0].clientY - start;
    if (distance <= 0) return reset();
    e.preventDefault();
    dialog.style.transform = `translateY(${distance}px)`;
  }, { passive: false });
  dialog.addEventListener('touchend', () => {
    const far = distance > 90;
    reset();
    if (far) close();
  });
  dialog.addEventListener('touchcancel', reset);
}
document.querySelectorAll('dialog').forEach(closable);
