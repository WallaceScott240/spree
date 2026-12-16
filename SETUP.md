# Setting up spree

For a person, or for a coding agent doing it for them. Each step says how to check that it worked.

## 1. Install

1. Node 20 or newer. Check: `node --version`. Get it from https://nodejs.org.
2. In the spree folder: `npm run setup`. It is safe to run again at any time.
3. Open it: `spree` in a new terminal, or `npm start` in this folder.

Check: the window opens on **Overview** with a card called *Welcome to spree*.

| If | Then |
|---|---|
| npm may not add the `spree` command | Use `npm start`, or allow npm to write to its global folder |
| the download of Electron fails | Check the connection or proxy, then run `npm run setup` again |
| Linux says the sandbox is not set up right | Run `sudo chown root node_modules/electron/dist/chrome-sandbox && sudo chmod 4755 node_modules/electron/dist/chrome-sandbox` |
| Linux says a library is missing | On Debian or Ubuntu: `sudo apt install libgtk-3-0 libnss3 libgbm1 libasound2`. On Ubuntu 24.04 and newer the names end in `t64` |
| there is no 3D | The graphics driver does not allow it. The flat view has everything the 3D one has |

## 2. Your vault

The vault is the folder with your notes, tasks and maps. It starts as `spree-vault` in your home folder, with one note in it. To use another folder, press **Use another** on the Overview. `spree vault` prints where it is.

Anything in it that ends in `.md` is a note. An existing notes folder works as it is.

| In a note | Means |
|---|---|
| `- [ ] Call the bank` | a task |
| `- [ ] (P1) Call the bank` | with a priority, P0 (now) to P3 (later) |
| `- [ ] You: sign the form, due 18 Dec` | waits for you, with a date; shows on the Overview |
| `<!-- spree-goal: New website · start 2027-01-04 · due 2027-01-29 -->` | the whole list has a name and a deadline |
| `<!-- spree-goal: off -->` | the checkboxes in this note are not tasks |

Two optional notes fill cards on the Overview, one line each: `SHIPPED.md` and `DECISIONS.md`, as `- **2027-01-31** · what happened`.

## 3. Agents (optional)

Any one is enough. spree finds them by itself the next time it opens. Sign in to each in a terminal first.

| Agent | Install | Check |
|---|---|---|
| Claude Code | https://code.claude.com | `claude --version` |
| Codex | `npm install -g @openai/codex` | `codex --version` |
| Local, free and private | https://ollama.com, then `ollama pull qwen3:8b` | `ollama list` |

## 4. A first project

In **Map**, choose a code folder and press **Draw the map**. Then, if you like, choose an agent in the side chat and press **Describe**. That takes a few minutes and uses that agent's plan. Both 3D and 2D show the same map; spree remembers which one you prefer.

## 5. Let your agents use spree too (optional)

This gives an agent your tasks, notes and maps as tools. Put in the real path to this folder.

```
claude mcp add --scope user spree -- node /path/to/spree/mcp/spree-mcp.js
codex mcp add spree --env SPREE_BY=codex -- node /path/to/spree/mcp/spree-mcp.js
```

Any other MCP app: run `node /path/to/spree/mcp/spree-mcp.js` over stdio.

So that Claude Code knows your open tasks from the start, add this to `~/.claude/settings.json`. It stays silent outside your vault and your projects.

```json
{ "hooks": { "SessionStart": [{ "hooks": [{ "type": "command", "command": "spree brief --hook" }] }] } }
```

Without MCP, the command line does the same: `spree help`.

## 6. Backups (optional)

Make the vault a git repository with a **private** remote called `origin`:

```
cd ~/spree-vault
git init
git add -A
git commit -m "First backup"
git remote add origin <your private repository>
git push -u origin HEAD
```

From then on the Overview reminds you when something has gone unsaved for three days. It shows exactly what would be saved, refuses anything that looks like a key or a password, and does nothing until you press the button.

## Update or remove

Update: `git pull`, then `npm install`. Remove: `npm rm -g spree`, then delete this folder and `.spree` in your home folder. Your vault is yours, and is never deleted.
