// Vault paths, file types, and index caches.
const fs = require('node:fs');
const priorities = require('./priorities');
const path = require('node:path');
const excluded = new Set(['node_modules', '.git', '__pycache__', 'archive']);
const noteRE = /\.(md|txt)$/i;
const textRE =
  /\.(md|txt|py|js|jsx|ts|tsx|mjs|cjs|sh|bash|zsh|ps1|css|scss|json|ya?ml|toml|xml|html?|log|ini|cfg|conf|env|sql|go|rs|java|c|h|cpp|hpp|rb|php|swift|kt|vue|svelte|csv|tsv)$/i;
const taskRE = /^(\s*)[-*+]\s+\[([ xX])\]\s*(.*)$/;
// P0 uses -1 internally; untagged tasks keep priority 0.
const priorityRE = /^\(P([0-3])\)\s*/;
const caches = new Map();
function rootOf(root) {
  return fs.realpathSync(path.resolve(root));
}
function inside(root, candidate) {
  return candidate === root || candidate.startsWith(root + path.sep);
}
function validParts(relative) {
  return (
    relative === '' ||
    relative
      .split(/[\\/]/)
      .every((p) => p && p !== '..' && !p.startsWith('.') && !excluded.has(p))
  );
}
function resolvePath(root, relative, missing = false) {
  root = rootOf(root);
  if (
    typeof relative !== 'string' ||
    path.isAbsolute(relative) ||
    relative.includes('\0') ||
    !validParts(relative)
  )
    throw new Error('Invalid vault path');
  const absolute = path.resolve(root, relative);
  if (!inside(root, absolute)) throw new Error('Path outside vault');
  const existing = missing ? path.dirname(absolute) : absolute;
  const real = fs.realpathSync(existing);
  if (!inside(root, real)) throw new Error('Path outside vault');
  if (missing && fs.existsSync(absolute)) throw new Error('Already exists');
  return absolute;
}
function rel(root, absolute) {
  return path.relative(root, absolute).split(path.sep).join('/');
}
function kind(file) {
  const ext = path.extname(file).toLowerCase();
  if (ext === '.md') return 'md';
  if (/\.(png|jpe?g|gif|webp|svg|bmp|avif|ico)$/i.test(file)) return 'image';
  if (/\.(mp4|mov|webm|m4v|avi|mkv)$/i.test(file)) return 'video';
  if (/\.(mp3|m4a|wav|ogg|flac|aac)$/i.test(file)) return 'audio';
  if (ext === '.pdf') return 'pdf';
  if (ext === '.json') return 'json';
  if (/\.(csv|tsv)$/i.test(file)) return 'csv';
  if (/\.html?$/i.test(file)) return 'html';
  if (ext === '.log') return 'log';
  if (/\.(zip|tar|gz|7z|rar|bz2|xz|dmg)$/i.test(file)) return 'archive';
  if (textRE.test(file)) return ext === '.txt' ? 'text' : 'code';
  return 'other';
}
// Extract task checkboxes and note references.
function taskData(file, content) {
  const out = [];
  let heading = '';
  content.split(/\r?\n/).forEach((line, index) => {
    const h = line.match(/^#{1,6}\s+(.+?)\s*#*$/);
    if (h) heading = h[1];
    const m = line.match(taskRE);
    if (m)
      out.push({
        file,
        line: index,
        text: m[3].replace(priorityRE, ''),
        priority: priorities.parse((m[3].match(priorityRE) || [])[1]),
        done: m[2] !== ' ',
        indent: m[1].replace(/\t/g, '  ').length,
        heading,
      });
  });
  return out;
}
function linkTargets(content) {
  const targets = [];
  for (const m of content.matchAll(/\[\[([^\]|]+)(?:\|[^\]]+)?\]\]/g))
    targets.push({ wikilink: m[1].trim() });
  for (const m of content.matchAll(/(?<!!)\[[^\]]+\]\(([^)]+)\)/g)) {
    let target = m[1].trim().split(/[?#]/)[0];
    if (target && !/^[a-z][\w+.-]*:/i.test(target)) targets.push({ relative: target });
  }
  // Paths in prose and inline code are common links in this vault.
  for (const m of content.matchAll(
    /`([^`\n]+)`|(?:^|[\s([{])([^\s`<>()\[\]{}"']+\/[^\s`<>()\[\]{}"']*|[^\s`<>()\[\]{}"']+\.md)(?=$|[\s.,;:!?)}\]])/gm,
  )) {
    const value = (m[1] || m[2]).trim().replace(/[.,;:!?]+$/, '');
    if (value) targets.push({ token: value });
  }
  return targets;
}
// Build the tree, task list, and deduplicated link index.
function build(root) {
  root = rootOf(root);
  const files = [],
    notes = [],
    folders = [],
    tasks = [],
    contentByPath = new Map(),
    links = [];
  function walk(folder) {
    let entries;
    try {
      entries = fs
        .readdirSync(folder, { withFileTypes: true })
        .filter(
          (e) => !e.name.startsWith('.') && !excluded.has(e.name) && !e.isSymbolicLink(),
        )
        .sort(
          (a, b) =>
            Number(b.isDirectory()) - Number(a.isDirectory()) ||
            a.name.localeCompare(b.name),
        );
    } catch {
      return [];
    }
    const children = [];
    for (const entry of entries) {
      const full = path.join(folder, entry.name),
        relative = rel(root, full);
      if (entry.isDirectory()) {
        const sub = walk(full);
        const count = sub.reduce((n, x) => n + (x.type === 'folder' ? x.count : 1), 0);
        const size = sub.reduce((n, x) => n + x.size, 0);
        const node = {
          type: 'folder',
          name: entry.name,
          path: relative,
          count,
          size,
          children: sub,
        };
        folders.push(node);
        children.push(node);
      } else if (entry.isFile()) {
        let stat;
        try {
          stat = fs.statSync(full);
        } catch {
          continue;
        }
        const node = {
          type: 'file',
          name: entry.name,
          path: relative,
          kind: kind(entry.name),
          size: stat.size,
          modified: stat.mtimeMs,
        };
        files.push(node);
        children.push(node);
        if (noteRE.test(relative)) notes.push(node);
        if (textRE.test(relative) && stat.size <= 2 * 1024 * 1024) {
          try {
            const content = fs.readFileSync(full, 'utf8');
            contentByPath.set(relative, content);
            if (noteRE.test(relative)) {
              tasks.push(...taskData(relative, content));
              links.push(
                ...linkTargets(content).map((target) => ({
                  source: relative,
                  ...target,
                })),
              );
            }
          } catch {}
        }
      }
    }
    return children;
  }
  const tree = walk(root);
  const byPath = new Map(files.map((f) => [f.path, f]));
  const folderPaths = new Set(folders.map((f) => f.path));
  const byBase = new Map();
  for (const n of notes) {
    const name = path
      .basename(n.path)
      .replace(/\.(md|txt)$/i, '')
      .toLowerCase();
    if (!byBase.has(name)) byBase.set(name, n.path);
  }
  const uniqueBasenames = new Map();
  for (const note of notes) {
    const basename = path.basename(note.path).toLowerCase();
    uniqueBasenames.set(basename, uniqueBasenames.has(basename) ? null : note.path);
  }
  function resolveLink(source, link) {
    if (link.wikilink)
      return byBase.get(
        path
          .basename(link.wikilink)
          .replace(/\.(md|txt)$/i, '')
          .toLowerCase(),
      );
    let p;
    try {
      p = decodeURIComponent(link.relative || link.token);
    } catch {
      return null;
    }
    p = p.replace(/^\.\//, '').replace(/\/$/, '');
    const candidates = [
      path.posix.normalize(path.posix.join(path.posix.dirname(source), p)),
    ];
    if (link.token) candidates.push(path.posix.normalize(p));
    for (const candidate of candidates) {
      if (!validParts(candidate)) continue;
      if (byPath.has(candidate) || folderPaths.has(candidate)) return candidate;
      if (byPath.has(candidate + '.md')) return candidate + '.md';
    }
    if (link.token && /^[^/]+\.md$/i.test(p))
      return uniqueBasenames.get(p.toLowerCase()) || null;
    return null;
  }
  const edges = [],
    backlinks = new Map(),
    edgeKeys = new Set();
  for (const link of links) {
    const target = resolveLink(link.source, link);
    if (
      !target ||
      target === link.source ||
      (!byPath.has(target) && !folderPaths.has(target))
    )
      continue;
    const key = `${link.source}\0${target}`;
    if (edgeKeys.has(key)) continue;
    edgeKeys.add(key);
    edges.push({ source: link.source, target });
    if (!backlinks.has(target)) backlinks.set(target, new Set());
    backlinks.get(target).add(link.source);
  }
  const index = {
    tree,
    files,
    notes,
    folders,
    tasks,
    edges,
    backlinks,
    byPath,
    byBase,
    contentByPath,
    built: Date.now(),
  };
  caches.set(root, index);
  return index;
}
function index(root) {
  root = rootOf(root);
  return caches.get(root) || build(root);
}
function invalidate(root) {
  caches.delete(rootOf(root));
}
function snapshot(root) {
  const i = index(root);
  return {
    tree: i.tree,
    files: i.files.length,
    notes: i.notes.length,
    tasks: i.tasks,
    nodes: i.notes.length,
    edges: i.edges.length,
  };
}
// File reads and mutations.
function fileInfo(root, relative) {
  const full = resolvePath(root, relative);
  const stat = fs.statSync(full);
  if (!stat.isFile()) throw new Error('Not a file');
  return {
    path: relative,
    name: path.basename(relative),
    kind: kind(relative),
    size: stat.size,
    modified: stat.mtimeMs,
  };
}
function readText(root, relative) {
  const info = fileInfo(root, relative);
  if (!textRE.test(relative)) throw new Error('Not a text file');
  const max = 2 * 1024 * 1024;
  const fd = fs.openSync(resolvePath(root, relative), 'r');
  const buf = Buffer.alloc(Math.min(info.size, max));
  try {
    fs.readSync(fd, buf, 0, buf.length, 0);
  } finally {
    fs.closeSync(fd);
  }
  return { ...info, content: buf.toString('utf8'), truncated: info.size > max };
}
function saveText(root, relative, content) {
  if (typeof content !== 'string' || !textRE.test(relative))
    throw new Error('Invalid text');
  fs.writeFileSync(resolvePath(root, relative), content, 'utf8');
  invalidate(root);
  return true;
}
function toggleTask(root, file, line, done) {
  if (
    !Number.isInteger(line) ||
    line < 0 ||
    typeof done !== 'boolean' ||
    !noteRE.test(file)
  )
    throw new Error('Invalid task');
  const full = resolvePath(root, file),
    lines = fs.readFileSync(full, 'utf8').split('\n');
  if (!lines[line] || !taskRE.test(lines[line])) throw new Error('Task changed on disk');
  lines[line] = lines[line].replace(
    /^(\s*[-*+]\s+\[)[ xX](\])/,
    (m, a, b) => a + (done ? 'x' : ' ') + b,
  );
  const content = lines.join('\n');
  fs.writeFileSync(full, content);
  invalidate(root);
  return content;
}
function setPriority(root, file, line, priority) {
  if (
    !Number.isInteger(line) ||
    line < 0 ||
    !priorities.order.includes(priority) ||
    !noteRE.test(file)
  )
    throw new Error('Invalid task');
  const full = resolvePath(root, file),
    lines = fs.readFileSync(full, 'utf8').split('\n');
  const m = lines[line] && lines[line].match(/^(\s*[-*+]\s+\[[ xX]\]\s*)(.*?)(\r?)$/);
  if (!m) throw new Error('Task changed on disk');
  const text = m[2].replace(priorityRE, '');
  lines[line] = m[1] + priorities.tag(priority) + text + m[3]; // Windows line endings stay
  const content = lines.join('\n');
  fs.writeFileSync(full, content);
  invalidate(root);
  return content;
}
function createNote(root, name, folder) {
  if (
    typeof name !== 'string' ||
    !name.trim() ||
    /[\\/\0]/.test(name) ||
    name.startsWith('.')
  )
    throw new Error('Invalid name');
  if (typeof folder !== 'string' || !validParts(folder) || !folder)
    throw new Error('Invalid folder');
  let dir;
  try {
    dir = resolvePath(root, folder);
  } catch (e) {
    if (folder !== 'checklists' || e.code !== 'ENOENT') throw e;
    dir = resolvePath(root, folder, true);
    fs.mkdirSync(dir);
  }
  if (!fs.statSync(dir).isDirectory()) throw new Error('Invalid folder');
  const safe = name.trim().replace(/\.md$/i, '');
  const file = `${folder}/${safe}.md`;
  fs.writeFileSync(resolvePath(root, file, true), `# ${safe}\n\n- [ ] `, { flag: 'wx' });
  invalidate(root);
  return file;
}
function quickAdd(root, text) {
  if (typeof text !== 'string' || !text.trim() || /[\r\n]/.test(text))
    throw new Error('Invalid task text');
  const folder = path.join(rootOf(root), 'checklists');
  if (!fs.existsSync(folder)) fs.mkdirSync(resolvePath(root, 'checklists', true));
  const file = 'checklists/inbox.md';
  if (!fs.existsSync(path.join(folder, 'inbox.md')))
    fs.writeFileSync(resolvePath(root, file, true), '# Inbox\n\n', { flag: 'wx' });
  fs.appendFileSync(resolvePath(root, file), `- [ ] ${text.trim()}\n`);
  invalidate(root);
  return file;
}
function search(root, query) {
  if (typeof query !== 'string') throw new Error('Invalid query');
  const q = query.toLowerCase(),
    i = index(root);
  return i.files
    .filter((f) => {
      const c = i.contentByPath.get(f.path) || '';
      return f.path.toLowerCase().includes(q) || c.toLowerCase().includes(q);
    })
    .slice(0, 100)
    .map((f) => {
      const c = i.contentByPath.get(f.path) || '';
      const at = c.toLowerCase().indexOf(q);
      return {
        file: f.path,
        snippet: c
          .slice(Math.max(0, at - 40), Math.max(0, at) + 110)
          .replace(/\s+/g, ' ')
          .trim(),
      };
    });
}
function backlinks(root, file) {
  return [...(index(root).backlinks.get(file) || [])];
}
function resolveWiki(root, name) {
  if (typeof name !== 'string') return null;
  return (
    index(root).byBase.get(
      path
        .basename(name)
        .replace(/\.(md|txt)$/i, '')
        .toLowerCase(),
    ) || null
  );
}
module.exports = {
  rootOf,
  resolvePath,
  kind,
  index,
  build,
  invalidate,
  snapshot,
  fileInfo,
  readText,
  saveText,
  toggleTask,
  setPriority,
  createNote,
  quickAdd,
  search,
  backlinks,
  resolveWiki,
};
