#!/usr/bin/env node
// `spree` opens the app; `spree <something>` is the command line (lib/cli.js). The same file works on macOS, Windows and Linux.
const { spawn } = require('node:child_process');
const path = require('node:path');

const args = process.argv.slice(2), here = path.join(__dirname, '..');
if (args[0] === 'setup') require('../scripts/setup').run().then(code => { process.exitCode = code; });
else if (args.length) require('../lib/cli').run(args).then(code => { process.exitCode = code || 0; }, e => { console.error(e.message); process.exitCode = 1; });
else {
  let electron; try { electron = require('electron'); } catch { console.error('spree is not set up yet. In its folder, run: npm run setup'); process.exit(1); }
  const child = spawn(electron, [here], { detached: true, stdio: 'ignore', windowsHide: false });
  child.on('error', e => { console.error(`spree could not open: ${e.message}`); process.exitCode = 1; });
  child.unref();
}
