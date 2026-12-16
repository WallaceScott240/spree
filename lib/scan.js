// Draws a first map of any project from its own files: no model, no network, nothing leaves the computer. Folders become boxes,
// imports become lines, and each line points at the import that proves it. An agent can describe the map afterwards.
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const MAX_FILES = 20000, MAX_SIZE = 1024 * 1024, BOXES = 34, ENOUGH = 14, SMALL = 24, LINES = 130;
const SKIP = new Set(['node_modules', 'vendor', 'dist', 'build', 'out', 'target', 'coverage', 'venv', '.venv', 'env', '__pycache__', 'Pods', 'bower_components', 'obj', '.git', '.next', '.nuxt', '.cache', '.idea', '.vscode', 'site-packages', 'third_party']);
const LANGUAGE = { js: 'js', jsx: 'js', mjs: 'js', cjs: 'js', ts: 'js', tsx: 'js', mts: 'js', cts: 'js', vue: 'js', svelte: 'js', astro: 'js', py: 'py', go: 'go', rs: 'rs', java: 'jvm', kt: 'jvm', kts: 'jvm', scala: 'jvm', rb: 'rb', php: 'php', c: 'c', h: 'c', cc: 'c', cpp: 'c', cxx: 'c', hpp: 'c', hh: 'c', m: 'c', mm: 'c', cs: 'cs', swift: 'swift', dart: 'dart', ex: 'ex', exs: 'ex', lua: 'lua', sh: 'sh', ps1: 'sh', sql: 'sql' };
const languageOf = f => LANGUAGE[f.split('.').pop().toLowerCase()];
const isTest = f => /(^|\/)(tests?|__tests__|specs?|e2e|testdata|fixtures)\//i.test(f) || /([._-](test|spec)\.\w+|(^|\/)test_[^/]+\.py|_test\.(go|py|rb|exs))$/i.test(f);
const isMinified = f => /\.min\.\w+$|\.d\.ts$|\.(pb|generated|g)\.\w+$/.test(f);

// ---------- which files ----------
function listFiles(root) {
  let files;
  try { // git knows what the project ignores
    files = execFileSync('git', ['-C', root, 'ls-files', '-z', '-co', '--exclude-standard'], { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, timeout: 30000, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] }).split('\0').filter(Boolean);
  } catch {
    files = [];
    (function walk(dir, rel) {
      let entries; try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
      for (const e of entries) {
        if (files.length >= MAX_FILES * 3) return;
        if (e.isDirectory()) { if (!SKIP.has(e.name) && !e.name.startsWith('.')) walk(path.join(dir, e.name), `${rel}${e.name}/`); }
        else if (e.isFile()) files.push(rel + e.name);
      }
    })(root, '');
  }
  return [...new Set(files)].filter(f => languageOf(f) && !isMinified(f) && !f.split('/').some(p => SKIP.has(p))).sort().slice(0, MAX_FILES);
}

