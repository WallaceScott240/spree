<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/logo-dark.png">
    <img src="docs/logo-light.png" alt="spree." width="200">
  </picture>
</p>

<h3 align="center">The agentic checklist.</h3>

<p align="center">
  One list for you and your coding agents. You write what needs doing, they tick it off,<br>
  and you always see who finished what. With a 3D map of the code they are working on.
</p>

<p align="center">
  <a href="https://github.com/WallaceScott240/spree/actions/workflows/test.yml"><img src="https://github.com/WallaceScott240/spree/actions/workflows/test.yml/badge.svg?branch=main" alt="Tests"></a>
  <a href="https://github.com/WallaceScott240/spree/releases"><img src="https://img.shields.io/github/v/release/WallaceScott240/spree" alt="Release"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue" alt="MIT license"></a>
  <img src="https://img.shields.io/badge/runs%20on-macOS%20%C2%B7%20Windows%20%C2%B7%20Linux-lightgrey" alt="Runs on macOS, Windows and Linux">
</p>

<p align="center">
  <a href="#install">Install</a> · <a href="#what-it-does">What it does</a> · <a href="#make-it-yours">Make it yours</a> · <a href="#contributing">Contributing</a>
</p>

![The Tasks page: open work by priority, and a finished task marked as done by Claude](docs/tasks.png)

Coding agents are good at finishing things, and bad at telling you what is left. spree gives you and them the same list. It is a desktop app on top of plain Markdown files: every `- [ ]` in your notes is a task. Claude Code, Codex and any other agent that speaks MCP can read the list, add to it and tick things off. Each tick is recorded with who did it and when.

No account, no server, no tracking. It starts empty.

## Install

You need [Node 20 or newer](https://nodejs.org) and git.

```
git clone https://github.com/WallaceScott240/spree.git
cd spree
npm run setup
npm start
```

`npm run setup` says what is ready and what is missing, and adds the `spree` command. [SETUP.md](SETUP.md) has every step, what to do when one fails, and how to connect your agents to the list.

**Let an agent do it.** Open the folder in your coding agent and say:

> Read README.md, SETUP.md and AGENTS.md, then set spree up for me and ask me what I would like changed.

## What it does

### A checklist your agents share

Write tasks in any note, with a priority or a date if you like:

```markdown
- [ ] (P0) Fix sign-in on slow connections
- [ ] (P1) Write the pricing page
- [ ] You: book the demo call, due 18 Dec
```

Agents use it through MCP, or from any terminal:

```
spree brief                              what is open, for an agent to read
spree done "pricing page" --by claude    tick it off
spree add "Test on a phone" --to website.md --priority 1
```

### What needs you, and what got done

The Overview shows what is overdue, what is waiting on you, and what your agents finished since you last looked.

Notifications list every task, file and map an agent touched. Open one to see which agent made it and a short summary written by the lightest model in your local Ollama. Opening one leaves the others unread.

![The Overview: two things waiting on you, three finished by Claude and Codex](docs/overview.png)

### A 3D map of any project

Choose a code folder and spree draws how it fits together: floors, boxes and the lines between them. Pick a request and watch it travel through the code.

![Following a question through spree's own code, in 3D](docs/map.gif)

- Drawn from the code itself, with no agent needed. Press **Describe** and an agent puts every part into plain words.
- Every box and line points at the code that proves it. **Check code** tells you what has moved since, and **Remap** moves the map to the new lines.
- Ask in the chat for a new request ("show me how checkout works") or to delete one. The agent builds it from real lines in the code, and it goes on the map when you press Add.
- Reads JavaScript, TypeScript, Python, Go, Rust, Java, Ruby, C and more.

Prefer it flat? 2D is one click away.

![The same map, flat](docs/map-flat.png)

### Ask about the code in front of you

One side chat for Claude Code, Codex and a local model. Answers link to the boxes on the map. From here they can read your project, and not change it.

![Asking Claude what happens when a task is ticked](docs/chat.png)

## Make it yours

spree is meant to be changed. There is no framework and no build step: edit a file, open the app again. [AGENTS.md](AGENTS.md) explains how it is put together and which promises to keep, so your coding agent can rebuild it around the way you work.

## Privacy

- Your notes, tasks and maps are files in a folder on your computer. spree itself sends them nowhere. If you turn on backups, they go to your own git repository, when you press the button.
- When you ask Claude Code or Codex, that agent sends what it reads to its own provider, under your own account. A local model sends nothing.
- The usage chart counts from the logs those tools already keep on your computer.
- To show who made a file, spree reads the Claude Code and Codex session files on your computer. Summaries come from your local Ollama. Neither leaves your computer.

## Contributing

**spree is looking for open source contributors.** It is young and small, and there is plenty to shape. First-timers are welcome, and so are changes written with a coding agent, as long as you have read and tried them.

Good places to start:

- **Try it on your computer.** Windows and Linux are tested on build machines, so reports from real ones help a lot.
- **More languages on the map,** or better reading of the ones it knows.
- **More agents** in the side chat.
- **Installers,** so nobody needs a terminal.
- **Design and words:** anything that made you stop and think.

How it works:

1. For anything big, [open an issue](https://github.com/WallaceScott240/spree/issues) first so we can agree on it. Small fixes can go straight to a pull request.
2. Read [AGENTS.md](AGENTS.md). It is written for agents, and works for people too.
3. Add a test for what you change, then run `npm test` and `npm run test:ui`.
4. Open the pull request. The tests run on macOS, Windows and Linux.

Found a bug or have an idea? [Tell us](https://github.com/WallaceScott240/spree/issues/new). Please leave out anything private from your notes or code.

## License

[MIT](LICENSE). Use it, change it, share it.
