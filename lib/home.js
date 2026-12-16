// Where spree keeps things on this computer. The app, the command line and the MCP connector all ask here, so they always
// agree on the vault. SPREE_ROOT (a vault) and SPREE_HOME (settings) override it, which is how the tests stay separate.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const home = () => process.env.SPREE_HOME || path.join(os.homedir(), '.spree');
const configFile = () => path.join(home(), 'config.json');
function readJson(file, fallback) { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; } }
function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const next = `${file}.${process.pid}.new`;
  fs.writeFileSync(next, JSON.stringify(value, null, 1) + '\n');
  fs.renameSync(next, file); // never half a file, even if the power goes
}
const config = () => readJson(configFile(), {});
const saveConfig = change => writeJson(configFile(), { ...config(), ...change });

const START = `# Start here

This folder is your spree vault. It is yours: plain files you can open anywhere.

- **Write a list.** Any line like \`- [ ] something\` in a note here becomes a task in spree.
- **Set how urgent it is.** Start the text with (P0), (P1), (P2) or (P3).
- **Give a list a deadline.** Put \`<!-- spree-goal: My goal · due 2027-01-31 -->\` in the note.
- **Mark what waits for you.** Start a task with \`You:\` and it shows up on the Overview.
- **Map a project.** Open Map in the sidebar and add any code folder.

Delete this note whenever you like. SETUP.md in the spree folder has everything else.
`;
const defaultVault = () => path.join(os.homedir(), 'spree-vault');
// The vault, made on first use with one note that says what to do. An existing folder is used as it is.
function vaultRoot() {
  const root = path.resolve(process.env.SPREE_ROOT || config().vault || defaultVault());
  if (!fs.existsSync(root)) { fs.mkdirSync(root, { recursive: true }); fs.writeFileSync(path.join(root, 'Start here.md'), START); }
  return fs.realpathSync(root);
}
module.exports = { home, config, saveConfig, readJson, writeJson, vaultRoot, defaultVault };
