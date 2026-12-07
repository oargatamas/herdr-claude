---
name: exterminatus
description: Free disk space and memory on this machine - surveys what lies unused (git worktrees no Claude session or process is in, leftover <repo>/.claude/worktrees folders, stopped containers and test-database containers, dangling docker volumes and images, build cache, local *_test databases, stale ssh control sockets and detached ssh processes, orphaned language servers / dev servers / MCP servers / Claude leftovers, idle build daemons, and what the /background-dev and /qa-switch commands leave behind: wt-specs-* containers, mc_test_* databases, unfinished QA switches and their stashes), shows it as a table with size and why it looks unused, and purges only what the person confirms. Never touches anything a live hc terminal uses. Use when the user says "exterminatus", "declare exterminatus" or "purge the machine", or asks to "free up space", "free up memory", "clean up the laptop / disk", "remove unused worktrees", "clean up docker", "kill orphaned processes" or "what is taking space".
---

# Exterminatus: purge what lies unused

The machine is surveyed first, the person sees everything that would burn, and only what they
sanction is purged. You never purge on your own judgment, never in the same step as the survey,
and never anything a live session uses.

`<base>` is this skill's folder (the "Base directory" shown when the skill loads):

```sh
<base>/exterminatus.sh survey [<root>...]   # all sections; read-only
<base>/exterminatus.sh sanctified           # what is in use (never purged), and why
<base>/exterminatus.sh worktrees|containers|databases|ssh|processes|leftovers   # one section
<base>/exterminatus.sh purge worktree <path> [--force] [--delete-branch]
<base>/exterminatus.sh purge folder <path>  # a leftover <repo>/.claude/worktrees/* folder
<base>/exterminatus.sh purge prune <repo>   # git worktree prune
<base>/exterminatus.sh purge pid <pid>... [--kill]
<base>/exterminatus.sh purge specs-container <wt-specs-name>
<base>/exterminatus.sh purge specs-db <repo> <mc_test_name>   # and its _mv companion
```

**In use** (the script's *sanctified* list): the folder of every live local hc terminal (`hc ls`,
its cwd and its foreground process's), hc-worker worktrees (label `hc-worker.worktree`), the
augment skulls' worktrees (`~/.local/share/herdr-claude/augment-skulls`) and the augment branch
worktree, and the working folder of every running process (Claude sessions outside Herdr, editors,
shells, servers). A worktree with any of those at or inside it is `IN USE`. Every pid of a live hc
terminal and its descendants, and herdr-core with its ssh links, is protected: `purge pid` refuses
them.

## 1. Survey

Say the Exterminatus is declared and the survey runs (read-only), then run
`exterminatus.sh survey` (the person may name roots: folders to search for repositories; by
default `~/Projects`, `~/src`, `~/code`, `~/dev`, `~/work`, `~/repos`, `~/git`, `~/Developer`,
`~/workspace`, those that exist, and the herdr-claude clone). It takes up to a minute (du on each
candidate). Sections that need a missing tool print `# skipped: …`: mention them in one line.

## 2. The table

Show what could go as markdown tables, one per kind, largest first. Columns: **#** (a number to
answer with), **what**, **where**, **size**, **why it looks unused**. Leave `IN USE` and `keep`
rows out of the tables and count them in one line ("12 worktrees in use, kept").

- **Worktrees**: `unused` rows (path, repo, branch, size, age) and `orphan-folder` / `stale`
  rows. State the risk plainly in the row: `N uncommitted` (lost on removal), `N on no branch`
  (a detached worktree's commits on no branch: lost), `N unpushed` (on the branch only; the branch
  is kept, so they survive the removal, but say it). `clean, all pushed` is the safe kind.
- **Containers**: stopped containers (with their compose project; `its compose folder is gone`
  means the project was deleted), database containers (`database yes`; `test database` by name),
  named dangling volumes (they may hold a database: say so), anonymous dangling volumes, dangling
  images and build cache as one line each with the reclaimable size from the `usage` table.
  A container or volume whose project is in use (`its project is in use (…)`) is shown but
  marked so, and never offered in a bulk group.
