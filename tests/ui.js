// The real app on a new computer: an empty vault, a small sample project and pretend agents. Clicks through every page.
// npm run test:ui        SPREE_SHOTS=<folder> also saves pictures.
const { app, dialog, nativeTheme } = require('electron');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert/strict');

const temp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'spree-ui-'))), shop = path.join(temp, 'My Shop'), shots = process.env.SPREE_SHOTS;
process.env.SPREE_HOME = path.join(temp, 'home'); process.env.SPREE_ROOT = path.join(temp, 'vault'); delete process.env.SPREE_SMOKE;
app.setPath('userData', path.join(temp, 'user-data'));
if (process.env.SPREE_THEME) nativeTheme.themeSource = process.env.SPREE_THEME;
const sample = {
  'package.json': '{"name":"shop","dependencies":{"express":"5"}}', 'src/server.js': "import express from 'express';\nimport { routes } from './api/routes.js';\nexport function start() { express().use(routes); }\n",
  'src/api/routes.js': "import { order } from '../core/orders.js';\nimport { signIn } from '../core/people.js';\nexport const routes = [order, signIn];\n", 'src/core/orders.js': "import { save } from '../db/store.js';\nimport { receipt } from '../mail/receipt.js';\nexport function order(o) { save(o); receipt(o); }\n",
  'src/core/people.js': "import { save } from '../db/store.js';\nexport function signIn(p) { save(p); }\n", 'src/db/store.js': 'export function save(x) { return x; }\n', 'src/mail/receipt.js': 'export function receipt(o) { return o; }\n',
  'src/ui/cart.js': "import { money } from '../utils/money.js';\nexport function Cart() { return money(1); }\n", 'src/ui/page.js': "import { Cart } from './cart.js';\nexport function Page() { return Cart(); }\n", 'src/utils/money.js': 'export function money(n) { return n; }\n', 'tests/orders.test.js': "import { order } from '../src/core/orders.js';\norder({});\n",
};
for (const [f, text] of Object.entries(sample)) { fs.mkdirSync(path.dirname(path.join(shop, f)), { recursive: true }); fs.writeFileSync(path.join(shop, f), text); }
dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [shop] });
const { Agents } = require('../lib/agents'), asked = []; let hold = ''; // where the pretend agent waits: while 'reading', or 'half' way through its answer
Agents.prototype.installed = async () => ({ claude: true, codex: false, local: true });
Agents.prototype.ask = function (o) {
  asked.push(o); let stopped = false; const wait = ms => new Promise(r => setTimeout(r, ms)); this.jobs.set(o.job, {}); this.stop = () => { stopped = true; return true; };
  return (async () => {
    o.onEvent({ status: 'Reading store.js' }); while (hold === 'reading') await wait(20); o.onEvent({ text: 'Half an' }); while (hold === 'half' && !stopped) await wait(20); await wait(50); this.jobs.delete(o.job);
    if (stopped) throw new Error('Stopped.'); if (/please fail/.test(o.question)) throw new Error('No credit');
    if (o.question.startsWith('Describe this')) return JSON.stringify({ about: 'A small shop that takes orders.', floors: [{ id: 'front', name: 'The shop window', does: 'What customers see.' }], nodes: [{ id: 'src-ui-cart-js', floor: 'front', name: 'Shopping cart', does: 'Shows what is in the cart.', fails: 'The cart stays empty.', icon: 'card' }], flows: [{ id: 'buy', name: 'Buy something', example: 'One mug, please', steps: [{ edge: 'src-api-routes-js>src-core-orders-js', says: 'An order comes in.' }, { edge: 'src-core-orders-js>src-db-store-js', says: 'It is saved.' }] }] });
    if (/^make a request/.test(o.question)) return 'Here is checkout.\n\n```spree-flow\n' + JSON.stringify({ flow: { id: 'checkout', name: 'Check out', example: 'Pay for my cart', steps: [{ edge: 'src-api-routes-js>src-core-orders-js', says: 'The order arrives.' }, { edge: 'src-core-orders-js>src-db-store-js', says: 'It is saved.' }] } }) + '\n```';
    if (/^delete buy/.test(o.question)) return 'Done.\n\n```spree-flow-delete\n{"flow":"buy"}\n```';
    return 'It is kept in the **store**, see [src-db-store-js]. <img src=x onerror=alert(1)>';
  })();
};
require('../main.js');

