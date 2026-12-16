const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync, spawnSync } = require('node:child_process');
const lib = path.resolve(__dirname, '../lib'), bin = path.resolve(__dirname, '../bin/spree.js');
const vault = require(path.join(lib, 'vault'));
const tasks = require(path.join(lib, 'tasks'));
const priorities = require('../lib/priorities');
function fixture(t, content = '- [ ] (P1) first\n- [ ] (P0) urgent\n- [ ] plain\n') {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'spree-p0-'));
  const root = path.join(temp, 'vault');
  fs.mkdirSync(root, { recursive: true });
  fs.writeFileSync(path.join(root, 'plan.md'), '# Plan\n' + content);
  t.after(() => fs.rmSync(temp, { recursive: true, force: true }));
  return root;
}
function cli(root, ...args) {
  return execFileSync(process.execPath, [bin, ...args], { env: { ...process.env, SPREE_ROOT: root }, encoding: 'utf8', input: JSON.stringify({ cwd: root }) });
}
test('P0 parses separately from untagged tasks and counts only open P0', t => {
  const root = fixture(t, '- [ ] (P0) urgent\n- [ ] plain\n- [x] (P0) finished\n');
  const report = tasks.report(root);
  assert.deepEqual(report.tasks.map(x => [x.text, x.priority]), [['urgent', -1], ['plain', 0], ['finished', -1]]);
  assert.equal(report.goals[0].openP0, 1);
});
test('brief, hook and tasks show P0 first within their list', t => {
  const root = fixture(t);
  for (const args of [['brief'], ['brief', '--hook'], ['tasks']]) {
    const output = cli(root, ...args);
    assert.match(output, /P0  urgent/);
    assert.ok(output.indexOf('urgent') < output.indexOf('first'));
    assert.doesNotMatch(output, /P-1/);
  }
});
test('CLI priority zero writes P0 while omitted priority stays untagged; invalid input fails', t => {
  const root = fixture(t);
  cli(root, 'add', 'added urgent', '--to', 'plan.md', '--priority', '0', '--by', 'codex');
  cli(root, 'add', 'added plain', '--to', 'plan.md', '--by', 'codex');
  assert.match(fs.readFileSync(path.join(root, 'plan.md'), 'utf8'), /- \[ \] \(P0\) added urgent\n- \[ \] added plain/);
  const before = fs.readFileSync(path.join(root, 'plan.md'), 'utf8');
  const invalid = spawnSync(process.execPath, [bin, 'add', 'bad', '--to', 'plan.md', '--priority', '4'], { env: { ...process.env, SPREE_ROOT: root } });
  assert.equal(invalid.status, 1);
  assert.equal(fs.readFileSync(path.join(root, 'plan.md'), 'utf8'), before);
});
test('setPriority cycles P0 to P1, P2, P3, none and back without changing IDs', t => {
  const root = fixture(t, '- [ ] (P0) urgent\n');
  const id = tasks.current(root)[0].id;
  let priority = -1;
  for (const expected of [1, 2, 3, 0, -1]) {
    priority = priorities.next(priority);
    assert.equal(priority, expected);
    vault.setPriority(root, 'plan.md', 1, priority);
    const task = tasks.current(root)[0];
    assert.equal(task.priority, expected);
    assert.equal(task.id, id);
    assert.equal(task.text, 'urgent');
  }
  assert.throws(() => vault.setPriority(root, 'plan.md', 1, 4), /Invalid task/);
});
test('agent changes replace P0 cleanly and history records its internal value', t => {
  const root = fixture(t);
  tasks.sync(root);
  const id = tasks.current(root)[0].id;
  tasks.changeTask(root, id, -1, 'codex');
  assert.equal(tasks.current(root)[0].priority, -1);
  assert.ok(tasks.readLog(root).some(e => e.event === 'priority-changed' && e.priority === -1));
  tasks.changeTask(root, id, 2, 'codex');
  assert.match(fs.readFileSync(path.join(root, 'plan.md'), 'utf8'), /\(P2\) first/);
  assert.doesNotMatch(fs.readFileSync(path.join(root, 'plan.md'), 'utf8'), /\(P2\) \(P0\)/);
  tasks.addTask(root, 'extra urgent', 'plan.md', -1, 'codex');
  assert.equal(tasks.current(root).at(-1).priority, -1);
});
test('nested P0 stays under its parent; outer parent controls ordering', t => {
  const root = fixture(t, '- [ ] (P2) parent\n  - [ ] (P0) child\n    - [ ] (P1) grandchild\n- [ ] (P0) urgent root\n- [ ] (P1) next root\n');
  const all = tasks.current(root), roots = priorities.roots(all);
  assert.equal(all[1].indent, 2);
  assert.equal(roots.get(all[2]), all[0]);
  for (const mode of ['brief', 'tasks']) {
    const lines = cli(root, mode).split('\n').filter(l => /  P[0-3]  /.test(l));
    assert.deepEqual(lines.map(l => l.split(/  P[0-3]  /)[1]), ['urgent root', 'next root', 'parent', 'child', 'grandchild']);
  }
});
test('renderer keeps children grouped with parent, counts P0 and cycles real chip callback', async t => {
  const root = fixture(t, '- [ ] (P2) parent\n  - [ ] (P0) child\n    - [ ] plain child\n- [ ] (P0) urgent root\n- [ ] (P1) next root\n');
  const vm = require('node:vm');
  class Element {
    constructor(tag, cls = '', text = '') { this.tag = tag; this.className = cls; this.textContent = text; this.childNodes = []; this.style = {}; this.isConnected = true; }
    append(...nodes) { this.childNodes.push(...nodes); }
    replaceChildren(...nodes) { this.childNodes = nodes; }
    insertBefore(node, before) { this.childNodes.splice(this.childNodes.indexOf(before), 0, node); }
    get lastChild() { return this.childNodes.at(-1); }
  }
  const source = fs.readFileSync(path.resolve(__dirname, '../renderer/tasks.js'), 'utf8');
  const code = source.slice(source.indexOf('function priorityCounts('));
  const el = (tag, cls, text) => new Element(tag, cls, text);
  const data = { tasks: tasks.current(root) };
  const writes = [];
  const context = vm.createContext({ priorityTools: priorities, data, el, view: 'tasks', renderToken: 0, groupBy: 'priority', taskFilter: 'all', taskQuery: '', selectedGoal: null, collapsedGroups: new Set(), api: { renderInline: async s => s, setPriority: async (...args) => writes.push(args) }, safe: s => s, refresh: async () => {}, renderTasks: () => {}, bar: () => el('div'), alert: assert.fail });
  vm.runInContext(code + '\nglobalThis.renderGroups = renderTaskGroups;', context);
  const host = el('div');
  await context.renderGroups(host);
  const find = (node, cls) => node.childNodes.flatMap(n => typeof n === 'string' ? [] : [...(n.className.split(' ').includes(cls) ? [n] : []), ...find(n, cls)]);
  assert.deepEqual(find(host, 'task-text').map(n => n.childNodes[0]), ['urgent root', 'next root', 'parent', 'child', 'plain child']);
  assert.equal(find(host, 'task-card')[2].childNodes[1].childNodes.filter(n => n.className?.startsWith('task-item')).length, 3);
  const chip = find(host, 'priority-chip')[0];
  assert.equal(chip.className, 'priority-chip p0');
  assert.equal(chip.textContent, 'P0');
  await chip.onclick({ preventDefault() {}, stopPropagation() {} });
  assert.equal(writes[0][2], 1);
  context.groupBy = 'file'; await context.renderGroups(host);
  assert.equal(find(host, 'priority-count')[0].textContent, 'P0 2');
  assert.ok(find(host, 'task-item')[0].className.includes('p0'));
});
test('a note with Windows line endings keeps them when a priority changes', t => {
  const root = fixture(t); fs.writeFileSync(path.join(root, 'win.md'), '# Win\r\n- [ ] one\r\n- [ ] two\r\n'); vault.invalidate(root);
  vault.setPriority(root, 'win.md', 1, 1);
  assert.equal(fs.readFileSync(path.join(root, 'win.md'), 'utf8'), '# Win\r\n- [ ] (P1) one\r\n- [ ] two\r\n');
});
