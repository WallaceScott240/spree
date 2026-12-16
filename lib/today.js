// The Today card: what is overdue, what waits for you, and what agents finished since you last looked.
const path = require('node:path');
const dates = require('./dates');
const { readJson, writeJson } = require('./home');

const plain = text => String(text || '').replace(/\*\*|`/g, '').replace(/\s+/g, ' ').trim();
const YOURS = /^(?:\*\*)?(?:you|me)\b[^:]{0,40}:/i; // "You: …" or "Me: …"
const byDue = (a, b) => (a.due || '9999').localeCompare(b.due || '9999') || a.index - b.index;

function today({ tasks = [], goals = [], log = [], since, now = new Date() }) {
  const waiting = tasks.map((t, index) => ({ t, index })).filter(({ t }) => !t.done && !t.goal?.off && YOURS.test(t.text)).map(({ t, index }) => { const due = dates.due(t.text, now); return { text: plain(t.text).replace(/^(you|me):\s*/i, ''), note: '', due, when: dates.when(due, now), file: t.file, index }; }).sort(byDue);
  const late = r => r.when.state === 'overdue';
  const overdue = [
    ...waiting.filter(late).map(r => ({ ...r, who: 'You' })),
    ...goals.filter(g => g.due && g.done < g.total && g.due < dates.day(now)).map(g => ({ text: g.name, note: `${g.total - g.done} left`, due: g.due, when: dates.when(g.due, now), file: g.file, who: '', index: 0 })),
  ].sort(byDue);
  // Newest first; a task reopened afterwards is not finished.
  const finished = new Map();
  for (const e of log) {
    if (!(Date.parse(e.t) > since)) continue;
    if (e.event === 'reopened') finished.delete(e.id);
    else if (e.event === 'done' && ['claude', 'codex', 'local'].includes(e.by)) { finished.delete(e.id); finished.set(e.id, { text: plain(e.text), by: e.by, at: e.t, file: e.file }); }
  }
  return { since, overdue, waiting: waiting.filter(r => !late(r)), finished: [...finished.values()].reverse() };
}
// When you last left the Overview. The first time, the last 24 hours count as new.
const seenFile = root => path.join(root, '.spree/overview-seen.json');
function lastSeen(root, now = Date.now()) { const at = readJson(seenFile(root), {}).at; return Number.isFinite(at) && at <= now ? at : now - 86400000; }
const markSeen = (root, now = Date.now()) => writeJson(seenFile(root), { at: now });
module.exports = { today, lastSeen, markSeen };
