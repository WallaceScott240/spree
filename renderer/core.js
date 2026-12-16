// Shared renderer state and element references.
const api = window.spree;
const $ = (id) => document.getElementById(id);
const tree = $('tree');
const workspace = $('workspace');
const crumb = $('breadcrumb');
let data = { tree: [], tasks: [], files: 0, notes: 0 },
  current = null,
  currentNode = null,
  source = '',
  mode = 'preview',
  dirty = false,
  saveTimer,
  saveChain = Promise.resolve(),
  searchResults = [],
  searchIndex = 0,
  taskFilter = 'all',
  groupBy = 'priority',
  taskQuery = '';
let view = 'tasks',
  renderToken = 0;
const expanded = new Set();
const collapsedGroups = new Set();
// ⌘ on a Mac, Ctrl everywhere else.
const hotkey = (e) => (api.mac ? e.metaKey : e.ctrlKey);
for (const n of document.querySelectorAll('[data-key]')) n.textContent = `${api.mac ? '⌘' : 'Ctrl '}${n.dataset.key}`;
document.documentElement.classList.toggle('mac', api.mac);
const icons = {
  tasks:
    '<rect x="3" y="3" width="18" height="18" rx="3"/><path d="m7 9 2 2 4-4M14 10h4m-11 6 2 2 4-4m1 2h4"/>',
  home: '<path d="m4 11 8-7 8 7v9H4z"/><path d="M10 20v-6h4v6"/>',
  chat: '<path d="M21 12a8 8 0 0 1-8 8H4l2-3a8 8 0 1 1 15-5Z"/>',
  layers: '<path d="m12 3 9 5-9 5-9-5z"/><path d="m3 12.5 9 5 9-5"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m16 16 5 5"/>',
  bell: '<path d="M6 9a6 6 0 0 1 12 0c0 6 2.5 7.5 2.5 7.5h-17S6 15 6 9M10 20a2 2 0 0 0 4 0"/>',
  folder:
    '<path d="M3 6a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  md: '<path d="M5 3h9l5 5v13H5zM14 3v6h5M8 14v4m0-4 2 2 2-2v4m2-4 2 4 2-4"/>',
  code: '<path d="m8 8-5 4 5 4m8-8 5 4-5 4m-3-11-3 18"/>',
  text: '<path d="M5 3h14v18H5zM8 8h8M8 12h8M8 16h5"/>',
  image:
    '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8" cy="8" r="2"/><path d="m3 17 5-5 4 4 3-3 6 6"/>',
  video: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m10 9 5 3-5 3z"/>',
  audio:
    '<path d="M9 18V5l10-2v13M9 18c0 3-6 4-6 1s6-4 6-1Zm10-2c0 3-6 4-6 1s6-4 6-1Z"/>',
  pdf: '<path d="M5 3h9l5 5v13H5zM14 3v6h5M8 16h8"/>',
  json: '<path d="M8 3c-3 0-3 2-3 4v2c0 2-1 3-3 3 2 0 3 1 3 3v2c0 2 0 4 3 4m8-18c3 0 3 2 3 4v2c0 2 1 3 3 3-2 0-3 1-3 3v2c0 2 0 4-3 4"/>',
  csv: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M3 15h18M10 3v18"/>',
  html: '<path d="m8 8-5 4 5 4m8-8 5 4-5 4m-3-10-3 16"/>',
  log: '<path d="M5 3h14v18H5zM8 8h8M8 12h8M8 16h8"/>',
  archive:
    '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M12 3v11m-2-8h4m-4 4h4m-4 4h4"/>',
  other: '<path d="M5 3h9l5 5v13H5zM14 3v6h5"/>',
};
// Small DOM and formatting helpers.
function svg(kind) {
  return `<svg class="icon icon-${kind}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[kind] || icons.other}</svg>`;
}
for (const n of document.querySelectorAll('[data-icon]'))
  n.insertAdjacentHTML('afterbegin', svg(n.dataset.icon));
function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
}
function safe(html) {
  const doc = new DOMParser().parseFromString(html, 'text/html'),
    allowed = new Set(
      'a b strong em i del s code pre blockquote p div span h1 h2 h3 h4 h5 h6 hr ul ol li table thead tbody tr th td img input br kbd'.split(
        ' ',
      ),
    ),
    attrs = {
      a: ['href', 'title'],
      img: ['src', 'alt', 'title'],
      input: ['type', 'checked', 'disabled'],
      span: ['data-spree-line', 'class'],
      code: ['class'],
      th: ['align'],
      td: ['align'],
    };
  function walk(parent) {
    for (const n of [...parent.childNodes]) {
      if (n.nodeType === 8) {
        n.remove();
        continue;
      }
      if (n.nodeType !== 1) continue;
      const tag = n.tagName.toLowerCase();
      if (!allowed.has(tag)) {
        n.replaceWith(document.createTextNode(n.textContent || ''));
        continue;
      }
      for (const a of [...n.attributes])
        if (!attrs[tag]?.includes(a.name)) n.removeAttribute(a.name);
      if (
        (tag === 'a' || tag === 'img') &&
        /^(javascript|data|file):/i.test(
          n.getAttribute(tag === 'a' ? 'href' : 'src') || '',
        )
      )
        n.removeAttribute(tag === 'a' ? 'href' : 'src');
      if (tag === 'input' && n.type !== 'checkbox') {
        n.remove();
        continue;
      }
      walk(n);
    }
  }
  walk(doc.body);
  const fragment = document.createDocumentFragment();
  while (doc.body.firstChild) fragment.append(doc.body.firstChild);
  return fragment;
}
// What went wrong, without Electron's wrapping.
const plainError = (e) => String(e?.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
function size(n) {
  if (n < 1024) return `${n} B`;
  if (n < 1048576) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1048576).toFixed(1)} MB`;
}
function date(ms) {
  return new Date(ms).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}
function uri(p) {
  return 'spree://file/' + p.split('/').map(encodeURIComponent).join('/');
}
// Files marked `spree-goal: off` (reusable checklists) stay out of the agent checklist.
function listed() {
  return data.tasks.filter((t) => !t.goal?.off);
}
function counts() {
  return listed().filter((t) => !t.done).length;
}
function setDirty(x) {
  dirty = x;
  $('dirty').hidden = !x;
}
function locate(nodes, p) {
  for (const n of nodes) {
    if (n.path === p) return n;
    if (n.children) {
      const v = locate(n.children, p);
      if (v) return v;
    }
  }
  return null;
}
function folders(nodes, out = []) {
  for (const n of nodes)
    if (n.type === 'folder') {
      out.push(n.path);
      folders(n.children, out);
    }
  return out;
}
function bar(p) {
  const b = el('div', 'progress');
  b.append(el('span'));
  b.firstChild.style.width = `${Math.round(p * 100)}%`;
  return b;
}
const AGENT_NAMES = { claude: 'Claude', codex: 'Codex', local: 'Local', you: 'You', edit: 'Direct edit' };
let selectedGoal = null;
function ago(iso) {
  if (!iso) return '';
  const m = Math.round((Date.now() - Date.parse(iso)) / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.round(h / 24)}d ago`;
}
function dayLabel(day, long) {
  const d = new Date(`${day}T12:00:00`);
  return d.toLocaleDateString('en-GB', long ? { weekday: 'short', day: 'numeric', month: 'short' } : { weekday: 'short', day: 'numeric' });
}
function plainText(md) {
  return md.replace(/\*\*|`/g, '');
}
