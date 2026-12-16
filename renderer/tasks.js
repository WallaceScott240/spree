// Tasks page: the checklist Claude and Codex tick off.
async function renderTasks(token = renderToken) {
  if (view !== 'tasks' || token !== renderToken) return;
  const scroll = workspace.scrollTop;
  workspace.replaceChildren();
  const page = el('div', 'page tasks-simple');
  page.append(el('h1', 'page-title', 'Tasks'), el('p', 'lead', 'Every open checkbox in your notes. Agents tick theirs off as they finish.'));
  const host = el('div', 'task-groups');
  page.append(host);
  workspace.append(page);
  selectedGoal = null;
  await renderTaskGroups(host, token);
  workspace.scrollTop = scroll;
}

function priorityCounts(g, compact = false) {
  const row = el('div', 'priority-counts' + (compact ? ' compact' : ''));
  for (const n of [0, 1, 2, 3]) {
    const count = g[`openP${n}`] || 0;
    if (!count) continue;
    const chip = el('span', `priority-count p${n}`, `P${n} ${count}`);
    chip.title = `${count} open ${priorityNames[n === 0 ? -1 : n].split(' · ')[1].toLowerCase()} (P${n})`;
    row.append(chip);
  }
  if (!row.childNodes.length && !compact) row.append(el('span', 'priority-none', 'Nothing open'));
  return row;
}
const priorityNames = { '-1': 'P0 · Super high', 1: 'P1 · Now', 2: 'P2 · Next', 3: 'P3 · Later', 0: 'No priority' };
let taskRoots = new Map();
const parentTask = (t) => taskRoots.get(t) || t;
// Untagged tasks sort after P3; done tasks come last, newest first.
const rank = (t) => priorityTools.rank(parentTask(t).priority);
function groupKey(t) {
  if (groupBy === 'priority') return parentTask(t).done ? 'Done' : priorityNames[parentTask(t).priority];
  if (groupBy === 'file') return t.file;
  return t.file.includes('/') ? t.file.slice(0, t.file.lastIndexOf('/')) : 'Vault';
}
function inScope(t) {
  return !t.goal?.off && (!selectedGoal || t.file === selectedGoal);
}
async function renderTaskGroups(host, token = renderToken) {
  if (view !== 'tasks' || token !== renderToken || !host.isConnected) return;
  host.replaceChildren();
  taskRoots = priorityTools.roots(data.tasks);
  const visible = data.tasks
    .filter(
      (t) =>
        inScope(t) &&
        (taskFilter === 'all' || (taskFilter === 'open' ? !t.done : t.done)) &&
        `${t.text} ${t.file} ${t.heading}`.toLowerCase().includes(taskQuery.toLowerCase()),
    )
    .sort(
      (a, b) =>
        Number(parentTask(a).done) - Number(parentTask(b).done) ||
        (parentTask(a).done ? (parentTask(b).doneAt || '').localeCompare(parentTask(a).doneAt || '') : rank(a) - rank(b)) ||
        a.file.localeCompare(b.file) ||
        parentTask(a).line - parentTask(b).line || a.line - b.line,
    );
  if (!visible.length) {
    host.append(el('div', 'empty', data.tasks.length ? 'No tasks match this view.' : 'No tasks yet. Press + in the sidebar to start a list: every line like “- [ ] something” becomes a task here.'));
    return;
  }
  const groups = new Map();
  for (const t of visible) {
    const key = groupKey(t);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(t);
  }
  for (const [key, list] of groups) {
    if (view !== 'tasks' || token !== renderToken || !host.isConnected) return;
    const all = data.tasks.filter((t) => inScope(t) && groupKey(t) === key),
      done = all.filter((t) => t.done).length;
    const card = el('section', 'task-card' + (key === 'Done' ? ' done-card' : '')),
      head = el('button', 'task-card-head');
    const title = el('div', 'task-card-title');
    title.append(el('strong', '', groupBy === 'file' ? key.split('/').at(-1) : key));
    if (groupBy === 'file') title.append(el('small', '', key.includes('/') ? key.slice(0, key.lastIndexOf('/')) : 'Vault'));
    head.append(
      el('span', 'chevron' + (collapsedGroups.has(key) ? '' : ' open')),
      title,
      el('span', 'fraction', key === 'Done' ? `${all.length}` : groupBy === 'priority' ? `${all.length} open` : `${done}/${all.length}`),
    );
    head.onclick = () => {
      collapsedGroups.has(key) ? collapsedGroups.delete(key) : collapsedGroups.add(key);
      renderTaskGroups(host);
    };
    if (groupBy === 'file')
      title.onclick = (e) => {
        e.stopPropagation();
        openFile(key);
      };
    if (groupBy !== 'priority') {
      const open = all.filter((t) => !t.done);
      head.insertBefore(priorityCounts({ openP0: open.filter((t) => t.priority === priorityTools.P0).length, openP1: open.filter((t) => t.priority === 1).length, openP2: open.filter((t) => t.priority === 2).length, openP3: open.filter((t) => t.priority === 3).length }, true), head.lastChild);
    }
    card.append(head);
    if (groupBy !== 'priority') card.append(bar(all.length ? done / all.length : 0));
    if (!collapsedGroups.has(key)) {
      const body = el('div', 'task-card-body');
      let heading = '';
      for (const t of list) {
        // By priority, label each task with its goal; otherwise with its heading.
        const label = groupBy === 'priority' ? `${t.goal?.name || t.file}${t.heading ? ' › ' + t.heading : ''}` : t.heading;
        if (label !== heading) {
          heading = label;
          if (heading) body.append(el('div', 'task-heading', heading));
        }
        const row = el('label', 'task-item' + (t.priority === priorityTools.P0 ? ' p0' : '') + (t.done ? ' done' : ''));
        row.style.paddingLeft = `${Math.min(t.indent, 12) * 9 + 16}px`;
        const check = el('input');
        check.type = 'checkbox';
        check.checked = t.done;
        const chip = el('button', `priority-chip p${priorityTools.label(t.priority).slice(1) || "none"}`, priorityTools.label(t.priority) || '–');
        chip.title = 'Priority: click to change (P0 → P1 → P2 → P3 → none → P0)';
        chip.onclick = async (e) => {
          e.preventDefault();
          e.stopPropagation();
          try {
            await api.setPriority(t.file, t.line, priorityTools.next(t.priority));
            await refresh();
            renderTasks();
          } catch (err) {
            alert(err.message);
          }
        };
        const content = el('span', 'task-text');
        const rendered = await api.renderInline(t.text);
        if (view !== 'tasks' || token !== renderToken || !host.isConnected) return;
        content.append(safe(rendered));
        row.append(check, chip, content);
        if (t.done && t.doneBy) {
          const who = el('span', 'task-by');
          who.append(el('i', `swatch agent-${t.doneBy}`), el('span', '', `${AGENT_NAMES[t.doneBy] || t.doneBy} · ${ago(t.doneAt)}`));
          row.append(who);
        }
        check.onchange = async () => {
          row.classList.add('leaving');
          try {
            await api.toggleTask(t.file, t.line, check.checked);
            setTimeout(async () => {
              await refresh();
              renderTasks();
            }, 260);
          } catch (e) {
            row.classList.remove('leaving');
            check.checked = !check.checked;
            alert(e.message);
          }
        };
        body.append(row);
      }
      card.append(body);
    }
    host.append(card);
  }
}
