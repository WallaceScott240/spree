// Backup: only what you saw, once, never with a key in it, and honest when GitHub did not get it. Uses throwaway repos.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { Backup } = require('../lib/backup');

function setup(t, branch = 'work') {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'spree-backup-')));
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  const root = path.join(base, 'vault'), remote = path.join(base, 'remote.git');
  const git = (...a) => execFileSync('git', a, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  execFileSync('git', ['init', '-q', '--bare', remote]);
  fs.mkdirSync(root); git('init', '-q', '-b', branch);
  git('config', 'user.name', 'Test'); git('config', 'user.email', 'test@example.com'); git('config', 'commit.gpgsign', 'false');
  git('remote', 'add', 'origin', remote);
  const write = (f, s) => { fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true }); fs.writeFileSync(path.join(root, f), s); };
  write('notes/a.md', 'one\n'); write('old.md', 'old\n'); git('add', '-A'); git('commit', '-qm', 'start'); git('push', '-q', 'origin', branch);
  return { root, remote, git, write, backup: new Backup({ root }), onRemote: b => execFileSync('git', ['--git-dir', remote, 'rev-parse', b], { encoding: 'utf8' }).trim() };
}

test('status says how old the last backup is and only asks when something is unsaved', async t => {
  const { root, write, backup } = setup(t);
  assert.equal((await backup.status()).due, false);
  write('new.md', 'x');
  assert.deepEqual((({ changed, days, due }) => ({ changed, days, due }))(await backup.status()), { changed: 1, days: 0, due: false });
  const later = await new Backup({ root, clock: () => Date.now() + 5 * 86400000 }).status();
  assert.equal(later.days, 5); assert.equal(later.due, true);
});
test('preview changes nothing; run saves new, changed and removed files with odd names', async t => {
  const { root, git, write, backup, onRemote } = setup(t);
  write('notes/a.md', 'two\n'); write('x/y/with space [1] é.md', 'new'); const odd = process.platform === 'win32' ? '!odd (top).md' : ':(top)odd.md'; write(odd, 'odd'); fs.rmSync(path.join(root, 'old.md'));
  const before = git('status', '--porcelain');
  const p = await backup.preview();
  assert.equal(git('status', '--porcelain'), before);
  assert.equal(p.files, 4); assert.equal(p.blocked, false);
  const r = await backup.run(p.token);
  assert.equal(r.ok, true); assert.equal(git('status', '--porcelain'), '');
  assert.equal(onRemote('work'), git('rev-parse', 'HEAD'));
  await assert.rejects(backup.run(p.token), /Review the backup first/); // one tap, one backup
});
test('a file that changed after the preview is not saved', async t => {
  const { git, write, backup } = setup(t);
  write('notes/a.md', 'seen'); const p = await backup.preview(), head = git('rev-parse', 'HEAD');
  write('notes/a.md', 'not seen');
  await assert.rejects(backup.run(p.token), /notes\/a\.md changed since you looked/);
  assert.equal(git('rev-parse', 'HEAD'), head);
  await assert.rejects(backup.run('made-up'), /Review the backup first/);
});
test('files that appear after the preview stay out, and spree\'s own records may move on', async t => {
  const { git, write, backup } = setup(t);
  write('notes/a.md', 'seen'); write('.spree/log.jsonl', '1\n');
  const p = await backup.preview();
  write('later.md', 'later'); write('.spree/log.jsonl', '1\n2\n');
  assert.equal((await backup.run(p.token)).ok, true);
  assert.equal(git('status', '--porcelain'), '?? later.md');
});
test('a key or a file over GitHub\'s limit blocks the backup, and the key is never shown', async t => {
  const { root, write, backup } = setup(t);
  const key = ['sk', 'live', 'a1b2c3d4e5f6g7h8'].join('_');
  write('keys.md', `fine\nstripe ${key}\n`);
  const p = await backup.preview();
  assert.equal(p.token, null); assert.deepEqual(p.secrets, [{ path: 'keys.md', line: 2, kind: 'Stripe key' }]);
  assert.ok(!JSON.stringify(p).includes(key));
  fs.rmSync(path.join(root, 'keys.md'));
  fs.closeSync(fs.openSync(path.join(root, 'big.bin'), 'w')); fs.truncateSync(path.join(root, 'big.bin'), 100 * 1024 * 1024);
  const big = await backup.preview();
  assert.equal(big.token, null); assert.equal(big.tooBig[0].path, 'big.bin');
});
test('backup is off, not broken, without git or without a place to send it', async t => {
  const { root, git } = setup(t);
  git('remote', 'remove', 'origin'); assert.deepEqual(await new Backup({ root }).status(), { off: true });
  fs.rmSync(path.join(root, '.git'), { recursive: true, force: true }); assert.deepEqual(await new Backup({ root }).status(), { off: true });
});
test('Windows line endings are saved exactly as they were shown', async t => {
  const { git, write, backup } = setup(t);
  git('config', 'core.autocrlf', 'true'); write('win.md', 'a\r\nb\r\n');
  const p = await backup.preview(); assert.equal((await backup.run(p.token)).ok, true);
  assert.equal(git('cat-file', '-s', 'HEAD:win.md'), '6');
});
test('when GitHub cannot be reached it says so, and the next backup sends the saved commit', async t => {
  const { git, write, backup, remote, onRemote } = setup(t);
  write('n.md', 'n'); git('remote', 'set-url', 'origin', remote + '-missing');
  let p = await backup.preview(); const r = await backup.run(p.token);
  assert.equal(r.ok, false); assert.match(r.message, /Saved on this computer .* but not on GitHub/);
  git('remote', 'set-url', 'origin', remote);
  p = await backup.preview(); assert.equal(p.files, 0); assert.equal(p.unpushed, 1);
  assert.equal((await backup.run(p.token)).ok, true); assert.equal(onRemote('work'), git('rev-parse', 'HEAD'));
});