- **Databases**: `*_test`-like databases in a local postgres / mysql.
- **ssh**: dead control sockets, live control masters (`ssh -O exit`), detached ssh processes.
- **Processes**: orphaned dev processes and idle build daemons, with RSS in MB.
- **Leftovers** of `/background-dev` and `/qa-switch`, in repositories that ship them
  (`.claude/commands/background-dev.md` / `qa-switch.md`); the section prints only a `# skipped`
  line where there are none, which needs no mention. Each row names its worktree and whether it
  is in use:
  - `specs-container`: a `wt-specs-<slug>` container (its worktree is the folder mounted at
    `/src`) whose worktree is gone or unused. `/tmp/wt-specs.sh down` would have removed it.
  - `specs-db`: a `mc_test_<slug>` database (with its `mc_test_<slug>_mv` companion, one row) on
    the compose project's shared mysql; `down` never drops it, so they pile up, ~85 MB each.
    `no worktree of this name: it is gone` is the safe kind. Never `masteryconnect_unit_tests`
    or any database outside the `mc_test_` prefix.
  - `specs-sentinel`: a worktree whose `tmp/.wt-specs-db-prepared` says its database is ready
    when it is gone (its next spec run fails): `rm` it.
  - `specs-helper`: `/tmp/wt-specs.sh` with no specs container left (a few KB; `/background-dev`
    writes it again).
  - `qa-switch-state` and `qa-switch-stash` are `report-only`: a QA switch never switched back,
    and `qa-switch:<branch>` stashes no active switch holds (the person's uncommitted work of that
    branch). Show them in their own table with the commands in `why` (`/qa-switch back` in that
    repo; `git stash show -p --include-untracked <sha>` to look, `git stash apply <sha>` on the
    branch to restore) and never offer them for purging.

End with the total that could be freed (disk, and memory), then ask. Offer groups to make answering
easy: "all clean worktrees", "all stopped containers of projects not in use", "dangling images",
"build cache", "anonymous dangling volumes", "orphaned processes", "specs databases of gone worktrees", "specs containers of unused
worktrees", plus single numbers. Use
AskUserQuestion with multiSelect for the groups when there are four or fewer, else ask in plain
text ("answer with numbers or group names").

Nothing is purged without a yes naming it (a number or a group). Separately, and by name, ask
again for each worktree with uncommitted changes or commits on no branch, each named volume, each
database, and each `git branch -D`: say exactly what is lost ("3 uncommitted files in
…/feature-x: gone for good").

## 3. Purge what was sanctioned

Only the confirmed items, one command per item, reporting each result:

- Worktree: `exterminatus.sh purge worktree <path>` (`git worktree remove`; the branch is kept).
  It re-checks that nothing uses it and refuses uncommitted / unpushed / on-no-branch work:
  add `--force` only for a worktree the person said yes to after you named its risk.
  `--delete-branch` only when they asked for the branch to go too (it deletes merged branches
  only; an unmerged one stays unless they say `git branch -D` by name).
- Leftover folder: `exterminatus.sh purge folder <path>`; stale entries:
  `exterminatus.sh purge prune <repo>`.
- Containers: `docker rm <id>...` (stopped ones; a running one only by name: `docker stop` first);
  images: `docker image prune -f` (dangling) or `docker rmi <id>`; volumes: `docker volume rm <name>`;
  build cache: `docker builder prune -f`. With podman, the same verbs with `podman`. Never
  `docker system prune -a --volumes`.
- Databases: `dropdb <name>` / `mysql -e 'drop database \`<name>\`'`, each only after its own yes.
- ssh: a live master `ssh -O exit -S <socket> placeholder`; a dead socket `rm <socket>`;
  a detached ssh process with `purge pid`.
- Processes: `exterminatus.sh purge pid <pid>...` (SIGTERM; it refuses protected pids and says
  which survived; `--kill` only on the person's word).
- Specs leftovers: `exterminatus.sh purge specs-container <name>` and
  `exterminatus.sh purge specs-db <repo> <db>` (the row's `repo`; it drops the `_mv` companion too
  and the worktree's db-prepared sentinel). Both re-check that the worktree is not in use.
  A stale sentinel or helper: `rm <path>`. Never `git stash drop`, `git checkout` or edit a
  qa-switch state file from here: those stay with `/qa-switch back` or the person.

Anything that fails: show the message and go on with the rest; don't retry with stronger flags.

## 4. Report

A short table of what was purged and what was kept or failed, and the space and memory freed
(run `docker system df` and `df -h ~` again if containers or worktrees went). Mention the
branches kept behind removed worktrees (`git branch -D <branch>` if they want them gone too).
