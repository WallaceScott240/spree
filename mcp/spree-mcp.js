#!/usr/bin/env node
// spree for any agent that speaks MCP: your tasks, your notes, and maps of your projects. Reading is free; adding and ticking
// tasks is recorded with the agent's name; map_suggest, map_add_flow and map_delete_flow change nothing until you accept them in the app.
const { vaultRoot } = require('../lib/home');
const vault = require('../lib/vault');
const tasks = require('../lib/tasks');
const priorities = require('../lib/priorities');
const { Maps, say } = require('../lib/map');
const { handler, serve } = require('./stdio');

const root = vaultRoot(), maps = new Maps({ vault: root });
const by = ['claude', 'codex', 'local'].includes(process.env.SPREE_BY) ? process.env.SPREE_BY : process.env.CLAUDECODE ? 'claude' : 'local';
const open = () => tasks.current(root).filter(t => !t.done && !t.goal.off);
const row = t => `${t.id}  ${priorities.label(t.priority) || '--'}  ${t.text}  [${t.file}]`;
const project = { type: 'string', description: 'Project id, from spree_overview. May be left out when there is only one.' };
const pick = a => { if (a.project) return maps.project(a.project).id; const list = maps.projects(); if (list.length === 1) return list[0].id; throw new Error(list.length ? `Which project? ${list.map(p => p.id).join(', ')}` : 'No projects yet. Add one in spree, or: spree projects add <folder>'); };

