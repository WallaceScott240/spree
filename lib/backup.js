// Backs the vault up to its private GitHub repo. Three steps, so nothing leaves this computer unseen: status() says how old
// the last backup is, preview() lists exactly what would be saved, run() saves that list once, after your press.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFile } = require('node:child_process');
const { scan } = require('./secrets');

const LOCAL_MS = 15000, PUSH_MS = 600000;
const BIG = 50 * 1024 * 1024, TOO_BIG = 100 * 1024 * 1024; // GitHub warns at 50 MB and refuses 100 MB
const OWN = /^\.spree\//; // spree's own records change by themselves while you read the preview
const STALE_DAYS = 3;

class Backup {
  constructor({ root, clock = Date.now }) { Object.assign(this, { root, clock }); this.ready = null; this.busy = false; }

  git(args, { input, timeout = LOCAL_MS } = {}) {
    return new Promise((resolve, reject) => {
      // Windows' git may rewrite line endings; files are saved exactly as they were shown.
      const env = { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_LITERAL_PATHSPECS: '1' };
      const child = execFile('git', ['-C', this.root, '-c', 'core.autocrlf=false', '-c', 'core.safecrlf=false', ...args], { env, timeout, windowsHide: true, maxBuffer: 64 * 1024 * 1024, encoding: 'utf8' }, (err, out, stderr) => {
        if (!err) return resolve(out);
        reject(new Error(err.killed ? `git ${args[0]} took too long` : String(stderr || err.message).trim().split('\n').at(-1)));
      });
      child.stdin.on('error', () => {}); // git may finish before it has read everything
      child.stdin.end(input || '');
    });
  }
  async branch() { return (await this.git(['branch', '--show-current'])).trim(); }
  async unpushed() { return Number(await this.git(['rev-list', '--count', 'HEAD', '--not', '--remotes=origin'])); }
  async changes() {
    const out = await this.git(['status', '--porcelain=v1', '-z', '-uall', '--no-renames']);
    return out.split('\0').filter(Boolean).map(l => l.slice(3));
  }

  async status() {
    if (!fs.existsSync(path.join(this.root, '.git'))) return { off: true }; // backup is optional: SETUP.md says how to turn it on
    try {
      if (!(await this.git(['remote'])).split('\n').includes('origin')) return { off: true };
      const [branch, unpushed, files] = await Promise.all([this.branch(), this.unpushed(), this.changes()]);
      const last = Number(await this.git(['log', '-1', `--skip=${unpushed}`, '--format=%ct', 'HEAD'])) * 1000 || null; // none yet: never backed up
      const days = last ? Math.floor((this.clock() - last) / 86400000) : null;
      const pending = files.length + unpushed > 0;
      return { branch, unpushed, changed: files.length, last, days, due: pending && (days === null || days >= STALE_DAYS) };
    } catch (e) { return { error: `Backup could not be checked: ${e.message}` }; }
  }

  // One file as it is now: git's own id for its content, so what is staged can be compared with what was shown.
  read(file) {
    if (file.endsWith('/')) return { path: file, skip: 'its own git repository' };
    const full = path.join(this.root, file);
    let stat; try { stat = fs.lstatSync(full); } catch { return { path: file, gone: true, size: 0, id: 'gone', secrets: [] }; }
    if (!stat.isFile() && !stat.isSymbolicLink()) return { path: file, skip: 'not a normal file' };
    if (stat.size >= TOO_BIG) return { path: file, size: stat.size, tooBig: true, id: 'big', secrets: [] };
    const data = stat.isSymbolicLink() ? Buffer.from(fs.readlinkSync(full)) : fs.readFileSync(full);
    const id = crypto.createHash('sha1').update(`blob ${data.length}\0`).update(data).digest('hex');
    return { path: file, size: data.length, id, secrets: scan(data) };
  }