// ---------- what each file uses ----------
const FIND = {
  js: /(?:^|[;\s])(?:import|export)\s+(?:[\w*{}\s,$]+?\s+from\s+)?['"]([^'"\n]+)['"]|(?:require|import)\(\s*['"]([^'"\n]+)['"]\s*\)/g,
  py: /^\s*(?:from\s+(\.*[\w.]*)\s+import\s+\(?\s*([\w, ]*)|import\s+([\w., ]+))/g,
  go: /^\s*(?:import\s+)?(?:[\w.]+\s+)?"([\w./-]+)"\s*$/g,
  rs: /^\s*(?:pub(?:\([\w ]+\))?\s+)?(?:use\s+((?:crate|super|self|\w+)(?:::\w+)*)|mod\s+(\w+)\s*;)/g,
  jvm: /^\s*import\s+(?:static\s+)?([\w.]+)/g,
  rb: /^\s*require(_relative)?\s*\(?\s*['"]([^'"]+)['"]/g,
  php: /^\s*use\s+([\w\\]+)|(?:require|include)(?:_once)?\s*\(?\s*(?:__DIR__\s*\.\s*)?['"]([^'"]+)['"]/g,
  c: /^\s*#\s*(?:include|import)\s*"([^"]+)"/g,
  dart: /^\s*(?:import|export|part)\s+['"]([^'"]+)['"]/g,
  ex: /^\s*(?:alias|import|use)\s+([A-Z][\w.]*)/g,
  lua: /require\s*\(?\s*['"]([\w./]+)['"]/g,
  sh: /^\s*(?:source|\.)\s+["']?([\w./-]+\.(?:sh|ps1))/g,
};
function declared(root, files) { // packages the project says it depends on; anything else unknown is the language's own
  const names = new Set(), read = f => { try { return fs.readFileSync(path.join(root, f), 'utf8'); } catch { return ''; } };
  const dirs = new Set(['', ...files.map(f => f.split('/').slice(0, -1).join('/')).filter(d => d.split('/').length <= 2)]);
  for (const d of dirs) {
    const at = d ? `${d}/` : '';
    try { const p = JSON.parse(read(`${at}package.json`)); for (const k of ['dependencies', 'devDependencies', 'peerDependencies']) Object.keys(p[k] || {}).forEach(n => names.add(n)); } catch {}
    for (const m of read(`${at}requirements.txt`).matchAll(/^\s*([A-Za-z][\w.-]*)/gm)) names.add(m[1].toLowerCase().replace(/-/g, '_'));
    const toml = read(`${at}pyproject.toml`); for (const m of toml.matchAll(/^\s*["']([A-Za-z][\w.-]*)[^"'\n]*["']\s*,?\s*$|^([A-Za-z][\w-]*)\s*=\s*["'{^~>]/gm)) names.add((m[1] || m[2]).toLowerCase().replace(/-/g, '_'));
    for (const m of read(`${at}go.mod`).matchAll(/^\s*(?:require\s+)?([\w.-]+\.[\w.-]+\/[\w./-]+)\s+v/gm)) names.add(m[1]);
    const cargo = read(`${at}Cargo.toml`).split(/^\[/m).filter(s => /^(?:[\w-]+\.)*(?:dev-|build-)?dependencies\]/.test(s)).join('\n'); for (const m of cargo.matchAll(/^([\w-]+)\s*=/gm)) names.add(m[1].replace(/-/g, '_'));
  }
  return names;
}
function resolver(root, files) {
  const all = new Set(files), tails = new Map(), packages = declared(root, files);
  for (const f of files) { const parts = f.replace(/\.\w+$/, '').split('/'); for (let i = 0; i < Math.min(parts.length, 8); i++) { const tail = parts.slice(i).join('/'); if (!tails.has(tail)) tails.set(tail, f); } }
  const norm = p => path.posix.normalize(p).replace(/^\.\//, '');
  const first = list => list.find(p => all.has(p));
  const dirFile = d => files.find(f => f.startsWith(`${d}/`) && !f.slice(d.length + 1).includes('/') && !isTest(f));
  const ends = { js: ['', '.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.vue', '.svelte', '/index.ts', '/index.tsx', '/index.js', '/index.jsx', '/index.mjs'] };
  const goModule = (() => { try { return (fs.readFileSync(path.join(root, 'go.mod'), 'utf8').match(/^module\s+(\S+)/m) || [])[1]; } catch { return null; } })();
  const outside = name => (packages.has(name) ? { pack: name } : null);
  const python = (dots, name, here) => {
    const rel = name.replace(/\./g, '/');
    if (dots) { const base = here.split('/').slice(0, -dots.length).join('/'), p = norm([base, rel].filter(Boolean).join('/')); return first([`${p}.py`, `${p}/__init__.py`]); }
    return first([`${rel}.py`, `${rel}/__init__.py`]) || tails.get(rel) || tails.get(`${rel}/__init__`);
  };
  return function uses(file, lang, m) {
    const here = file.split('/').slice(0, -1).join('/'), near = p => norm(here ? `${here}/${p}` : p), hit = f => (f && f !== file ? { file: f } : null);
    if (lang === 'js') {
      const spec = (m[1] || m[2]).split('?')[0];
      if (spec.startsWith('.')) { const p = near(spec), bare = p.replace(/\.(js|jsx|mjs)$/, ''); return hit(first([...ends.js.map(e => p + e), ...ends.js.map(e => bare + e)])); }
      if (/^[@~#]?\//.test(spec)) { const p = spec.replace(/^[@~#]?\//, ''); return hit(first(['src/', '', 'app/'].flatMap(b => ends.js.map(e => b + p + e))) || tails.get(p)); }
      return outside(spec.split('/').slice(0, spec.startsWith('@') ? 2 : 1).join('/'));
    }
    if (lang === 'py') {
      if (m[3]) { const name = m[3].split(',')[0].trim().split(/\s/)[0]; return hit(python('', name, file)) || outside(name.split('.')[0].toLowerCase()); }
      const [, dots, name] = m[1].match(/^(\.*)(.*)$/), item = (m[2] || '').split(',')[0].trim();
      return hit((item && python(dots, [name, item].filter(Boolean).join('.'), file)) || (name && python(dots, name, file))) || (dots ? null : outside(name.split('.')[0].toLowerCase()));
    }
    if (lang === 'go') { if (goModule && m[1].startsWith(`${goModule}/`)) return hit(dirFile(m[1].slice(goModule.length + 1))); return outside([...packages].find(p => m[1] === p || m[1].startsWith(`${p}/`))); }
    if (lang === 'rs') {
      if (m[2]) return hit(first([near(`${m[2]}.rs`), near(`${m[2]}/mod.rs`), near(`${path.posix.basename(file, '.rs')}/${m[2]}.rs`)]));
      const parts = m[1].split('::'); if (!['crate', 'self', 'super'].includes(parts[0])) return outside(parts[0]);
      const src = parts[0] === 'crate' ? file.slice(0, Math.max(0, file.indexOf('src/')) + 3) : here; for (let n = parts.length; n > 1; n--) { const f = first([`${src}/${parts.slice(1, n).join('/')}.rs`, `${src}/${parts.slice(1, n).join('/')}/mod.rs`]); if (f) return hit(f); } return null;
    }
    if (lang === 'jvm') { const p = m[1].replace(/\./g, '/'); return hit(tails.get(p) || tails.get(p.split('/').slice(0, -1).join('/'))); }
    if (lang === 'rb') return hit(m[1] ? first([near(`${m[2]}.rb`), near(m[2])]) : tails.get(m[2]));
    if (lang === 'php') return hit(m[2] ? first([near(m[2].replace(/^\//, ''))]) : tails.get(m[1].split('\\').slice(1).join('/')) || tails.get(m[1].split('\\').pop()));
    if (lang === 'ex') return hit(tails.get(m[1].split('.').map(w => w.replace(/(?<!^)([A-Z])/g, '_$1').toLowerCase()).join('/')));
    if (lang === 'dart') { const p = m[1].replace(/^package:\w+\//, 'lib/'); return hit(first([p, near(m[1])])); }
    if (lang === 'lua') return hit(tails.get(m[1].replace(/\./g, '/')));
    return hit(first([near(m[1])]) || tails.get(m[1].replace(/\.\w+$/, '')));
  };
}

// ---------- boxes, floors and lines ----------
const FLOORS = [
  ['use', 'What people use', 'Screens, pages and commands', /^(ui|app|apps|pages?|views?|screens?|components?|widgets?|renderer|frontend|front|web|website|client|public|cli|cmd|bin|tui|gui|mobile|ios|android|desktop|templates?|layouts?|styles?)$/],
  ['ways', 'Ways in', 'Where requests and events arrive', /^(api|apis|routes?|routers?|servers?|controllers?|handlers?|endpoints?|webhooks?|hooks|gateway|graphql|rpc|grpc|mcp|middleware|channels|bot|main|index|entry|backend)$/],
  ['core', 'Core', 'What the project is really about', null],
  ['data', 'Data', 'What is kept, and how', /^(db|database|data|models?|entities|entity|schemas?|store|stores|storage|repositor(y|ies)|migrations?|cache|prisma|sql|persistence|orm)$/],
  ['help', 'Shared help', 'Tools, settings and tests everything leans on', /^(utils?|utilities|helpers?|common|shared|support|config|configs|configuration|settings|types?|constants|scripts?|tools?|tooling|infra|deploy|ci|build|tests?|docs?|examples?|i18n|locales?|vendor)$/],
  ['outside', 'Outside', 'Other people\'s code this project uses', null],
];
const ICON = { use: 'form', ways: 'plug', core: 'gear', data: 'data', help: 'tool', outside: 'globe' };
const floorOf = (dir, file) => {
  for (const word of [file && file.replace(/\.\w+$/, ''), ...dir.split('/').reverse()].filter(Boolean)) for (const [id, , , words] of FLOORS) if (words?.test(word.toLowerCase())) return id;
  return 'core';
};
const SHORT = new Set(['api', 'cli', 'mcp', 'ui', 'sql', 'db', 'tui', 'gui', 'css', 'html', 'ai', 'sdk', 'llm', 'rpc', 'seo', 'http', 'url', 'id', 'io', 'os', 'ci', 'pdf', 'csv', 'json', '3d', '2d']);
const human = s => { const t = s.replace(/\.\w+$/, '').replace(/[_-]+/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').trim(); const words = t.split(' ').map(w => (SHORT.has(w.toLowerCase()) ? w.toUpperCase() : w)).join(' '); return words ? words[0].toUpperCase() + words.slice(1) : s; };
const slug = s => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'root';
const count = (n, word) => `${n.toLocaleString('en')} ${word}${n === 1 ? '' : 's'}`;
const short = n => (n >= 1000 ? `${(n / 1000).toFixed(1).replace(/\.0$/, '')}k` : String(n));

// Start with the top folders and keep opening the biggest one until there are enough boxes to be useful, few enough to read.
function group(files, sizes) {
  if (files.length <= SMALL) return files.map(f => ({ dir: f.split('/').slice(0, -1).join('/'), file: f.split('/').pop(), files: [f] }));
  const weight = g => g.files.reduce((n, f) => n + sizes.get(f), 0), total = weight({ files });
  const open = g => {
    const inside = new Map(), own = [];
    for (const f of g.files) { const rest = f.slice(g.dir ? g.dir.length + 1 : 0); if (!rest.includes('/')) own.push(f); else { const d = (g.dir ? `${g.dir}/` : '') + rest.split('/')[0]; inside.set(d, [...(inside.get(d) || []), f]); } }
    return [...[...inside].map(([dir, list]) => ({ dir, files: list })), ...(own.length ? [{ dir: g.dir, files: own, closed: true }] : [])];
  };
  let groups = open({ dir: '', files });
  for (;;) {
    const next = groups.filter(g => !g.closed).map(g => ({ g, parts: open(g) })).filter(({ g, parts }) => (parts.length === 1 && !parts[0].closed) || (parts.length > 1 && groups.length + parts.length - 1 <= BOXES && weight(g) > total * 0.05)).sort((a, b) => weight(b.g) - weight(a.g))[0];
    if (!next) break;
    groups = groups.flatMap(g => (g === next.g ? next.parts : [g]));
  }
  // Still only a handful? Then single files are worth a box of their own, biggest folders first.
  for (let next; groups.length < ENOUGH && (next = groups.filter(g => !g.file && g.files.length > 1 && groups.length + g.files.length - 1 <= BOXES).sort((a, b) => weight(b) - weight(a))[0]);)
    groups = groups.flatMap(g => (g === next ? g.files.map(f => ({ dir: f.split('/').slice(0, -1).join('/'), file: f.split('/').pop(), files: [f] })) : [g]));
  // The smallest leftovers share one box rather than crowd the map.
  if (groups.length > BOXES) { const sorted = [...groups].sort((a, b) => weight(b) - weight(a)); groups = [...sorted.slice(0, BOXES - 1), { dir: '', rest: true, files: sorted.slice(BOXES - 1).flatMap(g => g.files) }]; }
  return groups;
}
// A line of a file that says what it is: its first class, function or export, else its first line of code.
function landmark(lines) {
  const good = l => l.trim().length >= 6 && l.length <= 160;
  let i = lines.findIndex(l => good(l) && /^\s*(export\s+(default\s+)?)?(async\s+)?(pub\s+)?(public\s+|abstract\s+|final\s+)*(class|function|def|func|fn|interface|struct|trait|module|type|object|contract)\s+\w/.test(l));
  if (i < 0) i = lines.findIndex(l => good(l) && !/^\s*(\/\/|#|\/?\*|<!--|;|"""|''')/.test(l));
  if (i < 0) i = lines.findIndex(good);
  return i < 0 ? null : { find: lines[i].trim(), line: i + 1 };
}

function scan(root, { id, name }) {
  const files = listFiles(root), sizes = new Map(), used = new Map(), links = [], marks = new Map();
  if (!files.length) throw new Error('There is no code in this folder to map');
  const code = files.filter(f => !isTest(f)), tests = files.filter(isTest), uses = resolver(root, files), packs = new Map();
  for (const f of files) {
    let text = ''; try { if (fs.statSync(path.join(root, f)).size <= MAX_SIZE) text = fs.readFileSync(path.join(root, f), 'utf8'); } catch {}
    const lines = text.split(/\r?\n/), lang = languageOf(f); sizes.set(f, lines.length); marks.set(f, landmark(lines));
    const re = FIND[lang]; if (!re) continue;
    let inGo = lang !== 'go';
    lines.forEach((line, i) => {
      if (line.length > 400) return;
      if (lang === 'go') { if (/^\s*import\b/.test(line)) inGo = true; else if (/^\)|^(func|type|var|const)\b/.test(line)) inGo = false; if (!inGo) return; }
      for (const m of line.matchAll(re)) {
        const to = uses(f, lang, m); if (!to) continue;
        const proof = { path: f, find: line.trim(), line: i + 1 };
        if (proof.find.length < 4) continue;
        if (to.pack) { const p = packs.get(to.pack) || { files: new Set(), list: [] }; p.files.add(f); p.list.push({ from: f, proof }); packs.set(to.pack, p); }
        else { links.push({ from: f, to: to.file, proof }); used.set(to.file, (used.get(to.file) || 0) + 1); }
      }
    });
  }
  const groups = group(code.length ? code : files, sizes);
  if (code.length && tests.length) groups.push({ dir: 'tests', tests: true, files: tests });

  const nodes = [], boxOf = new Map(), ids = new Set(), names = new Map();
  const unique = want => { let s = want, n = 2; while (ids.has(s)) s = `${want}-${n++}`; ids.add(s); return s; };
  for (const g of groups) {
    const last = g.dir.split('/').pop(), where = g.dir || 'the top folder';
    const label = g.tests ? 'Tests' : g.rest ? 'Smaller parts' : g.file ? human(g.file) : g.dir ? human(last) : 'Top-level files';
    const main = [...g.files].sort((a, b) => (used.get(b) || 0) - (used.get(a) || 0) || sizes.get(b) - sizes.get(a)), lines = g.files.reduce((n, f) => n + sizes.get(f), 0);
    const floor = g.tests ? 'help' : floorOf(g.dir, g.file);
    const node = {
      id: unique(slug(g.tests ? 'tests' : g.rest ? 'smaller-parts' : g.file ? `${g.dir}-${g.file}` : g.closed && g.dir ? `${g.dir}-files` : g.dir || 'top')), floor, name: label, icon: g.tests ? 'check' : ICON[floor], path: g.file ? g.files[0] : g.dir,
      does: g.file ? `${count(lines, 'line')} in ${g.files[0]}.` : `${count(g.files.length, 'file')}, ${short(lines)} lines in ${g.tests ? 'the tests' : g.rest ? 'several small folders' : where}.${g.files.length > 1 ? ` Most used: ${main[0].split('/').pop()}.` : ''}`,
      fails: '', stats: { files: g.files.length, lines }, refs: main.filter(f => marks.get(f)).slice(0, 3).map(f => ({ path: f, ...marks.get(f) })),
    };
    if (!node.refs.length) { ids.delete(node.id); continue; } // only empty files: nothing to show or prove
    nodes.push(node); names.set(label, [...(names.get(label) || []), { node, dir: g.dir }]); g.files.forEach(f => boxOf.set(f, node.id));
  }
  for (const same of names.values()) if (same.length > 1) for (const { node, dir } of same) { const parent = dir.split('/').slice(node.path === dir ? -2 : -1)[0]; if (parent && human(parent) !== node.name) node.name = `${human(parent)}: ${node.name}`; }

  const edges = new Map();
  const join = (from, to, proof, kind) => { if (!from || !to || from === to) return; const key = `${from}>${to}`, e = edges.get(key) || { id: key, from, to, kind, weight: 0, refs: [] }; e.weight++; if (e.refs.length < 3 && !e.refs.some(r => r.path === proof.path)) e.refs.push(proof); edges.set(key, e); };
  for (const l of links) join(boxOf.get(l.from), boxOf.get(l.to), l.proof, 'import');
  for (const [pack, p] of [...packs].filter(([, p]) => [...p.files].some(f => !isTest(f))).sort((a, b) => b[1].files.size - a[1].files.size).slice(0, files.length <= SMALL ? 5 : 8)) {
    const node = { id: unique(`pkg-${slug(pack)}`), floor: 'outside', name: pack, icon: 'box', path: '', does: `A package from outside, used in ${count(p.files.size, 'file')}.`, fails: '', refs: p.list.slice(0, 2).map(x => x.proof), outside: true };
    nodes.push(node); for (const x of p.list) if (!isTest(x.from)) join(boxOf.get(x.from), node.id, x.proof, 'import');
  }
  // Every box keeps its strongest line; after that the strongest lines overall.
  const ranked = [...edges.values()].sort((a, b) => b.weight - a.weight), keep = new Set(ranked.slice(0, LINES));
  for (const n of nodes) { const best = ranked.find(e => e.from === n.id || e.to === n.id); if (best) keep.add(best); }
  const lines = ranked.filter(e => keep.has(e)).map(({ weight, ...e }) => ({ ...e, what: weight === 1 ? 'Uses it in one place' : `Uses it in ${weight} places`, weight }));
  const floors = FLOORS.filter(([f]) => nodes.some(n => n.floor === f)).map(([fid, fname, does]) => ({ id: fid, name: fname, does }));
  return {
    schema: 'spree-map@2', id, name, about: `${name}: ${count(files.length, 'code file')}, ${short([...sizes.values()].reduce((a, b) => a + b, 0))} lines.`, made: { by: 'scan', at: new Date().toISOString() },
    stats: { files: files.length, lines: [...sizes.values()].reduce((a, b) => a + b, 0) }, floors, nodes, edges: lines, flows: startFlow(nodes, lines),
  };
}
// One request to follow from the first minute: from where the project starts, along its strongest lines.
function startFlow(nodes, edges) {
  const out = id => edges.filter(e => e.from === id), box = new Map(nodes.map(n => [n.id, n]));
  const entry = n => (/^(main|index|app|server|cli|cmd|bin|start)\b/i.test(n.refs[0]?.path.split('/').pop() || '') ? 3 : 0) + ({ use: 2, ways: 2, core: 1 }[n.floor] || 0);
  const first = nodes.filter(n => !n.outside && n.id !== 'tests' && out(n.id).length).sort((a, b) => entry(b) - entry(a) || out(b.id).length - out(a.id).length)[0];
  if (!first) return [];
  const seen = new Set([first.id]), steps = [];
  while (steps.length < 9) {
    const e = edges.filter(x => seen.has(x.from) && !seen.has(x.to)).sort((a, b) => [...seen].indexOf(b.from) - [...seen].indexOf(a.from) || b.weight - a.weight)[0];
    if (!e) break;
    seen.add(e.to); steps.push({ edge: e.id, says: `${box.get(e.from).name} uses ${box.get(e.to).name}. ${e.refs[0].path.split('/').pop()} brings it in.` });
  }
  return steps.length > 1 ? [{ id: 'start', name: 'From the start', example: `Follow ${first.name} and what it needs`, steps }] : [];
}
module.exports = { scan, listFiles };
