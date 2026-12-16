// Maps of projects: boxes, lines and step-by-step requests, each one tied to a line of real code. scan.js draws the first one,
// an agent may describe it, and everything an agent says is checked against the files before it is kept.
// The projects are only ever read. Maps live in the vault, in .spree/maps.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { scan } = require('./scan');
const { readJson, writeJson } = require('./home');

const KINDS = ['import', 'call', 'stream', 'data', 'event'];
const ICONS = ['plane', 'chat', 'inbox', 'list', 'gear', 'link', 'bell', 'clock', 'spark', 'card', 'tap', 'form', 'plug', 'data', 'globe', 'search', 'mail', 'book', 'key', 'shield', 'gauge', 'check', 'stop', 'brain', 'tool', 'loop', 'pin', 'box'];
const LIMIT = { name: 48, does: 320, fails: 320, what: 110, says: 220, example: 120, about: 320 };
const SECRET = /(^|\/)(\.env[^/]*|[^/]*\.(pem|key|p12|pfx|keystore)|id_(rsa|ed25519|ecdsa|dsa))$/i;

const safePath = p => typeof p === 'string' && p.length < 400 && !path.isAbsolute(p) && !/^[a-z]:/i.test(p) && !/[\0\n\\]/.test(p) && !p.split('/').includes('..');
const line = (text, limit) => (typeof text === 'string' ? text.replace(/\s+/g, ' ').trim().slice(0, limit) : '');
const where = r => `${r.path}:${r.line}`;
const slug = s => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'project';

// Everything wrong with a map, in words. An empty list means it holds together.
function validate(map) {
  if (map?.schema !== 'spree-map@2') return ['This is not a spree-map@2 file'];
  for (const key of ['floors', 'nodes', 'edges', 'flows']) if (!Array.isArray(map[key])) return [`The map has no ${key}`];
  const bad = [], ids = new Set(), edges = new Map(), floors = new Set(map.floors.map(f => f.id));
  const refs = (who, list) => {
    if (!list?.length) bad.push(`${who} has no code to prove it`);
    for (const r of list || []) if (!safePath(r.path) || typeof r.find !== 'string' || !r.find.trim() || r.find.includes('\n')) bad.push(`${who} has a broken code reference`);
  };
  for (const n of map.nodes) {
    if (!/^[\w-]+$/.test(n.id || '')) bad.push('A box has no proper id');
    if (ids.has(n.id)) bad.push(`Box ${n.id} is there twice`);
    ids.add(n.id);
    if (!floors.has(n.floor)) bad.push(`Box ${n.id} is on a floor that does not exist`);
    if (!n.name || !n.does) bad.push(`Box ${n.id} needs a name and what it does`);
    refs(`Box ${n.id}`, n.refs);
  }
  for (const e of map.edges) {
    if (edges.has(e.id)) bad.push(`Line ${e.id} is there twice`);
    edges.set(e.id, e);
    if (e.id !== `${e.from}>${e.to}` || !ids.has(e.from) || !ids.has(e.to)) bad.push(`Line ${e.id} joins a box that does not exist`);
    if (!KINDS.includes(e.kind)) bad.push(`Line ${e.id} has an unknown kind`);
    refs(`Line ${e.id}`, e.refs);
  }
  for (const f of map.flows) {
    let been = null;
    if (!f.steps?.length) bad.push(`${f.name} has no steps`);
    (f.steps || []).forEach((s, i) => {
      const e = edges.get(s.edge);
      if (!e) { bad.push(`${f.name}, step ${i + 1}: no line ${s.edge}`); return; }
      const [a, b] = s.back ? [e.to, e.from] : [e.from, e.to];
      if (been && !been.has(a) && !s.when) bad.push(`${f.name}, step ${i + 1}: starts at ${a}, where the request has not been`);
      (been ||= new Set()).add(a).add(b);
      if (!s.says) bad.push(`${f.name}, step ${i + 1}: says nothing`);
    });
  }
  return bad;
}

class Maps {
  constructor({ vault }) { this.dir = path.join(vault, '.spree'); this.projectsFile = path.join(this.dir, 'projects.json'); this.pendingFile = path.join(this.dir, 'map-suggestions.json'); }