  async preview() {
    this.ready = null;
    const [branch, unpushed, names, remote] = await Promise.all([this.branch(), this.unpushed(), this.changes(), this.git(['remote', 'get-url', 'origin'])]);
    if (!branch) throw new Error('The vault is not on a branch, so there is nowhere to back up to');
    const all = names.map(n => this.read(n));
    const files = all.filter(f => !f.skip);
    const folders = new Map();
    for (const f of files) {
      const folder = f.path.includes('/') ? f.path.split('/').slice(0, 2 - (f.path.split('/').length < 3)).join('/') : 'Top level';
      const row = folders.get(folder) || { folder, files: 0, size: 0, removed: 0 };
      row.files++; row.size += f.size; row.removed += f.gone ? 1 : 0;
      folders.set(folder, row);
    }
    const secrets = files.flatMap(f => f.secrets.map(s => ({ path: f.path, ...s })));
    const tooBig = files.filter(f => f.tooBig).map(f => ({ path: f.path, size: f.size }));
    const blocked = secrets.length > 0 || tooBig.length > 0;
    const target = branch;
    const token = crypto.randomUUID();
    if (!blocked && (files.length || unpushed)) this.ready = { token, branch, target, files };
    return {
      token: this.ready ? token : null, target, unpushed, secrets, tooBig, blocked,
      remote: remote.trim().replace(/\/\/[^/@]*@/, '//'), // never show a name or password kept in the address
      files: files.length, size: files.reduce((n, f) => n + f.size, 0),
      folders: [...folders.values()].sort((a, b) => b.size - a.size),
      big: files.filter(f => f.size >= BIG && !f.tooBig).map(f => ({ path: f.path, size: f.size })),
      skipped: all.filter(f => f.skip).map(f => ({ path: f.path, why: f.skip })),
    };
  }

  async run(token) {
    const plan = this.ready;
    if (!plan || !token || plan.token !== token) throw new Error('Review the backup first');
    if (this.busy) throw new Error('A backup is already running');
    this.ready = null; this.busy = true; // the approval works once, whatever happens next
    try { return await this.save(plan); } finally { this.busy = false; }
  }
  async save({ branch, target, files }) {
    if (await this.branch() !== branch) throw new Error('The branch changed since you looked. Review again');
    const now = files.map(f => this.read(f.path));
    const changed = now.find((f, i) => f.id !== files[i].id && !OWN.test(f.path));
    if (changed) throw new Error(`${changed.path} changed since you looked. Review again`);
    if (now.some(f => f.secrets?.length || f.tooBig || f.skip)) throw new Error('A file is no longer safe to back up. Review again');
    if (now.length) {
      const input = now.map(f => f.path).join('\0');
      const list = ['--pathspec-from-file=-', '--pathspec-file-nul'];
      await this.git(['add', '-A', ...list], { input, timeout: 60000 });
      // An agent may have saved a file in between: compare what git took with what you saw.
      const staged = new Map((await this.git(['ls-files', '-s', '-z'])).split('\0').filter(Boolean).map(l => [l.slice(l.indexOf('\t') + 1), l.split(' ')[1]]));
      const wrong = now.find(f => !OWN.test(f.path) && (f.gone ? staged.has(f.path) : staged.get(f.path) !== f.id));
      if (wrong) { await this.git(['reset', '-q', ...list], { input }); throw new Error(`${wrong.path} changed since you looked. Review again`); }
      await this.git(['commit', '-q', '-m', 'Vault: back up changes', ...['--only', ...list]], { input, timeout: 60000 });
    }
    const commit = (await this.git(['rev-parse', '--short', 'HEAD'])).trim();
    try { await this.git(['push', '-u', 'origin', `HEAD:refs/heads/${target}`], { timeout: PUSH_MS }); }
    catch (e) { return { ok: false, commit, branch: target, files: now.length, message: `Saved on this computer (${commit}), but not on GitHub: ${e.message}` }; }
    return { ok: true, commit, branch: target, files: now.length, message: `Backed up ${now.length} file${now.length === 1 ? '' : 's'} to ${target} (${commit})` };
  }
}
module.exports = { Backup, STALE_DAYS };
