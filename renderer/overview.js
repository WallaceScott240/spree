// Overview page: today, backup, usage, commits, open work, what shipped and decisions.
let overviewData = null;
const shortDate = (d) => new Date(`${d}T12:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
async function renderOverview(token = renderToken) {
  if (view !== 'overview' || token !== renderToken) return;
  const scroll = workspace.scrollTop;
  workspace.replaceChildren();
  const page = el('div', 'page overview');
  workspace.append(page);
  page.append(el('h1', 'page-title', 'Overview'));

  // Today and the backup reminder come first: they are what you can act on.
  const backupHost = el('div'), todayHost = el('section', 'ov-card ov-today');
  const setupHost = el('div');
  page.append(setupHost, backupHost, todayHost);
  api.setup().then((s) => { if (view === 'overview' && token === renderToken) setupHost.replaceChildren(...setupCard(s)); }, () => {});
  const drawToday = (t) => { todayHost.replaceChildren(...todayCard(t)); };
  if (!overviewData?.today) todayHost.append(el('h2', 'ov-title', 'Today'), el('p', 'ov-muted', 'Reading your day…'));

  // Usage: one quiet row per source, a bar per day for the last 60 days.
  const usage = el('section', 'ov-card');
  usage.append(el('h2', 'ov-title', 'Usage · last 60 days'));
  const rows = el('div', 'ov-usage');
  usage.append(rows);
  page.append(usage);
  const fmt = (n, unit) => unit === 'msgs' ? `${n.toLocaleString()} messages` : n >= 1e9 ? `${(n / 1e9).toFixed(1)}B tokens` : `${Math.round(n / 1e6).toLocaleString()}M tokens`;
  const drawUsage = (u) => {
    rows.replaceChildren();
    usage.hidden = !u || !['claude', 'codex', 'you'].some((k) => u[k]?.some(Boolean)); // nothing to show on a computer without agents
    if (usage.hidden) return;
    for (const [key, label, unit] of [['claude', 'Claude', 'tok'], ['codex', 'Codex', 'tok'], ['you', 'You', 'msgs']]) {
      const vals = u[key] || [], max = Math.max(1, ...vals), total = vals.reduce((a, b) => a + b, 0);
      const row = el('div', 'ov-row ov-' + key);
      const bars = el('div', 'ov-bars');
      vals.forEach((v, i) => {
        const b = el('i');
        b.style.height = `${Math.max(v ? 6 : 2, Math.round((v / max) * 100))}%`;
        if (!v) b.className = 'zero';
        b.title = `${u.days[i]} · ${fmt(v, unit)}`;
        bars.append(b);
      });
      row.append(el('span', 'ov-name', label), bars, el('span', 'ov-total', fmt(total, unit)));
      rows.append(row);
    }
    const axis = el('div', 'ov-axis');
    axis.append(el('span', '', shortDate(u.days[0])), el('span', '', 'today'));
    rows.append(axis);
  };
  rows.append(el('p', 'ov-muted', 'Reading usage…'));

  // Commits: a GitHub-style grid, one square per day, weeks as columns.
  const gitCard = el('section', 'ov-card');
  page.append(gitCard);
  const drawCommits = (o) => {
    gitCard.hidden = !o.repos?.length;
    gitCard.replaceChildren(el('h2', 'ov-title', 'Commits · last 9 weeks'));
    const grid = el('div', 'ov-heat'), today = new Date();
    today.setHours(12, 0, 0, 0);
    const start = new Date(today);
    start.setDate(start.getDate() - 62 - ((start.getDay() + 6) % 7));
    let total = 0, max = 1;
    for (const n of Object.values(o.commits || {})) max = Math.max(max, n);
    for (let d = new Date(start); d <= today; d.setDate(d.getDate() + 1)) {
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      const n = (o.commits || {})[key] || 0;
      total += n;
      const cell = el('i', 'lv' + (n ? Math.min(4, Math.ceil((n / max) * 4)) : 0));
      cell.title = `${shortDate(key)} · ${n} ${n === 1 ? 'commit' : 'commits'}`;
      grid.append(cell);
    }
    const foot = el('p', 'ov-muted', `${total.toLocaleString()} commits across ${(o.repos || []).join(', ')}`);
    gitCard.append(grid, foot);
  };

  // Open work: one line per list.
  const work = el('section', 'ov-card');
  work.append(el('h2', 'ov-title', 'Open work'));
  for (const g of data.goals || []) {
    const left = g.total - g.done;
    if (!left) continue;
    const line = el('button', 'ov-goal');
    line.append(el('span', 'ov-goal-name', g.name), bar(g.total ? g.done / g.total : 0), el('span', 'ov-goal-left', `${left} left`));
    line.onclick = () => openFile(g.file);
    work.append(line);
  }
  work.hidden = !work.querySelector('.ov-goal');
  page.append(work);

  // Two optional lists: SHIPPED.md and DECISIONS.md, lines like "- **2027-01-31** · text".
  const two = el('div', 'ov-two');
  const listCard = (title, items, empty) => {
    const card = el('section', 'ov-card');
    card.append(el('h2', 'ov-title', title));
    if (!items.length) card.append(el('p', 'ov-muted', empty));
    for (const it of items) {
      const row = el('div', 'ov-item');
      row.append(el('span', 'ov-date', shortDate(it.date)), el('span', 'ov-text', it.text));
      card.append(row);
    }
    return card;
  };
  const shippedHost = el('div'), decisionsHost = el('div');
  two.append(shippedHost, decisionsHost);
  page.append(two);
  const drawLists = (o) => {
    drawCommits(o);
    two.hidden = !o.shipped?.length && !o.decisions?.length;
    shippedHost.replaceChildren(listCard('Shipped', o.shipped || [], 'Nothing yet.'));
    decisionsHost.replaceChildren(listCard('Decisions', o.decisions || [], 'Nothing yet.'));
  };
  const current = () => view === 'overview' && token === renderToken;
  if (overviewData?.today) drawToday(overviewData.today);
  const loadBackup = () => api.backupStatus().then((b) => { if (current()) backupHost.replaceChildren(...backupStrip(b, loadBackup)); }, () => {});
  loadBackup();
  api.overviewToday().then((t) => {
    if (!current()) return;
    overviewData = { ...(overviewData || {}), today: t };
    drawToday(t);
  }, () => { if (current()) todayHost.replaceChildren(el('h2', 'ov-title', 'Today'), el('p', 'ov-muted', 'Today could not be read. Your lists below still work.')); });
  if (overviewData?.commits) { drawLists(overviewData); if (overviewData.usage !== undefined) drawUsage(overviewData.usage); }
  workspace.scrollTop = scroll;
  const lists = await window.spree.overview().catch(() => null);
  if (!lists || view !== 'overview' || token !== renderToken) return;
  overviewData = { ...(overviewData || {}), ...lists };
  drawLists(overviewData);
  const u = await window.spree.overviewUsage().catch(() => null);
  if (view !== 'overview' || token !== renderToken) return;
  overviewData.usage = u;
  drawUsage(u);
}

// Today: overdue, waiting on you, finished since you last looked. Rows open the list they come from.
function todayCard(t) {
  const head = el('div', 'today-head');
  head.append(el('h2', 'ov-title', 'Today'), el('span', 'ov-muted', new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })));
  const rowOf = (r, mark, cls = '') => {
    const row = el('button', 'today-row');
    const text = el('span', 'today-text', r.text);
    if (r.note) text.append(el('small', '', r.note));
    row.append(text, el('span', `today-mark ${cls}`, mark));
    row.title = r.file;
    row.onclick = () => openFile(r.file);
    return row;
  };
  const part = (title, rows, empty, total = rows.length) => {
    const box = el('div', 'today-part');
    box.append(el('h3', '', `${title}${total ? ` · ${total}` : ''}`));
    if (!rows.length) box.append(el('p', 'ov-muted', empty));
    const more = rows.slice(6);
    box.append(...rows.slice(0, 6));
    if (more.length) {
      const b = el('button', 'today-more', `Show ${more.length} more`);
      b.onclick = () => b.replaceWith(...more);
      box.append(b);
    }
    return box;
  };
  const grid = el('div', 'today-grid');
  grid.append(
    part('Waiting on you', t.waiting.map((r) => rowOf(r, r.when.text, r.when.state)), t.overdue.length ? 'Nothing else is waiting on you.' : 'Nothing is waiting on you.'),
    part('Finished since you last looked', t.finished.map((r) => rowOf({ ...r, note: '' }, `${AGENT_NAMES[r.by]} · ${ago(r.at)}`)), 'Nothing new.'),
  );
  const out = [head];
  if (t.overdue.length) out.push(part('Overdue', t.overdue.map((r) => rowOf(r, `${r.who ? `${r.who} · ` : ''}${r.when.text}`, 'overdue')), ''));
  out.push(grid);
  return out;
}

// "Last backed up N days ago": shown only when something has been unsaved for a while.
function backupStrip(b, reload) {
  if (b.off) return [];
  if (b.error) return [el('div', 'ov-card backup-strip', b.error)];
  if (!b.due) return [];
  const box = el('section', 'ov-card backup-strip');
  const text = el('div', 'backup-text');
  const what = [b.changed && `${b.changed} changed file${b.changed === 1 ? '' : 's'}`, b.unpushed && `${b.unpushed} saved step${b.unpushed === 1 ? '' : 's'} not on GitHub yet`].filter(Boolean).join(', ');
  text.append(el('strong', '', b.days === null ? 'Never backed up' : `Last backed up ${b.days} days ago`), el('span', 'ov-muted', what));
  const go = el('button', 'secondary', 'Review backup');
  go.onclick = async () => {
    go.disabled = true; go.textContent = 'Reading the files…';
    try { box.replaceChildren(...backupReview(await api.backupPreview(), box, reload)); }
    catch (e) { box.replaceChildren(text, go); go.disabled = false; go.textContent = 'Review backup'; text.append(el('span', 'error', plainError(e))); }
  };
  box.append(text, go);
  return [box];
}
function backupReview(p, box, reload) {
  const list = (cls, rows) => { const ul = el('ul', cls); ul.append(...rows.map((r) => el('li', '', r))); return ul; };
  const out = [el('strong', '', p.files ? `${p.files} file${p.files === 1 ? '' : 's'}, ${size(p.size)}` : 'No new files, only steps already saved on this computer')];
  out.push(el('p', 'ov-muted', `To ${p.remote}, branch ${p.target}`));
  if (p.folders.length) out.push(list('backup-folders', p.folders.map((f) => `${f.folder} · ${f.files} file${f.files === 1 ? '' : 's'}, ${size(f.size)}${f.removed ? `, ${f.removed} removed` : ''}`)));
  if (p.secrets.length) out.push(el('p', 'error', 'Not safe to back up yet. These look like keys. Remove them, or add the file to .gitignore:'), list('backup-folders', p.secrets.map((s) => `${s.path}, line ${s.line}: ${s.kind}`)));
  if (p.tooBig.length) out.push(el('p', 'error', 'Too big for GitHub (100 MB or more). Move them, or add them to .gitignore:'), list('backup-folders', p.tooBig.map((f) => `${f.path}, ${size(f.size)}`)));
  if (p.big.length) out.push(el('p', 'ov-muted', `Large files: ${p.big.map((f) => `${f.path} (${size(f.size)})`).join(', ')}`));
  if (p.skipped.length) out.push(el('p', 'ov-muted', `Left out: ${p.skipped.map((f) => `${f.path} (${f.why})`).join(', ')}`));
  const actions = el('div', 'file-actions'), close = el('button', 'secondary', p.token ? 'Not now' : 'Close');
  close.onclick = reload;
  if (p.token) {
    const go = el('button', 'primary', 'Back up now');
    go.onclick = async () => {
      go.disabled = close.disabled = true; go.textContent = 'Backing up…';
      let message, ok = false;
      try { ({ message, ok } = await api.backupRun(p.token)); } catch (e) { message = `Nothing was saved. ${plainError(e)}.`; }
      const done = el('button', 'secondary', ok ? 'Done' : 'Back');
      done.onclick = reload;
      box.replaceChildren(el('span', ok ? '' : 'error', message), done);
    };
    actions.append(go);
  }
  actions.append(close);
  out.push(actions);
  return out;
}

// First steps, until they are done or put away. Nothing here is needed to start.
function setupCard(s) {
  if (s.hidden) return [];
  const names = { claude: 'Claude Code', codex: 'Codex', local: 'a local model' }, have = Object.keys(names).filter((k) => s.agents[k]).map((k) => names[k]);
  const box = el('section', 'ov-card setup'), head = el('div', 'today-head'), done = el('button', 'secondary', 'Hide this');
  done.onclick = async () => { await api.setupDone(); box.remove(); };
  head.append(el('h2', 'ov-title', 'Welcome to spree'), done);
  const step = (ready, title, text, label, run) => { const row = el('div', `setup-step${ready ? ' ready' : ''}`), words = el('div'); words.append(el('strong', '', title), el('span', 'ov-muted', text)); row.append(el('i', '', ready ? '✓' : ''), words); if (label) { const b = el('button', ready ? 'secondary' : 'primary', label); b.onclick = run; row.append(b); } return row; };
  box.append(head,
    step(true, 'Your notes live in one folder', s.vault, 'Use another', () => api.chooseVault()),
    step(s.projects > 0, 'Map a project', 'Choose any code folder and see how it fits together, in 3D.', s.projects ? 'Open Map' : 'Choose a project', async () => { if (s.projects) { showMap(); return; } const p = await api.projectAdd(); if (p) showMap(p.id); }),
    step(have.length > 0, have.length ? `Connected: ${have.join(', ')}` : 'Connect a coding agent', have.length ? 'Ask about any project from the side chat.' : 'Install Claude Code, Codex or Ollama, then open spree again. SETUP.md shows how.', have.length ? 'Ask something' : '', () => chat.open(true)),
    step(s.tasks > 0, 'Start a list', 'Write “- [ ] something” in a note and it becomes a task.', 'New note', openNew));
  return [box];
}
