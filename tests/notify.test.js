// Notifications (lib/notify.js): task events by agents, new and removed files and folders, seen and unseen.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Notifier } = require('../lib/notify');

function setup() {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'spree-notify-')));
  fs.mkdirSync(path.join(root, '.spree')); fs.mkdirSync(path.join(root, 'checklists'));
  fs.writeFileSync(path.join(root, 'checklists/plan.md'), '- [ ] a\n');
  let t = 1_000_000; const clock = () => (t += 20000); // each step well apart, so nothing is taken as a repeat
  const got = [];
  const n = new Notifier({ root, clock, onNew: x => got.push(x) });
  n.remember(['checklists', 'checklists/plan.md']);
  return { root, n, got };
}
const logLine = (root, e) => fs.appendFileSync(path.join(root, '.spree/log.jsonl'), JSON.stringify(e) + '\n');

test('agents\' task changes are news; history and your own ticks are not', () => {
  const { root, n, got } = setup();
  logLine(root, { event: 'added', by: 'codex', text: 'old news', file: 'checklists/plan.md', id: 'a1' });
  n.readTaskLog(); // start: what is already there is history
  logLine(root, { event: 'added', by: 'claude', text: 'Ship the fix', file: 'checklists/plan.md', id: 'b2' });
  logLine(root, { event: 'done', by: 'you', text: 'Mine', file: 'checklists/plan.md', id: 'c3' });
  logLine(root, { event: 'done', by: 'codex', text: 'Ship the fix', file: 'checklists/plan.md', id: 'b2' });
  logLine(root, { event: 'baseline', by: 'edit', text: 'x', file: 'checklists/plan.md', id: 'd4' });
  n.readTaskLog();
  assert.deepEqual(got.map(x => x.text), ['Claude added: Ship the fix', 'Codex finished: Ship the fix']);
  assert.deepEqual(got[0].target, { file: 'checklists/plan.md', task: 'b2' });
});

test('new and removed files and folders; save clutter is ignored', () => {
  const { root, n, got } = setup();
  fs.mkdirSync(path.join(root, 'reports'));
  n.fileEvent('reports');
  fs.writeFileSync(path.join(root, 'reports/week.md'), 'hi');
  n.fileEvent('reports/week.md');
  n.fileEvent('reports/week.md'); // a second event for the same file
  fs.writeFileSync(path.join(root, 'reports/week.md.tmp'), 'x'); n.fileEvent('reports/week.md.tmp');
  fs.writeFileSync(path.join(root, 'reports/.DS_Store'), 'x'); n.fileEvent('reports/.DS_Store');
  fs.rmSync(path.join(root, 'checklists/plan.md')); n.fileEvent('checklists/plan.md');
  assert.deepEqual(got.map(x => x.text), ['New folder: reports', 'New file: reports/week.md', 'Removed: checklists/plan.md']);
  assert.deepEqual(got[0].target, { folder: 'reports' });
});

test('unseen counts what came after you last looked; newest first', () => {
  const { n } = setup();
  n.add({ kind: 'map', text: 'shop: the map was drawn again' });
  n.markSeen();
  n.add({ kind: 'task', text: 'Codex added: one' });
  n.add({ kind: 'task', text: 'Codex added: two' });
  assert.equal(n.unseen(), 2);
  assert.deepEqual(n.list().map(x => x.text), ['Codex added: two', 'Codex added: one', 'shop: the map was drawn again']);
});
test('opening one marks only that one read; mark all read still clears every one', () => {
  const { n } = setup();
  const a = n.add({ kind: 'task', text: 'Codex added: one' }), b = n.add({ kind: 'task', text: 'Codex added: two' }), c = n.add({ kind: 'file', text: 'New file: x.md' });
  assert.equal(n.unseen(), 3);
  assert.equal(n.markRead(b.id), true);
  assert.equal(n.unseen(), 2);
  assert.deepEqual(n.withRead().map(x => `${x.text}:${x.unread}`), ['New file: x.md:true', 'Codex added: two:false', 'Codex added: one:true']);
  assert.equal(n.markRead(b.id), false); assert.equal(n.markRead('nope'), false);
  n.markSeen(); assert.equal(n.unseen(), 0); assert.equal(n.markRead(a.id), false);
  n.add({ kind: 'task', text: 'Codex added: three' }); assert.equal(n.unseen(), 1);
  assert.ok(c);
});
