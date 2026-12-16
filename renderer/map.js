/* Map: any project as a building you can walk around, in 3D or flat, on a canvas that fills the window. lib/scan.js draws the first
   map from the code, an agent can describe it, and lib/map.js keeps it honest. map3d.js and map2d.js draw it with the same cards;
   this file is everything around it: projects, search, requests to follow, details. */
let mapView = null; // what must be stopped when the page goes away
let mapNo3D = false; // 3D failed here once, so maps open flat until 3D is asked for again

function closeMap() { mapView?.close(); mapView = null; }

async function showMap(id, focus) {
  if (mapView && view === 'map' && (!id || id === mapView.project) && focus) { mapView.pick(focus); return; }
  const token = ++renderToken;
  if (dirty) await saveNow();
  if (token !== renderToken) return;
  setView(null, 'map');
  const alive = () => view === 'map' && token === renderToken;
  const root = el('div', 'map-page'), stage = el('div', 'map-stage');
  root.append(stage); workspace.append(root);
  let projects, state, look;
  const fail = (e) => { if (alive()) root.replaceChildren(el('div', 'empty', plainError(e))); };
  try {
    [projects, look] = await Promise.all([api.projects(), import('./map-look.js')]);
    id = [id, localStorage.getItem('map-project'), projects.find((p) => p.exists)?.id].find((x) => projects.some((p) => p.id === x));
    if (id) state = await api.mapLoad(id);
  } catch (e) { fail(e); return; }
  if (!alive()) return;
  const heading = el('div', 'map-heading');
  // ---------- projects ----------
  const addProject = async () => { try { const p = await api.projectAdd(); if (p) showMap(p.id); } catch (e) { note(plainError(e)); } };
  const picker = el('select', 'map-project'); picker.setAttribute('aria-label', 'Project');
  for (const p of projects) { const o = el('option', '', p.exists ? p.name : `${p.name} (folder missing)`); o.value = p.id; picker.append(o); }
  if (id) { const o = el('option', '', `Take ${state.project.name} off the list`); o.value = ':remove'; const a = el('option', '', 'Add a project…'); a.value = ':add'; picker.append(a, o); picker.value = id; }
  picker.onchange = async () => {
    const to = picker.value; picker.value = id;
    if (to === ':add') addProject(); else if (to === ':remove') { await api.projectRemove(id); localStorage.removeItem('map-project'); showMap(); } else showMap(to);
  };
  let noteBox = null; // one quiet line at the top for what just happened
  function note(text, busy) { noteBox?.remove(); if (!text) return; noteBox = el('div', `map-note${busy ? ' busy' : ''}`); noteBox.setAttribute('role', 'status'); noteBox.append(el('i', 'chat-dots'), el('span', '', text)); root.append(noteBox); if (!busy) setTimeout(() => { if (noteBox?.lastChild.textContent === text) note(''); }, 9000); }
  const center = (title, text, ...actions) => { const box = el('div', 'map-empty'); box.append(el('h1', '', title), el('p', '', text), ...actions); root.append(box); };
  const big = (text, run, cls = 'map-big') => { const b = el('button', cls, text); b.type = 'button'; b.onclick = () => run(b); return b; };
  if (!id) { center('See how a project fits together', 'Choose a folder with code. spree reads it here on your computer and draws it as floors and boxes you can walk around.', big('Choose a project', addProject)); return; }
  localStorage.setItem('map-project', id); chat.follow(id);
  heading.append(picker);
  const scan = async () => { note('Reading the project…', true); try { await api.mapScan(id); if (alive()) { closeMap(); showMap(id); } } catch (e) { if (alive()) note(plainError(e)); } };
  if (!state.map) {
    root.append(heading);
    if (!state.project.exists) center('The folder is not there', `${state.project.root} was moved or deleted. Put it back, or choose another project.`, big('Choose a project', addProject));
    else center(state.project.name, state.problem || 'No map yet. Drawing one takes seconds, uses no agent and sends nothing anywhere.', big('Draw the map', scan));
    return;
  }
  let { map, pending } = state;

  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches, scheme = matchMedia('(prefers-color-scheme: light)');
  const box = new Map(map.nodes.map((n) => [n.id, n])), line = new Map(map.edges.map((e) => [e.id, e])), colorOf = (n) => look.floorColor(map.floors.findIndex((f) => f.id === n.floor));
  let flow = null, part = '', steps = [], at = -1, playing = false, speed = 1, timer = 0, scene = null, closed = false, drawing = 0;
  let flat = mapNo3D || localStorage.getItem('map-view') === 'flat', panelOpen = localStorage.getItem('map-panel') !== 'closed';
  const codeOf = (r) => `${r.path}:${r.line}`;
  const button = (cls, text, run, svg = '') => { const b = el('button', cls); b.type = 'button'; if (svg) b.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${svg}</svg>`; if (text) b.append(el('span', '', text)); b.onclick = run; return b; };
  const named = (b, label) => { b.title = label; b.setAttribute('aria-label', label); return b; };
  const I = { play: '<path d="m8 5 11 7-11 7z" fill="currentColor"/>', pause: '<path d="M8 5v14M16 5v14"/>', back: '<path d="m15 6-6 6 6 6"/>', next: '<path d="m9 6 6 6-6 6"/>', close: '<path d="M6 6l12 12M18 6 6 18"/>', check: '<path d="m5 12 5 5 9-10"/>', panel: '<rect x="3" y="4" width="18" height="16" rx="3"/><path d="M15 4v16"/>', plus: '<path d="M12 5v14M5 12h14"/>', minus: '<path d="M5 12h14"/>', fit: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>', copy: '<rect x="9" y="9" width="11" height="11" rx="3"/><path d="M5 15V6a2 2 0 0 1 2-2h8"/>', up: '<path d="M12 19V5M6 11l6-6 6 6"/>', again: '<path d="M20 11a8 8 0 0 0-14-4L3 10M3 4v6h6M4 13a8 8 0 0 0 14 4l3-3M21 20v-6h-6"/>', spark: '<path d="M12 3l2 7 7 2-7 2-2 7-2-7-7-2 7-2z"/>' };

  // ---------- around the canvas ----------
  const bar = el('header', 'map-bar'), search = el('input', 'map-search'), names = el('datalist'), tools = el('div', 'map-tools');
  search.type = 'search'; search.placeholder = 'Find a part'; search.setAttribute('aria-label', 'Find a part of the map'); search.setAttribute('list', 'map-names'); names.id = 'map-names';
  for (const n of map.nodes) { const o = el('option'); o.value = n.name; names.append(o); }
  search.onchange = () => {
    const q = search.value.trim().toLowerCase(); if (!q) return;
    const hit = map.nodes.find((n) => n.name.toLowerCase() === q) || map.nodes.find((n) => `${n.id} ${n.name} ${n.does}`.toLowerCase().includes(q));
    if (hit) { pick(hit.id, true); search.value = ''; } else showText(`Nothing on the map matches “${search.value}”.`);
  };
  const modes = el('div', 'segments');
  for (const [name, value] of [['3D', false], ['2D', true]]) { const b = button('', name, () => { if (flat === value) return; flat = value; mapNo3D = false; localStorage.setItem('map-view', flat ? 'flat' : '3d'); drawStage(); }); b.dataset.flat = value; modes.append(b); }
  const check = button('map-btn', 'Check code', async () => { check.disabled = true; try { showCheck(await api.mapCheck(id)); } catch (e) { showText(plainError(e)); } finally { check.disabled = false; } }, I.check);
  check.title = 'Does the map still match the code?';
  const panelToggle = named(button('map-btn icon', '', () => setPanel(!panelOpen), I.panel), 'Details');
  const again = named(button('map-btn icon', '', scan, I.again), 'Draw again from the code');
  // An agent reads the project and puts every box into words. It takes minutes and uses that agent's plan, so it is asked for.
  let describing = null;
  const agent = () => (['claude', 'codex', 'local'].includes(chat.last()) ? chat.last() : 'claude'), agentName = { claude: 'Claude Code', codex: 'Codex', local: 'your local model' };
  const describe = button('map-btn soft', map.described ? 'Describe again' : 'Describe', async () => {
    if (describing) { api.askStop(describing); return; }
    const who = agent(); describing = `map:${Date.now()}`; describe.lastChild.textContent = 'Stop'; note(`${agentName[who]} is reading the project. This can take a few minutes`, true);
    try { const r = await api.mapDescribe({ id, engine: who, job: describing }); if (alive()) { closeMap(); await showMap(id); mapView?.note(`${r.done.described} of ${r.done.total} boxes described, ${r.done.flows} request${r.done.flows === 1 ? "" : "s"} to follow.${r.done.left.length ? ` Left out because it could not be proven: ${r.done.left.length}.` : ''}`); } }
    catch (e) { if (alive()) { note(plainError(e)); describe.lastChild.textContent = 'Describe'; } } finally { describing = null; }
  }, I.spark);
  describe.title = 'Let the agent chosen in the side chat explain every part in plain words';
  api.onChatEvent((e) => { if (describing && e.job === describing && e.status && alive()) note(`${agentName[agent()]}: ${e.status.toLowerCase()}`, true); });
  tools.append(modes, describe, again, check, panelToggle); bar.append(search, names, tools);
  const requests = el('nav', 'map-requests'); requests.setAttribute('aria-label', 'Follow a request');
  for (const f of map.flows) { const b = button('', f.name, () => choose(flow?.id === f.id ? '' : f.id), I.play); b.dataset.flow = f.id; requests.append(b); }
  const zoom = el('div', 'map-zoom');
  zoom.append(named(button('', '', () => scene?.zoom(1 / 1.3), I.minus), 'Zoom out'), named(button('', '', () => scene?.home(), I.fit), 'See everything'), named(button('', '', () => scene?.zoom(1.3), I.plus), 'Zoom in'));
  const side = el('aside', 'map-side'); side.setAttribute('aria-label', 'Details');
  const player = el('section', 'map-player'); player.hidden = true; player.setAttribute('aria-label', 'Follow a request');
  const ask = el('form', 'map-ask'), question = el('input'); question.placeholder = `Ask anything about ${map.name}`; question.setAttribute('aria-label', question.placeholder);
  const go = named(button('chat-send', '', null, I.up), 'Ask'); go.type = 'submit'; ask.append(question, go);
  ask.onsubmit = (e) => { e.preventDefault(); const text = question.value.trim(); if (!text) return; question.value = ''; chat.ask({ agent: agent(), about: id, text }); };
  root.append(heading, bar, requests, zoom, ask, player, side);
  // Space the floating parts cover, so the map centres itself in what is left.
  const inset = () => ({ right: panelOpen && root.clientWidth > 900 ? side.offsetWidth + 24 : 0, top: 96, bottom: 84 });
  function setPanel(on, keep = true) { panelOpen = on; if (keep) localStorage.setItem('map-panel', on ? 'open' : 'closed'); root.classList.toggle('no-panel', !on); side.inert = !on; panelToggle.setAttribute('aria-pressed', on); if (!flow) scene?.home(); }

  async function drawStage() {
    const turn = ++drawing;
    scene?.dispose(); scene = null;
    for (const b of modes.children) { const on = b.dataset.flat === String(flat); b.classList.toggle('selected', on); b.setAttribute('aria-pressed', on); }
    try {
      const made = await (await import(flat ? './map2d.js' : './map3d.js')).create(stage, map, { onPick: pick, inset, reduced: calm });
      if (closed || turn !== drawing) { made.dispose(); return; }
      scene = made;
    } catch (e) {
      if (closed || turn !== drawing) return;
      console.error(e);
      if (!flat) { stage.replaceChildren(); flat = mapNo3D = true; note('3D does not work on this screen, so this is the flat view.'); drawStage(); return; } // no 3D on this screen: the flat view has everything
      showText(plainError(e)); return;
    }
    if (flow) { scene.flow([...new Set(steps.map((s) => s.edge))]); if (at >= 0) show(at, false); }
  }
  stage.addEventListener('map-lost', () => { flat = true; drawStage(); });
  scheme.onchange = () => drawStage();

  // ---------- following one request ----------
  // Steps before the first "when" are shared; each "when" starts another way it can go.
  const parts = (f) => [...new Set(f.steps.map((s) => s.when).filter(Boolean))];
  function pathOf(f, name) {
    const first = f.steps.findIndex((s) => s.when), from = f.steps.findIndex((s) => s.when && s.when === name);
    if (first < 0) return f.steps;
    if (from < 0) return f.steps.slice(0, first);
    const next = f.steps.findIndex((s, i) => i > from && s.when);
    return [...f.steps.slice(0, first), ...f.steps.slice(from, next < 0 ? undefined : next)];
  }
  function choose(flowId, name = '') {
    stop(); flow = map.flows.find((f) => f.id === flowId) || null; part = name; at = -1; steps = flow ? pathOf(flow, part) : [];
    for (const b of requests.children) b.setAttribute('aria-pressed', b.dataset.flow === flow?.id);
    scene?.select(null); scene?.flow(flow ? [...new Set(steps.map((s) => s.edge))] : null);
    player.hidden = !flow; ask.hidden = Boolean(flow);
    if (flow) { showFlow(); drawPlayer(); play(); } else showIntro();
  }
  const ends = (s) => { const e = line.get(s.edge); return s.back ? [e.to, e.from] : [e.from, e.to]; };
  function stop() { playing = false; clearTimeout(timer); player.querySelector('.map-play')?.replaceWith(playButton()); }
  function play() { if (at >= steps.length - 1) at = -1; playing = true; show(at + 1, true); }
  const playButton = () => named(button('map-play', '', () => (playing ? stop() : play()), playing ? I.pause : I.play), playing ? 'Pause' : 'Play');
  function show(i, move) {
    if (i < 0 || i >= steps.length) { stop(); return; }
    at = i; clearTimeout(timer); drawPlayer();
    for (const b of side.querySelectorAll('[data-step]')) { const on = Number(b.dataset.step) === i; b.classList.toggle('on', on); if (on) { b.setAttribute('aria-current', 'step'); b.scrollIntoView({ block: 'nearest', behavior: calm ? 'auto' : 'smooth' }); } else b.removeAttribute('aria-current'); }
    const s = steps[i], arrive = () => {
      if (closed || at !== i) return;
      scene?.select(ends(s)[1]);
      // Time to read the sentence before the light moves on.
      if (playing) timer = setTimeout(() => playing && show(i + 1, true), (700 + s.says.length * 24) / speed);
    };
    if (scene) scene.step(s.edge, Boolean(s.back), move ? speed : 1e6, arrive, true); else arrive();
  }
  function drawPlayer() {
    const s = steps[Math.max(0, at)], [a, b] = ends(s);
    const head = el('div', 'map-now'); head.append(el('span', '', `${box.get(a).name} → ${box.get(b).name}`), el('span', 'map-count', `${Math.max(0, at) + 1} of ${steps.length}`));
    const track = el('div', 'map-track'), fill = el('i'); fill.style.width = `${((Math.max(0, at) + 1) / steps.length) * 100}%`; track.append(fill);
    const controls = el('div', 'map-controls'), rate = button('map-rate', { 0.5: 'Slow', 1: 'Normal', 2: 'Fast' }[speed], () => { speed = { 0.5: 1, 1: 2, 2: 0.5 }[speed]; drawPlayer(); });
    rate.title = 'Speed';
    controls.append(named(button('', '', () => { stop(); show(Math.max(0, at - 1), true); }, I.back), 'Previous step'), playButton(), named(button('', '', () => { stop(); show(Math.min(steps.length - 1, at + 1), true); }, I.next), 'Next step'), rate, el('span', 'chat-space'), named(button('', '', () => choose(''), I.close), 'Stop following'));
    const focused = player.contains(document.activeElement) && document.activeElement.getAttribute('aria-label');
    player.replaceChildren(head, el('p', '', s.says), track, controls);
    if (focused) player.querySelector(`[aria-label="${focused === 'Play' || focused === 'Pause' ? (playing ? 'Pause' : 'Play') : focused}"]`)?.focus();
  }

  // ---------- the details panel ----------
  const fresh = (...nodes) => { side.replaceChildren(...nodes); side.scrollTop = 0; };
  const section = (title, ...nodes) => { const s = el('section'); s.append(el('h3', '', title), ...nodes); return s; };
  const badge = (n) => { const i = el('span', 'm-icon'); i.style.setProperty('--c', colorOf(n)); i.innerHTML = look.icon(n.icon); return i; };
  function row(n, text) { const b = button('map-row', '', () => pick(n.id, true)), words = el('span', 'map-row-text'); words.append(el('strong', '', n.name), el('span', '', text)); b.append(badge(n), words); return b; }
  function codeList(refs) {
    return (refs || []).map((r) => {
      const b = named(button('map-code', '', async () => { await navigator.clipboard.writeText(codeOf(r)); b.classList.add('copied'); setTimeout(() => b.classList.remove('copied'), 1200); }, I.copy), `Copy ${codeOf(r)}`);
      const code = el('code', '', r.path.split('/').pop()); code.append(el('span', '', `:${r.line}`)); b.prepend(code); b.title = codeOf(r); return b;
    });
  }
  const back = () => (flow ? button('map-back', flow.name, () => { showFlow(); if (at >= 0) show(at, false); }, I.back) : button('map-back', 'Overview', () => { scene?.select(null); scene?.home(); showIntro(); }, I.back));
  function pick(nodeId, fly = false) {
    const n = box.get(nodeId); if (!n) return;
    stop(); if (!panelOpen) setPanel(true);
    scene?.select(nodeId); if (fly) scene?.flyTo(nodeId);
    const used = map.edges.filter((e) => e.to === n.id), uses = map.edges.filter((e) => e.from === n.id), flows = map.flows.filter((f) => f.steps.some((s) => s.edge.split('>').includes(n.id)));
    const kind = el('div', 'map-kind'); kind.append(badge(n), el('span', '', map.floors.find((f) => f.id === n.floor).name));
    const stats = el('div', 'map-stats');
    for (const [count, label] of [[used.length, 'used by'], [uses.length, 'uses'], [flows.length, 'requests']]) { const d = el('div'); d.append(el('strong', '', count), el('span', '', label)); stats.append(d); }
    const askIt = button('map-btn soft', 'Ask about this', () => chat.open({ agent: agent(), about: id, text: `About ${n.name}: ` }));
    const out = [back(), kind, el('h2', '', n.name), el('p', 'map-does', n.does), askIt, stats];
    if (n.fails) out.push(section('If something goes wrong', el('p', '', n.fails)));
    if (used.length) out.push(section('Used by', ...used.map((e) => row(box.get(e.from), e.what))));
    if (uses.length) out.push(section('Uses', ...uses.map((e) => row(box.get(e.to), e.what))));
    if (flows.length) { const chips = el('div', 'map-chips'); for (const f of flows) chips.append(button('', f.name, () => choose(f.id))); out.push(section('Test these after a change', chips)); }
    if (n.refs?.length) out.push(section('The code', ...codeList(n.refs)));
    fresh(...out);
  }
  function showText(text) { if (!panelOpen) setPanel(true); fresh(back(), el('p', 'map-does', text)); }
  function showIntro() {
    const out = [el('h2', '', 'How it fits together'), el('p', 'map-does', `${map.about} ${map.flows.length ? 'Pick a request at the top to watch it travel, or click any card.' : 'Click any card.'}`)];
    if (!map.described) out.push(el('p', 'map-small', 'Drawn from the code alone. Press Describe, and an agent puts every part into plain words and adds real requests to follow.'));
    if (pending.length) out.push(section(`Suggestions from agents: ${pending.length}`, ...pending.map(suggestion)));
    map.floors.forEach((f, i) => { const s = section(f.name, el('p', '', f.does)); s.style.setProperty('--c', look.floorColor(i)); s.className = 'map-floor-key'; out.push(s); });
    fresh(...out);
  }
  function showFlow() {
    const out = [button('map-back', 'Overview', () => choose(''), I.back), el('h2', '', flow.name), el('p', 'map-does', `“${flow.example}”`)];
    if (parts(flow).length) { const ways = el('div', 'map-chips'); for (const name of ['', ...parts(flow)]) { const b = button('', name || 'Usual way', () => choose(flow.id, name)); b.setAttribute('aria-pressed', name === part); ways.append(b); } out.push(ways); }
    const list = el('ol', 'map-steps');
    steps.forEach((s, i) => { const li = el('li'), [a, b] = ends(s), go = button('', '', () => { stop(); show(i, true); }); go.dataset.step = i; go.append(el('strong', '', `${box.get(a).name} → ${box.get(b).name}`), el('span', '', s.says)); li.append(go); list.append(li); });
    fresh(...out, list);
  }
  function showCheck(r) {
    if (!panelOpen) setPanel(true);
    const good = r.total - r.moved.length - r.broken.length, out = [back(), el('h2', '', r.broken.length ? 'Part of the map is out of date' : 'The map matches the code'), el('p', 'map-does', `${good} of ${r.total} references are exact, ${r.moved.length} moved to another line and ${r.broken.length} are gone.`)];
    for (const [title, list, text] of [['Gone', r.broken, (x) => `${x.path}: ${x.why}`], ['Moved', r.moved, (x) => `line ${x.was} is now ${x.now}`]]) if (list.length) out.push(section(title, ...list.map((x) => { const p = el('p'); p.append(el('strong', '', x.name), ` ${text(x)}`); return p; })));
    if (r.moved.length) {
      const result = el('p', 'map-small'), go = button('yes', 'Remap to this code', async () => {
        go.disabled = true;
        try { const next = await api.mapRemap(id); closeMap(); await showMap(id); mapView?.check(next); }
        catch (e) { result.textContent = plainError(e); result.className = 'error'; go.disabled = false; }
      });
      result.textContent = r.broken.length ? `Moves ${r.moved.length} reference${r.moved.length === 1 ? '' : 's'} to the new lines. For the ${r.broken.length} gone, draw the map again or ask an agent.` : 'Moves every reference to its new line.';
      const row = el('div', 'map-chips'); row.append(go);
      out.push(section('The code has changed', row, result));
    }
    if (r.remapped !== undefined) out.push(el('p', 'map-small', `Remapped: ${r.remapped} reference${r.remapped === 1 ? '' : 's'} moved to the new lines.`));
    out.push(el('p', 'map-small', r.broken.length ? 'Draw the map again to bring it up to date. What was described stays.' : 'Nothing in the project was changed. Only Remap changes the map.'));
    fresh(...out);
  }
  // Agents may suggest better words, with proof. Only a press here changes the map.
  function suggestion(s) {
    const card = el('div', 'map-suggestion'), result = el('p', 'error'), actions = el('div', 'map-chips');
    const settle = async (yes) => {
      try { await api.mapSettle({ map: id, suggestion: s.id, accept: yes }); closeMap(); showMap(id); }
      catch (e) { result.textContent = plainError(e); }
    };
    const drop = s.type === 'delete-flow';
    actions.append(button(drop ? 'yes danger' : 'yes', drop ? 'Delete request' : s.type === 'flow' ? (s.before ? 'Replace request' : 'Add request') : 'Accept', () => settle(true)), button('', 'Dismiss', () => settle(false)));
    if (drop) card.append(el('strong', '', `Delete the request “${s.flow.name}”, from ${s.by}`), actions, result);
    else if (s.type === 'flow') card.append(el('strong', '', `${s.before ? 'Change' : 'New'} request “${s.flow.name}”, from ${s.by}`), el('p', '', `“${s.flow.example}”, ${s.flow.steps.length} steps`), actions, result);
    else card.append(el('strong', '', `${box.get(s.item)?.name || line.get(s.item)?.what || s.item}, from ${s.by}`), el('p', '', `Now: ${s.before}`), el('p', '', `New: ${s.after}`), ...codeList(s.refs), actions, result);
    return card;
  }

  // In a narrow window (the chat is open beside it) the panel would cover the map: fold it away, and bring it back with the room.
  let narrow = root.clientWidth <= 900;
  const watch = new ResizeObserver(() => { const now = root.clientWidth <= 900; if (now === narrow) return; narrow = now; setPanel(!now && localStorage.getItem('map-panel') !== 'closed', false); });
  if (narrow) panelOpen = false;
  watch.observe(root);
  mapView = { project: id, note, pick: (n) => pick(n, true), check: (r) => showCheck(r), close() { closed = true; clearTimeout(timer); scheme.onchange = null; watch.disconnect(); scene?.dispose(); scene = null; } };
  root.classList.toggle('no-panel', !panelOpen); side.inert = !panelOpen; panelToggle.setAttribute('aria-pressed', panelOpen);
  showIntro();
  await drawStage();
  if (focus && alive()) pick(focus, true);
}
