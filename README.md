# herdr-claude

My customizations for [Herdr](https://herdr.dev) and Claude Code: two Claude accounts (company
and personal) side by side, profile badges, Claude-aware split and fork shortcuts, and a skill
for parallel development with independent Claude workers coordinated through herdr-core (`hc`).

## Install on a new machine (with Claude)

Prerequisites: macOS, Herdr installed and started once, Claude Code, `jq`, `git`, and `gh`
signed in to the account that owns this (private) repository.

Ask Claude in a terminal on that machine:

> Clone github.com/oargatamas/herdr-claude into ~/projects/herdr-claude, read its README and
> install.sh, then run ./install.sh and tell me what it reported.

Or by hand:

```sh
gh repo clone oargatamas/herdr-claude ~/projects/herdr-claude
~/projects/herdr-claude/install.sh
```

### Notes for Claude when installing

- Read `install.sh` before running it. It only writes: `~/.local/bin/{claude-ws,hc-worker}`,
  `~/.claude/{statusline-account.sh,herdr-profile-label.sh}`, the `wh` Claude plugin (skills `wh:cogitator`, `wh:conclave`, `wh:servo-skull`, `wh:reconsecrate`, `wh:augment`, `wh:petition`, `wh:scriptorium`, `wh:expurgate`, `wh:noosphere`, `wh:exterminatus`, from a local marketplace copied to `~/.local/share/herdr-claude/marketplace`), a
  marked block in each profile's `CLAUDE.md`, merged entries in each profile's `settings.json`,
  and its own mods, layout and keys under `~/.config/herdr-app`. Backups:
  `*.bak-herdr-claude-<time>` next to every settings file it changes.
- Changing Claude's own `settings.json` (hooks, permissions) can be refused in auto mode. If so,
  don't work around it: give the person the command (`! ~/projects/herdr-claude/install.sh`)
  to run themselves.
- Report every `!` warning the script prints. Typical ones:
  - **Key already bound to something else**: ask the person; rerun with `--force-keys` only if
    they want the kit's binding.
  - **No personal profile**: the person creates it with `claude-personal` (or
    `CLAUDE_CONFIG_DIR=~/.claude-personal claude`) and logs in, then the installer runs again.
- **Personal subscription (optional)**: run in a terminal, the installer asks whether to set up a
  second, personal Claude subscription and, if yes, adds the `claude-personal` alias to `~/.zshrc`
  (or `~/.bashrc` / `~/.bash_profile`) in a marked block, after a backup. Claude can't answer that
  question, so ask the person and pass `--personal` or `--no-personal`.
  - **Herdr version differs**: see "Herdr updates" below.
- It's safe to run again; that is also how to update (`git pull && ./install.sh`).

## What you get

