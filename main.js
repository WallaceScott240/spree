// The window and everything the page may ask for. The page itself has no access to files or programs: it can only call the
// handlers below, and only spree's own page may.
const { app, BrowserWindow, ipcMain, shell, protocol, session, dialog, Notification, nativeTheme } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { Readable } = require('node:stream');
const { execFile } = require('node:child_process');
const homeDir = require('./lib/home');
const vault = require('./lib/vault');
const tasks = require('./lib/tasks');
const { Maps } = require('./lib/map');
const { Agents, AGENTS } = require('./lib/agents');
const { Notifier } = require('./lib/notify');
const { NotifDetails } = require('./lib/notif-detail');
const { Backup } = require('./lib/backup');
const { today, lastSeen, markSeen } = require('./lib/today');

protocol.registerSchemesAsPrivileged([{ scheme: 'spree', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }]);
app.setName('spree');
if (process.platform === 'win32') app.setAppUserModelId('spree');
const MAC = process.platform === 'darwin', SMOKE = process.env.SPREE_SMOKE === '1';
const root = homeDir.vaultRoot();
const stateFile = path.join(app.getPath('userData'), 'state.json');
const state = homeDir.readJson(stateFile, {});
const saveState = () => homeDir.writeJson(stateFile, state);
let win, watcher, changeTimer;
const send = (name, value) => { if (win && !win.isDestroyed()) win.webContents.send(name, value); };
const MIME = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.bmp': 'image/bmp', '.avif': 'image/avif', '.mp4': 'video/mp4', '.mov': 'video/quicktime', '.webm': 'video/webm', '.m4v': 'video/mp4', '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.flac': 'audio/flac', '.pdf': 'application/pdf', '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.woff2': 'font/woff2', '.woff': 'font/woff' };

// ---------- notifications: a Mac, Windows or Linux one when spree is not in front; several at once come as one ----------
let alerts = [], alertTimer;
function alertNow() {
  const items = alerts; alerts = [];
  if (!items.length || SMOKE || win?.isFocused() || !Notification.isSupported()) return;
  const n = new Notification({ title: items.length === 1 ? 'spree' : `spree: ${items.length} updates`, body: items.slice(0, 3).map(i => i.text).join('\n'), silent: true });
  n.on('click', () => { if (win && !win.isDestroyed()) { win.show(); win.focus(); send('notif-open'); } });
  n.show();
}
const notifier = new Notifier({ root, onNew: item => { send('notif-new', item); alerts.push(item); clearTimeout(alertTimer); alertTimer = setTimeout(alertNow, 4000); } });

// ---------- files in the vault, for the page: spree://file/<path> ----------
function serveFile(request) {
  try {
    const url = new URL(request.url); if (url.hostname !== 'file') throw new Error('Invalid host');
    const full = vault.resolvePath(root, decodeURIComponent(url.pathname.slice(1))), stat = fs.statSync(full); if (!stat.isFile()) throw new Error('Not a file');
    const range = request.headers.get('range')?.match(/^bytes=(\d*)-(\d*)$/);
    let start = 0, end = stat.size - 1, status = 200;
    if (range && (range[1] || range[2])) {
      start = range[1] ? Number(range[1]) : Math.max(0, stat.size - Number(range[2])); if (range[1] && range[2]) end = Math.min(end, Number(range[2]));
      if (start > end || start >= stat.size) return new Response(null, { status: 416 });
      status = 206;
    }
    const headers = { 'Content-Type': MIME[path.extname(full).toLowerCase()] || 'application/octet-stream', 'Accept-Ranges': 'bytes', 'Content-Length': String(Math.max(0, end - start + 1)), ...(status === 206 ? { 'Content-Range': `bytes ${start}-${end}/${stat.size}` } : {}) };
    return new Response(stat.size ? Readable.toWeb(fs.createReadStream(full, { start, end })) : '', { status, headers });
  } catch { return new Response('Not found', { status: 404 }); }
}
function watchVault() {
  const changed = (_event, name) => {
    const rel = name && String(name).split(/[\\/]/).join('/');
    if (rel && rel.split('/').some(p => p.startsWith('.') || p === 'node_modules')) return;
    if (rel) notifier.fileEvent(rel);
    clearTimeout(changeTimer); changeTimer = setTimeout(() => { vault.invalidate(root); send('vault-change'); }, 350);
  };
  try { watcher = fs.watch(root, { recursive: true }, changed); watcher.on('error', e => console.error('The vault is not watched any more:', e.message)); } catch (e) { console.error('The vault cannot be watched:', e.message); }
}