  // ---------- projects ----------
  projects() { return readJson(this.projectsFile, []).filter(p => /^[\w-]+$/.test(p.id)).map(p => ({ ...p, exists: fs.existsSync(p.root), mapped: fs.existsSync(this.file(p.id)) })); }
  project(id) { const p = this.projects().find(x => x.id === id); if (!p) throw new Error(`No project called "${id}"`); return p; }
  add(folder) {
    const root = fs.realpathSync(path.resolve(String(folder)));
    if (!fs.statSync(root).isDirectory()) throw new Error('Choose a folder');
    if (root === path.parse(root).root || root === fs.realpathSync(require('node:os').homedir())) throw new Error('That is the whole computer or home folder. Choose one project');
    const list = readJson(this.projectsFile, []), known = list.find(p => p.root === root); if (known) return this.project(known.id);
    let id = slug(path.basename(root)), n = 2; const base = id; while (list.some(p => p.id === id)) id = `${base}-${n++}`;
    writeJson(this.projectsFile, [...list, { id, name: path.basename(root), root }]);
    return this.project(id);
  }
  remove(id) { writeJson(this.projectsFile, readJson(this.projectsFile, []).filter(p => p.id !== id)); if (/^[\w-]+$/.test(id)) fs.rmSync(this.file(id), { force: true }); } // the project's own folder is never touched
  file(id) { return path.join(this.dir, 'maps', `${id}.json`); }

  load(id) {
    this.project(id);
    const map = readJson(this.file(id), null);
    if (!map) throw new Error('This project has no map yet. Scan it first');
    const bad = validate(map);
    if (bad.length) throw new Error(`This map is damaged (${bad[0]}). Scan the project again`);
    return map;
  }
  // Draw the map again from the files. What an agent or a person wrote about a box stays, as long as the box does.
  scan(id) {
    const p = this.project(id);
    if (!p.exists) throw new Error('The project folder is not there any more');
    const old = readJson(this.file(id), null), next = scan(p.root, { id, name: p.name });
    if (old && !validate(old).length && old.described) {
      const was = new Map(old.nodes.map(n => [n.id, n]));
      for (const n of next.nodes) { const o = was.get(n.id); if (o?.described) Object.assign(n, { name: o.name, does: o.does, fails: o.fails, icon: o.icon, floor: o.floor, described: true }); }
      const floors = new Set(next.nodes.map(n => n.floor)), known = new Map([...next.floors, ...old.floors].map(f => [f.id, f]));
      next.floors = [...old.floors, ...next.floors.filter(f => !old.floors.some(o => o.id === f.id))].filter(f => floors.has(f.id)).map(f => known.get(f.id));
      const reader = this.reader(p.root);
      for (const e of old.edges) if (e.described && !next.edges.some(x => x.id === e.id) && next.nodes.some(n => n.id === e.from) && next.nodes.some(n => n.id === e.to) && e.refs.every(r => reader.at(r))) next.edges.push(e);
      next.flows = old.flows.filter(f => !validate({ ...next, flows: [f] }).length);
      Object.assign(next, { about: old.about, described: old.described });
    }
    return this.save(next);
  }
  save(map) { const bad = validate(map); if (bad.length) throw new Error(bad[0]); writeJson(this.file(map.id), map); return map; }

  // ---------- proof ----------
  // Reads each file once, inside the project only (links out are refused), and never a file that holds secrets.
  reader(root) {
    const files = new Map(), real = fs.realpathSync(root);
    const lines = p => {
      if (!safePath(p) || SECRET.test(p)) return null;
      if (!files.has(p)) { let text = null; try { const full = fs.realpathSync(path.join(real, p)); if (full.startsWith(real + path.sep) && fs.statSync(full).size < 4 * 1024 * 1024) text = fs.readFileSync(full, 'utf8').split(/\r?\n/); } catch {} files.set(p, text); }
      return files.get(p);
    };
    return { lines, at: r => ((typeof r?.find === 'string' && r.find.trim().length >= 4 && lines(r.path)) || []).findIndex(l => l.includes(r.find)) + 1 };
  }
  check(id) {
    const { total, moved, broken } = this.inspect(this.load(id), id);
    return { total, moved: moved.map(({ ref, ...m }) => m), broken };
  }
  // After the code changed: every reference that moved gets its new line. What is gone stays for an agent to fix.
  remap(id) {
    const map = this.load(id), r = this.inspect(map, id);
    for (const m of r.moved) m.ref.line = m.now;
    if (r.moved.length) this.save(map);
    return { remapped: r.moved.length, ...this.check(id) };
  }
  inspect(map, id) {
    const code = this.reader(this.project(id).root), moved = [], broken = [];
    let total = 0;
    for (const item of [...map.nodes, ...map.edges]) for (const r of item.refs) {
      total++;
      const at = { id: item.id, name: item.name || item.what, path: r.path }, lines = code.lines(r.path);
      if (!lines) broken.push({ ...at, why: 'the file is gone' });
      else if (!lines[r.line - 1]?.includes(r.find)) { const now = code.at(r); if (now) moved.push({ ...at, was: r.line, now, ref: r }); else broken.push({ ...at, why: `“${r.find.slice(0, 80)}” is no longer there` }); }
    }
    return { total, moved, broken };
  }