const TOOLS = {
  spree_overview: { description: 'Start here: open tasks by list, and the projects that can be explored with the map tools.', schema: {}, read: true, run: () => { const r = tasks.report(root), urgent = open().sort((a, b) => priorities.rank(a.priority) - priorities.rank(b.priority)).slice(0, 10); return `${open().length} open tasks.\nLists: ${r.goals.filter(g => g.done < g.total).map(g => `${g.name} (${g.done} of ${g.total} done${g.due ? `, due ${g.due}` : ''}, ${g.file})`).join('; ') || 'none open'}\nMost urgent:\n${urgent.map(row).join('\n') || 'nothing'}\nProjects: ${maps.projects().map(p => `${p.id}${p.mapped ? '' : ' (not mapped yet)'}`).join(', ') || 'none yet'}`; } },
  spree_tasks: { description: 'Open tasks, all or those matching words.', schema: { words: { type: 'string' } }, read: true, run: a => { const q = String(a.words || '').toLowerCase().split(/\s+/).filter(Boolean); return open().filter(t => q.every(w => `${t.text} ${t.file}`.toLowerCase().includes(w))).slice(0, 60).map(row).join('\n') || 'No open tasks match.'; } },
  spree_add_task: { description: 'Add a task to a list (a .md note in the vault).', schema: { text: { type: 'string' }, file: { type: 'string', description: 'For example lists/work.md' }, priority: { type: 'integer', minimum: 0, maximum: 3, description: '0 is most urgent' } }, required: ['text', 'file'], run: a => { const p = priorities.parse(a.priority === undefined ? null : String(a.priority)); tasks.addTask(root, String(a.text).trim(), a.file, p, by); return `Added to ${a.file}: ${priorities.tag(p)}${String(a.text).trim()}`; } },
  spree_complete_task: { description: 'Tick a task you finished, by its id or words from it.', schema: { task: { type: 'string' } }, required: ['task'], run: a => { const t = tasks.setDone(root, String(a.task), true, by); return `Done: ${t.text} (${t.id})`; } },
  spree_search: { description: 'Search the notes in the vault.', schema: { words: { type: 'string' } }, required: ['words'], read: true, run: a => vault.search(root, String(a.words)).slice(0, 12).map(h => `${h.file}: ${h.snippet}`).join('\n') || 'Nothing found.' },
  spree_read_note: { description: 'Read a note by its path.', schema: { path: { type: 'string' } }, required: ['path'], read: true, run: a => { const t = vault.readText(root, String(a.path)).content; return t.length > 12000 ? `${t.slice(0, 12000)}\n… (cut)` : t; } },
  map_overview: { description: 'How a project is built: every floor, box and request. Boxes have ids in [brackets].', schema: { project }, read: true, run: a => say.overview(maps.load(pick(a))) },
  map_find: { description: 'Find boxes, lines and requests by words, function or file name. Gives ids and path:line.', schema: { project, words: { type: 'string' } }, required: ['words'], read: true, run: a => say.find(maps.find(pick(a), a.words)) },
  map_trace: { description: 'Follow one request step by step, with the code behind each step.', schema: { project, request: { type: 'string', description: 'A request id from map_overview' } }, required: ['request'], read: true, run: a => say.trace(maps.trace(pick(a), a.request)) },
  map_impact: { description: 'What breaks if this box changes: who uses it, what it uses, and which requests to test.', schema: { project, box: { type: 'string' } }, required: ['box'], read: true, run: a => say.impact(maps.impact(pick(a), a.box)) },
  map_check: { description: 'Is every box and line still true? Checks the map against the files.', schema: { project }, read: true, run: a => say.check(maps.check(pick(a))) },
  map_suggest: { description: 'Suggest clearer or corrected words for a box or line, with proof from the code. The owner accepts or dismisses it.', schema: { project, item: { type: 'string', description: 'Box or line id' }, field: { type: 'string', enum: ['name', 'does', 'fails', 'what'] }, text: { type: 'string', description: 'One plain line' }, proof: { type: 'array', items: { type: 'object', properties: { path: { type: 'string' }, find: { type: 'string', description: 'Exact text on one line of that file' } }, required: ['path', 'find'], additionalProperties: false } } }, required: ['item', 'field', 'text', 'proof'], run: a => `Saved as suggestion ${maps.suggest(pick(a), { ...a, by }).id}. It waits in spree until the owner decides.` },
  map_add_flow: {
    description: 'Make a new request (or change one: same id) that follows one real action along lines on the map. A missing line may be added with proof from the code. It waits until the owner adds it in spree.',
    schema: {
      project,
      flow: { type: 'object', properties: { id: { type: 'string' }, name: { type: 'string' }, example: { type: 'string', description: 'A real example, in the words a person would use' }, steps: { type: 'array', items: { type: 'object', properties: { edge: { type: 'string', description: 'A line id, from>to' }, says: { type: 'string' }, back: { type: 'boolean', description: 'A reply along the same line' }, when: { type: 'string', description: 'Another way starts here' } }, required: ['edge', 'says'] } } }, required: ['name', 'example', 'steps'] },
      lines: { type: 'array', items: { type: 'object', properties: { from: { type: 'string' }, to: { type: 'string' }, kind: { type: 'string', enum: ['import', 'call', 'stream', 'data', 'event'] }, what: { type: 'string' }, proof: { type: 'array', items: { type: 'object', properties: { path: { type: 'string' }, find: { type: 'string' } }, required: ['path', 'find'] } } }, required: ['from', 'to', 'kind', 'what', 'proof'] } },
    },
    required: ['flow'],
    run: a => { const s = maps.proposeFlow(pick(a), { ...a, by }); return `Saved as suggestion ${s.id}: ${s.before ? 'change' : 'new'} request “${s.flow.name}”, ${s.flow.steps.length} steps. It waits in spree until the owner decides.`; },
  },
  map_delete_flow: { description: 'Ask to delete a request the owner no longer wants. It waits for their press in spree.', schema: { project, request: { type: 'string', description: 'A request id from map_overview' } }, required: ['request'], run: a => { const s = maps.proposeDelete(pick(a), { flow: a.request, by }); return `Saved as suggestion ${s.id}: delete “${s.flow.name}”. The owner confirms it in spree.`; } },
};
const handle = handler({ name: 'spree', instructions: 'The user\'s tasks, notes and project maps. Call spree_overview first. When you finish a task that is on the list, call spree_complete_task.', tools: TOOLS });
if (require.main === module) serve(handle);
module.exports = { handle, TOOLS };
