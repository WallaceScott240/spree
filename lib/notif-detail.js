// What sits inside an opened notification: who made it, and a short summary by the lightest local model in Ollama.
// Worked out only when he opens one, one at a time, and kept in .spree/notif-details.json so it is done once.
// Nothing leaves this Mac: agent sessions are read from disk, the model runs on loopback.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const readline = require('node:readline');
const { WHO } = require('./notify');

const OLLAMA = `http://${(process.env.OLLAMA_HOST || '127.0.0.1:11434').replace(/^https?:\/\//, '')}`;
const TAGS = `${OLLAMA}/api/tags`, SHOW = `${OLLAMA}/api/show`, CHAT = `${OLLAMA}/api/chat`;
const IMAGE = /\.(png|jpe?g|gif|webp)$/i, TEXT_LIMIT = 6000, IMAGE_LIMIT = 8 * 1024 * 1024, KEEP = 1000;
// Small, fast models first; any other installed model only if none of these is there, smallest first.
const LIGHT = ['qwen3:4b-instruct', 'gemma3:4b', 'qwen3.5:4b', 'llama3.2:3b', 'qwen3:1.7b'];

// Which agent made a file: the session that named it in the minutes before it appeared. A write (Claude's Write,
// Codex's Add File) is certain; a command that names it, such as a copy, is a "probably". Lines are judged by their
// own time, so a session that only reads the file later never counts.
const BEFORE = 3 * 60 * 1000, AFTER = 60 * 1000;
function recentSessions(dir, since, depth = 4) {
  const out = [];
  const walk = (d, left) => {
    let entries = []; try { entries = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      const p = path.join(d, e.name);
      if (e.isDirectory() && left > 0) walk(p, left - 1);
      else if (e.isFile() && e.name.endsWith('.jsonl')) { try { if (fs.statSync(p).mtimeMs >= since) out.push(p); } catch {} }
    }
  };
  walk(dir, depth);
  return out;
}
// The session lines that name any of the patterns, read line by line (no grep: this runs on Windows too).
async function grepLines(patterns, file) {
  const out = [], lines = readline.createInterface({ input: fs.createReadStream(file, { encoding: 'utf8' }), crlfDelay: Infinity });
  for await (const l of lines) if (patterns.some(p => l.includes(p))) out.push(l);
  return out;
}
async function findAuthor({ abs, rel, at, home = os.homedir() }) {
  const name = path.basename(rel), probably = new Set(), json = JSON.stringify(abs).slice(1, -1); // Windows paths are escaped in JSON
  const wrote = { Claude: `"name":"Write","input":{"file_path":"${json}"`, Codex: `Add File: ${json}` };
  for (const [who, dir] of [['Claude', path.join(home, '.claude/projects')], ['Codex', path.join(home, '.codex/sessions')]]) {
    for (const file of recentSessions(dir, at - BEFORE)) {
      for (const line of await grepLines([...new Set([abs, json, rel, name])], file)) {
        let when = NaN; try { when = Date.parse(JSON.parse(line).timestamp); } catch {}
        if (!(when >= at - BEFORE && when <= at + AFTER)) continue;
        if (line.includes(wrote[who])) return { by: who, sure: true };
        probably.add(who);
      }
    }
  }
  return probably.size === 1 ? { by: [...probably][0], sure: false } : { by: '', sure: false };
}

async function installed() {
  const r = await fetch(TAGS, { signal: AbortSignal.timeout(3000) }).catch(() => null);
  if (!r?.ok) throw new Error('Ollama is not running, so there is no local summary. Open the Ollama app, or run ollama serve.');
  return (await r.json()).models || [];
}
async function canSee(name) {
  const r = await fetch(SHOW, { method: 'POST', body: JSON.stringify({ model: name }), signal: AbortSignal.timeout(5000) }).catch(() => null);
  return r?.ok ? ((await r.json()).capabilities || []).includes('vision') : false;
}
// The lightest model that can do the job; for a picture, the lightest one that can see.
async function pickModel({ image = false, list } = {}) {
  const models = list || await installed();
  const ranked = [...models].sort((a, b) => {
    const ia = LIGHT.indexOf(a.name), ib = LIGHT.indexOf(b.name);
    return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || a.size - b.size;
  });
  for (const m of ranked) if (!image || await canSee(m.name)) return m.name;
  throw new Error(image ? 'No local model that can see pictures is installed (gemma3:4b can).' : 'No local model is installed. Pull one, e.g. qwen3:4b-instruct.');
}

// One short answer from Ollama on this computer, with a time limit.
async function ollamaChat({ model, messages, maxTokens = 140 }) {
  const r = await fetch(CHAT, { method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(120000), body: JSON.stringify({ model, messages, stream: false, think: false, keep_alive: '10m', options: { num_predict: maxTokens, temperature: 0.4 } }) });
  if (!r.ok) throw new Error(`The local model returned ${r.status}`);
  return (await r.json()).message || {};
}

