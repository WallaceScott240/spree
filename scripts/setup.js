// `npm run setup`: gets this computer ready, says in plain words what is there and what is missing, and changes nothing outside
// this folder except the `spree` command itself. Safe to run again.
const { execFileSync, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const here = path.join(__dirname, '..'), WINDOWS = process.platform === 'win32';
const npm = (...args) => spawnSync(WINDOWS ? 'npm.cmd' : 'npm', args, { cwd: here, stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8', shell: WINDOWS, timeout: 15 * 60000 });

async function run({ link = !process.argv.includes('--no-link') } = {}) {
  const say = (good, text) => console.log(`${good ? '  ok  ' : '  --  '}${text}`);
  console.log('\nSetting up spree\n');
  if (Number(process.versions.node.split('.')[0]) < 20) { say(false, `Node ${process.versions.node} is too old. Install Node 20 or newer from https://nodejs.org, then run this again.`); return 1; }
  say(true, `Node ${process.versions.node}`);
  if (!fs.existsSync(path.join(here, 'node_modules', 'electron')) || !fs.existsSync(path.join(here, 'node_modules', 'three'))) {
    console.log('      Downloading what spree needs. This can take a few minutes…');
    const r = npm('install', '--no-fund', '--no-audit'); if (r.status !== 0) { say(false, `npm install failed:\n${(r.stderr || r.error?.message || '').trim().split('\n').slice(-6).join('\n')}`); return 1; }
  }
  // npm may be set to skip install steps; the window itself (Electron) is fetched here if so.
  const electron = path.join(here, 'node_modules', 'electron'), program = () => { try { return fs.existsSync(path.join(electron, 'dist', fs.readFileSync(path.join(electron, 'path.txt'), 'utf8').trim())); } catch { return false; } };
  if (!program()) spawnSync(process.execPath, [path.join(electron, 'install.js')], { cwd: here, stdio: 'ignore', timeout: 15 * 60000, windowsHide: true });
  if (!program()) { say(false, 'Electron could not be downloaded. Check the internet connection and run this again.'); return 1; }
  say(true, 'Everything spree needs is installed');
  const { vaultRoot } = require('../lib/home'), { Agents } = require('../lib/agents');
  say(true, `Your notes and tasks: ${vaultRoot()}`);
  try { execFileSync('git', ['--version'], { stdio: 'ignore', windowsHide: true }); say(true, 'git'); } catch { say(false, 'git is not installed. spree works without it; backups and commit history need it.'); }
  const found = await new Agents().installed();
  say(found.claude, found.claude ? 'Claude Code' : 'Claude Code is not here (optional): https://code.claude.com');
  say(found.codex, found.codex ? 'Codex' : 'Codex is not here (optional): npm install -g @openai/codex');
  say(found.local, found.local ? 'Ollama, with a model' : 'No local model is running (optional): https://ollama.com, then: ollama pull qwen3:8b');
  let command = 'npm start';
  if (link) { const r = npm('link', '--no-fund', '--no-audit'); if (r.status === 0) command = 'spree'; say(r.status === 0, r.status === 0 ? 'The spree command works in any new terminal' : 'The spree command could not be added (npm needs permission for its global folder). Use npm start here instead.'); }
  console.log(`\nReady. Open it with: ${command}\nSETUP.md has the next steps.\n`);
  return 0;
}
module.exports = { run };
if (require.main === module) run().then(code => { process.exitCode = code; });
