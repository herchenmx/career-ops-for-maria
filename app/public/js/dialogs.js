// Tapping outside closes a pop-up; on a phone, so does swiping it down.
import { $ } from './dom.js';

const typing = (dialog) => ['editor', 'scan', 'files'].includes(dialog.id) || (dialog.id === 'add' && !$('#add-job').hidden) ||
  (dialog.id === 'notes' && $('#note-form').notes.value !== $('#note-form').notes.defaultValue);

function closable(dialog) {
  dialog.addEventListener('click', (e) => {
    const box = dialog.getBoundingClientRect();
    const outside = e.clientX < box.left || e.clientX > box.right || e.clientY < box.top || e.clientY > box.bottom;
    // A tap outside does not throw away a job being added.
    if (e.target === dialog && outside && !typing(dialog)) dialog.close();
  });
  let start = null;
  let distance = 0;
  const reset = () => { start = null; distance = 0; dialog.style.transform = ''; };
  dialog.addEventListener('touchstart', (e) => {
    reset();
    // Only from the top of the sheet, so scrolling a long description still works.
    if (dialog.scrollTop <= 0 && !typing(dialog) && matchMedia('(max-width: 700px)').matches) start = e.touches[0].clientY;
  }, { passive: true });
  dialog.addEventListener('touchmove', (e) => {
    if (start === null) return;
    distance = e.touches[0].clientY - start;
    if (distance <= 0) return reset();
    e.preventDefault();
    dialog.style.transform = `translateY(${distance}px)`;
  }, { passive: false });
  dialog.addEventListener('touchend', () => {
    if (distance > 90) dialog.close();
    reset();
  });
  dialog.addEventListener('touchcancel', reset);
}
document.querySelectorAll('dialog').forEach(closable);
