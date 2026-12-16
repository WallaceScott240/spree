#!/usr/bin/env node
// spree's local code agent: answers questions about the project in the current folder with a model in Ollama, free and private.
// Read-only: it can read files, search and list folders, nothing else. The question comes on stdin:
//   node local-agent.mjs -p [--output-format json|stream-json] [--model <ollama model>] [--resume <session>]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';

const VERSION = 'spree local agent 1.0';
const OLLAMA = process.env.OLLAMA_HOST ? `http://${process.env.OLLAMA_HOST.replace(/^https?:\/\//, '')}` : 'http://127.0.0.1:11434';
// Good at using tools on an ordinary computer, best first. Any other installed model is used if none of these is.
const PREFERRED = ['qwen3:8b', 'qwen3.5:9b', 'qwen3:4b-instruct'];
const MAX_STEPS = 10, MAX_TOOL_OUT = 6000, CALL_TIMEOUT = 240000;
const SECRET_FILE = /(^|\/)(\.env(\..*)?|.*\.(pem|key|p12|pfx|keystore)|id_(rsa|ed25519|ecdsa|dsa))$/i;
const SKIP_DIR = new Set(['.git', 'node_modules', '.venv', 'venv', '__pycache__', 'dist', 'build', '.next']);

export function parseArgs(argv) {
  const o = { format: 'stream-json', prompt: null, schema: null, system: '', model: process.env.SPREE_LOCAL_MODEL || '', resume: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i], next = () => argv[++i];
    if (a === '--version') o.version = true;
    else if (a === '-p' || a === '--print') { if (argv[i + 1] && !argv[i + 1].startsWith('--')) o.prompt = next(); }
    else if (a === '--output-format') o.format = next();
    else if (a === '--json-schema') { try { o.schema = JSON.parse(next()); } catch { o.schema = null; } }
    else if (a === '--append-system-prompt') o.system = next();
    else if (a === '--model') o.model = next();
    else if (a === '--resume') o.resume = next();
    else if (a === '--max-steps') o.maxSteps = Math.min(30, Math.max(1, Number(next()) || MAX_STEPS));
    else if (/^--(disallowedTools|allowedTools|tools)$/.test(a)) { while (argv[i + 1] && !argv[i + 1].startsWith('--')) i++; }
    else if (a.startsWith('--') && argv[i + 1] && !argv[i + 1].startsWith('--')) i++; // other claude flags take a value
  }
  return o;
}

// A path inside the project only (no `..`, no links out), and never a secrets file.
export function safePath(root, rel) {
  let full = path.resolve(root, String(rel || '.'));
  // small models often write a project path as "/src/x.py": read it as relative to the project
  if (!fs.existsSync(full) && path.isAbsolute(String(rel))) full = path.resolve(root, String(rel).replace(/^\/+/, ''));
  let real; try { real = fs.realpathSync(full); } catch { throw new Error(`not found: ${rel}${suggest(root, rel)}`); }
  const base = fs.realpathSync(root);
  if (real !== base && !real.startsWith(base + path.sep)) throw new Error('outside the project');
  const relPath = path.relative(base, real).split(path.sep).join('/');
  if (SECRET_FILE.test(relPath)) throw new Error('secrets files are not read');
  return real;
}

// "did you mean": project files with the same name, so a wrong folder costs one step, not the whole answer
function suggest(root, rel) {
  const name = path.basename(String(rel || ''));
  if (!name) return '';
  try {
    const hits = execFileSync('git', ['ls-files', '--', `*${name}`], { cwd: root, encoding: 'utf8', timeout: 10000 }).split('\n').filter(Boolean).slice(0, 5);
    return hits.length ? `. Files with that name: ${hits.join(', ')}` : '';
  } catch { return ''; }
}

