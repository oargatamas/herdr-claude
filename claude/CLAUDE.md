# Environment: Herdr + herdr-core

When `$HC_TERMINAL_ID` is set, this session runs in a Herdr terminal:

- `hc` (herdr-core) runs terminals and agents: start, read, message (`hc send`), wait (`hc wait`)
  and interrupt them. `$HC_TERMINAL_ID` is this terminal's address. Read `hc --skill` before
  using it for anything beyond a single command.
- `herdr-app do <command>` drives the Herdr window (spaces, tabs, panes); `herdr-app --skill`
  is its manual. Pass explicit ids (`--pane`, `--terminal`, `--id`): focus may be elsewhere.
- Prefer `hc run --bg` + `hc wait` over blocking shell calls for slow work (builds, test
  suites, CI watches), so this session stays reachable.
- Never answer another session's dialogs (permissions, trust, login) with `hc keys` or
  forced sends: tell the person which pane needs them.

Custom commands (in `~/.local/bin`):

- `claude-ws [left|up] [--profile company|personal] [-- <claude args>]`: Claude with this
  workspace's profile (company = `~/.claude`, personal = `~/.claude-personal`).
- `hc-worker start|list|stop|prune`: parallel workers in Herdr splits (or tabs) and git worktrees. For
  splitting work across agents, use the `wh:conclave` skill, which drives it; for one Claude beside you to work
  with by hand, the `wh:servo-skull` skill; `wh:cogitator` makes a session its space's orchestrator
  (a cmd-shift-n space starts as one): it delegates every instruction to servo-skulls, which may
  open their own, each reporting only to its parent. The `wh` plugin also has `wh:reconsecrate` (update
  from the repo), `wh:augment` (AUSPEX's AUGMENTATIONS, the self-improvement notes, become commits), `wh:petition` (their PR),
  `wh:scriptorium` (a file opened in a JetBrains IDE's LightEdit, else VS Code),
  `wh:expurgate` (a servo-skull cleans the unnecessary comments out of a PR), `wh:noosphere`
  (a remote machine added to Herdr over ssh: the remote setup to paste, then verified and registered)
  and `wh:exterminatus` (frees disk and memory: unused worktrees, containers, test databases, ssh
  links and orphaned processes, surveyed into a table, purged only on your word).

Each Claude terminal carries the labels `herdr.profile` and `herdr.claude-session` (set by a
SessionStart hook); `claude --resume <session> --fork-session` forks a conversation.
