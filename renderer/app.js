// Wires the window together and starts spree. Loaded last, after every page script.
addEventListener('beforeunload', () => { if (view === 'overview') api.overviewSeen(); });
$('home').onclick = showOverview;
$('tasks-nav').onclick = showTasks;
$('overview-nav').onclick = showOverview;
$('map-nav').onclick = () => showMap();
$('notif-nav').onclick = () => showNotifications();
$('search-nav').onclick = openSearch;
$('new-note').onclick = openNew;
$('mode').onclick = async () => {
  if (mode === 'edit') await saveNow();
  openFile(current, mode !== 'edit');
};
for (const b of document.querySelectorAll('[data-close]'))
  b.onclick = () => $(b.dataset.close).close();
$('new-form').onsubmit = async (e) => {
  e.preventDefault();
  try {
    const file = await api.createNote($('note-name').value, $('note-folder').value);
    $('new-dialog').close();
    await refresh();
    openFile(file, true);
  } catch (err) {
    $('new-error').textContent = err.message;
  }
};
$('search-input').oninput = (e) => search(e.target.value);
$('search-input').onkeydown = (e) => {
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    searchIndex = Math.max(
      0,
      Math.min(searchResults.length - 1, searchIndex + (e.key === 'ArrowDown' ? 1 : -1)),
    );
    renderResults();
  }
  if (e.key === 'Enter' && searchResults[searchIndex]) {
    e.preventDefault();
    $('search-dialog').close();
    openFile(searchResults[searchIndex].file);
  }
};
document.addEventListener('keydown', (e) => {
  if (hotkey(e) && ['k', 'p'].includes(e.key.toLowerCase())) {
    e.preventDefault();
    openSearch();
  }
  if (hotkey(e) && e.key.toLowerCase() === 'e' && currentNode?.type === 'file') {
    e.preventDefault();
    $('mode').click();
  }
  if (hotkey(e) && e.key.toLowerCase() === 's') {
    e.preventDefault();
    saveNow();
  }
});
let drag = false;
$('resizer').onpointerdown = (e) => {
  drag = true;
  $('resizer').setPointerCapture(e.pointerId);
};
$('resizer').onpointermove = (e) => {
  if (drag)
    document.documentElement.style.setProperty(
      '--sidebar-width',
      `${Math.max(190, Math.min(520, e.clientX))}px`,
    );
};
$('resizer').onpointerup = (e) => {
  drag = false;
  api.sidebarWidth(Math.max(190, Math.min(520, e.clientX)));
};
api.onVaultChange(async () => {
  const token = renderToken;
  const activeView = view;
  const file = current;
  const wasDirty = dirty;
  await refresh();
  if (token !== renderToken || activeView !== view) return;
  if (activeView === 'map' || activeView === 'notifications') return;
  if (activeView === 'tasks') {
    await renderTasks(token);
    return;
  }
  if (activeView === 'overview') {
    await renderOverview(token);
    return;
  }
  if (wasDirty) return;
  const node = locate(data.tree, file);
  if (!node) {
    showTasks();
    return;
  }
  if (activeView === 'folder') {
    openFolder(file);
    return;
  }
  if (activeView === 'file') {
    if (['md', 'text', 'code', 'json', 'csv', 'html', 'log'].includes(node.kind)) {
      try {
        const disk = await api.readText(file);
        if (token !== renderToken || view !== 'file') return;
        if (disk.content !== source) openFile(file);
      } catch {}
    } else {
      openFile(file);
    }
  }
});
(async () => {
  try {
    await refresh();
    await showOverview();
    api.started({ files: data.files, notes: data.notes, tasks: counts() });
  } catch (e) {
    workspace.textContent = `spree could not open your notes: ${e.message}`;
    console.error(e);
  }
})();