export function makeTools(root) {
  const clip = s => (s.length > MAX_TOOL_OUT ? s.slice(0, MAX_TOOL_OUT) + `\n… (${s.length - MAX_TOOL_OUT} more characters cut)` : s);
  return {
    read_file({ path: p, start_line = 1, max_lines = 250 }) {
      const lines = fs.readFileSync(safePath(root, p), 'utf8').split('\n');
      const from = Math.max(1, Number(start_line) || 1), n = Math.min(400, Math.max(1, Number(max_lines) || 250));
      return clip(lines.slice(from - 1, from - 1 + n).map((l, i) => `${from + i}: ${l}`).join('\n') + (from - 1 + n < lines.length ? `\n(${lines.length} lines in all)` : ''));
    },
    search({ pattern, path: p = '.' }) {
      let re; try { re = new RegExp(String(pattern), 'i'); } catch { re = new RegExp(String(pattern).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'); }
      const where = safePath(root, p), hits = [], base = fs.realpathSync(root), end = Date.now() + 15000;
      const look = full => {
        const rel = path.relative(base, full).split(path.sep).join('/');
        if (SECRET_FILE.test(rel)) return; // never pass on lines from secrets files
        let text; try { if (fs.statSync(full).size > 1024 * 1024) return; text = fs.readFileSync(full, 'utf8'); } catch { return; }
        if (text.includes('\0')) return;
        let n = 0; for (const [i, l] of text.split('\n').entries()) if (l.length < 2000 && re.test(l)) { hits.push(`${rel}:${i + 1}: ${l.trim().slice(0, 200)}`); if (++n === 4) return; }
      };
      const walk = dir => { let list; try { list = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; } for (const e of list) { if (hits.length >= 60 || Date.now() > end) return; const full = path.join(dir, e.name); if (e.isDirectory()) { if (!SKIP_DIR.has(e.name)) walk(full); } else if (e.isFile()) look(full); } };
      if (fs.statSync(where).isFile()) look(where); else walk(where);
      return clip(hits.join('\n') || 'no matches');
    },
    list_dir({ path: p = '.' }) {
      const dir = safePath(root, p);
      return clip(fs.readdirSync(dir, { withFileTypes: true }).filter(e => !SKIP_DIR.has(e.name)).map(e => e.name + (e.isDirectory() ? '/' : '')).sort().join('\n'));
    },
  };
}

const TOOL_SPECS = [
  { name: 'read_file', description: 'Read lines of a file in the project, with line numbers.', parameters: { type: 'object', properties: { path: { type: 'string' }, start_line: { type: 'integer' }, max_lines: { type: 'integer' } }, required: ['path'] } },
  { name: 'search', description: 'Search the project for a regular expression; returns path:line: text.', parameters: { type: 'object', properties: { pattern: { type: 'string' }, path: { type: 'string', description: 'folder or file to search, default the whole project' } }, required: ['pattern'] } },
  { name: 'list_dir', description: 'List a folder in the project.', parameters: { type: 'object', properties: { path: { type: 'string' } } } },
].map(f => ({ type: 'function', function: f }));

async function chat(body) {
  const res = await fetch(`${OLLAMA}/api/chat`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ stream: false, think: false, keep_alive: '10m', options: { num_ctx: 32768, temperature: 0.2 }, ...body }), signal: AbortSignal.timeout(CALL_TIMEOUT) });
  if (!res.ok) throw new Error(`Ollama: ${res.status} ${(await res.text()).slice(0, 200)}`);
  return (await res.json()).message || {};
}

export async function pickModel(wanted) {
  if (wanted) return wanted;
  let names = [];
  try { names = ((await (await fetch(`${OLLAMA}/api/tags`, { signal: AbortSignal.timeout(5000) })).json()).models || []).map(m => m.name); }
  catch { throw new Error('Ollama is not running. Start it (open the Ollama app, or run ollama serve) and ask again.'); }
  const found = PREFERRED.find(m => names.includes(m)) || names[0];
  if (!found) throw new Error('No local model found in Ollama. Pull one, e.g. qwen3:8b.');
  return found;
}

const sessionsDir = path.join(os.homedir(), '.spree', 'local-agent-sessions');
function loadSession(id) { try { return JSON.parse(fs.readFileSync(path.join(sessionsDir, `${String(id).replace(/[^a-z0-9-]/gi, '')}.json`), 'utf8')); } catch { return []; } }
function saveSession(id, turns) { try { fs.mkdirSync(sessionsDir, { recursive: true }); fs.writeFileSync(path.join(sessionsDir, `${id}.json`), JSON.stringify(turns.slice(-4))); } catch {} }

