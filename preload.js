// The only door between the page and the computer: a fixed list of calls, each checked again in main.js.
const { contextBridge, ipcRenderer } = require('electron');
const CALLS = { snapshot: 'snapshot', fileInfo: 'file-info', readText: 'read-text', saveText: 'save-text', toggleTask: 'toggle-task', setPriority: 'set-priority', createNote: 'create-note', quickAdd: 'quick-add', search: 'search', resolveWiki: 'resolve-wiki', backlinks: 'backlinks', reveal: 'reveal', openExternalFile: 'open-external-file', render: 'render', renderInline: 'render-inline', rememberFile: 'remember-file', sidebarWidth: 'sidebar-width', notifList: 'notif-list', notifSeen: 'notif-seen', overview: 'overview', overviewUsage: 'overview-usage', overviewToday: 'overview-today', overviewSeen: 'overview-seen', setup: 'setup', setupDone: 'setup-done', chooseVault: 'choose-vault', backupStatus: 'backup-status', backupPreview: 'backup-preview', backupRun: 'backup-run', projects: 'projects', projectAdd: 'project-add', projectRemove: 'project-remove', mapLoad: 'map-load', mapScan: 'map-scan', mapCheck: 'map-check', mapSettle: 'map-settle', mapDescribe: 'map-describe', ask: 'ask', askStop: 'ask-stop', askNew: 'ask-new', started: 'started' };
const EVENTS = { onVaultChange: 'vault-change', onNotif: 'notif-new', onNotifOpen: 'notif-open', onChatEvent: 'chat-event' };
contextBridge.exposeInMainWorld('spree', Object.freeze({
  mac: process.platform === 'darwin',
  ...Object.fromEntries(Object.entries(CALLS).map(([name, channel]) => [name, (...args) => ipcRenderer.invoke(channel, ...args)])),
  ...Object.fromEntries(Object.entries(EVENTS).map(([name, channel]) => [name, run => { ipcRenderer.on(channel, (_, value) => run(value)); }])),
}));
