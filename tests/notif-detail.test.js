// Inside a notification (lib/notif-detail.js): who made it, from the agents' own sessions, and a summary by the
// lightest local model. The model and sessions are pretend; nothing here talks to Ollama.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Notifier } = require('../lib/notify');
const { NotifDetails, findAuthor, pickModel } = require('../lib/notif-detail');

function setup(t) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'spree-detail-')));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, '.spree')); fs.mkdirSync(path.join(root, 'notes'));
  const notifier = new Notifier({ root });
  const asked = [], chat = async ({ model, messages }) => { asked.push({ model, ...messages[0] }); return { content: `Summary by ${model}` }; };
  return { root, notifier, asked, chat };
}

test('the lightest model that can do it: a small one for text, one that can see for a picture', async () => {
  const list = [{ name: 'qwen3:8b', size: 5e9 }, { name: 'gemma3:4b', size: 3.3e9 }, { name: 'qwen3:4b-instruct', size: 2.5e9 }, { name: 'tiny-other', size: 1e9 }];
  assert.equal(await pickModel({ list }), 'qwen3:4b-instruct');
  const real = global.fetch; global.fetch = async (_, o) => ({ ok: true, json: async () => ({ capabilities: JSON.parse(o.body).model === 'gemma3:4b' ? ['completion', 'vision'] : ['completion'] }) });
  try { assert.equal(await pickModel({ list, image: true }), 'gemma3:4b'); } finally { global.fetch = real; }
});

test('the author is the session that named the file as it appeared; a later read never counts', async t => {
  const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'spree-home-'))); t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const claude = path.join(home, '.claude/projects/p'), codex = path.join(home, '.codex/sessions/2026/12/17');
  fs.mkdirSync(claude, { recursive: true }); fs.mkdirSync(codex, { recursive: true });
  const at = Date.now() - 600e3, ts = ms => new Date(at + ms).toISOString(), line = (ms, body) => JSON.stringify({ timestamp: ts(ms), ...body });
  fs.writeFileSync(path.join(codex, 'a.jsonl'), line(-20e3, { patch: '*** Begin Patch\n*** Add File: /v/notes/plan.md\n+hi' }) + '\n');
  fs.writeFileSync(path.join(claude, 's.jsonl'), [
    line(-5e3, { name: 'Write', input: { file_path: '/v/notes/draft.md', content: 'x' } }),
    line(-9e3, { name: 'Bash', input: { command: 'cp /tmp/run.sh notes/' } }), // a copy names only the file name
    line(+500e3, { name: 'Read', input: { file_path: '/v/notes/late.md' } }), // read long after it appeared
  ].join('\n') + '\n');
  const ask = f => findAuthor({ abs: `/v/notes/${f}`, rel: `notes/${f}`, at, home });
  assert.deepEqual(await ask('plan.md'), { by: 'Codex', sure: true });
  assert.deepEqual(await ask('draft.md'), { by: 'Claude', sure: true });
  assert.deepEqual(await ask('run.sh'), { by: 'Claude', sure: false });
  assert.deepEqual(await ask('late.md'), { by: '', sure: false });
  assert.deepEqual(await ask('other.md'), { by: '', sure: false });
  const win = 'C:\\v\\notes\\win.md'; // a Windows path, written escaped in the session's JSON
  fs.appendFileSync(path.join(claude, 's.jsonl'), line(-3e3, { name: 'Write', input: { file_path: win } }) + '\n');
  assert.deepEqual(await findAuthor({ abs: win, rel: 'notes/win.md', at, home }), { by: 'Claude', sure: true });
});

test('a summary is made once, from the file itself, and kept; task authors come from the log', async t => {
  const { root, notifier, asked, chat } = setup(t);
  fs.writeFileSync(path.join(root, 'notes/plan.md'), '# Plan\n- [ ] Ship the remap button\n');
  const file = notifier.add({ kind: 'file', text: 'New file: notes/plan.md', target: { file: 'notes/plan.md' } });
  const task = notifier.add({ kind: 'task', by: 'codex', text: 'Codex added: Ship the remap button', target: { file: 'notes/plan.md', task: 'abc' } });
  const gone = notifier.add({ kind: 'file', text: 'Removed: notes/old.md' });
  const d = new NotifDetails({ root, notifier, chat, pick: async () => 'small:1b', author: async () => ({ by: 'Claude', sure: true }) });
  assert.deepEqual(await d.get(file.id), { by: 'Claude', sure: true, model: 'small:1b', summary: 'Summary by small:1b' });
  assert.match(asked[0].content, /# Plan/);
  assert.equal((await d.get(task.id)).by, 'Codex');
  assert.match(asked[1].content, /Around it in notes\/plan\.md/);
  assert.match((await d.get(gone.id)).summary, /removed/);
  await d.get(file.id); assert.equal(asked.length, 2); // kept, not asked again
  assert.equal(new NotifDetails({ root, notifier }).all()[file.id].by, 'Claude');
  await assert.rejects(d.get('nope'), /gone/);
});

test('one at a time: opening many never runs several models at once', async t => {
  const { root, notifier } = setup(t);
  const ids = [1, 2, 3].map(i => notifier.add({ kind: 'map', text: `Drawn ${i}` }).id);
  let running = 0, most = 0;
  const chat = async () => { most = Math.max(most, ++running); await new Promise(r => setTimeout(r, 20)); running--; return { content: 'ok' }; };
  const d = new NotifDetails({ root, notifier, chat, pick: async () => 'm' });
  await Promise.all(ids.map(id => d.get(id)));
  assert.equal(most, 1);
});
