# For coding agents

You are setting up or changing spree for the person who owns this copy. With README.md and SETUP.md this is all you need to read before you start; the code explains the rest.

## Start

1. Follow SETUP.md, step by step, and check each step. Do not install an agent, sign in anywhere or change global settings without asking.
2. Ask what they want: which agents they use, where their notes are, and what they would like to see or lose. Then make it so. Their copy does not have to look like anyone else's.
3. Never put their notes, tasks, maps or paths into this repository. Those live in the vault.

## How it is put together

Electron, plain JavaScript, no framework, no build step. Edit a file and open the app again.

| Where | What |
|---|---|
| `main.js` | the window, and every call a page may make (`handle(...)`) |
| `preload.js` | the list of those calls: the only door between a page and the computer |
| `renderer/` | the pages. `core.js` first, `app.js` last; they share one set of top-level names. `map2d.js`, `map3d.js` and `map-look.js` are modules |
| `renderer/style.css` | colours and shapes, as variables at the top. `chat.css` and `map.css` go with their pages |
| `lib/home.js` | where the vault and the settings are |
| `lib/vault.js`, `lib/tasks.js`, `lib/today.js` | notes, tasks and who did what, the Today card |
| `lib/scan.js` | draws a map from code: files to boxes, imports to lines |
| `lib/map.js` | the map's rules, what an agent may change or propose (words, requests), the check against the files and Remap |
| `lib/notify.js`, `lib/notif-detail.js` | notifications and which are read; who made one and its local summary |
| `lib/agents.js`, `lib/run.js`, `lib/local-agent.mjs` | asking Claude Code, Codex and Ollama; starting programs on all three systems |
| `lib/cli.js`, `mcp/spree-mcp.js` | the same things for a terminal and for other agents |

Common changes:

- **Remove a page:** its button in `renderer/index.html`, its line in `nav()` in `sidebar.js`, its click in `app.js`, and its script.
- **Add a page:** the same four places. If it needs the computer, add a `handle` in `main.js` and a name in `preload.js`.
- **Change the look:** the variables at the top of `style.css`, once for dark and once for light.
- **Another language in maps:** its ending in `LANGUAGE`, its import line in `FIND`, and how that becomes a file in `resolver`, all in `lib/scan.js`.
- **Other floors or icons:** `FLOORS` in `lib/scan.js`, `ICONS` in `renderer/map-look.js` and in `lib/map.js`.

## Promises to keep

- **Agents only read.** They get a read-only set of tools. What a person types goes in on stdin, never as an argument.
- **A map is never made up.** Each box and line has a `ref`: a file and the text on one line of it. What cannot be proven is left out.
- **An agent proposes, a person decides.** New words, new requests and deleted requests wait in `.spree/map-suggestions.json` until someone presses Add, Delete or Dismiss.
- **Nothing leaves without a press.** Backups show what they will send first. Files that hold secrets are never read for a map or sent to an agent.
- **A page cannot touch the computer** except through `preload.js`. Text from files and agents is escaped before it is shown.
- **It works on macOS, Windows and Linux.** Use `path`, not `/`. Start programs through `lib/run.js`. Keep Windows line endings.

## Before you say it is done

```
npm test           every unit test
npm run test:ui    the real app, clicked through on a sample project
npm run check      every file parses
```

Add a test for what you change. Say plainly what you could not check.