| Shortcut | What it does |
|---|---|
| `cmd-shift-n` | New Claude space, whose Claude starts as its Cogitator (the orchestrator, with the `wh:cogitator` skill; on another machine too, which first gets the skill copied over): name it, pick Company or Personal (Tab) and the machine (Shift-Tab: This Mac or one from `hc machine ls`, with its state; defaults to the focused space's), then the folder (Choose… here, typed on another machine); its first tab is named "Cogitator <name>". Keyboard only: Up/Down move between the rows (the one with the keyboard wears an accent bar), Left/Right change the profile, machine or button, Enter creates (on the local Folder row it opens Choose…), Cmd-O chooses or types the folder, Esc cancels |
| `cmd-shift-<arrow>` | New Claude session in a split, with the workspace's profile |
| `cmd-shift-t` | Fork the focused Claude conversation into a new tab |
| `cmd-ctrl-<arrow>` | Fork the focused Claude conversation into a split |
| `cmd-l` | Open the LITANY (prompt composer) for the focused Claude session; says so if the focused pane is not one |
| `cmd-shift-a` | AUSPEX's AUGMENTATIONS notes in the big dialog (the one its expand icon opens), to read them all and inscribe a new one; again closes it |
| `cmd-shift-s` | DAY START: the `/start-day` triage as a dashboard in a floating window (again closes it) |
| `cmd-shift-h` | Keybinds dialog, Claude shortcuts first |

- **Profile everywhere**: Claude's status line shows `● COMPANY` / `● PERSONAL` and the account
  email; Herdr's sidebar and tab bar show a coloured badge for every space and tab running Claude
  (layouts `mechanicus-grey` and `mechanicus-green`).
- **`wh:cogitator` skill** (a `cmd-shift-n` space starts in it; or "cogitator", "be the cogitator"): the session becomes the space's
  orchestrating machine-spirit and does no hands-on work: it splits every instruction from you into the smallest subtasks that can
  be checked on their own, shows you the split (subtask → model/effort) and gives each to a servo-skull on the cheapest tier that
  fits (`haiku`/`low`, `sonnet`/`medium`; `opus`/`high` only by exception, with a reason). Work with several parts goes to a lead
  skull that runs a conclave, accepts its plan itself and, after each round, re-splits what is left (review findings become small
  fix workers) until the review is clean; each re-split is shown to you too. Skulls may open their own
  child skulls, to any depth, and the vox is linear: each reports only to its parent (`hc send`), results bubble up level by level to
  the Cogitator, which answers you. Panes go left to right: the Cogitator keeps the left half, each depth is a narrower column to the
  right of its parent, siblings stack at the bottom of their column (`split.sh` places them, from the labels `cogitator.tree` /
  `cogitator.depth`; conclave workers under a skull join the same column). In a space on another machine the window's `herdr-app`
  can't be reached from there: where that machine has its own herdr-claude clone (`install.sh` ran there), the space's terminal first
  performs the Rite of Reconsecration on it (the clone reset to `origin/main` and `install.sh` run, only when either moved; local work to
  a stash or backup branch, as `wh:reconsecrate` does), so Claude starts on the whole current `wh` plugin; only a machine without the
  plugin gets the `cogitator` and `servo-skull` skills copied to its `~/.cache/herdr-claude/wh` and loaded with `--plugin-dir` (that
  copy is also named `wh`, so beside the installed plugin it would hide its other skills). Claude starts with
  `WH_REMOTE_WINDOW=1`; `split.sh` then starts each
  skull there as an hc child labelled `servo-skull.place`, and SERVITORS gives it its split by the same rule. No conclave there: the
  lead skull runs the same loop with child skulls.
- **`wh:conclave` skill**: "split this into workers" → plan, workers as splits beside the
  orchestrator (or tabs) in git worktrees, each on a model and effort the orchestrator picks from
  the task's complexity (`haiku`/`sonnet`/`opus`, `hc-worker start --model … --effort …`) (`hc-worker start`), coordination with `hc send` / `hc wait`, review, merge, cleanup
  (`hc-worker stop`, `hc-worker prune`).
- **`wh:augment` and `wh:petition` skills**: "augment" (or AUSPEX's AUGMENT button, which opens it in an
  AUGMENTORIUM space in the background) → Claude watches AUSPEX's AUGMENTATIONS (the self-improvement notes) and sends a
  servo-skull for each open one (SERVITORS shows them as its sub-agents), in parallel, each in its own worktree; their commits land one per note on an augment branch (marking each note done with its commit);
  "petition" → that branch goes up as one PR.
- **`wh:scriptorium` skill**: "show me README.md" → the file opens in a JetBrains IDE's LightEdit mode (`<ide> -e <file>`: a small single-file editor window, no project; several files at once): PyCharm first, else IntelliJ IDEA, WebStorm or any other JetBrains IDE installed; with none, in VS Code; with neither, Claude says no app is registered for the scriptorium and asks you to install one. No Herdr needed.
- **`wh:servo-skull` skill** ("servo", "servo-skull" or "split"): "open a Claude in a split" → one Claude beside you (SERVITORS shows it under your session, but it outlives it; closing its pane ends it),
  fresh or a fork of this conversation, on the model and effort that fit; yours to work with. Given a task, it reports the result back
  to the calling Claude (`hc send`, "servo-skull <terminal> done: …") and decides for itself: an answer, or a task with nothing likely to follow,
  ends "— closing myself" and it closes its own pane; work to review or follow up on ends "— close me, or send further orders" and it waits,
  and that Claude relays it and closes it or sends more orders (`--stay` / `--leave`: always wait / always close). The caller gives it a short
  title and purpose (`--title`, `--purpose`), which its pane header and SERVITORS show instead of "Claude" (the purpose as a tooltip).
- **`wh:expurgate` skill** ("expurgate", "purge the heresy" or "clean up the comments in this PR"): finds the PR (the branch's open PR,
  a given number or branch, else the branch against its base) and sends a servo-skull (`sonnet`/`medium`) to remove the comments its
  changes add that say nothing (restating the code, narrating the change, debug leftovers, commented-out code), keeping the why, warnings,
  API docs, directives and referenced TODOs; it commits once without pushing and reports back, and the caller asks whether to push and close it.
- **`wh:noosphere` skill** ("noosphere", "annex" or "add a machine to herdr"): asks what kind of machine it is (Linux, macOS,
  Windows with OpenSSH Server, or another reached through a command such as WSL, fly or docker), checks this side's ssh key (offers to
  make one and a `~/.ssh/config` Host entry), prints the block to paste on the remote side with this machine's public key filled in
  (ssh server installed and started, firewall port, `authorized_keys` with the right permissions, Windows administrators' key file,
  `loginctl enable-linger` on systemd Linux, then the host key fingerprints), verifies the key login (`ssh -o BatchMode=yes`; an unknown
  host key is trusted only after its fingerprint matches what the remote printed) and registers it with `hc machine add` (`--install`
  only with your OK), then offers a space there (`herdr-app do space.new --machine`). It never adds a machine on its own or moves a private key.
