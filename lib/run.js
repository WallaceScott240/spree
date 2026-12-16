// Starts other programs the same way on macOS, Windows and Linux. On Windows many tools are .cmd files, which only start
// through a shell; so nothing a person or an agent typed is ever an argument here. Questions go in on stdin.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

const WINDOWS = process.platform === 'win32';
// Apps opened from the Dock or a menu get a short PATH, so the usual install folders are added.
const EXTRA = WINDOWS
  ? [process.env.APPDATA && path.join(process.env.APPDATA, 'npm'), path.join(os.homedir(), '.local', 'bin')]
  : ['/opt/homebrew/bin', '/usr/local/bin', path.join(os.homedir(), '.local/bin'), path.join(os.homedir(), '.npm-global/bin'), path.join(os.homedir(), '.claude/local'), '/usr/bin', '/bin'];
const searchPath = () => [...(process.env.PATH || process.env.Path || '').split(path.delimiter), ...EXTRA].filter(Boolean);

function find(name) {
  const ends = WINDOWS ? ['.exe', '.cmd', '.bat'] : [''];
  for (const dir of searchPath()) for (const end of ends) {
    const file = path.join(dir, name + end);
    try { fs.accessSync(file, WINDOWS ? fs.constants.F_OK : fs.constants.X_OK); if (fs.statSync(file).isFile()) return file; } catch {}
  }
  return null;
}
const SAFE = /^[\w@%+=:,./\\*() -]*$/; // what an argument may hold when a Windows shell has to read it
function start(file, args, { cwd, env = {} } = {}) {
  const shell = WINDOWS && /\.(cmd|bat)$/i.test(file);
  if (shell && args.some(a => !SAFE.test(a) || a.includes('%'))) throw new Error('That cannot be passed safely on Windows');
  return spawn(shell ? `"${file}"` : file, shell ? args.map(a => `"${a}"`) : args, { cwd, shell, windowsHide: true, env: { ...process.env, PATH: searchPath().join(path.delimiter), ...env }, stdio: ['pipe', 'pipe', 'pipe'] });
}
// On Windows, stopping a shell leaves what it started running, so the whole family is stopped.
function stop(child) {
  if (!child || child.exitCode !== null) return;
  if (WINDOWS && child.pid) {
    const plain = () => { if (child.exitCode === null) child.kill(); }; // if that fails, at least the program itself stops
    spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' }).on('error', plain).on('close', code => { if (code) plain(); });
  }
  else child.kill('SIGTERM');
}
module.exports = { find, start, stop, WINDOWS };
