// The `spree` command: the same tasks and maps as the app, for people and for agents that work in a terminal.
const fs = require('node:fs');
const path = require('node:path');
const { vaultRoot } = require('./home');
const tasks = require('./tasks');
const priorities = require('./priorities');
const { Maps, say } = require('./map');

const HELP = `spree                     open the app
spree brief               open tasks by list, for an agent to read
spree tasks [--all]       every open task
spree done <id or words>  tick a task       spree undo <id or words>  reopen it
spree add "<text>" --to <file.md> [--priority 0|1|2|3]
spree sync                record edits made to the files directly
spree log                 recent activity
spree projects            your projects       spree projects add <folder>
spree map [overview | find <words> | trace <request> | impact <box> | check | scan] [--project <id>] [--json]
spree setup               check this computer and connect your agents
spree vault               where your notes and tasks are

Add --by claude|codex|local|you to say who did something. Agents are recognised by themselves.`;

async function run(argv, print = console.log) {
  const args = [...argv], command = args.shift(), root = vaultRoot();
  const flag = name => { const i = args.indexOf(name); return i < 0 ? null : args.splice(i, 2)[1] ?? null; }, has = name => { const i = args.indexOf(name); return i >= 0 && Boolean(args.splice(i, 1)); };
  const who = () => { const by = flag('--by') || process.env.SPREE_BY; if (by) { if (!tasks.AGENTS.includes(by.toLowerCase())) throw new Error(`--by is one of ${tasks.AGENTS.join(', ')}`); return by.toLowerCase(); } return process.env.CLAUDECODE ? 'claude' : Object.keys(process.env).some(k => k.startsWith('CODEX_')) ? 'codex' : 'you'; };
  const row = t => `  ${t.id}  ${priorities.label(t.priority) || '--'}  ${t.text}`;
  if (command === 'vault') return print(root);
  if (command === 'brief') {
    // --hook: what Claude Code's SessionStart hook runs. It says nothing unless you are in the vault or one of your projects.
    if (has('--hook')) { let cwd = process.cwd(); try { cwd = JSON.parse(fs.readFileSync(0, 'utf8') || '{}').cwd || cwd; } catch {} try { cwd = fs.realpathSync(cwd); } catch {} const inside = dir => { const r = path.relative(dir, cwd); return !r.startsWith('..') && !path.isAbsolute(r); }; if (![root, ...new Maps({ vault: root }).projects().map(p => p.root)].some(inside)) return; }
    const r = tasks.report(root), open = r.tasks.filter(t => !t.done && !t.goal.off), roots = priorities.roots(r.tasks), out = [`spree (${root}): ${open.length} open task${open.length === 1 ? '' : 's'}.`];
    for (const g of r.goals.filter(x => x.done < x.total)) { const list = open.filter(t => t.file === g.file).sort((a, b) => priorities.rank(roots.get(a).priority) - priorities.rank(roots.get(b).priority) || a.line - b.line); out.push(`\n## ${g.name}: ${g.done} of ${g.total} done${g.due ? `, due ${g.due}` : ''}  [${g.file}]`, ...list.slice(0, 20).map(row), ...(list.length > 20 ? [`  … ${list.length - 20} more: spree tasks`] : [])); }
    if (open.length) out.push('\nWhen you finish one, run `spree done <id>` right away. If you did only part of it, leave it open. New work: `spree add "<text>" --to <file.md> --priority 0|1|2|3`.');
    return print(out.join('\n'));
  }
  if (command === 'tasks') {
    const all = has('--all'), r = tasks.report(root), roots = priorities.roots(r.tasks); let file = '';
    for (const t of r.tasks.filter(x => !x.goal.off && (all || !x.done)).sort((a, b) => a.file.localeCompare(b.file) || Number(roots.get(a).done) - Number(roots.get(b).done) || priorities.rank(roots.get(a).priority) - priorities.rank(roots.get(b).priority) || a.line - b.line)) { if (t.file !== file) print(`\n${file = t.file}`); print(`${t.done ? '[x]' : '[ ]'}${row(t)}${t.doneBy ? `  (${t.doneBy})` : ''}`); }
    return;
  }
  if (command === 'done' || command === 'undo') { const by = who(), t = tasks.setDone(root, args.join(' '), command === 'done', by); return print(`${command === 'done' ? 'Done' : 'Reopened'}: ${t.text}  (${t.id}, by ${by})`); }
  if (command === 'add') {
    const to = flag('--to'), p = flag('--priority'), by = who(), text = args.join(' ').trim();
    if (!to || !text) throw new Error('Usage: spree add "<text>" --to <file.md> [--priority 0|1|2|3]');
    if (p !== null && !/^[0-3]$/.test(p)) throw new Error('Priority is 0, 1, 2 or 3');
    const priority = priorities.parse(p); tasks.addTask(root, text, to.split('\\').join('/'), priority, by); return print(`Added to ${to}: ${priorities.tag(priority)}${text}`);
  }
  if (command === 'sync') { const quiet = has('--quiet'), { events } = tasks.sync(root, who()); if (!quiet) print(`${events.length} change${events.length === 1 ? '' : 's'} recorded.`); return; }
  if (command === 'log') { for (const e of tasks.readLog(root).filter(x => !x.event.startsWith('baseline')).slice(-30)) print(`${e.t.slice(0, 16).replace('T', ' ')}  ${e.by.padEnd(6)} ${e.event.padEnd(9)} ${e.text}`); return; }
  if (command === 'projects') {
    const maps = new Maps({ vault: root });
    if (args[0] === 'add') { const p = maps.add(args.slice(1).join(' ') || '.'); return print(`Added ${p.name} (${p.id}). Draw its map: spree map scan --project ${p.id}`); }
    return print(maps.projects().map(p => `${p.id}  ${p.root}${p.exists ? '' : '  (missing)'}${p.mapped ? '' : '  (not mapped yet)'}`).join('\n') || 'No projects yet: spree projects add <folder>');
  }
  if (command === 'map') {
    const maps = new Maps({ vault: root }), json = has('--json'), list = maps.projects(), here = fs.realpathSync(process.cwd());
    const id = flag('--project') || list.find(p => { const r = path.relative(p.root, here); return !r.startsWith('..') && !path.isAbsolute(r); })?.id || (list.length === 1 ? list[0].id : null);
    if (!id) throw new Error(list.length ? `Which project? Add --project ${list.map(p => p.id).join(' | ')}` : 'No projects yet: spree projects add <folder>');
    const what = args.shift() || 'overview', rest = args.join(' '), steps = { overview: () => maps.load(id), find: () => maps.find(id, rest), trace: () => maps.trace(id, rest), impact: () => maps.impact(id, rest), check: () => maps.check(id), scan: () => maps.scan(id) };
    if (!Object.hasOwn(steps, what)) throw new Error(`spree map ${Object.keys(steps).join(' | ')}`);
    const result = steps[what](); print(json ? JSON.stringify(result, null, 1) : what === 'scan' ? `Drawn: ${result.nodes.length} boxes, ${result.edges.length} lines.` : say[what](result));
    return what === 'check' && result.broken.length ? 1 : 0;
  }
  print(HELP); return command && !['help', '--help', '-h'].includes(command) ? 1 : 0;
}
module.exports = { run, HELP };