// Files the question names are read up front (a small model tends to search for a file's name instead of opening
// it), along with the lines where each one mentions another, which is usually what "how A uses B" is about.
export function preload(root, question, tools) {
  const named = [...new Set(String(question).match(/[\w./-]+\.(?:py|js|jsx|ts|tsx|mjs|cjs|go|rs|rb|java|kt|swift|php|cs|vue|svelte)\b/g) || [])]
    .filter(p => { try { return fs.statSync(safePath(root, p)).isFile(); } catch { return false; } }).slice(0, 3);
  if (!named.length) return [];
  const parts = named.map(p => `=== ${p} ===\n${tools.read_file({ path: p, max_lines: 300 })}`);
  for (const a of named) for (const b of named) {
    if (a === b) continue;
    const stem = path.basename(b).replace(/\.[^.]+$/, '');
    const hits = tools.search({ pattern: stem, path: a });
    if (hits !== 'no matches') parts.push(`=== where ${a} mentions ${stem} ===\n${hits}`);
  }
  return [{ role: 'user', content: `Files named in my question, already read for you (read_file more lines if you need them):\n\n${parts.join('\n\n')}` }];
}

// The loop: the model calls tools until it can answer, then (if a schema was given) writes the answer in it.
export async function runAgent({ root, question, system = '', schema = null, model, resume = null, maxSteps = MAX_STEPS, chatFn = chat, onTool = () => {} }) {
  const tools = makeTools(root);
  const earlier = resume ? loadSession(resume) : [];
  const messages = [
    { role: 'system', content: `You answer questions about the codebase in ${path.basename(root)}. Use the tools to look at the real code before answering: search and read_file. Cite path:line. Never guess; if you could not check something, say so. Be brief.${system ? `\n\n${system}` : ''}` },
    ...earlier.flatMap(t => [{ role: 'user', content: t.q }, { role: 'assistant', content: t.a }]),
    ...preload(root, question, tools),
    { role: 'user', content: question },
  ];
  let text = '';
  for (let step = 0; step < maxSteps; step++) {
    // older tool results shrink to a short note so a long hunt stays inside the model's window
    messages.forEach((m, i) => { if (m.role === 'tool' && i < messages.length - 6 && m.content.length > 600) m.content = m.content.slice(0, 600) + '\n… (shortened; read it again if needed)'; });
    const msg = await chatFn({ model, messages, tools: TOOL_SPECS });
    messages.push(msg);
    const calls = msg.tool_calls || [];
    if (!calls.length) { text = String(msg.content || '').trim(); break; }
    for (const c of calls) {
      const name = c.function?.name, args = typeof c.function?.arguments === 'string' ? JSON.parse(c.function.arguments || '{}') : (c.function?.arguments || {});
      onTool(name, args);
      let out; try { out = tools[name] ? tools[name](args) : `unknown tool ${name}`; } catch (e) { out = `error: ${e.message}`; }
      messages.push({ role: 'tool', tool_name: name, content: String(out) });
    }
  }
  if (!text) { const last = await chatFn({ model, messages: [...messages, { role: 'user', content: 'Answer now from what you have read.' }] }); text = String(last.content || '').trim(); }
  let structured = null;
  if (schema) {
    const shaped = await chatFn({ model, format: schema, messages: [...messages, { role: 'assistant', content: text }, { role: 'user', content: 'Now give that same answer as JSON that matches the required format exactly, keeping the file references.' }] });
    try { structured = JSON.parse(shaped.content); } catch {}
  }
  const session = resume && earlier.length ? resume : crypto.randomBytes(8).toString('hex');
  saveSession(session, [...earlier, { q: question, a: text }]);
  return { text, structured, session };
}

async function main() {
  const o = parseArgs(process.argv.slice(2));
  if (o.version) { console.log(VERSION); return; }
  const question = (o.prompt ?? fs.readFileSync(0, 'utf8')).trim().slice(0, 8000);
  const emit = ev => process.stdout.write(JSON.stringify(ev) + '\n');
  const NAMES = { read_file: 'Read', search: 'Grep', list_dir: 'Glob' };
  try {
    const model = await pickModel(o.model);
    const r = await runAgent({ root: process.cwd(), question, system: o.system, schema: o.schema, model, resume: o.resume, maxSteps: o.maxSteps,
      onTool: (name, args) => { if (o.format === 'stream-json') emit({ type: 'assistant', message: { content: [{ type: 'tool_use', name: NAMES[name] || name, input: { file_path: args.path, pattern: args.pattern, path: args.path } }] } }); } });
    emit({ type: 'result', subtype: 'success', is_error: false, result: r.text, ...(r.structured ? { structured_output: r.structured } : {}), session_id: r.session, model });
  } catch (e) {
    emit({ type: 'result', subtype: 'error', is_error: true, result: `Local model: ${e.message}` });
    process.exitCode = 1;
  }
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith('local-agent.mjs')) main();
