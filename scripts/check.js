const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const root = path.resolve(__dirname, '..'); // dash/
function check(dir) { for (const item of fs.readdirSync(dir, { withFileTypes: true })) { if (item.name === 'node_modules' || item.name.startsWith('.')) continue; const file = path.join(dir, item.name); if (item.isDirectory()) check(file); else if (item.name.endsWith('.js')) { execFileSync(process.execPath, ['--check', file], { stdio: 'inherit' }); console.log('checked ' + path.relative(root, file)); } } }
check(root);
