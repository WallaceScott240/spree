// Folder and file viewers.
async function openFolder(p, page = 0) {
  const token = ++renderToken;
  if (dirty) await saveNow();
  if (token !== renderToken) return;
  const node = locate(data.tree, p);
  if (!node || node.type !== 'folder') return;
  mode = 'preview';
  setView(p, 'folder');
  $('mode').hidden = true;
  const wrap = el('div', 'page folder-page');
  workspace.append(wrap);
  wrap.append(el('div', 'eyebrow', 'Folder'), el('h1', 'page-title', node.name));
  const childCount = node.children.filter((x) => x.type === 'folder').length,
    fileCount = node.children.length - childCount;
  wrap.append(
    el('p', 'lead', `${fileCount} files · ${childCount} folders · ${size(node.size)}`),
  );
  const grid = el('div', 'folder-grid');
  const children = node.children.slice(page * 200, (page + 1) * 200);
  for (const child of children) {
    const card = el('button', 'file-card');
    const preview = el('div', 'file-card-preview');
    if (child.kind === 'image') {
      const im = el('img');
      im.src = uri(child.path);
      im.loading = 'lazy';
      preview.append(im);
    } else preview.innerHTML = svg(child.type === 'folder' ? 'folder' : child.kind);
    card.append(
      preview,
      el('strong', '', child.name),
      el(
        'small',
        '',
        child.type === 'folder'
          ? `${child.count} items`
          : size(child.size) + ' · ' + date(child.modified),
      ),
    );
    card.onclick = () =>
      child.type === 'folder' ? openFolder(child.path) : openFile(child.path);
    grid.append(card);
  }
  wrap.append(grid);
  if (node.children.length > 200) {
    const pager = el('div', 'pager');
    for (let x = 0; x < Math.ceil(node.children.length / 200); x++) {
      const b = el('button', x === page ? 'selected' : '', String(x + 1));
      b.onclick = () => openFolder(p, x);
      pager.append(b);
    }
    wrap.append(pager);
  }
}
async function openFile(p, edit = false) {
  const token = ++renderToken;
  if (dirty) await saveNow();
  if (token !== renderToken) return;
  const node = locate(data.tree, p);
  if (!node || node.type !== 'file') return;
  for (const part of p
    .split('/')
    .slice(0, -1)
    .map((_, i) =>
      p
        .split('/')
        .slice(0, i + 1)
        .join('/'),
    ))
    expanded.add(part);
  mode = edit ? 'edit' : 'preview';
  setView(p, 'file');
  api.rememberFile(p);
  const info = await api.fileInfo(p);
  if (token !== renderToken) return;
  const wrap = el('div', 'page file-page');
  workspace.append(wrap);
  wrap.append(
    el(
      'div',
      'eyebrow',
      `${info.kind.toUpperCase()} · ${size(info.size)} · ${date(info.modified)}`,
    ),
    el('h1', 'file-title', info.name),
  );
  if (['md', 'text', 'code', 'json', 'csv', 'html', 'log'].includes(info.kind)) {
    const read = await api.readText(p);
    if (token !== renderToken) return;
    source = read.content;
    if (read.truncated) {
      $('mode').hidden = true;
      mode = 'preview';
    }
    await renderText(wrap, read, token);
  } else if (info.kind === 'image') {
    const im = el('img', 'image-view');
    im.src = uri(p);
    im.title = 'Click to zoom';
    im.onclick = () => im.classList.toggle('zoom');
    im.onload = () => {
      meta.textContent = `${im.naturalWidth} × ${im.naturalHeight} · ${size(info.size)}`;
    };
    wrap.append(im);
    const meta = el('p', 'media-meta', size(info.size));
    wrap.append(meta);
  } else if (info.kind === 'video' || info.kind === 'audio') {
    const media = el(info.kind, 'media-view');
    media.src = uri(p);
    media.controls = true;
    wrap.append(media);
  } else if (info.kind === 'pdf') {
    const frame = el('iframe', 'pdf-view');
    frame.src = uri(p);
    frame.title = info.name;
    wrap.append(frame);
  } else {
    wrap.append(
      el(
        'p',
        'lead',
        `${info.kind.toUpperCase()} file · ${size(info.size)} · Modified ${date(info.modified)}`,
      ),
    );
    const actions = el('div', 'file-actions');
    for (const [label, fn] of [
      [api.mac ? 'Reveal in Finder' : 'Show in folder', () => api.reveal(p)],
      ['Open with default app', () => api.openExternalFile(p)],
    ]) {
      const b = el('button', 'secondary', label);
      b.onclick = fn;
      actions.append(b);
    }
    wrap.append(actions);
  }
}
async function renderText(wrap, read, token) {
  $('mode').textContent = mode === 'edit' ? 'Preview' : 'Edit';
  if (read.truncated)
    wrap.append(el('div', 'notice', 'Showing the first 2 MB of this file.'));
  if (mode === 'edit') {
    const textarea = el('textarea', 'editor');
    textarea.value = source;
    textarea.oninput = () => {
      source = textarea.value;
      setDirty(true);
      clearTimeout(saveTimer);
      saveTimer = setTimeout(saveNow, 800);
    };
    wrap.append(textarea);
    textarea.focus();
    return;
  }
  if (read.kind === 'md') {
    const article = el('article', 'markdown');
    const html = await api.render(
      source.replace(
        /\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g,
        (_, name, alias) => `[${alias || name}](spree-wiki:${encodeURIComponent(name)})`,
      ),
    );
    if (token !== renderToken || view !== 'file') return;
    article.append(safe(html));
    for (const block of article.querySelectorAll('pre code')) {
      const language = [...block.classList]
        .find((x) => x.startsWith('language-'))
        ?.slice(9);
      try {
        const known = language === 'log' ? 'plaintext' : language;
        const result =
          known && hljs.getLanguage(known)
            ? hljs.highlight(block.textContent, { language: known })
            : hljs.highlight(block.textContent, { language: 'plaintext' });
        block.replaceChildren(safe(result.value));
      } catch {}
    }
    wireMarkdown(article);
    wrap.append(article);
    const backlinks = await api.backlinks(current);
    if (token !== renderToken || view !== 'file') return;
    const section = el('section', 'backlinks');
    section.append(el('h2', '', 'Backlinks'));
    if (backlinks.length) {
      for (const p of backlinks) {
        const b = el('button', 'backlink', p);
        b.onclick = () => openFile(p);
        section.append(b);
      }
    } else section.append(el('p', 'muted', 'No notes link here yet.'));
    wrap.append(section);
    const headings = [...article.querySelectorAll('h1,h2,h3')];
    if (headings.length) {
      const rail = el('aside', 'outline');
      rail.append(el('div', 'eyebrow', 'ON THIS PAGE'));
      headings.forEach((h, i) => {
        h.id = `heading-${i}`;
        const b = el('button', h.tagName.toLowerCase(), h.textContent);
        b.onclick = () => h.scrollIntoView({ behavior: 'smooth' });
        rail.append(b);
      });
      wrap.append(rail);
    }
  } else if (read.kind === 'csv') {
    const rows = parseDelimited(source, read.path.endsWith('.tsv') ? '\t' : ',').slice(
        0,
        1000,
      ),
      table = el('table', 'data-table');
    for (const [i, row] of rows.entries()) {
      const tr = el('tr');
      for (const cell of row) tr.append(el(i ? 'td' : 'th', '', cell));
      table.append(tr);
    }
    const sc = el('div', 'table-scroll');
    sc.append(table);
    wrap.append(sc);
    if (rows.length === 1000)
      wrap.append(el('p', 'muted', 'Showing the first 1,000 rows.'));
  } else if (read.kind === 'html') {
    wrap.classList.add('wide-page'); // HTML pages (boards, reports) use the whole workspace
    const controls = el('div', 'segments html-tabs');
    for (const [label, type] of [
      ['Preview', 'preview'],
      ['Source', 'source'],
    ]) {
      const b = el('button', type === 'preview' ? 'selected' : '', label);
      b.onclick = () => {
        for (const x of controls.children) x.classList.toggle('selected', x === b);
        frame.hidden = type !== 'preview';
        code.hidden = type !== 'source';
      };
      controls.append(b);
    }
    const frame = el('iframe', 'html-preview');
    // Load the file itself so its scripts run (filters, search); no allow-same-origin keeps it
    // walled off from spree's own page and preload.
    frame.setAttribute('sandbox', 'allow-scripts');
    frame.src = uri(read.path);
    const code = codeBlock(source, 'xml');
    code.hidden = true;
    wrap.append(controls, frame, code);
  } else {
    const language = read.kind === 'json' ? 'json' : read.path.split('.').at(-1);
    let display = source;
    if (read.kind === 'json')
      try {
        display = JSON.stringify(JSON.parse(source), null, 2);
      } catch {}
    const block = codeBlock(display, language);
    wrap.append(block);
    if (read.kind === 'log')
      requestAnimationFrame(() => (workspace.scrollTop = workspace.scrollHeight));
  }
}
function codeBlock(code, language) {
  const pre = el('pre', 'code-block'),
    lines = code.split('\n');
  let highlighted;
  const known = language === 'log' ? 'plaintext' : language;
  highlighted = hljs.highlight(code, {
    language: known && hljs.getLanguage(known) ? known : 'plaintext',
  }).value;
  const tmp = el('div');
  tmp.append(safe(highlighted));
  const html = tmp.innerHTML.split('\n');
  for (let i = 0; i < html.length; i++) {
    const line = el('div', 'code-line');
    line.append(el('span', 'line-no', String(i + 1)));
    const value = el('span', 'line-content');
    value.innerHTML = html[i] || ' ';
    line.append(value);
    pre.append(line);
  }
  return pre;
}
function parseDelimited(src, sep) {
  const rows = [],
    row = [];
  let cell = '',
    quoted = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (c === '"') {
      if (quoted && src[i + 1] === '"') {
        cell += '"';
        i++;
      } else quoted = !quoted;
    } else if (c === sep && !quoted) {
      row.push(cell);
      cell = '';
    } else if ((c === '\n' || c === '\r') && !quoted) {
      if (c === '\r' && src[i + 1] === '\n') i++;
      row.push(cell);
      rows.push([...row]);
      row.length = 0;
      cell = '';
      if (rows.length >= 1000) break;
    } else cell += c;
  }
  if (cell || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}
