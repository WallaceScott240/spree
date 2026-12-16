// The page's scripts are plain scripts sharing one set of top-level names. Load them in index.html order against a
// stub page: a missing file, a name declared twice, or start-up code that runs before its helper exists fails here.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const dir = path.join(__dirname, '../renderer');
const html = fs.readFileSync(path.join(dir, 'index.html'), 'utf8');
const scripts = [...html.matchAll(/<script src="([^"]+)"/g)].map(m => m[1]).filter(s => !s.includes('node_modules'));

// Accepts any property, call or iteration, like an element that does nothing.
function stub() {
  const target = function () {};
  const own = {};
  return new Proxy(target, {
    get(_, key) {
      if (key === Symbol.iterator) return function* () {};
      if (key === Symbol.toPrimitive) return () => '';
      if (key === 'then') return undefined;
      return (own[key] ??= stub());
    },
    set(_, key, value) { own[key] = value; return true; },
    apply: () => stub(),
    construct: () => stub(),
  });
}
function load(answers = {}) {
  const page = { ids: {} };
  const document = new Proxy(stub(), {
    get(t, key) {
      if (key === 'getElementById') return id => (page.ids[id] ??= stub());
      if (key === 'querySelectorAll') return () => [];
      return t[key];
    },
  });
  const spree = new Proxy({}, { get: (_, key) => answers[key] || (String(key).startsWith('on') ? () => {} : () => new Promise(() => {})) });
  const context = vm.createContext({ document, location: { search: '' }, console, setTimeout, clearTimeout, setInterval: () => 0, navigator: stub(), Intl, matchMedia: () => stub(), addEventListener() {}, localStorage: stub() });
  context.window = context;
  context.spree = spree;
  for (const file of scripts) vm.runInContext(fs.readFileSync(path.join(dir, file), 'utf8'), context, { filename: file });
  return { context, page };
}

test('every page script loads in order, and app.js is last', () => {
  assert.equal(scripts.at(-1), 'app.js');
  const { context } = load();
  for (const name of ['showOverview', 'showTasks', 'openFile', 'openFolder', 'openSearch', 'refresh', 'showMap', 'showNotifications'])
    assert.equal(vm.runInContext(`typeof ${name}`, context), 'function', name);
});

test('a PDF opens in a frame that points at the file', async () => {
  const { context } = load({ fileInfo: async () => ({ kind: 'pdf', name: 'a b.pdf', size: 10, modified: 0 }) });
  vm.runInContext(`var made = [];
    el = tag => { const n = { tag, append() {}, classList: { add() {} } }; made.push(n); return n; };
    locate = () => ({ type: 'file', kind: 'pdf' }); setView = () => {};`, context);
  await vm.runInContext(`openFile('docs/a b.pdf')`, context);
  assert.equal(context.made.find(n => n.tag === 'iframe')?.src, 'spree://file/docs/a%20b.pdf');
});

test('an HTML page previews in a sandboxed frame that points at the file', async () => {
  const { context } = load();
  vm.runInContext(`var made = [];
    el = tag => { const n = { tag, append() {}, setAttribute(k, v) { n[k] = v; }, classList: { add() {} }, children: [] }; made.push(n); return n; };
    codeBlock = () => ({}); view = 'file'; mode = 'preview';`, context);
  await vm.runInContext(`renderText(el('div'), { kind: 'html', path: 'x/board.html', content: '' }, renderToken)`, context);
  const frame = context.made.find(n => n.tag === 'iframe');
  assert.equal(frame?.src, 'spree://file/x/board.html');
  assert.equal(frame.sandbox, 'allow-scripts');
});

test('the Tasks page draws open and finished tasks', async () => {
  const { context } = load({ renderInline: async text => text });
  const drawn = [];
  context.drawn = drawn;
  vm.runInContext(`
    el = (tag, cls, text) => { const n = { tag, cls, text, style: {}, children: [], classList: { add() {}, remove() {} },
      append(...x) { this.children.push(...x); }, insertBefore() {} }; drawn.push(n); return n; };
    safe = x => x; view = 'tasks';
    priorityTools = { P0: -1, roots: () => new Map(), rank: () => 0, label: () => 'P1', next: () => 1 };
    data.tasks = [
      { file: 'a.md', line: 1, indent: 0, text: 'Open one', heading: '', priority: 1, done: false, goal: {} },
      { file: 'a.md', line: 2, indent: 0, text: 'Finished one', heading: '', priority: 1, done: true, doneBy: 'claude', doneAt: new Date(Date.now() - 2 * 86400000).toISOString(), goal: {} },
    ];`, context);
  await vm.runInContext(`renderTaskGroups(Object.assign(el('div'), { isConnected: true, replaceChildren() {} }), renderToken)`, context);
  assert.equal(drawn.filter(n => /^task-item/.test(n.cls || '')).length, 2);
  assert.ok(drawn.some(n => n.text === 'Claude · 2d ago'));
});

test('every call the pages make exists in the preload, and every preload call in the main process', () => {
  const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8'), preload = read('preload.js'), main = read('main.js');
  const calls = new Map([...preload.match(/const CALLS = \{(.*?)\};/s)[1].matchAll(/(\w+): '([\w-]+)'/g)].map(m => [m[1], m[2]])), events = [...preload.match(/const EVENTS = \{(.*?)\};/s)[1].matchAll(/(\w+):/g)].map(m => m[1]);
  for (const file of scripts.filter(f => !f.includes('..'))) for (const [, name] of read(`renderer/${file}`).matchAll(/\bapi\.(\w+)/g)) assert.ok(calls.has(name) || events.includes(name) || name === 'mac', `${file} uses api.${name}`);
  for (const [name, channel] of calls) assert.ok(main.includes(`handle('${channel}'`), `${name} has no handler`);
});

test('everyone who can finish a task has a colour', () => {
  const css = fs.readFileSync(path.join(__dirname, '../renderer/style.css'), 'utf8');
  for (const who of require('../lib/tasks').AGENTS || ['claude', 'codex', 'local', 'you', 'edit']) assert.ok(css.includes(`.swatch.agent-${who}`), who);
});
