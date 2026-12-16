// Runs every tests/*.test.* file. Settings go to a throwaway folder, so a test can never touch your own vault.
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const dir = path.join(__dirname, '../tests'), home = fs.mkdtempSync(path.join(os.tmpdir(), 'spree-home-'));
const files = fs.readdirSync(dir).filter(f => /\.test\.m?js$/.test(f)).map(f => path.join(dir, f));
const env = { ...process.env, SPREE_HOME: home, SPREE_ROOT: path.join(home, 'vault') };
for (const key of Object.keys(env)) if (key === 'CLAUDECODE' || key === 'SPREE_BY' || key.startsWith('CODEX_')) delete env[key];
const r = spawnSync(process.execPath, ['--test', '--test-timeout=60000', ...process.argv.slice(2), ...files], { stdio: 'inherit', env });
fs.rmSync(home, { recursive: true, force: true });
process.exitCode = r.status ?? 1;
