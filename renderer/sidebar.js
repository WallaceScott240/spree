// Sidebar tree and navigation.
function treeNodes(nodes, parent) {
  for (const n of nodes) {
    const row = el('button', 'tree-row' + (n.path === current ? ' active' : ''));
    row.type = 'button';
    row.title = n.path;
    row.style.paddingLeft = `${12 + (n.path.split('/').length - 1) * 13}px`;
    if (n.type === 'folder') {
      row.innerHTML = `<span class="chevron ${expanded.has(n.path) ? 'open' : ''}"></span>${svg('folder')}<span class="tree-name"></span><span class="tree-count">${n.count > 99 ? n.count : ''}</span>`;
      row.querySelector('.tree-name').textContent = n.name;
      row.onclick = () => {
        if (expanded.has(n.path)) expanded.delete(n.path);
        else expanded.add(n.path);
        openFolder(n.path);
        renderTree();
      };
      parent.append(row);
      if (expanded.has(n.path)) treeNodes(n.children, parent);
    } else {
      row.innerHTML = `<span class="chevron-spacer"></span>${svg(n.kind)}<span class="tree-name"></span>`;
      row.querySelector('.tree-name').textContent = n.name;
      row.onclick = () => openFile(n.path);
      parent.append(row);
    }
  }
}
function renderTree() {
  tree.replaceChildren();
  treeNodes(data.tree, tree);
}
function nav(which) {
  for (const [id, key] of [
    ['overview-nav', 'overview'],
    ['tasks-nav', 'tasks'],
    ['notif-nav', 'notifications'],
    ['map-nav', 'map'],
  ])
    $(id).classList.toggle('active', which === key);
}
function breadcrumbs(pathValue) {
  crumb.replaceChildren();
  const parts = pathValue ? pathValue.split('/') : [];
  const root = el('button', '', 'Vault');
  root.onclick = showTasks;
  crumb.append(root);
  let cur = '';
  for (const [i, p] of parts.entries()) {
    cur = cur ? cur + '/' + p : p;
    crumb.append(el('span', 'slash', '/'));
    const b = el('button', i === parts.length - 1 ? 'last' : '', p),
      target = cur;
    b.onclick = () => {
      const n = locate(data.tree, target);
      if (n?.type === 'folder') openFolder(target);
      else openFile(target);
    };
    crumb.append(b);
  }
}
function setView(pathValue, which) {
  closeMap(); // the 3D view holds the graphics card until it is told to stop
  if (view === 'overview' && which !== 'overview') api.overviewSeen(); // what you have read is no longer new
  view = which;
  current = pathValue;
  currentNode = pathValue ? locate(data.tree, pathValue) : null;
  nav(which);
  breadcrumbs(pathValue);
  crumb.style.visibility = pathValue ? '' : 'hidden'; // a page has its own title
  $('mode').hidden =
    which !== 'file' ||
    !currentNode ||
    !['md', 'text', 'code', 'json', 'log', 'html', 'csv'].includes(currentNode.kind);
  renderTree();
  workspace.replaceChildren();
  workspace.scrollTop = 0;
}
async function refresh() {
  data = await api.snapshot();
  taskRoots = priorityTools.roots(data.tasks);
  $('task-count').textContent = counts();
  document.documentElement.style.setProperty(
    '--sidebar-width',
    `${data.sidebarWidth || 260}px`,
  );
  renderTree();
}
async function showOverview() {
  const token = ++renderToken;
  if (dirty) await saveNow();
  if (token !== renderToken) return;
  setView(null, 'overview');
  await renderOverview(token);
}
async function showTasks() {
  const token = ++renderToken;
  if (dirty) await saveNow();
  if (token !== renderToken) return;
  setView(null, 'tasks');
  await renderTasks(token);
}
