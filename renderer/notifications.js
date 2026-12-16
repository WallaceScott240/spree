/* Notifications tab: what agents changed in spree, newest first (lib/notify.js keeps them).
   Opening the tab marks them seen; the sidebar badge counts what is new since. */
let notifFilter = 'all';
const NOTIF_KINDS = [['all', 'All'], ['task', 'Tasks'], ['file', 'Files and folders'], ['map', 'Maps']];
const notifIcon = { task: 'tasks', file: 'folder', map: 'layers' };
function notifBadge(n) { const b = $('notif-count'); b.textContent = n > 99 ? '99+' : String(n); b.hidden = !n; }
function notifWhen(at) {
  const d = new Date(at), today = new Date();
  const day = d.toDateString() === today.toDateString() ? 'Today' : d.toDateString() === new Date(today - 86400000).toDateString() ? 'Yesterday' : d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
  return { day, time: d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }) };
}
function openNotif(n) {
  const t = n.target || {};
  if (t.map) showMap(t.map);
  else if (t.folder) openFolder(t.folder);
  else if (t.file) openFile(t.file);
}
async function showNotifications() {
  const token = ++renderToken;
  if (dirty) await saveNow();
  if (token !== renderToken) return;
  setView(null, 'notifications');
  const { items, seenAt } = await api.notifList();
  if (token !== renderToken) return;
  api.notifSeen(); notifBadge(0);
  const page = el('div', 'page notif-page');
  page.append(el('h1', 'page-title', 'Notifications'), el('p', 'muted notif-lead', 'What changed while you were away: tasks agents added or finished, new files and folders, and maps. Your own ticks are left out.'));
  const seg = el('div', 'segments notif-filter');
  for (const [key, label] of NOTIF_KINDS) {
    const count = key === 'all' ? items.length : items.filter(n => n.kind === key).length;
    const b = el('button', key === notifFilter ? 'selected' : '', `${label}${count ? ` · ${count}` : ''}`); b.type = 'button';
    b.onclick = () => { notifFilter = key; showNotifications(); };
    seg.append(b);
  }
  page.append(seg);
  const shown = items.filter(n => notifFilter === 'all' || n.kind === notifFilter);
  if (!shown.length) page.append(el('div', 'empty', 'Nothing yet. When an agent adds a task or a new file appears, it shows up here.'));
  let lastDay = '';
  for (const n of shown) {
    const { day, time } = notifWhen(n.at);
    if (day !== lastDay) { page.append(el('h2', 'notif-day', day)); lastDay = day; }
    const row = el('button', `notif-row${n.at > seenAt ? ' new' : ''}`); row.type = 'button';
    const icon = el('span', 'notif-icon'); icon.insertAdjacentHTML('afterbegin', svg(notifIcon[n.kind] || 'text'));
    row.append(icon, el('span', 'notif-text', n.text), el('span', 'muted notif-time', time));
    if (n.target && (n.target.file || n.target.folder || n.target.map)) row.onclick = () => openNotif(n);
    else row.disabled = true;
    page.append(row);
  }
  workspace.append(page);
}
api.onNotif(() => { if (view === 'notifications') showNotifications(); else api.notifList().then(r => notifBadge(r.unseen)); });
api.onNotifOpen(() => showNotifications());
api.notifList().then(r => notifBadge(r.unseen));
