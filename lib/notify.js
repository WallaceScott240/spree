// Notifications: what changed in spree that you did not do yourself.
// Kept in .spree/notifications.jsonl (newest last, the last 1000); what you have read is .spree/notifications-seen.json.
// Sources: the task log every agent writes through (lib/tasks.js), new and removed files and folders (main's watcher),
// and maps (scans and descriptions).
const fs = require('node:fs');
const path = require('node:path');

const KEEP = 1000;
const WHO = { claude: 'Claude', codex: 'Codex', local: 'Local', edit: 'A file edit', you: 'You' };
const VERB = { added: 'added', 'added-done': 'added (done)', done: 'finished', reopened: 'reopened', removed: 'removed', 'priority-changed': 'changed the priority of' };
// Files that only exist while something is being saved, and system clutter.
const NOISE = /(^|\/)(\.|~\$)|\.(tmp|swp|swx|crdownload|part)$|~$|(^|\/)(node_modules)(\/|$)/;

class Notifier {
  constructor({ root, onNew = () => {}, clock = Date.now }) {
    Object.assign(this, { root, onNew, clock });
    this.dir = path.join(root, '.spree');
    this.file = path.join(this.dir, 'notifications.jsonl');
    this.seenFile = path.join(this.dir, 'notifications-seen.json');
    this.known = null;
    this.logOffset = null;
    this.recent = new Map(); // text -> when, so one change seen twice is one notification
  }

  list(limit = 300) {
    let lines = [];
    try { lines = fs.readFileSync(this.file, 'utf8').split('\n').filter(Boolean); } catch {}
    const items = [];
    for (const line of lines.slice(-limit)) { try { items.push(JSON.parse(line)); } catch {} }
    return items.reverse();
  }
  // Read state: everything up to `at` is read, and after that each one you opened. Opening one never reads the others.
  seen() { try { const s = JSON.parse(fs.readFileSync(this.seenFile, 'utf8')); return { at: Number(s.at) || 0, read: new Set(Array.isArray(s.read) ? s.read : []) }; } catch { return { at: 0, read: new Set() }; } }
  saveSeen({ at, read }) { fs.mkdirSync(this.dir, { recursive: true }); const next = `${this.seenFile}.new`; fs.writeFileSync(next, JSON.stringify({ at, read: [...read] })); fs.renameSync(next, this.seenFile); }
  withRead(items = this.list()) { const { at, read } = this.seen(); return items.map(n => ({ ...n, unread: n.at > at && !read.has(n.id) })); }
  unseen() { return this.withRead(this.list(KEEP)).filter(n => n.unread).length; }
  markSeen() { this.saveSeen({ at: this.clock(), read: [] }); }
  markRead(id) {
    const { at, read } = this.seen(), all = this.list(KEEP), n = all.find(x => x.id === id);
    if (!n || n.at <= at || read.has(id)) return false;
    const live = new Set(all.map(x => x.id)); // forget ids that were trimmed away
    this.saveSeen({ at, read: [...read, id].filter(x => live.has(x)) });
    return true;
  }

  add({ kind, text, by = '', target = null }) {
    const now = this.clock();
    if (now - (this.recent.get(text) || 0) < 10000) return null;
    this.recent.set(text, now);
    if (this.recent.size > 200) this.recent = new Map([...this.recent].slice(-100));
    const item = { id: `${now}-${Math.random().toString(36).slice(2, 7)}`, at: now, kind, text: String(text).slice(0, 300), by, target };
    fs.mkdirSync(this.dir, { recursive: true });
    fs.appendFileSync(this.file, JSON.stringify(item) + '\n');
    this.trim();
    this.onNew(item);
    return item;
  }
  trim() {
    try {
      const lines = fs.readFileSync(this.file, 'utf8').split('\n').filter(Boolean);
      if (lines.length > KEEP * 1.2) fs.writeFileSync(this.file, lines.slice(-KEEP).join('\n') + '\n');
    } catch {}
  }

  // ---------- tasks: new lines in .spree/log.jsonl (every agent's spree add/done, and edits found by sync) ----------
  readTaskLog() {
    const log = path.join(this.dir, 'log.jsonl');
    let size = 0; try { size = fs.statSync(log).size; } catch { return; }
    if (this.logOffset === null || size < this.logOffset) { this.logOffset = size; return; } // start (or a new log): history is not news
    if (size === this.logOffset) return;
    const fd = fs.openSync(log, 'r');
    const buf = Buffer.alloc(size - this.logOffset);
    fs.readSync(fd, buf, 0, buf.length, this.logOffset); fs.closeSync(fd);
    this.logOffset = size;
    for (const line of buf.toString('utf8').split('\n').filter(Boolean)) {
      let e; try { e = JSON.parse(line); } catch { continue; }
      if (!VERB[e.event] || e.by === 'you') continue; // your own ticks are not news to you
      this.add({ kind: 'task', by: e.by, text: `${WHO[e.by] || e.by} ${VERB[e.event]}: ${e.text}`, target: { file: e.file, task: e.id } });
    }
  }

  // ---------- files and folders: called with each path main's watcher reports ----------
  remember(paths) { this.known = new Set(paths); }
  fileEvent(relative) {
    const rel = String(relative || '').split(path.sep).join('/');
    if (!rel || NOISE.test(rel) || !this.known) return;
    let stat = null; try { stat = fs.statSync(path.join(this.root, rel)); } catch {}
    if (stat && !this.known.has(rel)) {
      this.known.add(rel);
      const folder = stat.isDirectory();
      this.add({ kind: 'file', text: `New ${folder ? 'folder' : 'file'}: ${rel}`, target: folder ? { folder: rel } : { file: rel } });
    } else if (!stat && this.known.has(rel)) {
      this.known.delete(rel);
      this.add({ kind: 'file', text: `Removed: ${rel}` });
    }
  }
}

module.exports = { Notifier, WHO };
