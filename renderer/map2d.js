// The flat view: cards on a dotted canvas with right-angled, rounded lines. Drag or two-finger scroll
// to move, pinch or ⌘-scroll to zoom. From far away cards show only their names, larger; up close, what they do.
import { icon, floorColor, rows } from './map-look.js';

const W = 236, H = 98, GX = 40, GY = 34, LANE = 36; // card, gaps, and the room above each floor for its name
const NS = 'http://www.w3.org/2000/svg';
const make = (tag, attrs) => { const n = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v); return n; };
const node = (tag, cls, text) => { const n = document.createElement(tag); n.className = cls; if (text !== undefined) n.textContent = text; return n; };

function rounded(points, r = 14) {
  const pts = points.filter((p, i) => !i || Math.hypot(p[0] - points[i - 1][0], p[1] - points[i - 1][1]) > 0.5);
  let d = `M${pts[0]}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const [a, b, c] = [pts[i - 1], pts[i], pts[i + 1]], from = Math.hypot(a[0] - b[0], a[1] - b[1]), to = Math.hypot(c[0] - b[0], c[1] - b[1]), k = Math.min(r, from / 2, to / 2);
    d += `L${b[0] + ((a[0] - b[0]) / from) * k},${b[1] + ((a[1] - b[1]) / from) * k}Q${b} ${b[0] + ((c[0] - b[0]) / to) * k},${b[1] + ((c[1] - b[1]) / to) * k}`;
  }
  return `${d}L${pts.at(-1)}`;
}

export function create(host, map, { onPick, inset, reduced }) {
  const { spots, floors, cols, total } = rows(map);
  const width = cols * W + (cols - 1) * GX, yOf = row => row * (H + GY) + (floors.findIndex(f => row < f.first + f.count) + 1) * LANE;
  const height = yOf(total - 1) + H;
  const at = new Map([...spots].map(([id, s]) => [id, { x: s.col * (W + GX), y: yOf(s.row), ...s }]));

  const world = node('div', 'm2-world'), svg = make('svg', { class: 'm2-lines', width, height });
  host.classList.add('m2'); host.append(world);
  floors.forEach((f, i) => {
    const lane = node('div', 'm2-floor'), y = yOf(f.first) - LANE + 8;
    lane.style.cssText = `left:-28px;top:${y}px;width:${width + 56}px;height:${yOf(f.first + f.count - 1) + H + 16 - y}px;--c:${floorColor(i)}`;
    lane.append(node('span', '', f.name));
    world.append(lane);
  });
  world.append(svg);

  // Lines leave from the bottom or top of a card, run along the gap under the row, and drop between columns.
  const lines = new Map(), between = new Map();
  map.edges.forEach((e, i) => {
    const a = at.get(e.from), b = at.get(e.to), shift = ((i * 7) % 5) - 2, ax = a.x + W / 2 + shift * 13, bx = b.x + W / 2 - shift * 13;
    let pts;
    if (a.row === b.row) {
      const [l, r] = a.x < b.x ? [a, b] : [b, a], y = a.y + H / 2 + shift * 6;
      pts = Math.abs(a.col - b.col) === 1 ? [[l.x + W, y], [r.x, y]] : [[l.x + W / 2 + shift * 13, l.y], [l.x + W / 2 + shift * 13, l.y - 16 + shift * 3], [r.x + W / 2 + shift * 13, l.y - 16 + shift * 3], [r.x + W / 2 + shift * 13, r.y]];
      if (a !== l) pts.reverse();
    } else {
      const down = b.row > a.row, y1 = down ? a.y + H : a.y, y2 = down ? b.y : b.y + H, dir = down ? 1 : -1, g1 = y1 + dir * (20 + shift * 3), g2 = y2 - dir * (20 + shift * 3);
      const gap = Math.min(cols - 1, Math.max(1, b.col + (ax < bx ? 0 : 1))) * (W + GX) - GX / 2 + shift * 6;
      pts = Math.abs(a.row - b.row) === 1 ? [[ax, y1], [ax, g1], [bx, g1], [bx, y2]] : [[ax, y1], [ax, g1], [gap, g1], [gap, g2], [bx, g2], [bx, y2]];
    }
    const g = make('g', { class: 'm2-line' }), d = rounded(pts), line = make('path', { d, class: 'trace' });
    g.append(line, make('path', { d, class: 'moving' }));
    svg.append(g); lines.set(e.id, { g, line });
    for (const id of [e.from, e.to]) between.set(id, [...(between.get(id) || []), g]);
  });
  const light = make('g', { class: 'm2-light' });
  light.append(make('circle', { r: 16, class: 'glow' }), make('circle', { r: 6 })); svg.append(light);

  const cards = new Map();
  for (const n of map.nodes) {
    const p = at.get(n.id), b = node('button', `m2-card`); b.type = 'button'; b.dataset.box = n.id;
    b.style.cssText = `left:${p.x}px;top:${p.y}px;width:${W}px;height:${H}px;--c:${floorColor(p.floor)}`;
    const head = node('span', 'm2-head'), pic = node('span', 'm-icon'); pic.innerHTML = icon(n.icon);
    head.append(pic, node('span', 'm2-title', n.name)); b.append(head, node('span', 'm2-desc', n.does));
    b.onclick = () => { if (!moved) onPick(n.id); };
    b.onfocus = () => { if (b.matches(':focus-visible')) see([n.id]); };
    b.onmouseenter = () => near(n.id, true); b.onmouseleave = () => near(n.id, false);
    world.append(b); cards.set(n.id, b);
  }
  const near = (id, on) => { for (const g of between.get(id) || []) g.classList.toggle('near', on); };

  // ---------- moving around ----------
  let now = { x: 0, y: 0, k: 1 }, want = { ...now }, frame = 0, last = 0, gone = false, trip = null, moved = false, touched = false;
  const room = () => ({ w: Math.max(200, host.clientWidth - inset().right), top: inset().top, h: Math.max(200, host.clientHeight - inset().top - inset().bottom) });
  function frameOf(x1, y1, x2, y2, max) {
    const r = room(), k = Math.max(0.2, Math.min(max, (r.w - 56) / (x2 - x1), r.h / (y2 - y1)));
    return { k, x: r.w / 2 - ((x1 + x2) / 2) * k, y: r.top + r.h / 2 - ((y1 + y2) / 2) * k };
  }
  function see(ids, max = 1) {
    const list = ids.map(id => at.get(id));
    go(frameOf(Math.min(...list.map(p => p.x)) - 60, Math.min(...list.map(p => p.y)) - 60, Math.max(...list.map(p => p.x)) + W + 60, Math.max(...list.map(p => p.y)) + H + 60, max));
  }
  function go(next) { touched = true; want = next; if (reduced) now = { ...want }; wake(); }
  function home() { go(frameOf(-28, 8, width + 28, height + 16, 1)); touched = false; }
  function draw(time) {
    frame = 0; if (gone) return;
    const dt = Math.min(0.05, (time - last) / 1000 || 0.016), ease = 1 - Math.exp(-dt * 10); last = time;
    let moving = false;
    for (const key of ['x', 'y', 'k']) { const d = want[key] - now[key]; if (Math.abs(d) > (key === 'k' ? 0.0005 : 0.2)) { now[key] += d * ease; moving = true; } else now[key] = want[key]; }
    if (trip) {
      trip.t = Math.min(1, trip.t + (dt * trip.speed) / 0.9);
      const e = trip.t * trip.t * (3 - 2 * trip.t), q = trip.line.getPointAtLength(trip.length * (trip.back ? 1 - e : e));
      light.setAttribute('transform', `translate(${q.x},${q.y})`);
      if (trip.t < 1) moving = true; else { const done = trip.done; trip = null; done(); }
    }
    world.style.transform = `translate(${now.x}px,${now.y}px) scale(${now.k})`;
    host.style.backgroundPosition = `${now.x}px ${now.y}px`; host.style.backgroundSize = `${24 * Math.max(0.6, now.k)}px ${24 * Math.max(0.6, now.k)}px`;
    host.classList.toggle('far', now.k < 0.78);
    if (moving || trip) wake();
  }
  const wake = () => { if (!frame && !gone) frame = requestAnimationFrame(t => { if (t - last > 200) last = t - 16; draw(t); }); };
  function zoom(by, x, y) {
    const r = room(); x ??= r.w / 2; y ??= r.top + r.h / 2;
    const k = Math.max(0.2, Math.min(2, want.k * by)), f = k / want.k;
    go({ k, x: x - (x - want.x) * f, y: y - (y - want.y) * f });
  }
  const abort = new AbortController(), on = (type, run, opts) => host.addEventListener(type, run, { signal: abort.signal, ...opts });
  on('wheel', e => {
    e.preventDefault();
    const r = host.getBoundingClientRect();
    if (!e.ctrlKey && !e.metaKey && (e.deltaX || Math.abs(e.deltaY) < 40)) { want.x -= e.deltaX; want.y -= e.deltaY; now = { ...want }; touched = true; wake(); }
    else zoom(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0018)), e.clientX - r.left, e.clientY - r.top);
  }, { passive: false });
  let drag = null;
  on('pointerdown', e => { if (e.button === 0) { drag = { x: e.clientX, y: e.clientY, far: 0 }; moved = false; } });
  on('pointermove', e => {
    if (!drag) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y; drag.far += Math.abs(dx) + Math.abs(dy); drag.x = e.clientX; drag.y = e.clientY;
    if (drag.far < 5) return;
    if (!moved) { moved = true; host.setPointerCapture(e.pointerId); host.classList.add('dragging'); }
    want.x += dx; want.y += dy; now = { ...want }; touched = true; wake();
  });
  for (const type of ['pointerup', 'pointercancel']) on(type, () => { drag = null; host.classList.remove('dragging'); });
  const size = new ResizeObserver(() => { if (!host.clientWidth) return; if (!touched) { home(); if (!frame) now = { ...want }; } wake(); });
  size.observe(host);
  home(); now = { ...want }; draw(performance.now());

  return {
    flow(ids) {
      const chosen = ids && new Set(ids), boxes = chosen && new Set(ids.flatMap(id => id.split('>')));
      host.classList.toggle('following', Boolean(chosen));
      for (const [id, l] of lines) { l.g.classList.toggle('on', Boolean(chosen?.has(id))); l.g.classList.remove('now'); if (chosen?.has(id)) svg.insertBefore(l.g, light); }
      for (const [id, c] of cards) c.classList.toggle('dim', Boolean(boxes && !boxes.has(id)));
      light.classList.remove('lit'); trip = null;
      if (boxes) see([...boxes]); else home();
    },
    step(edge, back, speed, done, follow) {
      const { g, line } = lines.get(edge);
      for (const l of lines.values()) l.g.classList.toggle('now', l.g === g);
      light.classList.add('lit');
      if (follow) see(edge.split('>'), 0.95);
      trip = { line, length: line.getTotalLength(), back, speed: reduced ? 1e6 : speed, done, t: 0 }; wake();
    },
    hold() { trip = null; },
    select(id) { for (const [key, c] of cards) c.classList.toggle('selected', key === id); for (const [key, gs] of between) if (key !== id) gs.forEach(g => g.classList.remove('picked')); for (const g of between.get(id) || []) g.classList.add('picked'); },
    flyTo(id) { see([id], 1); },
    home, zoom: by => zoom(by),
    dispose() { gone = true; cancelAnimationFrame(frame); abort.abort(); size.disconnect(); host.replaceChildren(); host.className = 'map-stage'; host.removeAttribute('style'); },
  };
}
