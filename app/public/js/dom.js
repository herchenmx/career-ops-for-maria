// Small helpers for building the page.
export const $ = (selector) => document.querySelector(selector);

export const el = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
};

export const button = (label, onclick) => el('button', { type: 'button', className: 'cell', onclick }, label);

export const problem = (node, message) => { node.textContent = message || ''; node.hidden = !message; };

/** Show on the form's main button that it is working, and stop a second press. */
export async function busy(form, label, work) {
  const submit = form.querySelector('.primary');
  const idle = submit.textContent;
  submit.disabled = true;
  submit.textContent = label;
  try { await work(); } finally { submit.disabled = false; submit.textContent = idle; }
}