const deadline = setTimeout(() => { console.error('FAIL: took too long'); app.exit(1); }, 150000);
app.once('browser-window-created', (_, win) => win.webContents.once('did-finish-load', async () => {
  const js = code => win.webContents.executeJavaScript(code), errors = [], sleep = ms => new Promise(r => setTimeout(r, ms));
  win.webContents.on('console-message', e => { if (e.level === 'error') errors.push(e.message); });
  const until = async (code, what = code) => { const end = Date.now() + 20000; while (Date.now() < end) { if (await js(`Boolean(${code})`).catch(() => false)) return; await sleep(40); } throw new Error(`Never happened: ${what}`); };
  const shot = async name => { if (!shots) return; await sleep(1400); fs.mkdirSync(shots, { recursive: true }); fs.writeFileSync(path.join(shots, `${name}.png`), (await win.webContents.capturePage()).toPNG()); };
  const press = label => js(`[...document.querySelectorAll('button')].find(b => b.textContent.trim() === ${JSON.stringify(label)} && b.offsetParent).click()`), last = `[...document.querySelectorAll('.chat-msg.agent')].at(-1)`;
  try {
    win.setSize(1440, 900);
    // a new computer: the welcome card, no tasks, nothing else
    await until(`document.querySelector('.setup')`, 'the welcome card'); assert.equal(await js(`document.querySelectorAll('.setup-step.ready').length`), 2); assert.equal(await js(`document.getElementById('task-count').textContent`), '0');
    await shot('1-welcome');
    // a first project, mapped without any agent, in 3D and flat
    await press('Choose a project'); await until(`document.querySelector('.map-empty')`); await press('Draw the map'); await until(`document.querySelector('.map-side h2')?.textContent === 'How it fits together'`);
    await until(`document.querySelector('.map-stage canvas, .m2-card')`, 'a drawn map'); const threeD = await js(`Boolean(document.querySelector('.map-stage canvas'))`); if (process.env.SPREE_NEED_3D) assert.ok(threeD, `3D was asked for and did not open: ${errors.join(' ').slice(0, 900)}`); await shot('2-map-3d');
    if (threeD) await js(`document.querySelector('.map-tools [data-flat=true]').click()`); await until(`document.querySelectorAll('.m2-card').length === 11`, 'all 11 cards'); await shot('3-map-2d');
    await js(`document.querySelector('[data-box=src-core-orders-js]').click()`); await until(`document.querySelector('.map-side h2').textContent === 'Orders'`); assert.match(await js(`document.querySelector('.map-side').innerText`), /orders\.js:3/);
    await js(`document.querySelector('.map-requests button').click()`); for (let i = 0; i < 12; i++) await js(`document.querySelector('[aria-label="Next step"]').click()`); assert.equal(await js(`(([a, , b]) => a === b)(document.querySelector('.map-count').textContent.split(' '))`), true);
    // an agent describes it; what it said about the cart is on the map, and its request can be followed
    await press('Describe'); await until(`document.querySelector('[data-flow=buy]')`, 'the described request'); assert.match(asked.at(-1).question, /src-ui-cart-js/); await until(`document.querySelector('[data-box=src-ui-cart-js] .m2-title')?.textContent === 'Shopping cart'`, 'the described cart');
    await js(`document.querySelector('[data-flow=buy]').click()`); await shot('4-follow'); await js(`document.querySelector('[aria-label="Stop following"]').click()`);
    await press('Check code'); await until(`/matches the code/.test(document.querySelector('.map-side').innerText)`);
    // the code moves on: Remap moves the references, and only when pressed
    fs.writeFileSync(path.join(shop, 'src/core/orders.js'), '// moved down\n' + sample['src/core/orders.js']);
    await press('Check code'); await until(`/Remap to this code/.test(document.querySelector('.map-side').innerText)`, 'the Remap button');
    await press('Remap to this code'); await until(`/Remapped: \\d+ reference/.test(document.querySelector('.map-side')?.innerText) && /matches the code/.test(document.querySelector('.map-side').innerText)`, 'remapped');
    // an agent makes a request and deletes one when asked; nothing changes before the press
    await js(`chat.ask({ agent: 'codex', text: 'make a request for checkout' })`); await until(`${last}?.querySelector('.chat-proposal')`, 'the request card');
    assert.equal(await js(`Boolean(document.querySelector('[data-flow=checkout]'))`), false);
    await press('Add request'); await until(`document.querySelector('[data-flow=checkout]')`, 'the new request on the map');
    await js(`chat.ask({ agent: 'codex', text: 'delete buy' })`); await until(`/Delete the request “Buy something”/.test(${last}?.innerText)`, 'the delete card');
    await press('Delete request'); await until(`!document.querySelector('[data-flow=buy]') && /Deleted from the map/.test(${last}.innerText)`, 'the request gone');
    // the chat: what it is doing, its words, no markup from an agent, links to the map, other agents, stop
    hold = 'reading'; await js(`chat.ask({ agent: 'claude', text: 'Where is an order kept?' })`); await until(`/Reading store.js/.test(${last}?.innerText)`); hold = 'half'; await until(`/Half an/.test(${last}.innerText)`); hold = ''; await until(`${last}.querySelector('.chat-status').hidden`);
    assert.equal(await js(`${last}.querySelectorAll('img').length`), 0); assert.match(await js(`${last}.innerText`), /<img src=x/); assert.equal(asked.at(-1).root, shop); assert.match(asked.at(-1).system, /\[src-db-store-js\]/); await shot('5-chat');
    await js(`document.querySelector('.chat-ref').click()`); await until(`document.querySelector('.map-side h2').textContent === 'Store'`, 'the linked box');
    await js(`chat.ask({ agent: 'local', text: 'please fail' })`); await until(`${last}?.querySelector('.error')?.textContent === 'No credit'`); assert.equal(await js(`document.querySelectorAll('.chat-msg').length`), 2);
    hold = 'half'; await js(`chat.ask({ agent: 'codex', text: 'slow' })`); await until(`document.querySelector('.chat-send.stop')`); await js(`document.querySelector('.chat-send.stop').click()`); await until(`/Stopped\\./.test(${last}.innerText) && !${last}.querySelector('.error')`);
    // tasks: a note written outside spree shows up by itself; a tick is saved in the file
    await js(`chat.open(false); showTasks()`); assert.equal(await js(`document.querySelectorAll('.map-page').length + (mapView ? 1 : 0)`), 0);
    fs.writeFileSync(path.join(process.env.SPREE_ROOT, 'work.md'), '# Work\n\n- [ ] (P1) Ship it\n- [ ] You: choose a name\n'); await until(`document.querySelectorAll('.task-item').length === 2`, 'the new tasks'); await shot('6-tasks');
    await js(`document.querySelector('.task-item input').click()`); await until(`document.getElementById('task-count').textContent === '1'`); assert.match(fs.readFileSync(path.join(process.env.SPREE_ROOT, 'work.md'), 'utf8'), /- \[x\] \(P1\) Ship it/);
    await js(`showOverview()`); await until(`/choose a name/.test(document.querySelector('.ov-today')?.innerText)`); await shot('7-overview');
    await js(`showNotifications()`); await until(`/New file: work.md/.test(document.querySelector('.notif-page')?.innerText)`);
    const unread = await js(`document.querySelectorAll('.notif-row.new').length`); assert.ok(unread >= 2, 'several unread');
    await js(`document.querySelector('.notif-row').click()`); await until(`/summary|Ollama|local model|model/i.test(document.querySelector('.notif-detail .notif-summary')?.className + document.querySelector('.notif-detail')?.innerText) && !/Summarising/.test(document.querySelector('.notif-detail').innerText)`, 'the summary or why there is none');
    assert.equal(await js(`document.querySelectorAll('.notif-row.new').length`), unread - 1); // opening one reads only that one
    await press('Mark all read'); await until(`document.querySelectorAll('.notif-row.new').length === 0`, 'all read'); await js(`openFile('Start here.md')`); await until(`/This folder is your spree vault/.test(document.querySelector('.file-page')?.innerText)`); await shot('8-note');
    assert.deepEqual(errors.filter(e => !/Security Warning/.test(e) && (threeD || !/WebGL/.test(e))), []);
    console.log(`UI OK on ${process.platform}: welcome, map (${threeD ? '3D and flat' : 'flat, no 3D here'}), describe, check, remap, chat, requests by agents, tasks, overview, notifications one by one, notes`); clearTimeout(deadline); app.exit(0);
  } catch (e) { console.error('FAIL', e, errors); await shot('fail').catch(() => {}); app.exit(1); }
}));
app.on('will-quit', () => { try { fs.rmSync(temp, { recursive: true, force: true }); } catch {} });
