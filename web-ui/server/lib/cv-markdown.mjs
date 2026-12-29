// CV markdown → one HTML page, used for both the website preview and the PDF.
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import MarkdownIt from 'markdown-it';
import deflist from 'markdown-it-deflist';
import sanitizeHtml from 'sanitize-html';
import { getIconData, iconToSVG, iconToHTML } from '@iconify/utils';
import { PATHS, path as projPath } from './paths.mjs';

const require = createRequire(import.meta.url);
const parser = new MarkdownIt({ html: true, breaks: true }).use(deflist);
const sets = new Map();

const TAGS = ['h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'p', 'br', 'hr', 'div', 'span', 'ul', 'ol', 'li',
  'b', 'strong', 'i', 'em', 's', 'u', 'small', 'sup', 'sub', 'a', 'code', 'pre', 'blockquote',
  'table', 'thead', 'tbody', 'tr', 'th', 'td', 'dl', 'dt', 'dd'];
const STYLES = /^(display|grid-template-columns|gap|column-gap|row-gap|margin(-top|-right|-bottom|-left)?|padding(-top|-right|-bottom|-left)?|text-align|font-size|font-weight|font-style|color|width)$/;
const cleanStyle = (style) => String(style || '').split(';').map((decl) => {
  const i = decl.indexOf(':');
  const prop = decl.slice(0, i).trim().toLowerCase();
  const value = decl.slice(i + 1).trim();
  return i > 0 && STYLES.test(prop) && /^[#\w\s.,%()-]*$/.test(value) && !/url|expression/i.test(value) ? `${prop}: ${value}` : '';
}).filter(Boolean).join('; ');

/** SVG text for an installed Iconify icon, or '' when the set or name is unknown. */
function iconSvg(set, name) {
  if (!sets.has(set)) {
    try { sets.set(set, JSON.parse(readFileSync(require.resolve(`@iconify-json/${set}/icons.json`), 'utf8'))); }
    catch { return ''; }
  }
  const data = getIconData(sets.get(set), name);
  if (!data) return '';
  const svg = iconToSVG(data, { height: '1em' });
  return iconToHTML(svg.body, svg.attributes);
}

// ::set:name:: → inline image. Runs on sanitized HTML, only in text outside code.
function icons(html) {
  let inCode = 0;
  return html.split(/(<[^>]*>)/).map((part) => {
    if (part.startsWith('<')) {
      if (/^<(code|pre)\b/.test(part)) inCode += 1;
      else if (/^<\/(code|pre)>/.test(part)) inCode -= 1;
      return part;
    }
    if (inCode > 0) return part;
    return part.replace(/::([a-z0-9-]+):([a-z0-9-]+)::/g, (all, set, name) => {
      const svg = iconSvg(set, name);
      return svg ? `<img class="cv-icon" alt="" src="data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}">` : all;
    });
  }).join('');
}

export function cvBodyHtml(md) {
  // Blocks separated by a blank line land in one <dl>; give each term its own row.
  const rows = parser.render(String(md || '')).replace(/<\/dd>\s*<dt>/g, '</dd>\n</dl>\n<dl>\n<dt>');
  return icons(sanitizeHtml(rows, {
    allowedTags: TAGS,
    allowedAttributes: { '*': ['style', 'title'], a: ['href', 'title', 'style', 'target', 'rel'] },
    allowedSchemes: ['http', 'https', 'mailto', 'tel'],
    parseStyleAttributes: false,
    transformTags: {
      '*': (tagName, attribs) => {
        const next = attribs.style === undefined ? { ...attribs } : { ...attribs, style: cleanStyle(attribs.style) };
        if (tagName === 'a') Object.assign(next, { target: '_blank', rel: 'noopener noreferrer' });
        return { tagName, attribs: next };
      },
    },
  }));
}

const escapeHtml = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// A bundled font, so the preview (your device) and the PDF (the server) wrap alike.
const face = (base, file, range) => `@font-face{font-family:"CV Sans";src:url('${base}/${file}') format('woff2');font-weight:100 900;unicode-range:${range}}`;

function css(fontBase) {
  return `${face(fontBase, 'dm-sans-latin.woff2', 'U+0000-00FF,U+2000-206F,U+20AC,U+2122')}
${face(fontBase, 'dm-sans-latin-ext.woff2', 'U+0100-02AF,U+1E00-1EFF')}
body{font-family:"CV Sans",Arial,sans-serif;max-width:720px;margin:32px auto;padding:0 24px;color:#222;line-height:1.45}
h1{font-size:22pt;margin:0 0 4pt}
h2{font-size:13pt;margin:16pt 0 6pt;border-bottom:1pt solid #ddd;padding-bottom:2pt}
h3{font-size:11pt;margin:12pt 0 4pt}
h4{font-size:10.5pt;margin:8pt 0 2pt}
p,li,dt,dd,div{font-size:10.5pt}
ul{margin:4pt 0 8pt;padding-left:18pt}
li{margin:1pt 0}
strong{font-weight:600}
hr{border:0;border-top:1pt solid #ddd;margin:8pt 0}
dl{display:flex;column-gap:12px;margin:2px 0}
dt,dd{margin:0;flex:1 1 0;text-align:center}
dt{text-align:left}
dd:last-child{text-align:right}
.cv-icon{width:1em;height:1em;vertical-align:-0.125em}`;
}

export function cvDocument(md, title, { fontBase = './fonts', extraCss = '' } = {}) {
  return `<!doctype html>
<html><head><meta charset="utf-8"/><title>${escapeHtml(title || 'CV')}</title>
<style>${css(fontBase)}${extraCss}</style>
</head><body>${cvBodyHtml(md)}</body></html>`;
}

// CSS pixels at 96dpi; the PDF's page margin is 0.6in.
const WIDTH = { a4: 794, letter: 816 };

/** The PDF's page, laid out at the same text width for showing on screen. */
export async function cvPreview(md) {
  const { resolvePageFormat } = await import(pathToFileURL(resolve(projPath('lib', 'page-format.mjs'))).href);
  const width = WIDTH[resolvePageFormat(undefined, { profilePath: PATHS.profile })] ?? WIDTH.a4;
  const extraCss = `\nhtml{width:${width}px;box-sizing:border-box;padding:57.6px;background:#fff;overflow:hidden}`;
  return { width, html: cvDocument(md, 'CV preview', { fontBase: '/cv-fonts', extraCss }) };
}
