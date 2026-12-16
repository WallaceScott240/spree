# spree

Your tasks, your coding agents and a 3D map of any project, in one quiet app. Everything stays in plain files on your own computer.

![The map of a small project, in 3D](docs/map.png)

## What it does

- **Map.** Choose any code folder. spree draws it as floors and boxes you can walk around, in 3D or flat, in seconds and without an agent. Every line points at the code that proves it. Press **Describe** and an agent puts each part into plain words and adds real requests you can watch travel through the project.
- **Ask.** One side chat for Claude Code, Codex and a local model. They read the project you are looking at. They cannot change it.
- **Tasks.** Every `- [ ]` in your notes is a task. Agents tick theirs off as they finish, and you see who did what.
- **Overview.** What is overdue, what waits for you, what got done since you last looked.

It starts empty. There is no account, no server and no tracking.

## Install

You need [Node 20 or newer](https://nodejs.org). It works on macOS, Windows and Linux.

```
git clone https://github.com/WallaceScott240/spree.git
cd spree
npm run setup
npm start
```

`npm run setup` says what is ready and what is missing, and adds the `spree` command. [SETUP.md](SETUP.md) has every step, and what to do when one fails.

**Using a coding agent?** Give it this: *"Read README.md, SETUP.md and AGENTS.md in this folder, then set spree up for me and ask me what I would like changed."* Those three files are all it needs.

## Make it yours

spree is meant to be changed. There is no build step and no framework: edit a file, open the app again. [AGENTS.md](AGENTS.md) explains how it is put together, and which promises to keep.

## Privacy

- Notes, tasks and maps are files in your vault folder. Nothing is sent anywhere by spree itself.
- When you ask Claude Code or Codex, that agent reads the files it needs and sends them to its own provider, under your own account. A local model sends nothing.
- The usage chart reads the logs those tools already keep on your computer. It counts; it does not copy what was said.

## License

[MIT](LICENSE)
