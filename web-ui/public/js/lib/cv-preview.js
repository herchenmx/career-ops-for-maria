// Shows the server-made CV page (the same one the PDF is printed from).
(function () {
  let timer = null;
  let latest = 0;
  function fit(box) {
    const frame = box.firstChild;
    const doc = frame.contentDocument;
    const width = Number(frame.dataset.width);
    if (!doc || !doc.documentElement || !width || !box.clientWidth) return;
    const scale = Math.min(1, box.clientWidth / width);
    const height = doc.documentElement.offsetHeight;
    Object.assign(frame.style, { width: `${width}px`, height: `${height}px`, transform: `scale(${scale})` });
    box.style.height = `${height * scale}px`;
  }
  async function load(box, markdown) {
    const seq = ++latest;
    const { html, width } = await API.post('/api/cv/preview', { markdown });
    if (seq !== latest) return; // a newer edit is already on its way
    const frame = box.firstChild;
    frame.dataset.width = width;
    frame.onload = () => { fit(box); frame.contentDocument.fonts.ready.then(() => fit(box)); };
    frame.srcdoc = html;
  }
  window.CvPreview = {
    create(markdown, { id, dir }) {
      const box = document.createElement('div');
      box.id = id;
      box.dir = dir;
      box.className = 'card';
      Object.assign(box.style, { padding: '0', overflow: 'hidden', background: '#fff' });
      const frame = document.createElement('iframe');
      frame.title = 'CV preview';
      // No scripts run inside: same-origin is only for reading the height.
      frame.setAttribute('sandbox', 'allow-same-origin allow-popups allow-popups-to-escape-sandbox');
      Object.assign(frame.style, { border: '0', display: 'block', transformOrigin: '0 0' });
      box.appendChild(frame);
      new ResizeObserver(() => fit(box)).observe(box);
      load(box, markdown).catch(() => {});
      return box;
    },
    update(box, markdown) {
      clearTimeout(timer);
      // 1s of idle before redrawing keeps typing under the 60/min write limit.
      timer = setTimeout(() => load(box, markdown).catch(() => {}), 1000);
    },
  };
})();
