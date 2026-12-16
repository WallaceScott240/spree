// Daily usage for the overview chart: Claude Code and Codex tokens, plus
// your own messages, read from the local logs each tool already keeps.
// Results are cached per file (size + mtime), so only new or changed logs are read.
const fs = require('fs');
const os = require('os');
const path = require('path');
const readline = require('readline');

const HOME = os.homedir();
const DAYS = 60;
const CACHE = () => path.join(require('./home').home(), 'usage-cache.json');

const day = (ms) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

function files(dir, test, out = []) {
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const e of entries) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) files(p, test, out);
    else if (test(e.name)) out.push(p);
  }
  return out;
}

function add(map, key, n) { if (n > 0) map[key] = (map[key] || 0) + n; }

async function readLines(file, onLine) {
  const rl = readline.createInterface({ input: fs.createReadStream(file), crlfDelay: Infinity });
  for await (const line of rl) onLine(line);
}

// Claude Code: one transcript per session; assistant lines carry usage, typed
// user lines (not tool results) are your messages.
async function claudeFile(file) {
  const tokens = {}, you = {}, seen = new Set();
  await readLines(file, (line) => {
    if (!line.includes('"usage"') && !line.includes('"type":"user"')) return;
    let e; try { e = JSON.parse(line); } catch { return; }
    const t = Date.parse(e.timestamp || ''); if (!t) return;
    if (e.type === 'assistant' && e.message?.usage) {
      const id = e.message.id || e.uuid; if (seen.has(id)) return; seen.add(id);
      const u = e.message.usage;
      add(tokens, day(t), (u.input_tokens || 0) + (u.cache_creation_input_tokens || 0) + (u.cache_read_input_tokens || 0) + (u.output_tokens || 0));
    } else if (e.type === 'user' && !e.isMeta && typeof e.message?.content === 'string' && !e.message.content.startsWith('<')) {
      add(you, day(t), 1);
    }
  });
  return { tokens, you };
}

// Codex: each session log ends with a running total; only the tail is read.
function codexFile(file) {
  const tokens = {};
  const m = file.split(path.sep).join('/').match(/sessions\/(\d{4})\/(\d{2})\/(\d{2})\//); if (!m) return { tokens };
  let fd; try {
    fd = fs.openSync(file, 'r');
    const size = fs.fstatSync(fd).size, len = Math.min(size, 1 << 20), buf = Buffer.alloc(len);
    fs.readSync(fd, buf, 0, len, size - len);
    const hits = [...buf.toString('utf8').matchAll(/"total_token_usage":\{[^}]*"total_tokens":(\d+)/g)];
    if (hits.length) add(tokens, `${m[1]}-${m[2]}-${m[3]}`, Number(hits.at(-1)[1]));
  } catch { /* unreadable log: skip */ } finally { if (fd !== undefined) fs.closeSync(fd); }
  return { tokens };
}

async function usage() {
  let cache = {};
  try { cache = JSON.parse(fs.readFileSync(CACHE(), 'utf8')); } catch { cache = {}; }
  const since = Date.now() - DAYS * 86400000;
  const sources = [
    ['claude', files(path.join(HOME, '.claude', 'projects'), (n) => n.endsWith('.jsonl')), claudeFile],
    ['codex', files(path.join(HOME, '.codex', 'sessions'), (n) => n.endsWith('.jsonl')), codexFile],
  ];
  const next = {}, totals = { claude: {}, codex: {}, you: {} };
  for (const [kind, list, read] of sources) {
    for (const file of list) {
      let st; try { st = fs.statSync(file); } catch { continue; }
      if (st.mtimeMs < since) continue;
      const key = `${st.size}:${st.mtimeMs}`;
      let r = cache[file]?.key === key ? cache[file].r : null;
      if (!r) r = await read(file);
      next[file] = { key, r };
      for (const [d, n] of Object.entries(r.tokens || {})) add(totals[kind], d, n);
      for (const [d, n] of Object.entries(r.you || {})) add(totals.you, d, n);
    }
  }
  try { fs.mkdirSync(path.dirname(CACHE()), { recursive: true }); fs.writeFileSync(CACHE(), JSON.stringify(next)); } catch { /* cache is optional */ }
  const days = [];
  for (let i = DAYS - 1; i >= 0; i--) days.push(day(Date.now() - i * 86400000));
  const series = (k) => days.map((d) => totals[k][d] || 0);
  return { days, claude: series('claude'), codex: series('codex'), you: series('you') };
}

module.exports = { usage };
