// Asks Claude Code, Codex or a local model (Ollama) a question about a project. Read-only, always: they may look at files,
// never change them or run anything. Answers come live where the agent can do that.
const path = require('node:path');
const { StringDecoder } = require('node:string_decoder');
const { find, start, stop } = require('./run');

const LOCAL_AGENT = path.join(__dirname, 'local-agent.mjs');
const AGENTS = { claude: 'Claude Code', codex: 'Codex', local: 'Local model' };
const MINUTE = 60000;
const SECRETS = 'Never open files that hold secrets, such as .env files, keys or certificates.';

// What an agent is doing, in a few plain words.
function doing(tool, input = {}) {
  const file = String(input.file_path || input.path || '').split(/[\\/]/).pop();
  if (tool === 'Read') return file ? `Reading ${file}` : 'Reading the code';
  if (tool === 'Grep') return input.pattern ? `Searching for “${String(input.pattern).slice(0, 40)}”` : 'Searching the code';
  if (tool === 'Glob') return 'Looking through the folders';
  return 'Working';
}
// Reads the JSON lines Claude Code and the local agent write, one event per line, in pieces of any size.
function eventReader(onEvent) {
  let rest = '', text = '', result = null;
  const letters = new StringDecoder('utf8'); // a letter can be split between two pieces
  const take = line => {
    let e; try { e = JSON.parse(line); } catch { return; }
    if (e.type === 'result') result = e;
    else if (e.type === 'assistant') for (const part of e.message?.content || []) { if (part.type === 'tool_use') onEvent({ status: doing(part.name, part.input) }); }
    else if (e.type === 'stream_event' && e.event?.type === 'message_start') text = ''; // what it said before using a tool is not the answer
    else if (e.type === 'stream_event' && e.event?.delta?.type === 'text_delta') { text += e.event.delta.text; onEvent({ text }); }
  };
  return {
    read(piece) { rest += typeof piece === 'string' ? piece : letters.write(piece); const lines = rest.split('\n'); rest = lines.pop(); lines.filter(Boolean).forEach(take); },
    result() { if (rest.trim()) take(rest); rest = ''; if (!result) throw new Error('no answer'); return result; },
  };
}

class Agents {
  constructor({ finder = find, starter = start } = {}) { this.find = finder; this.start = starter; this.jobs = new Map(); this.sessions = {}; }

  // Which agents are on this computer. Ollama is asked; the others are looked up.
  async installed() {
    const host = (process.env.OLLAMA_HOST || '127.0.0.1:11434').replace(/^https?:\/\//, '');
    let local = false;
    try { local = ((await (await fetch(`http://${host}/api/tags`, { signal: AbortSignal.timeout(1500) })).json()).models || []).length > 0; } catch {}
    return { claude: Boolean(this.find('claude')), codex: Boolean(this.find('codex')), local };
  }
  command(engine, session) {
    if (engine === 'local') return [process.execPath, [LOCAL_AGENT, '-p', '--output-format', 'stream-json', ...(session ? ['--resume', session] : [])], { ELECTRON_RUN_AS_NODE: '1' }]; // inside the app this program is Electron: run the script, not a second app
    const file = this.find(engine);
    if (!file) throw new Error(`${AGENTS[engine]} is not installed on this computer. SETUP.md says how to add it.`);
    if (engine === 'codex') return [file, ['exec', '-s', 'read-only', '--skip-git-repo-check', '-']];
    return [file, ['-p', '--output-format', 'stream-json', '--verbose', '--include-partial-messages', '--allowedTools', 'Read,Grep,Glob', '--disallowedTools', 'Edit,Write,NotebookEdit,Bash,WebFetch,WebSearch,Read(**/.env*)', ...(session ? ['--resume', session] : [])]];
  }
  // `topic` keeps one conversation per agent and project; leave it out for a one-off job.
  ask({ engine, root, system, question, job, topic = null, onEvent = () => {}, timeout = 10 * MINUTE }) {
    if (!Object.hasOwn(AGENTS, engine)) return Promise.reject(new Error('Unknown agent'));
    const key = topic && `${engine}:${topic}`, known = key && this.sessions[key], session = /^[\w-]{4,80}$/.test(known || '') ? known : null;
    return new Promise((resolve, reject) => {
      let child;
      try { const [file, args, env] = this.command(engine, session); child = this.start(file, args, { cwd: root, env }); } catch (e) { reject(e); return; }
      if (job) this.jobs.set(job, child);
      const who = AGENTS[engine], events = engine === 'codex' ? null : eventReader(onEvent), timer = setTimeout(() => { late = true; stop(child); }, timeout);
      let out = '', err = '', late = false;
      child.stdout.on('data', d => { if (events) events.read(d); else out += d; });
      child.stderr.on('data', d => { err = (err + d).slice(-4000); });
      const end = () => { clearTimeout(timer); if (job) this.jobs.delete(job); };
      child.on('error', e => { end(); reject(new Error(`${who} could not start: ${e.message}`)); });
      child.on('close', code => {
        const stopped = child.stopped; end();
        if (late) return reject(new Error(`${who} took longer than ${Math.round(timeout / MINUTE)} minutes, so it was stopped`));
        if (stopped) return reject(new Error('Stopped.'));
        const why = () => err.trim().split('\n').filter(l => /error|limit|login|auth/i.test(l)).at(-1) || err.trim().split('\n').at(-1) || 'no answer';
        if (!events) return code === 0 && out.trim() ? resolve(out.trim()) : reject(new Error(`${who} failed: ${why()}`));
        try {
          const r = events.result();
          if (key && r.session_id) this.sessions[key] = r.session_id;
          if (r.is_error) reject(new Error(String(r.result || `${who} failed`))); else resolve(String(r.result || '').trim());
        } catch { reject(new Error(`${who} failed: ${why()}`)); }
      });
      child.stdin.on('error', () => {}); // it may have ended before reading everything
      child.stdin.end(`${system ? `${system} ${SECRETS}\n\n` : ''}${question}`);
    });
  }
  stop(job) { const child = this.jobs.get(job); if (child) { child.stopped = true; stop(child); } return Boolean(child); }
  forget(topic, engine) { for (const key of Object.keys(this.sessions)) if (key === `${engine}:${topic}` || (!engine && key.endsWith(`:${topic}`))) delete this.sessions[key]; }
}
module.exports = { Agents, AGENTS, eventReader };