  // ---------- described by an agent ----------
  // The agent gets the scanned map and may look at the files. It answers in JSON; only what holds up is used.
  brief(id) {
    const map = this.load(id);
    const boxes = map.nodes.map(n => ({ id: n.id, name: n.name, floor: n.floor, ...(n.path ? { path: n.path } : {}), files: n.stats?.files, see: n.refs.map(r => r.path) }));
    return `Describe this project's map for its owner, who may not read code. Open the files that matter most first; do not guess.

Floors now: ${map.floors.map(f => `${f.id} (${f.name})`).join(', ')}
Boxes: ${JSON.stringify(boxes)}
Lines (from>to): ${map.edges.map(e => e.id).join(', ')}

Answer with one JSON object and nothing else:
{"about": "what the project is and does, 1-2 sentences",
 "floors": [{"id": "short-id", "name": "2-4 words", "does": "one sentence"}],
 "nodes": [{"id": "a box id from above", "floor": "floor id", "name": "what a person would call it", "does": "1-2 plain sentences", "fails": "what can go wrong and what people then see", "icon": "one of ${ICONS.join(' ')}"}],
 "edges": [{"from": "box id", "to": "box id", "kind": "call|stream|data|event", "what": "what passes between them, in a few words", "proof": {"path": "file in the project", "find": "text copied exactly from one line of that file"}}],
 "flows": [{"id": "short-id", "name": "2-5 words", "example": "a real example a person would recognise", "steps": [{"edge": "from>to", "says": "what happens, one short sentence", "back": true, "when": "only where another way begins"}]}]}

Rules: 3 to 7 floors, in the order a request travels, top to bottom. Every box above gets an entry. "edges" may rename lines from the list or add real ones; a new line needs its proof. Give 2 to 5 flows of 4 to 20 steps that follow real requests from start to end, using only lines from the list or your edges. A step starts where the request has already been, unless it has "when". "back" means the answer returns along that line. Plain words, short sentences, no jargon, no file names in "does".`;
  }
  apply(id, answer, by) {
    const said = typeof answer === 'string' ? extractJson(answer) : answer, map = this.load(id), code = this.reader(this.project(id).root), left = [];
    const floors = (Array.isArray(said.floors) ? said.floors : []).map(f => ({ id: slug(String(f?.id || f?.name || '')), name: line(f?.name, LIMIT.name), does: line(f?.does, LIMIT.does) })).filter((f, i, all) => f.name && all.findIndex(x => x.id === f.id) === i).slice(0, 8);
    const told = new Map((Array.isArray(said.nodes) ? said.nodes : []).map(n => [n?.id, n]));
    let described = 0;
    for (const n of map.nodes) {
      const t = told.get(n.id); if (!t) continue;
      const name = line(t.name, LIMIT.name), does = line(t.does, LIMIT.does); if (!name || !does) continue;
      Object.assign(n, { name, does, fails: line(t.fails, LIMIT.fails), icon: ICONS.includes(t.icon) ? t.icon : n.icon, floor: floors.some(f => f.id === slug(String(t.floor))) ? slug(String(t.floor)) : n.floor, described: true });
      described++;
    }
    if (!described) throw new Error('The answer did not describe any box on this map');
    const used = new Set(map.nodes.map(n => n.floor)), all = [...floors, ...map.floors.filter(f => !floors.some(x => x.id === f.id))];
    map.floors = all.filter(f => used.has(f.id));
    for (const e of Array.isArray(said.edges) ? said.edges : []) {
      const key = `${e?.from}>${e?.to}`, known = map.edges.find(x => x.id === key), what = line(e?.what, LIMIT.what), kind = KINDS.includes(e?.kind) ? e.kind : null;
      if (known) { if (what) Object.assign(known, { what, kind: kind || known.kind, described: true }); continue; }
      const at = code.at(e?.proof);
      if (!at || !what || e.from === e.to || !map.nodes.some(n => n.id === e.from) || !map.nodes.some(n => n.id === e.to)) { left.push(`line ${key}`); continue; }
      map.edges.push({ id: key, from: e.from, to: e.to, kind: kind || 'call', what, refs: [{ path: e.proof.path, find: e.proof.find.trim(), line: at }], described: true });
    }
    const flows = [];
    for (const f of Array.isArray(said.flows) ? said.flows : []) {
      const flow = { id: slug(String(f?.id || f?.name || '')), name: line(f?.name, LIMIT.name), example: line(f?.example, LIMIT.example), steps: (Array.isArray(f?.steps) ? f.steps : []).slice(0, 40).map(s => ({ edge: String(s?.edge || ''), says: line(s?.says, LIMIT.says), ...(s?.back === true ? { back: true } : {}), ...(s?.when ? { when: line(s.when, LIMIT.name) } : {}) })) };
      const bad = flow.name && !flows.some(x => x.id === flow.id) ? validate({ ...map, flows: [flow] }) : ['no name'];
      if (bad.length) left.push(`request “${flow.name || '?'}” (${bad[0]})`); else flows.push(flow);
    }
    if (flows.length) map.flows = flows.slice(0, 6);
    map.about = line(said.about, LIMIT.about) || map.about;
    map.described = { by, at: new Date().toISOString(), boxes: described };
    this.save(map);
    return { described, total: map.nodes.length, flows: flows.length, left };
  }