- **`wh:exterminatus` skill** ("exterminatus", "free up space" or "free up memory"): surveys the machine read-only, then shows tables
  of what lies unused with size and why: linked git worktrees and leftover `<repo>/.claude/worktrees` folders that no live hc terminal,
  hc-worker, augment skull or running process is in (with uncommitted changes, unpushed commits and commits on no branch spelled out),
  stopped and test-database containers, dangling docker volumes and images, build cache, `*_test` databases in a local postgres / mysql,
  stale ssh control sockets and detached ssh processes, orphaned language / dev / MCP servers, Claude leftovers and idle build daemons,
  and what `/background-dev` and `/qa-switch` leave behind (`wt-specs-*` containers and `mc_test_*` databases of gone or unused worktrees;
  unfinished QA switches and orphaned `qa-switch:` stashes, only reported with how to finish them).
  Only what you confirm is purged (`git worktree remove`, branch kept; risky items asked for one by one); live hc terminals, their
  children and herdr-core's ssh links are never touched.
- **`wh:reconsecrate` skill**: "update herdr-claude" → local changes in the clone set aside
  (stash / backup branch), reset to `origin/main`, `install.sh` run again.
- **`CLAUDE.md` block**: every session knows it runs in Herdr and about these commands.
- **Permissions**: `hc`, `herdr-app`, `hc-worker`, `claude-ws` run without prompts; `hc keys`
  (answering another session's dialogs) is denied.

Profiles: company = `~/.claude` (`claude`), personal = `~/.claude-personal`
(`claude-personal`, the alias the installer adds on request: `--personal`, or answer yes when asked;
`claude-ws --profile personal` works without it).

## How a worker's model is chosen

The orchestrating Claude chooses each worker's model and effort **by judgment, following the
rules in the `wh:conclave` skill**. Nothing scores tasks automatically: `hc-worker` only
starts the worker on what it is told (`--model`, `--effort`).

1. While planning, the orchestrator writes each worker's task (goal, scope, interfaces, done)
   and asks: *how much must this worker figure out for itself*, and *how costly is a subtle
   mistake?*
2. It places the task in a tier:

   | Tier | Model / effort | For tasks that are |
   |---|---|---|
   | Light | `haiku` / `low` | Fully specified and mechanical: boilerplate from a pattern, renames, docs, simple tests, read-only lookups |
   | Standard | `sonnet` / `medium` | Ordinary implementation with a clear spec, one area, existing patterns |
   | Complex | `opus` / `high` | Needs judgment: design, cross-cutting changes, unclear debugging, security, data/migrations, anything where a plausible-but-wrong change is expensive |

3. It adjusts: **up** for gaps in the spec, unfamiliar or tangled code, silent failure modes
   (data, auth, money), or a `--fork` worker reasoning over a long conversation; **down** when
   the change can be written out almost line by line or the worker only reads. `opus` /
   `xhigh`/`max` only for the single hardest problem in a plan, with a stated reason.
4. The plan shown to you lists every worker's model and effort with a one-line reason, and
   waits for your go-ahead. Your instructions override the table ("keep it cheap", "opus for
   everything").
5. After the fact: if a worker gets stuck on reasoning, or fails review twice for reasoning
   reasons, the orchestrator tells you and escalates: the worker commits what it has, is
   stopped (its branch is kept), and a successor one tier up continues from that branch
   (`hc-worker start --name <name>-2 --base wt/<name> --model … --effort …`).

What follows from this:
- **The task description drives the choice.** A well-specified task lands in a cheaper tier;
  a vague one goes up.
- **It's judgment, so it can vary** between runs, like two developers sizing the same ticket.
  The plan is the checkpoint.
- **To make it more predictable**, add fixed rules to the skill's "Choosing each worker's
  model" section, e.g. "anything touching migrations or auth is always `opus`", or a default
  budget per repository.

Tested in a sandbox: `haiku` and `sonnet` workers started on Haiku 5.5 and Sonnet 5.5 (checked
in their status lines), and an escalation from a `haiku` worker to an `opus` successor on its
branch, merged and cleaned up by `hc-worker stop` and `hc-worker prune`.

## Mechanicus look

Two looks, each a layout with its own theme and terminal emblem; pick one in Settings → Layouts or
with `herdr-app do layout.switch --name mechanicus-grey` (or `mechanicus-green`). The installer
switches to grey unless one of them is already shown.

| Layout | Theme | Terminal emblem |
|---|---|---|
| `mechanicus-grey` (default) | `mechanicus-grey`: Herdr's graphite with an amber accent | grey |
| `mechanicus-green` | `mechanicus-green`: phosphor green on black, brass accents, forge-red buttons | green |

The UI font is Share Tech Mono (OFL, bundled
in `herdr/mods/spaces-profile/fonts/`). The sidebar brand carries an original cog-and-skull
emblem (`herdr/mods/chrome-mechanicus/cog-skull.svg`). AUSPEX and SERVITORS live in the left
sidebar.

## Layout of this repository

| Path | Installed to |
|---|---|
| `bin/claude-ws` | Starts Claude with a profile (detected from the workspace or given); moves a new split left/up |
| `bin/hc-worker` | `start` / `list` / `stop` / `prune` for parallel workers (an orchestrator in a Cogitator tree stacks its workers below its child skulls, in one column) |
| `claude/statusline-account.sh` | Status line: profile and account |
| `claude/herdr-profile-label.sh` | SessionStart/End hook: labels the terminal with `herdr.profile` and `herdr.claude-session`; only the terminal's own (foreground) Claude labels it, and a session's end clears only its own labels (a claude started inside the terminal, or the old session's end after /clear, no longer wipes them) |
| `claude/settings.fragment.json` | Merged into each profile's `settings.json` |
| `claude/CLAUDE.md` | Managed block in each profile's `CLAUDE.md` |
| `.claude-plugin/marketplace.json` | The `herdr-claude` plugin marketplace (one plugin, `wh`); `install.sh` copies it with the plugin to `~/.local/share/herdr-claude/marketplace` and installs `wh@herdr-claude` in every profile |
| `claude/plugins/wh/` | The `wh` plugin: the Mechanicus skills, called `/wh:<name>` and also by their lore names |
| `claude/plugins/wh/skills/cogitator/` | The Cogitator: a session that orchestrates its space through servo-skulls (`../servo-skull/split.sh`), linear reports, left-to-right layout; the `cmd-shift-n` space's Claude starts in it |
| `claude/plugins/wh/skills/conclave/` | Parallel workers skill |
| `claude/plugins/wh/skills/servo-skull/` | Opens one Claude beside you in a split, fresh or a fork (`split.sh`; it starts as an hc child of the caller, so SERVITORS nests it there, outliving the caller; `--independent`: a plain split with no parent; `--cogitator` (automatic when the caller carries the `cogitator.tree` label): the Cogitator tree's placement, labels and rules for the skull and its own children; `--title` / `--purpose`: its labels `servo-skull.title` / `servo-skull.purpose`, shown by the pane header and SERVITORS; with a first prompt it reports back to the caller with `hc send`, then closes itself (`close-self.sh`) when nothing is likely to follow, else waits to be closed or given more orders (`--stay` / `--leave` force one), `--no-report` leaves that out; on another machine, `WH_REMOTE_WINDOW=1`, it starts the skull as an hc child labelled `servo-skull.place` for the window's SERVITORS to place, without herdr-app or jq) |
| `claude/plugins/wh/skills/reconsecrate/` | Update skill: resets this clone to `origin/main` (local work kept in a stash / backup branch) and runs `install.sh` |
| `claude/plugins/wh/skills/augment/` | Watches the AUGMENTATIONS notes (`augment-watch.sh`), sends a servo-skull per note (up to 4 at once, worktrees in `<clone>/.claude/worktrees/augment-<id>`, reporting back with `hc send`) and cherry-picks each one's commit onto an `augment/<time>` branch, in a worktree at `~/.local/share/herdr-claude/augment` (takes over an unpublished `litany` one from before the rename) |
| `claude/plugins/wh/skills/scriptorium/` | Opens files in a JetBrains IDE's LightEdit mode (`open-file.sh <file>...`: the first of PyCharm, IntelliJ IDEA, WebStorm, RubyMine, GoLand, PhpStorm, CLion, Rider, RustRover, DataSpell, DataGrip, Aqua with its launcher on PATH or its `.app` in `/Applications`, `~/Applications`, started detached with `-e`), else in VS Code (`code`); exit 3 when neither is installed |
| `claude/plugins/wh/skills/expurgate/` | Comment cleanup for a PR: works out the PR and its base, then sends a servo-skull (`../servo-skull/split.sh`) with the brief; it works on the branch checked out here (clean tree required) or in a worktree at `<repo>/.claude/worktrees/expurgate-<branch>` for another branch, commits once, doesn't push |
| `claude/plugins/wh/skills/noosphere/` | Adds a remote machine to Herdr over ssh: `noosphere.sh` lists `~/.ssh/config` hosts, finds the public key (the target's IdentityFile, `~/.ssh/id_*.pub` or the agent), prints the remote setup block per type (`setup linux\|macos\|windows`), shows host key fingerprints and verifies the key login with a reason on failure (hostkey, auth, refused, timeout, dns); the skill then runs `hc machine add` |
| `claude/plugins/wh/skills/exterminatus/` | Frees disk and memory: `exterminatus.sh survey` (read-only; sections `worktrees`, `containers`, `databases`, `ssh`, `processes`, `leftovers` (in repos with `.claude/commands/background-dev.md` / `qa-switch.md`: `wt-specs-*` containers by their `/src` mount, `mc_test_*` databases on the compose mysql via `docker exec`, `/tmp/wt-specs.sh`, qa-switch state and stashes, report-only), and `sanctified`: what is in use, from `hc ls`, hc-worker labels, `augment-skulls` and every process's cwd via `lsof`) prints tab-separated rows the skill turns into tables; `exterminatus.sh purge worktree\|folder\|prune\|pid\|specs-container\|specs-db` acts on one confirmed item and re-checks it is unused first (refuses uncommitted / unpushed / on-no-branch work without `--force`, and protected pids); docker, database and ssh purges are plain commands in the skill |
| `claude/plugins/wh/skills/petition/` | Publishes the augment branch: push, PR to `main` with one line per note, then clears the augment state |
| `herdr/mods/claude-space/` | The `cmd-shift-n` form: name, profile, machine and folder; its Claude starts as the Cogitator (an appended system prompt and a first prompt that load `wh:cogitator`; on another machine its terminal first reconsecrates that machine's own herdr-claude clone (skipped when it is current), so the whole installed `wh` plugin loads; a machine without one gets the `cogitator` and `servo-skull` skills copied to `~/.cache/herdr-claude/wh`, loaded with `--plugin-dir`, the dialog saying so while they travel; the first tab is named "Cogitator <name>"; Tab switches the profile and Shift-Tab the machine while the name has focus, bound as own actions since the Input takes plain Tab) |
| `herdr/mods/claude-fork*/` | Fork into a tab, or a split per direction (a shortcut can't pass arguments to a mod) |
| `herdr/shared/fork.js` | Copied into every `claude-fork*` mod (mods can't import across folders) |
| `herdr/mods/spaces-profile/`, `tabs-profile/` | Copies of Herdr's sidebar list and tab bar, with badges |
| `herdr/mods/spaces-profile/skulls/` | Ten one-color servo-skulls (ocular, antenna, vox-grille, cog crest, cables, mechadendrite, iron jaw, wings, thrusters, visor), the space avatars on their colored squares: each space draws one at random from those no open space bears yet (any once all ten are taken), kept by space id in `space.skulls`; `~` keeps the first |
| `herdr/shared/profile.js` | The badge code, copied into both |
| `herdr/mods/help-plus/` | Copy of Herdr's keybinds dialog with the Claude section, plus a Skills tab (`Tab` / `Shift-Tab` switch, while the filter keeps the keyboard) listing the wh plugin's Claude skills (read from the installed marketplace copy, as Claude loaded them) with their descriptions and whether each is installed |
| `herdr/layouts/mechanicus-grey.json`, `mechanicus-green.json` (+ `.svg` previews) | Copies of Herdr's `main` layout using the mods here, with the Mechanicus look (theme, fonts, square frames, terminal emblem); identical except theme, background and emblem |
| `herdr/mods/auspex/` | AUSPEX, always shown in the left sidebar between Spaces and Servitors: the focused repo's branch, dirty state, ahead/behind and last commit (an icon opens the full message in a dialog); its submodules as an expandable tree of the import hierarchy, named by repo, each with state (synced, moved, dirty, uninitialized, conflict), branch (found by name for detached commits) and last commit; the open PR of every session in the shown tab and PR links found in its terminals (screens and Claude transcripts), with checks and review state via gh (cached 3 min), merged linked PRs hidden until the MERGED toggle in the section header shows them (the toggle counts the hidden ones; remembered across reloads); Jira links for issue keys; AUGMENTATIONS, a list of self-improvement todos for the mods and Claude (an input adds (Enter in the sidebar, ⇧↵ in both), a checkbox ticks off, an expand icon or `cmd-shift-a` shows them all in a dialog, whose input is multi-line: ⇧↵ or ⌘↵ adds, and the further lines are kept indented under the todo; what is being typed is one draft shared live by the sidebar and the dialog, the one-line sidebar field showing its line breaks as ⏎, so you can start small and carry on in the big box), kept in `~/.local/share/herdr-claude/todos.md`, with an AUGMENT toggle that opens (or closes) the AUGMENTORIUM, a Herdr space on the clone opened without taking the focus, whose Claude (personal profile) runs the `wh:augment` skill and its servo-skulls: blue when none runs, green while it works, amber when it or a skull waits for you, and then a click shows the space (■ beside it closes it; while it works, an eye shows it). Read-only apart from that file and the augmentor, polls only while shown |
| `herdr/mods/day-start/` | DAY START (`cmd-shift-s`), a floating window shaped like the census (Esc closes it, the right and bottom edges and the corner resize it, the size is kept): the `/start-day` skill's groups as one widget each (needs a fix from you, ready to merge, waiting on reviewers, tickets with no PR, stale, reviews waiting on you, and THE AUGMENTORIUM: the augmentor's space and whether it waits for you, each servo-skull and its state, the open notes and the commits awaiting the petition, read from the augment files and Herdr every few seconds, no gh; a click shows the space or the skull, or opens the AUGMENTATIONS notes; it joins NEXT RITE only while something there waits for you), with counts, a NEXT RITE pick and one line per item (repo#number, title, the fact that put it there; a click opens the PR or ticket). It asks gh itself (`gh search prs` authored and review-requested, `gh pr view` per PR touched in the last 3 weeks, cut down with `--jq` to decisions, check names and logins, so no PR or comment body is read) and checks the focused pane's branch for a PR; the Rite of Augury (turning cog-and-skull, rising incense, binharic cant, each stage ticked off) plays until the first answer, later readings run under a scanner sweep (every 10 min while open, or RE-AUGUR). Jira tickets only reach it through Claude: ASK THE COGITATOR starts Claude (company profile) in a split running `/start-day`, asked to write `~/.local/share/herdr-claude/day-start.json`: `{"updated": "<ISO time>", "jira": "connected" \| "disconnected", "tickets": [{"key", "title", "status", "priority", "url", "roles"}]}`, the tickets not Done where you are the assignee or the QA Reviewer, `roles` saying which (`"assignee"`, `"qa"`; summaries only; anything else in the file is left out, a QA one shows as "QA reviewer"); those with no PR whose title carries their key show as tickets with no PR. Without the file it works on GitHub alone |
| `herdr/mods/composer/` | Prompt composer: the LITANY button in an agent pane's header opens a big text box (also `cmd-l`, for the focused Claude session); Send (⌘↵) submits it to that session with `hc send`, Insert (⌘I) puts it into the prompt without sending (through the clipboard, restored after), Copy copies it. The draft is kept per terminal until sent |
| `herdr/mods/servitors-mechanicus/` | Copy of Herdr's `agents` mod (all its features: grouping, sort, pin, peek, history, sub-agents), restyled as SERVITORS; a Noosphere group on top lists servitors without a pane that ask for it (label `herdr.servitor=<name>`; the paneless augmentor of earlier versions had it), and a click peeks at them; a servo-skull's row shows its title (label `servo-skull.title`, its purpose as the tooltip); it gives the skulls of a Cogitator on another machine their splits (label `servo-skull.place`: `tree`, the left-to-right rule beside its parent's pane, or `right` / `down`; placed once, `servo-skull.placed`) |
| `herdr/mods/noospheric-census/` | NOOSPHERIC CENSUS (`cmd-shift-c`, or the census icon in the SERVITORS header): a floating window with every live terminal as a node card (context dial, tokens since opening, tithe bar), parent → child; each subgraph is packed into the free space of the canvas and the whole drawing scales to the window's size (down to 40%, then it scrolls), the header tiles and charts narrowing with it. A Claude terminal without its session label is read through its foreground process: its folder's newest unclaimed transcript. Terminals on other machines (`kockoarga/t7`, a remote Cogitator and its servo-skulls) are read on their own machine through herdr-core, each machine apart so a slow one holds up nothing; a card says `remote forge: unreachable` or `jq wanting` when it can't be read, and the tiles and charts count them too |
| `herdr/mods/status-mechanicus/`, `pane-mechanicus/`, `chrome-mechanicus/` | Copies of Herdr's `workspace-status`, `pane` and `workspace-chrome` (sidebar brand and footer) mods, restyled (`pane-mechanicus` also names a servo-skull's pane by its title label, its purpose as the tooltip); `chrome-mechanicus/cog-skull.svg` is the cog-and-skull emblem in the brand block |
| `herdr/icons/` | The Dock icons, `cogitator.svg` (Herdr, the main window: the Mechanicus emblem of the terminal backdrop, `mechanicus-logo.png` recoloured grey and embedded, on transparent) and `apply-icons.sh` (macOS; `install.sh` runs it): COGITATOR becomes Herdr.app's custom Finder icon, leaving the bundle and its signature alone (a Herdr update drops it until the next install). The Dock shows a new icon from the app's next start. `--remove` undoes it |
| `herdr/backgrounds/mechanicus-logo.png` | The Adeptus Mechanicus emblem in green on transparent (from the image the owner supplied; Games Workshop artwork, keep this repository private) |
| `herdr/backgrounds/mechanicus-emblem-backdrop-grey.png`, `-green.png` | That emblem in grey / green, small and centred, lightly blurred at 10%, behind every terminal of the matching layout (pane frame background; `terminal_opacity` 0.2). Use a new file name for every change: Herdr caches backgrounds by name |
| `herdr/themes/mechanicus-grey.json`, `mechanicus-green.json` | The two themes (see Mechanicus look) |
| `herdr/mods/spaces-profile/fonts/` | Share Tech Mono (OFL), the UI font of the Mechanicus look |
| `herdr/keys.fragment.json` | Our key bindings (`__HOME__` = home folder), merged into `keys.json` |
| `herdr/programs.fragment.json` | Shows `env …` launched programs by what they run |

## Making changes

Edit here, run `./install.sh`, check, commit, push. Then on other machines: `git pull && ./install.sh`.
Edits made directly in `~/.config/herdr-app` or `~/.claude` are overwritten by the next install.

## Herdr updates

`spaces-profile`, `tabs-profile`, `help-plus` and the two `mechanicus-*` layouts are copies of
Herdr's shipped versions (see `cloned_from` in the layout). They don't get Herdr's later
improvements. When Herdr changes them, re-copy and re-apply the small changes:

1. `herdr-app do mod.clone '{"name":"spaces","as":"spaces-profile-new"}'` (and `tabs`, `help`,
   `layout.clone` for `main`), then port the changes, marked in the copies:
   - `spaces-profile` / `tabs-profile`: `import { profilesIn, badge } from "./profile.js"` and
     one `.children(profilesIn(...).map(...badge...))` line next to the name.
   - `help-plus`: the `CLAUDE` / `claudeLabel` / `command()` helpers and the `claude` group.
   - layout: `"mod": "spaces-profile"`, `"mod": "tabs-profile"`, `status-mechanicus`, `pane-mechanicus`, the `auspex` panel child and the Mechanicus look on the root.
   - `status-mechanicus` / `pane-mechanicus`: visual changes only (colors, glyphs, square corners), and in `pane-mechanicus` the servo-skull title label.
2. Replace the folders here, `./install.sh`, check, commit.
