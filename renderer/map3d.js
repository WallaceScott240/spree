// The 3D view: the same cards as the flat view, standing on floors stacked like a building. A light travels the lines of a
// request. It draws only while something moves.
import * as THREE from '../node_modules/three/build/three.module.js';
import { ICONS, floorColor, light as isLight, rows } from './map-look.js';

const CARD = { w: 6, h: 2.5 }, DX = 6.7, DZ = 3.6, RISE = 1.75, GAP = 1.9; // rows behind stand a little higher, like seats in a stand
const TEX = { w: 576, h: 240 }, NAME = 7; // width of a floor's name

function roundedShape(w, h, r) {
  const s = new THREE.Shape(), x = -w / 2, y = -h / 2;
  s.moveTo(x + r, y); s.lineTo(x + w - r, y); s.quadraticCurveTo(x + w, y, x + w, y + r); s.lineTo(x + w, y + h - r); s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  s.lineTo(x + r, y + h); s.quadraticCurveTo(x, y + h, x, y + h - r); s.lineTo(x, y + r); s.quadraticCurveTo(x, y, x + r, y);
  return s;
}
function wrap(ctx, text, width, max) {
  const lines = ['']; let cut = false;
  for (const word of text.split(' ')) {
    const next = `${lines.at(-1)} ${word}`.trim();
    if (ctx.measureText(next).width <= width || !lines.at(-1)) lines[lines.length - 1] = next;
    else if (lines.length < max) lines.push(word); else { cut = true; break; }
  }
  if (cut) lines[lines.length - 1] += '…';
  return lines;
}
const picture = svg => new Promise(done => { const i = new Image(); i.onload = () => done(i); i.onerror = () => done(null); i.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`; });

// A card drawn once, at twice the size it is usually seen, so its words stay sharp.
async function face(n, color, look) {
  const c = document.createElement('canvas'); c.width = TEX.w; c.height = TEX.h;
  const x = c.getContext('2d'), font = look.font;
  x.beginPath(); x.roundRect(2, 2, TEX.w - 4, TEX.h - 4, 46);
  x.fillStyle = look.panel; x.fill(); x.strokeStyle = look.line; x.lineWidth = 2; x.stroke();
  x.beginPath(); x.roundRect(30, 30, 72, 72, 23); x.globalAlpha = 0.16; x.fillStyle = color; x.fill(); x.globalAlpha = 1;
  const pic = await picture(`<svg xmlns="http://www.w3.org/2000/svg" width="72" height="72" viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${ICONS[n.icon] || ICONS.box}</svg>`);
  if (pic) x.drawImage(pic, 48, 48, 36, 36);
  x.textBaseline = 'middle'; x.fillStyle = look.text; x.font = `600 48px ${font}`;
  const title = wrap(x, n.name, TEX.w - 150, 2);
  title.forEach((l, i) => x.fillText(l, 122, title.length === 1 ? 68 : 45 + i * 50));
  x.fillStyle = look.muted; x.font = `400 29px ${font}`;
  wrap(x, n.does, TEX.w - 64, title.length === 1 ? 3 : 2).forEach((l, i) => x.fillText(l, 32, (title.length === 1 ? 136 : 156) + i * 36));
  return c;
}

export async function create(host, map, { onPick, inset, reduced }) {
  const css = getComputedStyle(document.documentElement), look = { bg: css.getPropertyValue('--bg').trim(), panel: css.getPropertyValue('--panel').trim(), text: css.getPropertyValue('--text').trim(), muted: css.getPropertyValue('--muted').trim(), faint: css.getPropertyValue('--faint').trim(), line: isLight() ? '#00000020' : '#ffffff1c', font: css.fontFamily };
  await document.fonts.ready;
  const { spots, floors, cols } = rows(map);
  const faces = new Map(await Promise.all(map.nodes.map(async n => [n.id, await face(n, floorColor(spots.get(n.id).floor), look)])));

  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  host.classList.add('m3'); host.append(renderer.domElement);
  const el = renderer.domElement, scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(26, 1, 1, 800);

  const HOME = { yaw: -0.2, pitch: 0.28 };
  // Floors from the top down; a floor with more rows needs more room above it, as seen from the front.
  // `base[i]` is the height of floor i.
  const base = []; let y = 0;
  floors.forEach((f, i) => { if (i) y -= GAP + CARD.h + (f.count - 1) * (RISE + DZ * Math.tan(HOME.pitch)); base.push(y); });
  const width = cols * DX;
  const spot = id => { const s = spots.get(id), f = floors[s.floor], back = f.count - 1 - (s.row - f.first); return new THREE.Vector3((s.col - (cols - 1) / 2) * DX, base[s.floor] + back * RISE + CARD.h / 2, -back * DZ); };
  floors.forEach((f, i) => {
    const depth = f.count * DZ + 0.6, plate = new THREE.Mesh(new THREE.ShapeGeometry(roundedShape(width + 1.6, depth, 1.1), 10), new THREE.MeshBasicMaterial({ color: floorColor(i), transparent: true, opacity: isLight() ? 0.1 : 0.075, side: THREE.DoubleSide, depthWrite: false }));
    plate.rotation.x = -Math.PI / 2; plate.position.set(0, base[i] - 0.12, -((f.count - 1) * DZ) / 2); plate.renderOrder = -2;
    scene.add(plate);
    // Its name stands beside it, in its own colour, where no card can cover it.
    const c = document.createElement('canvas'); c.width = 520; c.height = 170; const x = c.getContext('2d');
    x.font = `600 52px ${look.font}`; x.textBaseline = 'middle'; x.textAlign = 'right'; x.fillStyle = floorColor(i);
    const lines = wrap(x, f.name, 500, 2); lines.forEach((l, k) => x.fillText(l, 510, 85 + (k - (lines.length - 1) / 2) * 58));
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
    const name = new THREE.Mesh(new THREE.PlaneGeometry(NAME, (NAME * 170) / 520), new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false }));
    name.position.set(-width / 2 - NAME / 2 - 1, base[i] + CARD.h / 2 + ((f.count - 1) * RISE) / 2, -((f.count - 1) * DZ) / 2); scene.add(name);
  });
  const boxes = new Map(), geometry = new THREE.PlaneGeometry(CARD.w, CARD.h), ring = new THREE.ShapeGeometry(roundedShape(CARD.w + 0.1, CARD.h + 0.1, 0.52), 10);
  for (const n of map.nodes) {
    const t = new THREE.CanvasTexture(faces.get(n.id)); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = renderer.capabilities.getMaxAnisotropy(); t.generateMipmaps = true;
    const g = new THREE.Group(), card = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ map: t, transparent: true, side: THREE.DoubleSide }));
    const edge = new THREE.Mesh(ring, new THREE.MeshBasicMaterial({ color: look.text, transparent: true, opacity: 0, depthWrite: false }));
    edge.position.z = -0.03; card.userData.id = n.id; g.add(edge, card);
    g.position.copy(spot(n.id)); g.rotation.x = -0.16; scene.add(g); // leaning back, towards the reader
    boxes.set(n.id, { g, card, edge, show: 1, want: 1, lift: 0 });
  }
  const curves = new Map(), lines = new Map(), gray = new THREE.Color(isLight() ? '#8d8d8d' : '#6e6e6e'), bright = new THREE.Color(look.text);
  for (const e of map.edges) {
    const a = boxes.get(e.from).g.position, b = boxes.get(e.to).g.position, same = Math.abs(a.y - b.y) < 0.1;
    const start = a.clone().add(new THREE.Vector3(0, same ? CARD.h / 2 : (Math.sign(b.y - a.y) * CARD.h) / 2, 0)), end = b.clone().add(new THREE.Vector3(0, same ? CARD.h / 2 : (Math.sign(a.y - b.y) * CARD.h) / 2, 0));
    const reach = same ? 1.1 : Math.max(1.6, Math.abs(start.y - end.y) * 0.45), s1 = same ? 1 : Math.sign(end.y - start.y);
    const curve = new THREE.CubicBezierCurve3(start, start.clone().add(new THREE.Vector3(0, s1 * reach, 1)), end.clone().add(new THREE.Vector3(0, same ? reach : -s1 * reach, 1)), end);
    curves.set(e.id, curve);
    const line = new THREE.Mesh(new THREE.TubeGeometry(curve, 36, 0.035, 5), new THREE.MeshBasicMaterial({ color: gray, transparent: true, opacity: 0.4, depthWrite: false }));
    line.renderOrder = -1; scene.add(line); lines.set(e.id, { line, want: 0.4 });
  }
  const glow = (() => { const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d'), g = x.createRadialGradient(64, 64, 0, 64, 64, 64); const rgb = isLight() ? '31,95,214' : '190,215,255'; g.addColorStop(0, `rgba(${isLight() ? '31,95,214' : '255,255,255'},1)`); g.addColorStop(0.18, `rgba(${rgb},.95)`); g.addColorStop(0.4, `rgba(${rgb},.25)`); g.addColorStop(1, `rgba(${rgb},0)`); x.fillStyle = g; x.fillRect(0, 0, 128, 128); return new THREE.CanvasTexture(c); })();
  const spark = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, transparent: true, depthTest: false })); spark.scale.setScalar(2.6); spark.renderOrder = 5; spark.visible = false; scene.add(spark);

  // ---------- camera ----------
  const tall = { top: base[0] + CARD.h + (floors[0].count - 1) * RISE, bottom: base.at(-1) - 1.3 }, middle = new THREE.Vector3(-NAME / 2, (tall.top + tall.bottom) / 2, -DZ / 2);
  const copy = v => ({ ...v, target: v.target.clone() });
  let want = { ...HOME, far: 1, target: middle.clone() }, now = copy(want), frame = 0, last = 0, trip = null, gone = false, hover = null, picked = null;
  const room = () => { const i = inset(), w = host.clientWidth, h = host.clientHeight; return { w, h, freeW: Math.max(200, w - i.right), freeH: Math.max(200, h - i.top - i.bottom), dx: i.right / 2, dy: (i.top - i.bottom) / 2 }; };
  // Distance at which something w wide and h tall fills the free part of the window.
  const reach = (w, h) => { const r = room(), t = Math.tan((camera.fov * Math.PI) / 360); return Math.max((h * r.h) / r.freeH, (w * r.h) / r.freeW) / 2 / t; };
  const whole = () => reach(width + NAME + 4, tall.top - tall.bottom + 1.5);
  function place() {
    const d = now.far * whole(), r = room();
    camera.position.set(now.target.x + d * Math.sin(now.yaw) * Math.cos(now.pitch), now.target.y + d * Math.sin(now.pitch), now.target.z + d * Math.cos(now.yaw) * Math.cos(now.pitch));
    camera.lookAt(now.target);
    camera.setViewOffset(r.w, r.h, r.dx, -r.dy, r.w, r.h); // the middle of the picture is the middle of the free part
  }
  function draw(time) {
    frame = 0; if (gone || !host.clientWidth) return;
    const dt = Math.min(0.05, (time - last) / 1000 || 0.016), k = reduced ? 1 : 1 - Math.exp(-dt * 7); last = time;
    let moving = false;
    const glide = (obj, key, to, eps = 0.002) => { const d = to - obj[key]; if (Math.abs(d) > eps) { obj[key] += d * k; moving = true; } else obj[key] = to; };
    glide(now, 'yaw', want.yaw, 0.0005); glide(now, 'pitch', want.pitch, 0.0005); glide(now, 'far', want.far, 0.0005);
    if (now.target.distanceTo(want.target) > 0.01) { now.target.lerp(want.target, k); moving = true; }
    for (const [id, b] of boxes) {
      glide(b, 'show', b.want); glide(b, 'lift', id === hover || id === picked ? 1 : 0);
      b.card.material.opacity = b.show; b.card.position.z = b.edge.position.z = b.lift * 0.35; b.edge.position.z -= 0.03;
      b.edge.material.opacity = b.lift * (id === picked ? 0.9 : 0.3) * b.show;
    }
    for (const l of lines.values()) glide(l.line.material, 'opacity', l.want);
    if (trip) {
      trip.t = Math.min(1, trip.t + (dt * trip.speed) / 0.9);
      const e = trip.t * trip.t * (3 - 2 * trip.t); trip.curve.getPoint(trip.back ? 1 - e : e, spark.position);
      if (trip.t < 1) moving = true; else { const done = trip.done; trip = null; done(); }
    }
    place(); renderer.render(scene, camera);
    if (moving || trip) wake();
  }
  const wake = () => { if (!frame && !gone) frame = requestAnimationFrame(t => { if (t - last > 200) last = t - 16; draw(t); }); };
  const abort = new AbortController(), on = (type, run, opts) => el.addEventListener(type, run, { signal: abort.signal, ...opts });
  const ray = new THREE.Raycaster(), cards = [...boxes.values()].map(b => b.card);
  const hit = e => { const r = el.getBoundingClientRect(); place(); camera.updateMatrixWorld(); ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2), camera); return ray.intersectObjects(cards)[0]?.object.userData.id || null; };
  const pan = (dx, dy) => { const s = (now.far * whole() * 2 * Math.tan((camera.fov * Math.PI) / 360)) / host.clientHeight; want.target.addScaledVector(new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0), -dx * s).addScaledVector(new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 1), dy * s); };
  let drag = null, dragged = false;
  on('pointerdown', e => { drag = { x: e.clientX, y: e.clientY, pan: e.shiftKey || e.button === 2, far: 0 }; el.setPointerCapture(e.pointerId); });
  on('pointermove', e => {
    if (!drag) { const id = hit(e); if (id !== hover) { hover = id; el.style.cursor = id ? 'pointer' : ''; wake(); } return; }
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y; drag.far += Math.abs(dx) + Math.abs(dy); drag.x = e.clientX; drag.y = e.clientY;
    if (drag.pan) pan(dx, dy);
    else { want.yaw = Math.max(-1.15, Math.min(1.15, want.yaw - dx * 0.005)); want.pitch = Math.max(-0.1, Math.min(1.2, want.pitch + dy * 0.004)); } // never round the back, where words are mirrored
    wake();
  });
  for (const type of ['pointerup', 'pointercancel']) on(type, () => { dragged = drag?.far > 5; drag = null; });
  on('pointerleave', () => { if (hover) { hover = null; wake(); } });
  on('click', e => { const id = !dragged && hit(e); if (id) onPick(id); });
  on('contextmenu', e => e.preventDefault());
  const zoom = by => { want.far = Math.max(0.16, Math.min(1.7, want.far / by)); wake(); };
  on('wheel', e => { e.preventDefault(); if (!e.ctrlKey && !e.metaKey && (e.deltaX || Math.abs(e.deltaY) < 40)) pan(-e.deltaX, -e.deltaY); else zoom(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0018))); wake(); }, { passive: false });
  on('webglcontextlost', e => { e.preventDefault(); host.dispatchEvent(new CustomEvent('map-lost')); });
  const size = new ResizeObserver(() => { if (!host.clientWidth) return; renderer.setSize(host.clientWidth, host.clientHeight); camera.aspect = host.clientWidth / host.clientHeight; camera.updateProjectionMatrix(); wake(); });
  size.observe(host);
  const home = () => { want = { ...HOME, far: 1, target: middle.clone() }; wake(); };
  const see = (ids, least) => {
    const around = new THREE.Box3(); for (const id of ids) around.expandByPoint(boxes.get(id).g.position);
    const s = around.getSize(new THREE.Vector3()); around.getCenter(want.target);
    want.far = Math.max(least, Math.min(1, reach(s.x + CARD.w * 1.7, s.y + CARD.h * 2.6) / whole())); wake();
  };

  return {
    flow(ids) {
      const chosen = ids && new Set(ids), near = chosen && new Set(ids.flatMap(id => id.split('>')));
      for (const [id, b] of boxes) b.want = near && !near.has(id) ? 0.14 : 1;
      for (const [id, l] of lines) { const lit = chosen?.has(id); l.want = chosen ? (lit ? 0.85 : 0.04) : 0.4; l.line.material.color.copy(lit ? bright : gray); }
      spark.visible = false; trip = null; home();
    },
    step(edge, back, speed, done, follow) { spark.visible = true; if (follow) see(edge.split('>'), 0.5); trip = { curve: curves.get(edge), back, speed: reduced ? 1e6 : speed, done, t: 0 }; wake(); },
    hold() { trip = null; },
    select(id) { picked = id; wake(); },
    flyTo(id) { see([id], 0.4); },
    home, zoom,
    dispose() {
      gone = true; cancelAnimationFrame(frame); abort.abort(); size.disconnect();
      scene.traverse(o => { o.geometry?.dispose(); o.material?.map?.dispose(); o.material?.dispose(); });
      renderer.dispose(); renderer.forceContextLoss(); host.replaceChildren(); host.className = 'map-stage';
    },
  };
}
