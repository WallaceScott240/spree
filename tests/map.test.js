// Maps: projects, what an agent may and may not change, the check against the files, suggestions, the connector and the command.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { Maps, validate, say } = require('../lib/map');

const FILES = { 'door.js': "import { answer } from './desk.js';\nexport function open() { answer(); }\n", 'desk.js': "import { keep } from './files.js';\nexport function answer() { keep('note'); }\n", 'files.js': 'export function keep(x) { return x; }\n', '.env': 'KEY=very-secret-value\n' };
function setup(t) {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'spree-map-'))); t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  const root = path.join(base, 'My Shop'), vault = path.join(base, 'vault'); fs.mkdirSync(root); fs.mkdirSync(vault);
  const write = (f, s) => fs.writeFileSync(path.join(root, f), s); for (const [f, s] of Object.entries(FILES)) write(f, s);
  const maps = new Maps({ vault }), id = maps.add(root).id; maps.scan(id);
  return { base, root, vault, write, maps, id };
}
const ANSWER = { about: 'A small shop.', floors: [{ id: 'front', name: 'The front', does: 'Where people come in.' }, { id: 'back', name: 'The back', does: 'Where things are kept.' }],
  nodes: [{ id: 'door-js', floor: 'front', name: 'The door', does: 'Lets people in.', fails: 'It stays shut.', icon: 'key' }, { id: 'desk-js', floor: 'front', name: 'The desk', does: 'Answers people.', icon: 'nonsense' }, { id: 'ghost', floor: 'front', name: 'Ghost', does: 'Is not there.' }],
  edges: [{ from: 'door-js', to: 'desk-js', kind: 'call', what: 'A visitor' }, { from: 'door-js', to: 'files-js', kind: 'data', what: 'A coat', proof: { path: 'door.js', find: 'export function open()' } }, { from: 'files-js', to: 'door-js', kind: 'data', what: 'Made up', proof: { path: 'door.js', find: 'this is not in the file' } }],
  flows: [{ id: 'visit', name: 'A visit', example: 'Hello', steps: [{ edge: 'door-js>desk-js', says: 'Someone comes in.' }, { edge: 'desk-js>files-js', says: 'A note is kept.' }, { edge: 'desk-js>files-js', says: 'Done.', back: true }] }, { id: 'bad', name: 'Broken', steps: [{ edge: 'files-js>door-js', says: 'No such line.' }] }] };