  // ---------- questions ----------
  item(map, key) { const hit = map.nodes.find(n => n.id === key) || map.edges.find(e => e.id === key); if (!hit) throw new Error(`Nothing on the map is called "${key}". Try find first`); return hit; }
  find(id, words) {
    const map = this.load(id), q = String(words || '').toLowerCase().match(/[\w./-]{2,}/g) || [];
    if (!q.length) throw new Error('Say what to look for');
    const score = (name, rest) => q.reduce((n, w) => n + (name.toLowerCase().includes(w) ? 3 : 0) + (rest.toLowerCase().includes(w) ? 1 : 0), 0), code = refs => refs.map(r => `${r.path} ${r.find}`).join(' ');
    return [
      ...map.nodes.map(n => ({ type: 'box', id: n.id, name: n.name, text: n.does, refs: n.refs, score: score(`${n.id} ${n.name}`, `${n.path || ''} ${n.does} ${n.fails} ${code(n.refs)}`) })),
      ...map.edges.map(e => ({ type: 'line', id: e.id, name: e.what, text: `${e.from} to ${e.to}`, refs: e.refs, score: score(e.what, `${e.id} ${code(e.refs)}`) * 0.8 })),
      ...map.flows.map(f => ({ type: 'flow', id: f.id, name: f.name, text: f.example, score: score(`${f.id} ${f.name}`, `${f.example} ${f.steps.map(s => s.says).join(' ')}`) * 0.9 })),
    ].filter(h => h.score > 0).sort((a, b) => b.score - a.score).slice(0, 12);
  }
  trace(id, flowId) {
    const map = this.load(id), flow = map.flows.find(f => f.id === flowId), edge = new Map(map.edges.map(e => [e.id, e]));
    if (!flow) throw new Error(`Requests on this map: ${map.flows.map(f => f.id).join(', ') || 'none yet'}`);
    return { ...flow, steps: flow.steps.map((s, i) => { const e = edge.get(s.edge); return { ...s, n: i + 1, from: s.back ? e.to : e.from, to: s.back ? e.from : e.to, refs: e.refs }; }) };
  }
  // What leads to a box, what it uses, and every request that would notice a change.
  impact(id, nodeId) {
    const map = this.load(id), node = map.nodes.find(n => n.id === nodeId);
    if (!node) throw new Error(`No box called "${nodeId}". Try find first`);
    const reach = (from, to) => { const seen = new Set([nodeId]), queue = [nodeId]; while (queue.length) { const at = queue.shift(); for (const e of map.edges) if (e[from] === at && !seen.has(e[to])) { seen.add(e[to]); queue.push(e[to]); } } seen.delete(nodeId); return [...seen]; };
    return { node, usedBy: map.edges.filter(e => e.to === nodeId), uses: map.edges.filter(e => e.from === nodeId), upstream: reach('to', 'from'), downstream: reach('from', 'to'), flows: map.flows.filter(f => f.steps.some(s => s.edge.split('>').includes(nodeId))).map(f => ({ id: f.id, name: f.name })) };
  }
  // The part of the map a question is about, small enough for a local model.
  digest(id, question) {
    const map = this.load(id), hits = this.find(id, `${question} ${map.name}`), names = new Set(hits.filter(h => h.type === 'box').map(h => h.id));
    for (const h of hits.filter(x => x.type === 'line')) for (const n of h.id.split('>')) names.add(n);
    const flow = hits.find(h => h.type === 'flow');
    return [
      `${map.about} Floors: ${map.floors.map(f => f.name).join(' > ')}.`, `All boxes: ${map.nodes.map(n => `[${n.id}] ${n.name}`).join('; ')}.`,
      ...map.nodes.filter(n => names.has(n.id)).slice(0, 14).map(n => `[${n.id}] ${n.name}: ${n.does}${n.fails ? ` If it goes wrong: ${n.fails}` : ''} Code: ${n.path ? `${n.path}, ` : ''}${n.refs.map(where).join(', ')}. Uses: ${map.edges.filter(e => e.from === n.id).slice(0, 10).map(e => `[${e.to}] ${e.what}`).join('; ') || 'nothing'}.`),
      flow ? `Request “${flow.name}”: ${this.trace(id, flow.id).steps.map(s => `${s.n}. [${s.from}] to [${s.to}]: ${s.says}`).join(' ')}` : '',
    ].filter(Boolean).join('\n');
  }
  prompt(id, question) {
    const name = this.project(id).name; let map = '';
    try { map = `\n\nThe map:\n${this.digest(id, question)}\n\n${this.flowGuide(id)}`; } catch {} // a project can be asked about before it is mapped
    return `You explain the project ${name}, in this folder, to its owner. Plain words, short sentences. Read the files you need and cite path:line for code. Never edit any file.${map ? ' Start from the map below, and name its boxes by their id in square brackets, like [box-id].' : ''} If you could not find out, say so.${map}\n\nThe question:`;
  }

