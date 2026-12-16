/* The side chat: one panel for every agent, on every page (⌘J, or Ctrl J). Claude Code, Codex and a local model read the code of
   the project you choose, and never change it. Each agent keeps its own conversation per project. */
const chat = (() => {
  const AGENTS = {
    claude: { name: 'Claude', full: 'Claude Code', does: 'Reads the code. Uses your Claude plan.' },
    codex: { name: 'Codex', does: 'Reads the code. Uses your Codex plan.' },
    local: { name: 'Local', full: 'Local model', does: 'Reads the code. Free and private, but slower.' },
  };
  const IDEAS = ['How does this project fit together?', 'Walk me through one request from start to end', 'What is the riskiest part to change?', 'Where could it be slow?'];
  const panel = $('chat'), toggle = $('chat-toggle');
  const threads = new Map(); // `agent|subject` → { messages, job, live }
  let agent = AGENTS[localStorage.getItem('chat-agent')] ? localStorage.getItem('chat-agent') : 'claude';
  let about = localStorage.getItem('chat-about') || '', subjects = [], seq = 0, built = false;
  let log, form, input, send, heads, subject, jump;

  const key = () => `${agent}|${about}`;
  const thread = (k = key()) => { if (!threads.has(k)) threads.set(k, { messages: [], job: null }); return threads.get(k); };
  const button = (cls, icon, label, run) => { const b = el('button', cls); b.type = 'button'; b.title = label; b.setAttribute('aria-label', label); b.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${icon}</svg>`; b.onclick = run; return b; };
  const ICON = {
    fresh: '<path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>', close: '<path d="M6 6l12 12M18 6 6 18"/>', up: '<path d="M12 19V5M6 11l6-6 6 6"/>',
    stop: '<rect x="7" y="7" width="10" height="10" rx="2" fill="currentColor"/>', down: '<path d="M12 5v14M6 13l6 6 6-6"/>',
  };

  function build() {
    built = true;
    heads = el('div', 'chat-agents'); heads.setAttribute('role', 'tablist'); heads.setAttribute('aria-label', 'Agent');
    for (const [id, a] of Object.entries(AGENTS)) {
      const b = el('button', ''); b.type = 'button'; b.dataset.agent = id; b.setAttribute('role', 'tab'); b.title = a.does;
      b.append(el('i', `chat-dot ${id}`), el('span', '', a.name));
      b.onclick = () => choose(id);
      heads.append(b);
    }
    const head = el('header', 'chat-head');
    head.append(heads, button('chat-icon', ICON.fresh, 'New chat', fresh), button('chat-icon', ICON.close, 'Close', () => open(false)));
    log = el('div', 'chat-log'); log.setAttribute('role', 'log'); log.setAttribute('aria-live', 'polite');
    log.onscroll = () => { jump.hidden = atEnd(); };
    jump = button('chat-jump', ICON.down, 'Go to the latest', () => toEnd(true)); jump.hidden = true;
    form = el('form', 'chat-form');
    input = el('textarea'); input.rows = 1; input.setAttribute('aria-label', 'Message');
    input.oninput = fit;
    input.onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); form.requestSubmit(); } };
    subject = el('select', 'chat-subject'); subject.setAttribute('aria-label', 'What to talk about');
    subject.onchange = () => { about = subject.value; localStorage.setItem('chat-about', about); draw(); };
    send = button('chat-send', ICON.up, 'Send', null); send.type = 'submit';
    const tools = el('div', 'chat-tools'); tools.append(subject, el('span', 'chat-space'), send);
    form.append(input, tools);
    form.onsubmit = (e) => {
      e.preventDefault();
      const t = thread();
      if (t.job) { api.askStop(t.job); return; }
      const text = input.value.trim(); if (!text) return;
      input.value = ''; fit(); ask(text);
    };
    panel.append(head, log, jump, form);
  }
  const fit = () => { input.style.height = 'auto'; input.style.height = `${Math.min(input.scrollHeight, 180)}px`; };
  const atEnd = () => log.scrollHeight - log.scrollTop - log.clientHeight < 40;
  const toEnd = (smooth) => log.scrollTo({ top: log.scrollHeight, behavior: smooth ? 'smooth' : 'auto' });

  function choose(id) { agent = id; localStorage.setItem('chat-agent', id); draw(); input.focus(); }
  async function fresh() {
    const t = thread(); if (t.job) return;
    await api.askNew(about, agent);
    t.messages = []; draw(); input.focus();
  }

  // ---------- drawing ----------
  function draw() {
    if (!built) return;
    for (const b of heads.children) b.setAttribute('aria-selected', b.dataset.agent === agent);
    const t = thread(), topic = subjects.find((x) => x.id === about);
    subject.replaceChildren(...subjects.map((x) => { const o = el('option', '', x.name); o.value = x.id; return o; }));
    subject.value = about; subject.hidden = !subjects.length; input.disabled = !topic;
    input.placeholder = topic ? `Ask ${AGENTS[agent].name} about ${topic.name}` : 'Add a project first';
    log.replaceChildren(...(t.messages.length ? t.messages.map(message) : [welcome()]));
    controls(); toEnd();
  }
  function controls() {
    const canStop = Boolean(thread().job);
    send.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${canStop ? ICON.stop : ICON.up}</svg>`;
    send.title = canStop ? 'Stop' : 'Send'; send.setAttribute('aria-label', send.title);
    send.classList.toggle('stop', canStop); send.disabled = !about;
  }
  function welcome() {
    const box = el('div', 'chat-welcome');
    box.append(el('i', `chat-dot big ${agent}`), el('h2', '', `Ask ${AGENTS[agent].full || AGENTS[agent].name}`), el('p', '', AGENTS[agent].does));
    const list = el('div', 'chat-ideas');
    if (!subjects.length) { const b = el('button', '', 'Choose a project to talk about'); b.type = 'button'; b.onclick = async () => { const p = await api.projectAdd(); if (p) { about = p.id; showMap(p.id); open(true); } }; list.append(b); }
    else for (const q of IDEAS) { const b = el('button', '', q); b.type = 'button'; b.onclick = () => ask(q); list.append(b); }
    box.append(list);
    return box;
  }
  function message(m) {
    if (m.node) return m.node;
    const row = m.node = el('article', `chat-msg ${m.role}`);
    if (m.role === 'you') { row.append(el('div', 'chat-bubble', m.text)); return row; }
    m.body = el('div', 'chat-text'); m.foot = el('div', 'chat-foot'); m.note = el('div', 'chat-status');
    m.note.append(el('i', 'chat-dots'), el('span'));
    row.append(m.body, m.note, m.foot);
    paint(m);
    return row;
  }
  // Text arrives many times a second: one paint per frame is enough.
  function paint(m) {
    m.frame = 0; if (!m.node) return;
    const stick = m.node.isConnected && atEnd();
    if (m.error) { m.body.className = 'chat-text error'; m.body.textContent = m.text; }
    else { m.body.innerHTML = SpreeMarkdown.render(m.text || ''); linkBoxes(m.body, m.about); }
    if (!m.pending) for (const card of proposals(m)) m.body.append(card);
    m.note.hidden = !m.pending; m.note.lastChild.textContent = m.status || 'Thinking';
    m.foot.replaceChildren();
    if (!m.pending) {
      if (!m.error && m.text) { const c = el('button', '', 'Copy'); c.type = 'button'; c.onclick = async () => { await navigator.clipboard.writeText(m.text); c.textContent = 'Copied'; setTimeout(() => { c.textContent = 'Copy'; }, 1500); }; m.foot.append(c); }
      if (m.seconds) m.foot.append(el('span', '', m.seconds < 60 ? `${m.seconds}s` : `${Math.floor(m.seconds / 60)}m ${m.seconds % 60}s`));
    }
    if (stick) toEnd();
  }
  // A request the agent made, or one it was asked to delete: one press adds, replaces or deletes it on the map.
  function proposals(m) {
    const cards = [], names = boxNames.get(m.about);
    for (const s of m.proposals || []) {
      const card = el('div', 'map-suggestion chat-proposal'), done = m.settled?.[s.id], drop = s.type === 'delete-flow';
      card.append(el('strong', '', drop ? `Delete the request “${s.flow.name}”` : `${s.before ? 'Change' : 'New'} request: ${s.flow.name}`));
      if (!drop) {
        card.append(el('p', 'muted', `“${s.flow.example}”, ${s.flow.steps.length} steps${s.lines.length ? `, ${s.lines.length} new line${s.lines.length === 1 ? '' : 's'} proven in the code` : ''}`));
        const steps = el('details'), list = el('ol');
        steps.append(el('summary', '', 'Steps'), list);
        for (const st of s.flow.steps) list.append(el('li', '', `${st.when ? `${st.when}: ` : ''}${st.edge.split('>').map((id) => names?.get(id) || id)[st.back ? 'reverse' : 'slice']().join(' → ')}. ${st.says}`));
        card.append(steps);
      }
      if (done) card.append(el('p', 'muted', done));
      else {
        const row = el('div', 'map-chips'), result = el('p', 'error');
        const settle = async (yes) => {
          for (const b of row.querySelectorAll('button')) b.disabled = true;
          try {
            await api.mapSettle({ map: s.map, suggestion: s.id, accept: yes });
            (m.settled ||= {})[s.id] = yes ? (drop ? 'Deleted from the map.' : s.before ? 'Changed on the map.' : 'Added to the map.') : 'Dismissed.';
            if (yes && mapView?.project === s.map) { closeMap(); showMap(s.map); }
            paint(m);
          } catch (e) { result.textContent = plainError(e); for (const b of row.querySelectorAll('button')) b.disabled = false; }
        };
        const go = el('button', drop ? 'yes danger' : 'yes', drop ? 'Delete request' : s.before ? 'Replace request' : 'Add request'), no = el('button', '', 'Dismiss');
        go.type = no.type = 'button'; go.onclick = () => settle(true); no.onclick = () => settle(false);
        row.append(go, no); card.append(row, result);
      }
      cards.push(card);
    }
    for (const p of m.problems || []) cards.push(el('p', 'error', `Not added: ${p}`));
    return cards;
  }
  const later = (m) => { m.frame ||= requestAnimationFrame(() => paint(m)); };
  // [box-id] in an answer becomes a link to that box on the project's map.
  const boxNames = new Map(); // project → box id → name
  async function nameBoxes(id) {
    try { const { map } = await api.mapLoad(id); boxNames.set(id, new Map((map?.nodes || []).map((n) => [n.id, n.name]))); } catch { boxNames.set(id, new Map()); }
  }
  function linkBoxes(node, topic) {
    const names = boxNames.get(topic); if (!names?.size) return;
    const walk = document.createTreeWalker(node, NodeFilter.SHOW_TEXT), found = [];
    while (walk.nextNode()) if (/\[[\w-]+\]/.test(walk.currentNode.nodeValue)) found.push(walk.currentNode);
    for (const text of found) text.replaceWith(...text.nodeValue.split(/(\[[\w-]+\])/).map((bit) => {
      const id = /^\[[\w-]+\]$/.test(bit) && bit.slice(1, -1), name = id && names.get(id);
      if (!name) return document.createTextNode(bit);
      const b = el('button', 'chat-ref', name); b.type = 'button'; b.onclick = () => showMap(topic, id); return b;
    }));
  }
  function say(k, m) {
    const t = thread(k); m.role ||= 'agent'; t.messages.push(m);
    if (k === key() && built) { log.querySelector('.chat-welcome')?.remove(); log.append(message(m)); toEnd(true); }
    return m;
  }

  // ---------- asking ----------
  async function ask(text) {
    const k = key(), t = thread(k), who = agent, topic = about;
    if (t.job || !topic) return;
    const job = t.job = `chat:${Date.now()}:${++seq}`, started = Date.now();
    say(k, { role: 'you', text });
    const m = t.live = say(k, { text: '', about: topic, pending: true, status: who === 'codex' ? 'Codex is reading. Its answer comes all at once' : 'Thinking' });
    if (k === key()) controls();
    try {
      const [r] = await Promise.all([api.ask({ id: topic, engine: who, question: text, job }), nameBoxes(topic)]);
      Object.assign(m, { text: r.text, proposals: r.proposals, problems: r.problems });
      m.seconds = Math.round((Date.now() - started) / 1000);
    } catch (e) {
      const why = plainError(e);
      if (why === 'Stopped.') { m.text = m.text ? `${m.text}\n\nStopped.` : 'Stopped.'; } else { m.text = why; m.error = true; }
    } finally {
      m.pending = false; t.job = t.live = null;
      cancelAnimationFrame(m.frame); paint(m);
      if (k === key()) controls();
    }
  }
  api.onChatEvent((e) => {
    const t = [...threads.values()].find((x) => x.job === e.job); if (!t?.live) return;
    if (e.text !== undefined) { t.live.text = e.text; t.live.status = 'Writing'; }
    if (e.status) { t.live.status = e.status; t.live.text = ''; } // it went back to reading: what it said was not the answer
    later(t.live);
  });

  // ---------- opening ----------
  async function open(on = true) {
    if (on && on.agent) { agent = on.agent; if (on.about) about = on.about; }
    if (!on) { panel.classList.remove('open'); toggle.setAttribute('aria-expanded', 'false'); document.body.classList.remove('chat-open'); if (panel.contains(document.activeElement)) toggle.focus({ focusVisible: false }); setTimeout(() => { if (!panel.classList.contains('open')) panel.hidden = true; }, 350); return; }
    if (!built) build();
    panel.hidden = false; panel.offsetWidth; // start from closed, so it slides
    panel.classList.add('open'); document.body.classList.add('chat-open'); toggle.setAttribute('aria-expanded', 'true');
    await topics();
    if (on.text) { input.value = on.text; fit(); }
    input.focus();
  }
  async function topics() {
    subjects = (await api.projects()).filter((p) => p.exists).map((p) => ({ id: p.id, name: p.name }));
    if (!subjects.some((x) => x.id === about)) about = subjects[0]?.id || '';
    draw();
  }
  const isOpen = () => panel.classList.contains('open');
  toggle.onclick = () => open(!isOpen());
  addEventListener('keydown', (e) => {
    if (hotkey(e) && e.key.toLowerCase() === 'j') { e.preventDefault(); open(!isOpen()); }
    else if (e.key === 'Escape' && panel.contains(document.activeElement)) open(false);
  });
  // The map says which project is on screen, so the chat talks about the same one.
  const follow = (id) => { about = id; localStorage.setItem('chat-about', id); if (isOpen()) topics(); };
  return { open, follow, last: () => agent, ask: async (opts) => { await open(opts); form.requestSubmit(); } };
})();