test('projects: add once, refuse the home folder, remove without touching the folder', t => {
  const { maps, root, id } = setup(t);
  assert.equal(id, 'my-shop'); assert.equal(maps.add(root).id, id); assert.equal(maps.projects().length, 1);
  assert.throws(() => maps.add(os.homedir()), /home folder/); assert.throws(() => maps.load('../../etc'), /No project/);
  maps.remove(id); assert.deepEqual(maps.projects(), []); assert.ok(fs.existsSync(path.join(root, 'door.js')));
});
test('an agent\'s description is kept only where it holds up', t => {
  const { maps, id } = setup(t), r = maps.apply(id, `Here it is:\n\`\`\`json\n${JSON.stringify(ANSWER)}\n\`\`\``, 'claude'), map = maps.load(id), box = k => map.nodes.find(n => n.id === k);
  assert.deepEqual([r.described, r.flows, r.left.length], [2, 1, 2]);
  assert.equal(box('door-js').name, 'The door'); assert.equal(box('door-js').icon, 'key'); assert.notEqual(box('desk-js').icon, 'nonsense'); assert.equal(box('ghost'), undefined);
  assert.equal(map.edges.find(e => e.id === 'door-js>files-js').refs[0].line, 2); assert.equal(map.edges.some(e => e.what === 'Made up'), false);
  assert.deepEqual(map.flows.map(f => f.id), ['visit']); assert.deepEqual(validate(map), []);
  assert.throws(() => maps.apply(id, 'I could not do it, sorry', 'claude'), /not the JSON/); assert.throws(() => maps.apply(id, { nodes: [] }, 'claude'), /did not describe/);
});
test('a proof can never come from outside the project or from a secrets file', t => {
  const { maps, id, base } = setup(t); fs.writeFileSync(path.join(base, 'outside.txt'), 'text outside the project\n');
  for (const proof of [{ path: '.env', find: 'very-secret-value' }, { path: '../outside.txt', find: 'text outside the project' }, { path: path.join(base, 'outside.txt'), find: 'text outside the project' }, { path: '..\\outside.txt', find: 'text outside the project' }])
    assert.throws(() => maps.suggest(id, { item: 'door-js', field: 'does', text: 'x', proof: [proof] }), /Not proven/);
});
test('drawing again keeps what was described and follows the code', t => {
  const { maps, id, write } = setup(t); maps.apply(id, ANSWER, 'claude');
  write('extra.js', "import './door.js';\nexport const extra = 1;\n");
  let map = maps.scan(id); assert.equal(map.nodes.find(n => n.id === 'door-js').name, 'The door'); assert.ok(map.nodes.some(n => n.id === 'extra-js')); assert.equal(map.flows[0].id, 'visit'); assert.equal(map.about, 'A small shop.');
  write('desk.js', 'export function answer() {}\n'); map = maps.scan(id);
  assert.equal(map.edges.some(e => e.id === 'desk-js>files-js'), false); assert.deepEqual(map.flows, []); // that request is no longer true
});
test('check: exact, moved and gone', t => {
  const { maps, id, root, write } = setup(t); assert.match(say.check(maps.check(id)), /5 exact, 0 moved, 0 gone/);
  write('door.js', '// new first line\n' + FILES['door.js']); fs.rmSync(path.join(root, 'files.js'));
  const r = maps.check(id); assert.ok(r.moved.some(m => m.was === 1 && m.now === 2)); assert.deepEqual(r.broken.map(b => b.why), ['the file is gone']);
});
test('a suggestion waits for a yes and never overwrites newer words', t => {
  const { maps, id } = setup(t), good = { item: 'desk-js', field: 'does', text: 'Answers and keeps a note.', proof: [{ path: 'desk.js', find: "keep('note')" }], by: 'codex' };
  assert.throws(() => maps.suggest(id, { ...good, proof: [] }), /proofs/); assert.throws(() => maps.suggest(id, { ...good, field: 'refs' }), /Choose one of/);
  const before = maps.load(id), a = maps.suggest(id, good), b = maps.suggest(id, { ...good, text: 'Two.' }); assert.deepEqual(maps.load(id), before);
  maps.settle(a.id, true); assert.equal(maps.load(id).nodes.find(n => n.id === 'desk-js').does, good.text);
  assert.throws(() => maps.settle(b.id, true), /changed since/); maps.settle(b.id, false); assert.deepEqual(maps.pending(), []);
});
test('a damaged map says what to do', t => { const { maps, id } = setup(t); fs.writeFileSync(maps.file(id), '{"schema":"spree-map@2","floors":[],"nodes":[{"id":"a"}],"edges":[],"flows":[]}'); assert.throws(() => maps.load(id), /Scan the project again/); });
test('the connector and the command give the same answers', t => {
  const { vault, root, id } = setup(t), env = { ...process.env, SPREE_ROOT: vault }; fs.writeFileSync(path.join(vault, 'work.md'), '# Work\n\n- [ ] (P1) Ship it\n');
  const calls = [['tools/list'], ['tools/call', { name: 'spree_overview', arguments: {} }], ['tools/call', { name: 'map_impact', arguments: { box: 'files-js' } }], ['tools/call', { name: 'spree_complete_task', arguments: { task: 'Ship it' } }], ['tools/call', { name: 'constructor', arguments: {} }]];
  const r = spawnSync(process.execPath, [path.join(__dirname, '../mcp/spree-mcp.js')], { env, encoding: 'utf8', timeout: 20000, input: calls.map(([method, params], i) => JSON.stringify({ jsonrpc: '2.0', id: i, method, params })).join('\n') + '\n' });
  const by = new Map(r.stdout.trim().split('\n').map(l => JSON.parse(l)).map(m => [m.id, m.result])), said = i => by.get(i).content[0].text;
  assert.deepEqual(by.get(0).tools.filter(x => !x.annotations.readOnlyHint).map(x => x.name), ['spree_add_task', 'spree_complete_task', 'map_suggest', 'map_add_flow', 'map_delete_flow']);
  assert.match(said(1), /Ship it[\s\S]*my-shop/); assert.match(said(2), /Used directly by: \[desk-js\]/); assert.match(said(3), /Done: Ship it/); assert.equal(by.get(4).isError, true);
  assert.match(fs.readFileSync(path.join(vault, 'work.md'), 'utf8'), /- \[x\] \(P1\) Ship it/);
  const cli = (cwd, ...a) => spawnSync(process.execPath, [path.join(__dirname, '../bin/spree.js'), ...a], { cwd, env, encoding: 'utf8', timeout: 20000 });
  assert.match(cli(root, 'map', 'impact', 'files-js').stdout, /Used directly by: \[desk-js\]/); assert.equal(JSON.parse(cli(vault, 'map', '--project', id, '--json').stdout).id, id);
  const wrong = cli(root, 'map', 'trace', 'nope'); assert.equal(wrong.status, 1); assert.match(wrong.stderr, /Requests on this map/);
});
test('remap moves every reference that moved to its new line, and changes nothing else', t => {
  const { maps, id, write } = setup(t), before = maps.load(id);
  write('door.js', '// a new first line\n' + FILES['door.js']);
  const r = maps.check(id);
  assert.ok(r.moved.length > 0); assert.equal(r.broken.length, 0);
  const after = maps.remap(id);
  assert.deepEqual([after.remapped, after.moved.length, after.broken.length], [r.moved.length, 0, 0]);
  const map = maps.load(id);
  assert.deepEqual(map.nodes.map(n => n.name), before.nodes.map(n => n.name));
  assert.equal(maps.remap(id).remapped, 0);
});
test('an agent makes, changes and deletes requests: real lines only, proof for a new one, and only a press changes the map', t => {
  const { maps, id } = setup(t), file = maps.file(id), before = fs.readFileSync(file, 'utf8'), edges = maps.load(id).edges.map(e => e.id);
  assert.ok(edges.includes('door-js>desk-js') && edges.includes('desk-js>files-js'));
  const note = { name: 'Leave a note', example: 'Write this down', steps: [{ edge: 'door-js>desk-js', says: 'Comes in.' }, { edge: 'desk-js>files-js', says: 'Is noted.' }] };
  assert.throws(() => maps.proposeFlow(id, { flow: { ...note, steps: [{ edge: 'door-js>files-js', says: 'Skips the desk.' }, { edge: 'desk-js>files-js', says: 'x' }] } }), /no line door-js>files-js/);
  assert.throws(() => maps.proposeFlow(id, { flow: note, lines: [{ from: 'door-js', to: 'files-js', kind: 'call', what: 'Straight in', proof: [{ path: 'door.js', find: 'made_up(' }] }] }), /Not proven/);
  const made = maps.proposeFlow(id, { flow: { ...note, steps: [{ edge: 'door-js>files-js', says: 'Straight to the notes.' }, { edge: 'door-js>files-js', says: 'Kept.', back: true }] }, lines: [{ from: 'door-js', to: 'files-js', kind: 'data', what: 'A quick note', proof: [{ path: 'door.js', find: 'export function open()' }] }], by: 'Local model' });
  assert.equal(fs.readFileSync(file, 'utf8'), before); // nothing changed yet
  maps.settle(made.id, true);
  let map = maps.load(id);
  assert.deepEqual(map.flows.map(f => f.id), ['leave-a-note']);
  assert.equal(map.edges.find(e => e.id === 'door-js>files-js').refs[0].line, 2);
  const change = maps.proposeFlow(id, { flow: { ...note, id: 'leave-a-note', name: 'A short note' } }), stale = maps.proposeFlow(id, { flow: { ...note, id: 'leave-a-note', name: 'Other words' } });
  maps.settle(change.id, true);
  assert.deepEqual(maps.load(id).flows.map(f => f.name), ['A short note']);
  assert.throws(() => maps.settle(stale.id, true), /changed since/); maps.settle(stale.id, false);
  assert.throws(() => maps.proposeDelete(id, { flow: 'nope' }), /Requests: leave-a-note/);
  maps.settle(maps.proposeDelete(id, { flow: 'leave-a-note', by: 'Claude Code' }).id, true);
  map = maps.load(id); assert.deepEqual(map.flows, []); assert.deepEqual(maps.pending(), []);
});
test('requests in a chat answer become proposals; broken ones are reported, not kept', t => {
  const { maps, id } = setup(t);
  assert.match(maps.flowGuide(id), /door-js>desk-js: /); assert.match(maps.prompt(id, 'a request'), /spree-flow/);
  const ok = JSON.stringify({ flow: { name: 'Note', example: 'Note it', steps: [{ edge: 'door-js>desk-js', says: 'In.' }, { edge: 'desk-js>files-js', says: 'Noted.' }] } });
  const r = maps.takeProposals(id, `Here it is.\r\n\r\n\`\`\`spree-flow\r\n${ok}\r\n\`\`\`\n\`\`\`spree-flow\n{"flow":{"name":"Bad","example":"x","steps":[{"edge":"x>y","says":"a"},{"edge":"y>z","says":"b"}]}}\n\`\`\`\n\`\`\`spree-flow-delete\nnot json\n\`\`\``, 'Codex');
  assert.equal(r.text, 'Here it is.');
  assert.deepEqual(r.proposals.map(p => `${p.type}:${p.item}:${p.by}`), ['flow:note:Codex']);
  assert.match(r.problems[0], /no line x>y/); assert.match(r.problems[1], /not valid JSON/);
});