  // ---------- suggestions: an agent proposes better words, with proof; only the owner's press changes the map ----------
  pending(id) { return readJson(this.pendingFile, []).filter(s => !id || s.map === id); }
  suggest(id, { item, field, text, proof, by = 'agent' } = {}) {
    const map = this.load(id), target = this.item(map, item), fields = ['name', 'does', 'fails', 'what'].filter(f => f in target);
    if (!fields.includes(field)) throw new Error(`Choose one of: ${fields.join(', ')}`);
    const after = line(text, LIMIT[field]); if (!after) throw new Error('Say what it should be');
    return this.queue({ map: id, item, field, before: target[field], after, refs: this.prove(id, proof), by });
  }
  // Proof is text that is really on one line of a file in the project.
  prove(id, proof) {
    if (!Array.isArray(proof) || !proof.length || proof.length > 5) throw new Error('Give 1 to 5 proofs: {path, find}, where find is text on one line of that file');
    const code = this.reader(this.project(id).root);
    return proof.map(p => { const at = code.at(p); if (!at) throw new Error(`Not proven: “${String(p?.find).slice(0, 80)}” is not in ${String(p?.path).slice(0, 120)}`); return { path: p.path, find: p.find.trim(), line: at }; });
  }
  queue(entry) {
    const list = this.pending(); if (list.length >= 100) throw new Error('100 suggestions are already waiting');
    const s = { id: crypto.randomUUID().slice(0, 8), ...entry, by: line(entry.by, 40), at: new Date().toISOString() };
    writeJson(this.pendingFile, [...list, s]);
    return s;
  }
  // An agent makes a request someone asked for. It must walk real lines on the map; a missing line can be added only
  // with proof from the code. The same id replaces a request that is there. Nothing changes until the owner's press.
  proposeFlow(id, { flow, lines = [], by = 'agent' } = {}) {
    const map = this.load(id), one = (v, max, what) => { const t = line(v, max); if (!t) throw new Error(`${what} is missing`); return t; };
    if (!flow || typeof flow !== 'object') throw new Error('Give a request: {name, example, steps: [{edge, says}]}');
    const name = one(flow.name, LIMIT.name, 'The name'), fid = slug(String(flow.id || name));
    if (!Array.isArray(flow.steps) || flow.steps.length < 2 || flow.steps.length > 60) throw new Error('A request has 2 to 60 steps');
    const steps = flow.steps.map(st => ({ edge: String(st?.edge || ''), says: one(st?.says, LIMIT.says, 'What a step does'), ...(st?.back ? { back: true } : {}), ...(st?.when ? { when: one(st.when, 60, 'A "when"') } : {}) }));
    if (!Array.isArray(lines) || lines.length > 10) throw new Error('Add at most 10 new lines');
    const added = [];
    for (const l of lines) {
      if (!map.nodes.some(n => n.id === l?.from) || !map.nodes.some(n => n.id === l?.to)) throw new Error(`A new line must join two boxes on the map: ${l?.from} to ${l?.to}`);
      const eid = `${l.from}>${l.to}`;
      if (map.edges.some(e => e.id === eid) || added.some(e => e.id === eid)) continue;
      if (!KINDS.includes(l.kind)) throw new Error(`A line's kind is one of ${KINDS.join(', ')}`);
      added.push({ id: eid, from: l.from, to: l.to, kind: l.kind, what: one(l.what, LIMIT.what, 'What a line carries'), refs: this.prove(id, l.proof), described: true });
    }
    const next = { id: fid, name, example: one(flow.example, LIMIT.example, 'The example'), steps }, old = map.flows.find(f => f.id === fid);
    const bad = validate({ ...map, edges: [...map.edges, ...added], flows: [next] });
    if (bad.length) throw new Error(`That request does not hold together: ${bad.slice(0, 3).join('; ')}`);
    return this.queue({ type: 'flow', map: id, item: fid, flow: next, lines: added, before: old ? JSON.stringify(old) : null, by });
  }
  proposeDelete(id, { flow, by = 'agent' } = {}) {
    const map = this.load(id), old = map.flows.find(f => f.id === flow);
    if (!old) throw new Error(`No request called “${flow}”. Requests: ${map.flows.map(f => f.id).join(', ') || 'none yet'}`);
    return this.queue({ type: 'delete-flow', map: id, item: old.id, flow: { id: old.id, name: old.name }, before: JSON.stringify(old), by });
  }
  // What an agent in the chat needs to make or delete requests: every line and request, and the block to answer with.
  flowGuide(id) {
    const map = this.load(id);
    return [
      'If the owner asks for a new request, a change to one, or to delete one, do it. A request follows one real action through the project, step by step, along lines on the map. Read the code to be sure each step happens in that order.',
      'For a new or changed one, end your answer with exactly one block like this (the same id replaces one that is there; "back": true walks a line in reverse for a reply; "when" starts another way):',
      '```spree-flow\n{"flow":{"id":"sign-in","name":"Sign in","example":"Log in with email","steps":[{"edge":"a>b","says":"What happens."},{"edge":"b>c","says":"What happens next."},{"edge":"b>c","back":true,"says":"The answer comes back."}]},"lines":[]}\n```',
      'Use only the lines listed here. If the code has a link the map lacks, add it to "lines" as {"from","to","kind":"import|call|stream|data|event","what","proof":[{"path","find"}]}, where find is exact text on one line of that file.',
      'To delete one, end with:\n```spree-flow-delete\n{"flow":"<request id>"}\n```',
      'Nothing changes until the owner presses Add or Delete under your answer, so say in one line what the block does.',
      `Requests now: ${map.flows.map(f => `${f.id} (${f.name})`).join(', ') || 'none yet'}.`,
      `Lines (from>to: what it carries):\n${map.edges.slice(0, 300).map(e => `${e.id}: ${e.what}`).join('\n')}`,
    ].join('\n');
  }
  // Turns the blocks in an agent's answer into proposals. A block that does not hold together is reported, not kept.
  takeProposals(id, answer, by) {
    const proposals = [], problems = [];
    const text = String(answer || '').replace(/```(spree-flow(?:-delete)?)[ \t]*\r?\n([\s\S]*?)```/g, (_, kind, body) => {
      try {
        let data; try { data = JSON.parse(body); } catch { throw new Error('The agent wrote a request that is not valid JSON'); }
        proposals.push(kind === 'spree-flow' ? this.proposeFlow(id, { ...data, by }) : this.proposeDelete(id, { flow: String(data?.flow || ''), by }));
      } catch (e) { problems.push(e.message); }
      return '';
    }).trim();
    return { text, proposals, problems };
  }
  settle(suggestion, accept) {
    const list = this.pending(), s = list.find(x => x.id === suggestion); if (!s) throw new Error('That suggestion is gone');
    if (accept && s.type) {
      const map = this.load(s.map), old = map.flows.find(f => f.id === s.item);
      if ((old ? JSON.stringify(old) : null) !== s.before) throw new Error('The map changed since this was suggested. Dismiss it and ask again');
      if (s.type === 'flow') { for (const e of s.lines) if (!map.edges.some(x => x.id === e.id)) map.edges.push(e); map.flows = old ? map.flows.map(f => (f === old ? s.flow : f)) : [...map.flows, s.flow]; }
      else map.flows = map.flows.filter(f => f !== old);
      this.save(map);
    } else if (accept) {
      const map = this.load(s.map), target = this.item(map, s.item);
      if (target[s.field] !== s.before) throw new Error('The map changed since this was suggested. Dismiss it and ask again');
      target[s.field] = s.after; target.described = true; map.described ||= { by: s.by, at: s.at, boxes: 1 };
      for (const r of s.refs) if (!target.refs.some(x => x.path === r.path && x.find === r.find)) target.refs.push(r);
      this.save(map);
    }
    writeJson(this.pendingFile, list.filter(x => x !== s));
    return s;
  }
}
// The JSON in an answer, even with words or a code fence around it.
function extractJson(text) {
  const from = text.indexOf('{'), to = text.lastIndexOf('}');
  try { const v = JSON.parse(text.slice(from, to + 1)); if (v && typeof v === 'object') return v; } catch {}
  throw new Error('The answer was not the JSON the map needs. Try again, or with another agent');
}

