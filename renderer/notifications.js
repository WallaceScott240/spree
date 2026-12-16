/* Notifications tab: what agents changed in spree, newest first (lib/notify.js keeps them).
   Opening one marks only that one read and shows inside it who made it and a short local summary (lib/notif-detail.js).
   The sidebar badge counts what is unread. */
let notifFilter = 'all', notifOpen = '';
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
  const { items, unseen } = await api.notifList();
  if (token !== renderToken) return;
  notifBadge(unseen);
  const page = el('div', 'page notif-page'), head = el('div', 'notif-head');
  head.append(el('h1', 'page-title', 'Notifications'));
  if (unseen) { const all = el('button', 'notif-all', 'Mark all read'); all.type = 'button'; all.onclick = async () => { await api.notifSeen(); showNotifications(); }; head.append(all); }
  page.append(head, el('p', 'muted notif-lead', 'What changed while you were away: tasks agents added or finished, new files and folders, and maps. Your own ticks are left out. Open one to see who made it and a short summary.'));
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
    const item = el('div', 'notif-item'), row = el('button', `notif-row${n.unread ? ' new' : ''}`); row.type = 'button';
    const icon = el('span', 'notif-icon'); icon.insertAdjacentHTML('afterbegin', svg(notifIcon[n.kind] || 'text'));
    const by = el('span', 'notif-by', notifAuthor(n.detail));
    row.append(icon, el('span', 'notif-text', n.text), by, el('span', 'muted notif-time', time));
    row.setAttribute('aria-expanded', 'false');
    row.onclick = () => toggleNotif(n, item, row, by);
    item.append(row);
    page.append(item);
    if (n.id === notifOpen) toggleNotif(n, item, row, by);
  }
  workspace.append(page);
}
function notifAuthor(d) { const who = d?.by || ''; return who ? (d.sure === false ? `${who}, probably` : who) : ''; }
// Opening one marks only it read, then shows who made it and the local model's summary (made once, then kept).
async function toggleNotif(n, item, row, by) {
  const open = item.querySelector('.notif-detail');
  if (open) { open.remove(); row.setAttribute('aria-expanded', 'false'); if (notifOpen === n.id) notifOpen = ''; return; }
  notifOpen = n.id; row.setAttribute('aria-expanded', 'true');
  if (n.unread) { n.unread = false; row.classList.remove('new'); api.notifRead(n.id).then(notifBadge); }
  const box = el('div', 'notif-detail'), who = el('p', 'notif-who'), summary = el('p', 'notif-summary muted', 'Summarising on this computer…'), actions = el('div', 'notif-actions');
  const t = n.target || {};
  if (t.file || t.folder || t.map) { const go = el('button', '', t.map ? 'Open the map' : t.folder ? 'Open folder' : 'Open file'); go.type = 'button'; go.onclick = () => openNotif(n); actions.append(go); }
  box.append(who, summary, actions); item.append(box);
  const show = d => {
    who.textContent = d.by ? `By ${notifAuthor(d)}` : 'Who made it is not known: no agent session names it.';
    summary.className = 'notif-summary'; summary.textContent = d.summary;
    if (d.model) summary.append(el('span', 'muted notif-model', ` · ${d.model}, on this computer`));
    by.textContent = notifAuthor(d);
  };
  if (n.detail) return show(n.detail);
  try { n.detail = await api.notifDetail(n.id); if (box.isConnected) show(n.detail); }
  catch (e) { summary.className = 'notif-summary error'; summary.textContent = plainError(e); }
}
api.onNotif(() => { if (view === 'notifications') showNotifications(); else api.notifList().then(r => notifBadge(r.unseen)); });
api.onNotifOpen(() => showNotifications());
api.notifList().then(r => notifBadge(r.unseen));
