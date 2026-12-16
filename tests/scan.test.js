// The scanner: which files count, what each language's imports point at, and that every box and line is proven.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { scan, listFiles } = require('../lib/scan');
const { validate } = require('../lib/map');

function project(t, files) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'spree-scan-'))); t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  for (const [name, text] of Object.entries(files)) { const full = path.join(root, name); fs.mkdirSync(path.dirname(full), { recursive: true }); fs.writeFileSync(full, text); }
  return root;
}
const lines = map => map.edges.map(e => e.id).sort();
const proven = (root, map) => { for (const x of [...map.nodes, ...map.edges]) for (const r of x.refs) assert.ok(fs.readFileSync(path.join(root, r.path), 'utf8').split(/\r?\n/)[r.line - 1].includes(r.find), `${x.id} ${r.path}:${r.line}`); };

test('imports become lines in every language it knows', t => {
  const cases = {
    js: [{ 'src/a.ts': "import { b } from './lib/b';\nconst c = require('./c.js');\nexport const a = 1;\n", 'src/lib/b.ts': 'export const b = 1;\n', 'src/c.js': "import x from '@/lib/b';\nmodule.exports = {};\n" }, ['src-a-ts>src-c-js', 'src-a-ts>src-lib-b-ts', 'src-c-js>src-lib-b-ts']],
    python: [{ 'app/main.py': 'import os\nfrom app.db import save\nfrom .views import show\n', 'app/db.py': 'def save():\n    pass\n', 'app/views.py': 'from . import db\ndef show(): pass\n', 'app/__init__.py': '' }, ['app-main-py>app-db-py', 'app-main-py>app-views-py', 'app-views-py>app-db-py']],
    go: [{ 'go.mod': 'module example.com/shop\n', 'main.go': 'package main\n\nimport (\n\t"fmt"\n\t"example.com/shop/store"\n)\n\nfunc main() { fmt.Println("example.com/shop/nope") }\n', 'store/store.go': 'package store\n\nfunc Save() {}\n' }, ['main-go>store-store-go']],
    rust: [{ 'src/main.rs': 'mod store;\nuse crate::store::disk::Disk;\nfn main() {}\n', 'src/store.rs': 'pub mod disk;\npub struct Store;\n', 'src/store/disk.rs': 'pub struct Disk;\n' }, ['src-main-rs>src-store-disk-rs', 'src-main-rs>src-store-rs', 'src-store-rs>src-store-disk-rs']],
    java: [{ 'src/com/x/App.java': 'package com.x;\nimport com.x.db.Store;\nimport java.util.List;\npublic class App {}\n', 'src/com/x/db/Store.java': 'package com.x.db;\npublic class Store {}\n' }, ['src-com-x-app-java>src-com-x-db-store-java']],
    ruby: [{ 'app.rb': "require 'json'\nrequire_relative 'lib/store'\nclass App; end\n", 'lib/store.rb': 'class Store; end\n' }, ['app-rb>lib-store-rb']],
    c: [{ 'main.c': '#include <stdio.h>\n#include "store.h"\nint main(void) { return 0; }\n', 'store.h': 'struct store;\n' }, ['main-c>store-h']],
  };
  for (const [name, [files, want]] of Object.entries(cases)) {
    const root = project(t, files), map = scan(root, { id: 'x', name: 'X' });
    assert.deepEqual(lines(map), [...want].sort(), name);
    assert.deepEqual(validate(map), [], name); proven(root, map);
  }
});
test('packages the project declares are outside boxes; the language\'s own are not', t => {
  const root = project(t, { 'package.json': '{"dependencies":{"express":"5"}}', 'server.js': "const fs = require('node:fs');\nconst app = require('express');\n", 'other.js': "import './server.js';\n" });
  const map = scan(root, { id: 'x', name: 'X' });
  assert.deepEqual(map.nodes.filter(n => n.outside).map(n => n.name), ['express']);
  assert.ok(lines(map).includes('server-js>pkg-express'));
});
test('ignored, built, minified and downloaded files stay out; tests share one box', t => {
  const root = project(t, { 'src/a.js': 'export const a = 1;\n', 'node_modules/x/i.js': 'x', 'dist/a.js': 'x', 'src/a.min.js': 'x', 'src/a.test.js': "import { a } from './a.js';\n", 'tests/b.js': "import '../src/a.js';\n", 'notes.md': 'x' });
  assert.deepEqual(listFiles(root), ['src/a.js', 'src/a.test.js', 'tests/b.js']);
  const map = scan(root, { id: 'x', name: 'X' });
  assert.deepEqual(map.nodes.map(n => n.id).sort(), ['src-a-js', 'tests']); assert.deepEqual(lines(map), ['tests>src-a-js']);
});
test('a big project is opened up into a readable number of boxes, with a request to follow from the start', t => {
  const files = {}; for (const area of ['api', 'db', 'ui', 'core', 'jobs', 'mail']) for (let i = 0; i < 12; i++) files[`src/${area}/${i < 6 ? 'one' : 'two'}/f${i}.js`] = `${i ? `import './f${i < 6 ? i - 1 : Math.max(6, i - 1)}.js';\n` : ''}${area === 'api' ? "import '../../core/one/f0.js';\n" : area === 'core' ? "import '../../db/one/f0.js';\n" : ''}export const f${i} = 1;\n`;
  const root = project(t, files), map = scan(root, { id: 'x', name: 'X' });
  assert.ok(map.nodes.length >= 6 && map.nodes.length <= 40, String(map.nodes.length));
  assert.ok(map.flows[0].steps.length >= 2); assert.deepEqual(validate(map), []); proven(root, map);
  assert.ok(map.floors.some(f => f.id === 'data') && map.floors.some(f => f.id === 'use'));
});
test('a folder without code says so', t => assert.throws(() => scan(project(t, { 'a.md': 'x' }), { id: 'x', name: 'X' }), /no code in this folder/));