function relTarget(from, target) {
  try {
    const raw = decodeURIComponent(target.split(/[?#]/)[0]);
    const parts = [...from.split('/').slice(0, -1), ...raw.split('/')],
      out = [];
    for (const p of parts) {
      if (!p || p === '.') continue;
      if (p === '..') out.pop();
      else out.push(p);
    }
    return out.join('/');
  } catch {
    return '';
  }
}
function wireMarkdown(article) {
  for (const a of article.querySelectorAll('a[href]')) {
    const href = a.getAttribute('href');
    if (/^https?:\/\//i.test(href)) {
      a.target = '_blank';
      a.rel = 'noopener';
      continue;
    }
    a.onclick = async (e) => {
      e.preventDefault();
      if (href.startsWith('spree-wiki:')) {
        const p = await api.resolveWiki(decodeURIComponent(href.slice(11)));
        if (p) openFile(p);
      } else if (href.startsWith('#'))
        article.querySelector(href)?.scrollIntoView({ behavior: 'smooth' });
      else {
        const p = relTarget(current, href);
        if (locate(data.tree, p)) openFile(p);
      }
    };
  }
  for (const im of article.querySelectorAll('img[src]')) {
    const src = im.getAttribute('src');
    if (!/^[a-z][\w+.-]*:/i.test(src)) im.src = uri(relTarget(current, src));
    else im.remove();
  }
  for (const input of article.querySelectorAll('input[type=checkbox]')) {
    const marker = input.closest('li')?.querySelector('[data-spree-line]');
    if (!marker) continue;
    input.disabled = false;
    input.onchange = async () => {
      try {
        source = await api.toggleTask(
          current,
          Number(marker.dataset.spreeLine),
          input.checked,
        );
        await refresh();
        openFile(current);
      } catch (e) {
        input.checked = !input.checked;
        alert(e.message);
      }
    };
  }
}
async function saveNow() {
  clearTimeout(saveTimer);
  if (!dirty || !current) return saveChain;
  const file = current,
    content = source;
  setDirty(false);
  saveChain = saveChain
    .then(() => api.saveText(file, content))
    .then(refresh)
    .catch((e) => {
      setDirty(true);
      alert(e.message);
    });
  return saveChain;
}