// Plain answers for agents and the command line; the same words in both.
const list = (edges, side) => edges.map(e => `[${e[side]}] (${e.what})`).join(', ') || 'nothing';
const say = {
  overview: map => `${map.name}. ${map.about}\n${map.floors.map(f => `\n${f.name}: ${f.does}\n${map.nodes.filter(n => n.floor === f.id).map(n => `  [${n.id}] ${n.name}`).join('\n')}`).join('\n')}\n\nRequests: ${map.flows.map(f => `${f.id} (${f.name})`).join(', ') || 'none yet'}`,
  find: hits => hits.map(h => `${h.type} [${h.id}] ${h.name}: ${h.text}${h.refs?.length ? `  (${h.refs.map(where).join(', ')})` : ''}`).join('\n') || 'Nothing on the map matches.',
  trace: f => `${f.name}. For example: “${f.example}”\n${f.steps.map(s => `${s.when ? `\n${s.when}:\n` : ''}${s.n}. [${s.from}] to [${s.to}]: ${s.says}  (${s.refs.map(where).join(', ')})`).join('\n')}`,
  impact: r => [`[${r.node.id}] ${r.node.name}: ${r.node.does}`, ...(r.node.fails ? [`If it goes wrong: ${r.node.fails}`] : []), `Code: ${r.node.refs.map(where).join(', ')}`, `Used directly by: ${list(r.usedBy, 'from')}`, `Uses: ${list(r.uses, 'to')}`, `Everything that leads to it: ${r.upstream.join(', ') || 'nothing'}`, `Requests to test after a change: ${r.flows.map(f => `${f.id} (${f.name})`).join(', ') || 'none'}`].join('\n'),
  check: r => [`${r.total} code references checked: ${r.total - r.moved.length - r.broken.length} exact, ${r.moved.length} moved, ${r.broken.length} gone.`, ...r.broken.map(b => `GONE [${b.id}] ${b.path}: ${b.why}`), ...r.moved.map(m => `moved [${m.id}] ${m.path}: line ${m.was} is now ${m.now}`)].join('\n'),
};
module.exports = { Maps, validate, say, where, ICONS };
