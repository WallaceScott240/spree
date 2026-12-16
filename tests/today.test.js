// The vault on first use, dates in words, and the Today card.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { due, when, day } = require('../lib/dates');
const { today, lastSeen, markSeen } = require('../lib/today');
const { vaultRoot } = require('../lib/home');
const vault = require('../lib/vault');
const NOW = new Date(2026, 11, 16, 9);

test('a new vault is empty but for one note that says what to do, and holds no tasks', t => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'spree-new-')), was = process.env.SPREE_ROOT; t.after(() => { process.env.SPREE_ROOT = was; fs.rmSync(base, { recursive: true, force: true }); });
  process.env.SPREE_ROOT = path.join(base, 'vault'); const root = vaultRoot();
  assert.deepEqual(fs.readdirSync(root), ['Start here.md']); assert.equal(vault.snapshot(root).tasks.length, 0);
  fs.rmSync(path.join(root, 'Start here.md')); vaultRoot(); assert.deepEqual(fs.readdirSync(root), []); // deleted stays deleted
});
test('due dates come from the words, with the nearest year', () => {
  assert.equal(due('Pay it, due Fri 18 Dec', NOW), '2026-12-18'); assert.equal(due('due 2 Jan', NOW), '2027-01-02'); assert.equal(due('due 31 Feb', NOW), null); assert.equal(due('Done 15 Dec', NOW), null);
  assert.equal(when('2026-12-15', NOW).text, '1 day overdue'); assert.equal(when('2026-12-16', NOW).state, 'today'); assert.equal(when('2026-12-18', NOW).text, 'Due 18 Dec'); assert.equal(day(new Date(2026, 0, 5, 23, 59)), '2026-01-05');
});
test('Today: overdue, waiting on you, and finished since last time', () => {
  const r = today({ now: NOW, since: Date.parse('2026-12-16T00:00:00Z'),
    tasks: [{ text: '**You:** sign it', file: 'a.md' }, { text: 'You: pay it, due 10 Dec', file: 'a.md' }, { text: 'You: done', done: true, file: 'a.md' }, { text: 'Tell you: hi', file: 'a.md' }, { text: 'You: hidden', goal: { off: true }, file: 'b.md' }],
    goals: [{ name: 'Plan', due: '2026-12-07', done: 1, total: 3, file: 'a.md' }, { name: 'Ready', due: '2026-12-07', done: 3, total: 3, file: 'a.md' }],
    log: [['done', '1', 'claude', '2026-12-15T10:00:00Z'], ['done', '2', 'codex', '2026-12-16T01:00:00Z'], ['done', '3', 'claude', '2026-12-16T02:00:00Z'], ['reopened', '3', 'claude', '2026-12-16T03:00:00Z'], ['done', '4', 'you', '2026-12-16T03:00:00Z']].map(([event, id, by, at]) => ({ event, id, by, t: at, text: `task ${id}` })) });
  assert.deepEqual(r.overdue.map(x => [x.text, x.who]), [['Plan', ''], ['pay it, due 10 Dec', 'You']]); assert.deepEqual(r.waiting.map(x => x.text), ['sign it']); assert.deepEqual(r.finished.map(x => x.text), ['task 2']);
});
test('last looked: a day back the first time, then what was saved', t => { const root = fs.mkdtempSync(path.join(os.tmpdir(), 'spree-seen-')); t.after(() => fs.rmSync(root, { recursive: true, force: true })); assert.equal(lastSeen(root, 100000000), 13600000); markSeen(root, 500); assert.equal(lastSeen(root, 1000), 500); });
