// Asking agents: what they are allowed, that questions never become arguments, live answers, stopping, and separate conversations.
const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const os = require('node:os');
const path = require('node:path');
const { Agents, eventReader } = require('../lib/agents');
const { start, stop, WINDOWS } = require('../lib/run');

function fake(reply) {
  const seen = [], starter = (file, args, opts) => {
    const c = new EventEmitter(); Object.assign(c, { stdout: new EventEmitter(), stderr: new EventEmitter(), exitCode: null, pid: 0, kill() { this.emit('close', null); } }); c.stdin = Object.assign(new EventEmitter(), { end: text => { seen.push({ file, args, opts, text }); if (reply) setImmediate(() => { c.stdout.emit('data', Buffer.from(reply)); c.emit('close', 0); }); } }); return c;
  };
  return { seen, agents: new Agents({ finder: name => `/bin/${name}`, starter }) };
}
const result = JSON.stringify({ type: 'result', result: 'It works.', session_id: 'abc-123' });

test('agents may only read, and a question goes in on stdin', async () => {
  const { seen, agents } = fake(result), nasty = '"; rm -rf / & echo %PATH% $(whoami)';
  for (const engine of ['claude', 'local']) assert.equal(await agents.ask({ engine, root: '/p', system: 'Be kind.', question: nasty, topic: 'shop' }), 'It works.');
  for (const s of seen) { assert.ok(s.text.includes(nasty)); assert.ok(!s.args.some(a => a.includes('rm -rf'))); assert.match(s.text, /Never open files that hold secrets/); }
  const a = seen[0].args; assert.equal(a[a.indexOf('--allowedTools') + 1], 'Read,Grep,Glob'); assert.match(a[a.indexOf('--disallowedTools') + 1], /Edit,Write.*Bash/);
  assert.equal(seen[1].opts.env.ELECTRON_RUN_AS_NODE, '1'); // inside the app the local agent must run as a script and end
  const codex = fake('  Fine.\n'); assert.equal(await codex.agents.ask({ engine: 'codex', root: '/p', question: 'hi' }), 'Fine.'); assert.deepEqual(codex.seen[0].args.slice(0, 3), ['exec', '-s', 'read-only']);
});
test('each agent keeps its own conversation per project, and forgets it when asked', async () => {
  const { seen, agents } = fake(result), ask = (engine, topic) => agents.ask({ engine, root: '/p', question: 'q', topic }), resumed = i => seen[i].args.includes('--resume');
  await ask('claude', 'a'); await ask('claude', 'a'); await ask('local', 'a'); await ask('claude', 'b'); agents.forget('a', 'claude'); await ask('claude', 'a');
  assert.deepEqual([0, 1, 2, 3, 4].map(resumed), [false, true, false, false, false]);
});
test('stopping, a missing agent and a failure are said plainly', async () => {
  const { agents } = fake(null), p = agents.ask({ engine: 'claude', root: '/p', question: 'q', job: 'j' }); assert.equal(agents.stop('j'), true); await assert.rejects(p, /^Error: Stopped\.$/); assert.equal(agents.jobs.size, 0);
  await assert.rejects(new Agents({ finder: () => null }).ask({ engine: 'codex', root: '/p', question: 'q' }), /Codex is not installed/);
  await assert.rejects(fake(JSON.stringify({ type: 'result', is_error: true, result: 'Out of credit' })).agents.ask({ engine: 'claude', root: '/p', question: 'q' }), /Out of credit/);
  await assert.rejects(agents.ask({ engine: 'constructor', root: '/p', question: 'q' }), /Unknown agent/);
});
test('a live answer: what the agent is doing, its words as they come, from pieces of any size', () => {
  const seen = [], r = eventReader(e => seen.push(e)), say = text => ({ type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'text_delta', text } } }), fresh = { type: 'stream_event', event: { type: 'message_start' } };
  const bytes = Buffer.from([fresh, say('Let me look.'), { type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Read', input: { file_path: 'C:\\x\\shop.py' } }] } }, fresh, say('It '), say('stops – é.'), { type: 'result', result: 'done' }].map(x => JSON.stringify(x)).join('\n'));
  for (let i = 0; i < bytes.length; i += 7) r.read(bytes.subarray(i, i + 7));
  assert.equal(r.result().result, 'done'); assert.deepEqual(seen, [{ text: 'Let me look.' }, { status: 'Reading shop.py' }, { text: 'It ' }, { text: 'It stops – é.' }]);
});
test('programs start for real, with their question on stdin', async () => {
  const child = start(process.execPath, ['-e', 'process.stdin.pipe(process.stdout)'], { cwd: os.tmpdir() }); let out = ''; child.stdout.on('data', d => { out += d; }); child.stdin.end('héllo "there"');
  assert.equal(await new Promise(r => child.on('close', r)), 0); assert.equal(out, 'héllo "there"');
  const slow = start(process.execPath, ['-e', 'setInterval(() => {}, 1000)']), gone = new Promise(r => slow.on('close', r)); stop(slow); await gone; // would time out if stopping did nothing
  if (WINDOWS) assert.throws(() => start(path.join(os.tmpdir(), 'x.cmd'), ['a & calc']), /cannot be passed safely/);
});