class NotifDetails {
  constructor({ root, notifier, chat = ollamaChat, pick = pickModel, author = findAuthor }) {
    Object.assign(this, { root, notifier, chat, pick, author });
    this.file = path.join(root, '.spree/notif-details.json');
    this.queue = Promise.resolve();
  }
  all() { try { return JSON.parse(fs.readFileSync(this.file, 'utf8')); } catch { return {}; } }
  keep(id, detail) {
    const all = { ...this.all(), [id]: detail }, ids = Object.keys(all);
    for (const old of ids.slice(0, Math.max(0, ids.length - KEEP))) delete all[old];
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const next = `${this.file}.new`; fs.writeFileSync(next, JSON.stringify(all)); fs.renameSync(next, this.file);
  }
  // One at a time, so opening many never runs several models at once.
  get(id) { const run = this.queue.then(() => this.make(id)); this.queue = run.catch(() => {}); return run; }
  async make(id) {
    const cached = this.all()[id];
    if (cached?.summary) return cached;
    const n = this.notifier.list().find(x => x.id === id);
    if (!n) throw new Error('That notification is gone');
    const rel = n.target?.file || n.target?.folder || '', abs = rel && path.join(this.root, rel);
    let by = n.by ? (WHO[n.by] || n.by) : n.kind === 'map' ? 'spree' : '', sure = Boolean(by);
    if (!by && rel && n.kind === 'file') ({ by, sure } = await this.author({ abs, rel, at: n.at }));
    const detail = { by, sure, ...(await this.summarise(n, abs)) };
    this.keep(id, detail);
    return detail;
  }
  async summarise(n, abs) {
    const ask = 'In one or two short, plain sentences, say what this is and why it might matter to its owner. No preamble, no lists.';
    if (/^Removed: /.test(n.text)) return { summary: 'This was removed, so there is nothing left to read.' };
    if (n.kind === 'task') {
      // The task with the lines around it in its note, not the whole note.
      let near = ''; try { const lines = fs.readFileSync(abs, 'utf8').split('\n'), words = n.text.slice(n.text.indexOf(': ') + 2, n.text.indexOf(': ') + 50), at = lines.findIndex(l => l.includes(words)); if (at >= 0) near = `\n\nAround it in ${n.target.file}:\n${lines.slice(Math.max(0, at - 12), at + 12).join('\n').slice(0, TEXT_LIMIT)}`; } catch {}
      const model = await this.pick();
      return { model, summary: await this.say(model, `${ask}\n\nThe notification: ${n.text}${near}`) };
    }
    let stat = null; try { stat = abs ? fs.statSync(abs) : null; } catch {}
    if (abs && !stat) return { summary: 'This file is no longer there, so there is nothing to summarise.' };
    if (stat?.isDirectory()) {
      const inside = fs.readdirSync(abs).filter(f => !f.startsWith('.')).slice(0, 40);
      const model = await this.pick();
      return { model, summary: await this.say(model, `${ask}\n\nA new folder: ${n.target.folder}\nIt holds: ${inside.join(', ') || 'nothing yet'}`) };
    }
    if (stat && IMAGE.test(abs)) {
      if (stat.size > IMAGE_LIMIT) return { summary: 'A picture too large to summarise here.' };
      const model = await this.pick({ image: true });
      return { model, summary: await this.say(model, `${ask}\n\nThis picture is ${path.basename(abs)}.`, [fs.readFileSync(abs).toString('base64')]) };
    }
    let body = '';
    if (stat) {
      const fd = fs.openSync(abs, 'r'), buf = Buffer.alloc(Math.min(stat.size, TEXT_LIMIT)); fs.readSync(fd, buf, 0, buf.length, 0); fs.closeSync(fd);
      if (buf.includes(0)) return { summary: `A ${path.extname(abs).slice(1) || 'binary'} file of ${Math.ceil(stat.size / 1024)} KB that is not text.` };
      body = `\n\nThe file ${n.target.file}${stat.size > TEXT_LIMIT ? ' (start of it)' : ''}:\n${buf.toString('utf8')}`;
    }
    const model = await this.pick();
    return { model, summary: await this.say(model, `${ask}\n\nThe notification: ${n.text}${body}`) };
  }
  async say(model, content, images) {
    const r = await this.chat({ model, maxTokens: 140, messages: [{ role: 'user', content, ...(images ? { images } : {}) }] });
    return String(r.content || '').replace(/<think>[\s\S]*?<\/think>/g, '').trim() || 'The local model gave no summary.';
  }
}

module.exports = { NotifDetails, findAuthor, pickModel };
