// Agent checklist: stable task ids, the activity log, goals and their history.
// Shared by the app and the `spree` command so both write the same record.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const vault = require('./vault');
const priorities = require('./priorities');

const DAY = 86400000;
// `<!-- spree-goal: New website · start 2027-01-04 · due 2027-01-29 -->`;
// `<!-- spree-goal: off -->` keeps a file's boxes out of goals and agent briefs.
const goalRE = /<!--\s*spree-goal:\s*(.*?)\s*-->/i;
const AGENTS = ['claude', 'codex', 'local', 'you', 'edit'];

function dir(root) {
  const d = path.join(vault.rootOf(root), '.spree');
  fs.mkdirSync(d, { recursive: true });
  return d;
}
function readJSON(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}
function readLog(root) {
  const file = path.join(dir(root), 'log.jsonl');
  if (!fs.existsSync(file)) return [];
  return fs
    .readFileSync(file, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((line) => {
      try {
        return JSON.parse(line);
      } catch {
        return null;
      }
    })
    .filter(Boolean);
}
function normalize(text) {
  return text.replace(/\s+/g, ' ').trim();
}
// Ids survive line moves and priority changes; a reworded task is a new task.
function withIds(tasks) {
  const seen = new Map();
  return tasks.map((t) => {
    const base = `${t.file}\n${normalize(t.text)}`;
    const n = seen.get(base) || 0;
    seen.set(base, n + 1);
    const id = crypto
      .createHash('sha1')
      .update(n ? `${base}\n${n}` : base)
      .digest('hex')
      .slice(0, 7);
    return { ...t, id };
  });
}
function goalMeta(root, file) {
  const i = vault.index(root);
  let content = i.contentByPath.get(file);
  if (content === undefined) {
    try {
      content = fs.readFileSync(vault.resolvePath(root, file), 'utf8');
    } catch {
      content = '';
    }
  }
  const title = (content.match(/^#\s+(.+)$/m) || [])[1] || path.basename(file, '.md');
  const m = content.match(goalRE);
  if (!m) return { name: title };
  if (/^off$/i.test(m[1].trim())) return { off: true, name: title };
  const meta = { name: title };
  let named = false;
  for (const part of m[1].split(/\s*[·|;]\s*/)) {
    const kv = part.match(/^(start|due)\s+(\d{4}-\d{2}-\d{2})$/i);
    if (kv) meta[kv[1].toLowerCase()] = kv[2];
    else if (part && !named) { meta.name = part; named = true; } // first non-date part is the name
  }
  return meta;
}
function current(root) {
  vault.invalidate(root);
  return withIds(vault.snapshot(root).tasks).map((t) => ({
    ...t,
    goal: goalMeta(root, t.file),
  }));
}
// Compare the files with the last record and log every difference.
// `by` names who changed them: claude, codex, local, you, or edit (unknown).
function sync(root, by = 'edit') {
  if (!AGENTS.includes(by)) by = 'edit';
  const d = dir(root),
    stateFile = path.join(d, 'state.json'),
    state = readJSON(stateFile, null),
    tasks = current(root),
    now = new Date().toISOString(),
    events = [],
    next = {};
  for (const t of tasks) {
    next[t.id] = { done: t.done, priority: t.priority, file: t.file, text: t.text };
    const was = state && state[t.id];
    if (!state) {
      // First run: the baseline, not work done today.
      events.push({ t: now, id: t.id, file: t.file, text: t.text, event: t.done ? 'baseline-done' : 'baseline', by: 'edit' });
    } else if (!was) events.push({ t: now, id: t.id, file: t.file, text: t.text, event: t.done ? 'added-done' : 'added', by });
    else if (was.done !== t.done)
      events.push({ t: now, id: t.id, file: t.file, text: t.text, event: t.done ? 'done' : 'reopened', by });
    else if (was.priority !== undefined && was.priority !== t.priority) events.push({ t: now, id: t.id, file: t.file, text: t.text, event: 'priority-changed', priority: t.priority, by });
  }
  if (state)
    for (const [id, was] of Object.entries(state))
      if (!next[id]) events.push({ t: now, id, file: was.file, text: was.text, event: 'removed', by });
  if (events.length) {
    fs.appendFileSync(path.join(d, 'log.jsonl'), events.map((e) => JSON.stringify(e)).join('\n') + '\n');
    fs.writeFileSync(stateFile, JSON.stringify(next, null, 1));
  } else fs.writeFileSync(stateFile, JSON.stringify(next, null, 1));
  return { tasks, events };
}
function dayKey(ms) {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
// Everything the dashboard draws: goals, burn-up series, who did what, recent activity.
function report(root, by = 'edit') {
  const { tasks } = sync(root, by),
    log = readLog(root);
  // Latest completion per task (who and when), for done rows and the feed.
  const lastDone = new Map();
  for (const e of log) {
    if (e.event === 'done' || e.event === 'added-done') lastDone.set(e.id, e);
    if (e.event === 'reopened') lastDone.delete(e.id);
  }
  const enriched = tasks.map((t) => {
    const e = t.done ? lastDone.get(t.id) : null;
    return { ...t, doneAt: e ? e.t : null, doneBy: e ? e.by : null };
  });
  const byFile = new Map();
  for (const t of enriched) {
    if (t.goal.off) continue;
    if (!byFile.has(t.file)) byFile.set(t.file, []);
    byFile.get(t.file).push(t);
  }
  const today = Date.parse(dayKey(Date.now()));
  const goals = [...byFile].map(([file, list]) => {
    const meta = list[0].goal,
      total = list.length,
      done = list.filter((t) => t.done).length;
    // Burn-up: tasks done by the end of each day, from the first event (or start) to today/due.
    const ids = new Set(list.map((t) => t.id));
    const first = log.find((e) => ids.has(e.id));
    let from = Date.parse(meta.start || (first ? dayKey(Date.parse(first.t)) : dayKey(Date.now())));
    const due = meta.due ? Date.parse(meta.due) : null;
    if (from > today) from = today;
    const until = Math.max(today, due || today);
    const doneEvents = log.filter((e) => ids.has(e.id) && ['done', 'reopened', 'baseline-done', 'added-done'].includes(e.event));
    const series = [];
    for (let day = from; day <= until && series.length < 120; day += DAY) {
      if (day > today) {
        series.push({ day: dayKey(day), done: null });
        continue;
      }
      const end = day + DAY;
      const state = new Map();
      for (const e of doneEvents)
        if (Date.parse(e.t) < end) state.set(e.id, e.event !== 'reopened');
      series.push({ day: dayKey(day), done: [...state.values()].filter(Boolean).length });
    }
    return {
      file,
      name: meta.name,
      start: meta.start || null,
      due: meta.due || null,
      total,
      done,
      openP0: list.filter((t) => !t.done && t.priority === priorities.P0).length,
      openP1: list.filter((t) => !t.done && t.priority === 1).length,
      openP2: list.filter((t) => !t.done && t.priority === 2).length,
      openP3: list.filter((t) => !t.done && t.priority === 3).length,
      series,
    };
  });
  goals.sort((a, b) => Number(!!b.due) - Number(!!a.due) || (a.due || '').localeCompare(b.due || '') || b.total - b.done - (a.total - a.done));
  // Work per day per agent, last 14 days (real completions only, not the baseline).
  const days = [];
  for (let i = 13; i >= 0; i--) days.push(dayKey(today - i * DAY));
  const perDay = days.map((day) => ({ day, ...Object.fromEntries(AGENTS.map((a) => [a, 0])) }));
  for (const e of log)
    if (e.event === 'done') {
      const row = perDay.find((r) => r.day === dayKey(Date.parse(e.t)));
      if (row) row[AGENTS.includes(e.by) ? e.by : 'edit'] += 1;
    }
  const activity = log
    .filter((e) => ['done', 'reopened', 'added'].includes(e.event))
    .slice(-40)
    .reverse();
  return { tasks: enriched, goals, perDay, activity };
}
// Find one task by id or by words in its text. Ambiguity is an error, never a guess.
function find(tasks, query, { open } = {}) {
  const q = normalize(String(query || '')).toLowerCase();
  if (!q) throw new Error('Say which task: its id or words from it.');
  const pool = tasks.filter((t) => !t.goal.off && (open === undefined || t.done !== open));
  const byId = pool.filter((t) => t.id === q);
  if (byId.length) return byId[0];
  const words = q.split(' ');
  const hits = pool.filter((t) => {
    const hay = `${t.text} ${t.file}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  });
  if (hits.length === 1) return hits[0];
  if (!hits.length) throw new Error(`No ${open === false ? 'done' : open ? 'open' : ''} task matches "${query}".`);
  throw new Error(
    `"${query}" matches ${hits.length} tasks; use an id:\n` +
      hits.slice(0, 10).map((t) => `  ${t.id}  ${t.text}  (${t.file})`).join('\n'),
  );
}
function setDone(root, query, done, by) {
  // Record anything changed before this call first, so it isn't credited to `by`.
  const t = find(sync(root, 'edit').tasks, query, { open: done });
  vault.toggleTask(root, t.file, t.line, done);
  sync(root, by);
  return t;
}
// Shared CLI/assistant writes. Undo refuses to overwrite intervening edits.
function writableNote(root, file) {
  if (typeof file !== 'string' || !/\.md$/i.test(file) || file.split('/').some(p => !p || p.startsWith('.') || ['dash','node_modules','archive','codex-briefs'].includes(p)) || file.includes('\\')) throw new Error('Invalid note path');
  let parent = path.posix.dirname(file);
  while (parent !== '.' && !fs.existsSync(path.join(root, parent))) parent = path.posix.dirname(parent);
  vault.resolvePath(root, parent === '.' ? '' : parent);
  if (fs.existsSync(path.join(root, file))) return vault.resolvePath(root, file);
  return path.join(vault.rootOf(root), file);
}
function mutate(root, file, event, by, transform) {
  if (!AGENTS.includes(by)) throw new Error('Unknown author');
  const full = fs.existsSync(path.join(root, file)) ? vault.resolvePath(root, file) : writableNote(root, file);
  sync(root, 'edit');
  const before = fs.existsSync(full) ? fs.readFileSync(full, 'utf8') : '', after = transform(before);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, after);
  vault.invalidate(root);
  sync(root, by);
  const entry = { t: new Date().toISOString(), event, by, file, text: event };
  fs.appendFileSync(path.join(dir(root), 'log.jsonl'), JSON.stringify(entry) + '\n');
  return entry;
}
function addTask(root, text, file, priority, by) {
  if (typeof text !== 'string' || !text.trim() || /[\r\n]/.test(text) || !priorities.order.includes(priority)) throw new Error('Invalid task');
  return mutate(root, file, 'add-task: ' + text, by, before => {
    const lines = before.split('\n'); let at = -1;
    lines.forEach((l, i) => { if (/^\s*[-*+]\s+\[[ xX]\]/.test(l)) at = i; });
    const row = `- [ ] ${priorities.tag(priority)}${text}`;
    if (at < 0) lines.push('', row, ''); else lines.splice(at + 1, 0, row);
    return lines.join('\n');
  });
}
function changeTask(root, id, priority, by) {
  const t = find(current(root), id, priority === undefined ? { open: true } : {});
  return mutate(root, t.file, priority === undefined ? 'done-task: ' + t.text : `priority ${priorities.label(priority) || "none"}: ${t.text}`, by, before => {
    const lines = before.split('\n');
    if (priority === undefined) lines[t.line] = lines[t.line].replace('[ ]', '[x]');
    else {
      if (!priorities.order.includes(priority)) throw new Error('Invalid priority');
      lines[t.line] = lines[t.line].replace(/^(\s*[-*+]\s+\[[ xX]\]\s*)(?:\(P[0-3]\)\s*)?/, `$1${priorities.tag(priority)}`);
    }
    return lines.join('\n');
  });
}
module.exports = { writableNote, mutate, addTask, changeTask, sync, report, find, setDone, current, readLog, AGENTS };