function createWindow() {
  win = new BrowserWindow({
    title: 'spree', width: 1280, height: 840, minWidth: 720, minHeight: 500, ...(state.bounds || {}), show: !SMOKE, autoHideMenuBar: true,
    ...(MAC ? { titleBarStyle: 'hiddenInset' } : {}), backgroundColor: nativeTheme.shouldUseDarkColors ? '#0f0f0f' : '#f3f3f1',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, plugins: true },
  });
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  const outside = url => { if (/^https?:\/\//i.test(url)) shell.openExternal(url); };
  win.webContents.setWindowOpenHandler(({ url }) => { outside(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (event, url) => { event.preventDefault(); outside(url); });
  let boundsTimer; const bounds = () => { clearTimeout(boundsTimer); boundsTimer = setTimeout(() => { if (!win || win.isDestroyed() || win.isMaximized() || win.isMinimized() || SMOKE) return; state.bounds = win.getBounds(); saveState(); }, 400); };
  win.on('resize', bounds); win.on('move', bounds); win.on('closed', () => { win = null; });
}
if (!SMOKE && !app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
  app.whenReady().then(() => {
    protocol.handle('spree', serveFile);
    const index = vault.index(root); notifier.remember([...index.files, ...index.folders].map(x => x.path)); notifier.readTaskLog(); // from here on, changes are news
    setInterval(() => notifier.readTaskLog(), 2000).unref();
    // spree's own page may copy to the clipboard. Nothing may use the camera, the microphone or the location.
    const allowed = (wc, permission) => permission === 'clipboard-sanitized-write' && wc === win?.webContents;
    session.defaultSession.setPermissionRequestHandler((wc, permission, done) => done(allowed(wc, permission)));
    session.defaultSession.setPermissionCheckHandler((wc, permission) => allowed(wc, permission));
    createWindow(); watchVault();
    if (SMOKE) setTimeout(() => { console.error('SMOKE FAIL: the page did not start'); app.exit(1); }, 30000);
  });
  app.on('activate', () => { if (!win && app.isReady()) createWindow(); });
  app.on('window-all-closed', () => app.quit());
  app.on('before-quit', () => { clearTimeout(changeTimer); watcher?.close(); for (const job of [...agents.jobs.keys()]) agents.stop(job); });
}

// ---------- what the page may ask for ----------
const handle = (name, run) => ipcMain.handle(name, (event, ...args) => { if (event.sender !== win?.webContents || event.senderFrame !== win.webContents.mainFrame) throw new Error('Untrusted window'); return run(...args); });
const text = (v, max = 4000) => String(v ?? '').slice(0, max);

handle('snapshot', () => ({ ...vault.snapshot(root), ...tasks.report(root), lastNote: state.lastNote || null, sidebarWidth: state.sidebarWidth || 260 }));
handle('file-info', file => vault.fileInfo(root, file));
handle('read-text', file => vault.readText(root, file));
handle('save-text', (file, content) => vault.saveText(root, file, content));
handle('toggle-task', (file, line, done) => { tasks.sync(root, 'edit'); const content = vault.toggleTask(root, file, line, done); tasks.sync(root, 'you'); return content; });
handle('set-priority', (file, line, priority) => { tasks.sync(root, 'edit'); const content = vault.setPriority(root, file, line, priority); tasks.sync(root, 'you'); return content; });
handle('create-note', (name, folder) => vault.createNote(root, name, folder));
handle('quick-add', t => { tasks.sync(root, 'edit'); const file = vault.quickAdd(root, text(t, 500)); tasks.sync(root, 'you'); return file; });
handle('search', query => vault.search(root, query));
handle('backlinks', file => vault.backlinks(root, file));
handle('resolve-wiki', name => vault.resolveWiki(root, name));
handle('reveal', file => shell.showItemInFolder(vault.resolvePath(root, file)));
handle('open-external-file', file => shell.openPath(vault.resolvePath(root, file)));
handle('render', async source => {
  const { marked } = await import('marked'); let fence = null;
  // Each checkbox remembers its line in the file, so a click on it can be saved.
  const marks = text(source, 2 * 1024 * 1024).split('\n').map((line, i) => { const f = line.match(/^\s*(`{3,}|~{3,})/); if (f) { if (!fence) fence = f[1][0]; else if (f[1][0] === fence) fence = null; return line; } return fence ? line : line.replace(/^(\s*[-*+]\s+\[[ xX]\]\s*)/, `$1<span data-spree-line="${i}"></span>`); });
  return marked.parse(marks.join('\n'), { gfm: true });
});
handle('render-inline', async source => (await import('marked')).marked.parseInline(text(source), { gfm: true }));
handle('remember-file', file => { try { vault.resolvePath(root, file); state.lastNote = file; saveState(); } catch {} });
handle('sidebar-width', width => { if (Number.isFinite(width) && width >= 190 && width <= 520) { state.sidebarWidth = width; saveState(); } });

const notifDetails = new NotifDetails({ root, notifier });
handle('notif-list', () => { const details = notifDetails.all(); return { items: notifier.withRead().map(n => ({ ...n, detail: details[n.id] || null })), unseen: notifier.unseen() }; });
handle('notif-seen', () => { notifier.markSeen(); });
handle('notif-read', id => { notifier.markRead(text(id, 40)); return notifier.unseen(); });
handle('notif-detail', id => notifDetails.get(text(id, 40)));

const maps = new Maps({ vault: root }), agents = new Agents();
const git = (cwd, args) => new Promise(resolve => execFile('git', ['-C', cwd, ...args], { encoding: 'utf8', timeout: 8000, windowsHide: true, maxBuffer: 8 * 1024 * 1024 }, (e, out) => resolve(e ? '' : out)));
const dated = name => { try { return fs.readFileSync(path.join(root, name), 'utf8').split(/\r?\n/).map(l => l.match(/^- \*\*(\d{4}-\d{2}-\d{2})\*\* · (.*)$/)).filter(Boolean).map(m => ({ date: m[1], text: m[2] })); } catch { return []; } };
handle('overview', async () => {
  const commits = {}, seen = new Set(), repos = [];
  for (const p of maps.projects().filter(x => x.exists)) { // days you worked on, across your projects
    const out = await git(p.root, ['log', '--all', '--since=63.days', '--format=%H %cs']); if (!out) continue;
    repos.push(p.name); for (const line of out.split('\n')) { const [hash, day] = line.trim().split(' '); if (day && !seen.has(hash)) { seen.add(hash); commits[day] = (commits[day] || 0) + 1; } }
  }
  return { shipped: dated('SHIPPED.md'), decisions: dated('DECISIONS.md'), commits, repos };
});
handle('overview-usage', async () => { try { return await require('./lib/usage').usage(); } catch { return null; } });
handle('overview-today', () => { const { tasks: list, goals } = tasks.report(root); return today({ tasks: list, goals, log: tasks.readLog(root), since: lastSeen(root) }); });
handle('overview-seen', () => { if (!SMOKE) markSeen(root); });
handle('setup', async () => ({ vault: root, agents: await agents.installed(), projects: maps.projects().length, tasks: tasks.current(root).filter(t => !t.goal.off).length, hidden: homeDir.config().setupDone === true, platform: process.platform }));
handle('setup-done', () => homeDir.saveConfig({ setupDone: true }));
handle('choose-vault', async () => {
  const r = await dialog.showOpenDialog(win, { title: 'Choose a folder for your notes and tasks', properties: ['openDirectory', 'createDirectory'] }); if (r.canceled || !r.filePaths[0]) return false;
  homeDir.saveConfig({ vault: r.filePaths[0] }); app.relaunch(); app.exit(0);
});
// A backup preview changes nothing; only your press on it, with that preview's token, saves and sends.
const backup = new Backup({ root });
handle('backup-status', () => backup.status());
handle('backup-preview', () => backup.preview());
handle('backup-run', token => backup.run(text(token, 100)));

const mapState = id => { const project = maps.project(text(id, 80)); let map = null, problem = null; if (project.mapped) { try { map = maps.load(project.id); } catch (e) { problem = e.message; } } return { project, map, problem, pending: maps.pending(project.id) }; };
handle('projects', () => maps.projects());
handle('project-add', async () => { const r = await dialog.showOpenDialog(win, { title: 'Choose a project to map', properties: ['openDirectory'] }); return r.canceled || !r.filePaths[0] ? null : maps.add(r.filePaths[0]); });
handle('project-remove', id => { maps.remove(text(id, 80)); });
handle('map-load', id => mapState(id));
handle('map-scan', id => { const had = maps.project(text(id, 80)).mapped, map = maps.scan(text(id, 80)); if (had) notifier.add({ kind: 'map', text: `${map.name}: the map was drawn again`, target: { map: map.id } }); return mapState(map.id); });
handle('map-check', id => maps.check(text(id, 80)));
handle('map-remap', id => maps.remap(text(id, 80)));
handle('map-settle', ({ map, suggestion, accept } = {}) => { maps.settle(text(suggestion, 40), accept === true); return mapState(map); });
const chatEvent = job => e => send('chat-event', { job, ...e });
handle('map-describe', async ({ id, engine, job } = {}) => {
  const p = maps.project(text(id, 80)), answer = await agents.ask({ engine, root: p.root, question: maps.brief(p.id), job: text(job, 80), timeout: 20 * 60000, onEvent: e => { if (e.status) chatEvent(text(job, 80))(e); } });
  const done = maps.apply(p.id, answer, engine); notifier.add({ kind: 'map', by: engine, text: `${p.name}: ${AGENTS[engine]} described the map`, target: { map: p.id } });
  return { ...mapState(p.id), done };
});
handle('ask', async ({ id, engine, question, job } = {}) => {
  const p = maps.project(text(id, 80)), q = text(question).trim(); if (!q) throw new Error('Type a question');
  const answer = await agents.ask({ engine, root: p.root, system: maps.prompt(p.id, q), question: q, job: text(job, 80), topic: p.id, onEvent: chatEvent(text(job, 80)) });
  return p.mapped ? maps.takeProposals(p.id, answer, AGENTS[engine]) : { text: answer }; // requests the agent made or was asked to delete wait for a press
});
handle('ask-stop', job => agents.stop(text(job, 80)));
handle('ask-new', (id, engine) => agents.forget(text(id, 80), text(engine, 20)));
handle('started', counts => {
  if (!SMOKE) return;
  const want = vault.snapshot(root), open = tasks.current(root).filter(t => !t.done && !t.goal.off).length, good = counts && counts.files === want.files && counts.notes === want.notes && counts.tasks === open;
  console.log(good ? `SMOKE OK files=${counts.files} notes=${counts.notes} tasks=${counts.tasks}` : 'SMOKE FAIL: the page shows different numbers'); app.exit(good ? 0 : 1);
});
