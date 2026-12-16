// spree's local agent: flag parsing, read-only file access, the tool loop and the schema answer.
import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { parseArgs, safePath, makeTools, runAgent } from '../lib/local-agent.mjs';

const project = () => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'spree-la-')));
  fs.mkdirSync(path.join(root, 'src'));
  fs.writeFileSync(path.join(root, 'src/app.py'), 'def pay():\n    return charge()\n');
  fs.writeFileSync(path.join(root, '.env'), 'KEY=not-for-the-model\n');
  return root;
};

test('takes the flags spree passes, ignoring the rest', () => {
  const o = parseArgs(['-p', '--output-format', 'stream-json', '--verbose', '--json-schema', '{"type":"object"}', '--append-system-prompt', 'map rules',
    '--disallowedTools', 'Read(big.html)', 'Read(x)', '--strict-mcp-config', '--mcp-config', '{}', '--model', 'qwen3:8b', '--resume', 'abc']);
  assert.equal(o.prompt, null, 'question comes on stdin');
  assert.deepEqual(o.schema, { type: 'object' });
  assert.equal(o.system, 'map rules'); assert.equal(o.model, 'qwen3:8b'); assert.equal(o.resume, 'abc'); assert.equal(o.format, 'stream-json');
  assert.equal(parseArgs(['-p', 'why?', '--output-format', 'json']).prompt, 'why?');
});

test('reads only inside the project and never secrets files', () => {
  const root = project();
  assert.ok(safePath(root, 'src/app.py').endsWith('app.py'));
  assert.throws(() => safePath(root, '../../etc/passwd'), /outside the project|not found/);
  assert.throws(() => safePath(root, '.env'), /secrets/);
  if (process.platform !== 'win32') { fs.symlinkSync('/etc/hosts', path.join(root, 'link')); assert.throws(() => safePath(root, 'link'), /outside the project/); } // making links needs special rights on Windows
  const t = makeTools(root);
  assert.match(t.read_file({ path: 'src/app.py' }), /^1: def pay/);
  assert.match(t.search({ pattern: 'charge' }), /src\/app\.py:2/);
  assert.equal(t.search({ pattern: 'not-for-the-model' }), 'no matches', 'search never shows secrets files');
  assert.match(t.list_dir({}), /src\//);
  assert.equal(t.search({ pattern: 'charge(' }).split('\n').length, 1, 'a pattern that is not a valid expression is searched as it is written');
});

test('loop: tool calls run, then the answer and the schema-shaped answer come back', async () => {
  const root = project(), calls = [];
  const replies = [
    { role: 'assistant', content: '', tool_calls: [{ function: { name: 'read_file', arguments: { path: 'src/app.py' } } }] },
    { role: 'assistant', content: 'pay() calls charge() at src/app.py:2.' },
    { role: 'assistant', content: '{"title":"Payments","answer":"pay() calls charge()","items":[]}' },
  ];
  const r = await runAgent({ root, question: 'how does paying work?', schema: { type: 'object' }, model: 'm', chatFn: async body => { calls.push(body); return replies.shift(); }, onTool: () => {} });
  assert.equal(r.text, 'pay() calls charge() at src/app.py:2.');
  assert.equal(r.structured.title, 'Payments');
  const toolMsg = calls[1].messages.find(m => m.role === 'tool');
  assert.match(toolMsg.content, /return charge\(\)/);
  assert.deepEqual(calls[2].format, { type: 'object' });
});

test('a project path written with a leading slash still reads, and a wrong folder gets a suggestion', () => {
  const root = project();
  fs.writeFileSync(path.join(root, '.gitignore'), '');
  execFileSync('git', ['init', '-q'], { cwd: root }); execFileSync('git', ['add', 'src/app.py'], { cwd: root });
  assert.ok(safePath(root, '/src/app.py').endsWith(path.join('src', 'app.py')));
  assert.throws(() => safePath(root, 'lib/app.py'), /Files with that name: src\/app\.py/);
});

test('files named in the question are read up front, with where one mentions the other', async () => {
  const { preload } = await import('../lib/local-agent.mjs');
  const root = project();
  fs.writeFileSync(path.join(root, 'src/guard.py'), 'def stamp():\n    return 1\n');
  fs.writeFileSync(path.join(root, 'src/bash.py'), 'from .guard import stamp\nstamp()\n');
  const [msg] = preload(root, 'Issues in src/guard.py and how src/bash.py uses it? Also nope.py', makeTools(root));
  assert.match(msg.content, /=== src\/guard\.py ===\n1: def stamp/);
  assert.match(msg.content, /where src\/bash\.py mentions guard ===\n.*bash\.py:1: from \.guard/);
  assert.ok(!/nope\.py ===/.test(msg.content));
  assert.deepEqual(preload(root, 'how does paying work?', makeTools(root)), []);
});
