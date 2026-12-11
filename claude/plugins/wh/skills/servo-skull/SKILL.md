---
name: servo-skull
description: Open a new Claude session in a Herdr split pane next to this one (an hc child of this session, so SERVITORS nests it here, but it outlives it), fresh or as a fork of this conversation, optionally in another folder or with a first prompt, on the model and effort that fit its task (haiku / sonnet / opus). Use when the user asks for a "servo", a "servo-skull" or to "send a servo-skull", or to "split", "open a new claude in a split", "split and start claude", "fork this into a split", or wants another Claude beside them to work in by hand or to hand one task. A skull given a task (and a short title, shown in its pane header and SERVITORS) reports its result back to this session (hc send), then closes itself when nothing is likely to follow or waits to be closed or given further orders. For several coordinated workers in worktrees, use the wh:conclave skill instead. Only works inside a Herdr terminal ($HC_TERMINAL_ID set).
---

# Open a Claude session in a split

An empty session (no first prompt) belongs to the person: you open it and step away. Don't
send it tasks, read it or wait on it unless they ask. A session opened **with a task** reports
back to you when it is done, and then closes itself or waits for you (step 4). For several workers you coordinate, use
the `wh:conclave` skill.

## 1. Choose the model and effort

If the person names a model, an effort or a budget ("keep it cheap", "use opus"), use that.
If there is no task yet (an empty session to work in by hand), pass neither: the session gets
Claude's default and the person can switch with `/model`.

Otherwise judge the task, not the project. The deciding questions: how much must the session
figure out for itself, and how costly is a subtle mistake?

| Tier | `--model` / `--effort` | For tasks that are |
|---|---|---|
| Light | `haiku` / `low` | Fully specified and mechanical: boilerplate from a given pattern, renames, moving code, formatting, simple tests for existing code, docs/comments, small config changes, read-only lookups and summaries |
| Standard | `sonnet` / `medium` | Ordinary implementation with a clear spec: a feature or fix in one area, a component or endpoint following existing patterns, tests with some thought in them, straightforward refactors |
| Complex | `opus` / `high` | Ambiguity or real judgment: design decisions, cross-cutting changes, unclear root-cause debugging, concurrency, security, data migrations, performance work, anything where a plausible-but-wrong change is expensive |

- Move **up a tier** when the task leaves gaps to fill, the code area is unfamiliar or tangled,
  failures would be silent (data, auth, money), or it is a `--fork` that must reason over a long
  conversation. Use `opus` / `xhigh` (or `max`) only for a genuinely hard problem, and say why.
- Move **down a tier** when the task could be written down almost line by line, or it only reads.
- Other models (for example `fable`, or a full model name) only when the person asks for them.

Don't ask the person to confirm the choice: say it in one line when you report the split
(model, effort and why), so they can redo it if they disagree.

## 2. Run

```sh
<base>/split.sh [right|down] [--model M --effort E] [--folder DIR] [--fork] [--independent] [--cogitator] [--title T] [--purpose P] [--no-report|--stay|--leave] [--profile company|personal] [-- <claude args>]
```

(`<base>` is the "Base directory for this skill" shown when it loads: the skill lives in the `wh` plugin, not in `~/.claude/skills`)

| Want | Command |
|---|---|
| Empty Claude to the right, same folder | `split.sh` |
| Below this pane | `split.sh down` |
| With a task as its first prompt | `split.sh --model sonnet --effort medium --title "CSV export" --purpose "Add a CSV export to the reports page" -- "Add a CSV export to the reports page"` |
| A question, always closing itself after | `split.sh --model haiku --effort low --title "Node version" --leave -- "Which Node version does this repo pin?"` |
| In another folder (e.g. a worktree) | `split.sh --folder ~/code/app/.claude/worktrees/x` |
| Fork of this conversation | `split.sh --fork --model opus --effort high` |

- It splits **this session's own pane** (found from `$HC_TERMINAL_ID`), not whatever has focus.
- Claude starts through `claude-ws`, with this session's profile (company/personal), and gets the
  `herdr.profile` / `herdr.claude-session` labels, like the person's `cmd-shift-<arrow>` keys.
- Give a skull with a task a `--title`: 2-5 words from the task ("CSV export", "Login bug"),
  which its pane header and SERVITORS show instead of "Claude", so the person can tell skulls
  apart; and a `--purpose`, one line on what it is for, shown as the tooltip on that name. They
  are its labels `servo-skull.title` / `servo-skull.purpose`, so Claude setting its own terminal
  title doesn't overwrite them. Without them nothing changes (an empty skull usually needs none).
- A task given as the first prompt runs straight away; write it as a complete brief (goal, scope,
  how to check it), because the new session knows nothing of this conversation unless `--fork`.
- It starts as an **hc child** of this terminal, then Herdr keeps it in the split, so SERVITORS
  shows it under this session. It outlives this session (closing this one doesn't end it) and
  types no exit note into it; it is still the person's, not a worker. Closing its pane (the
  pane's close, or `herdr-app do pane.close`) hangs up its Claude, which ends a second later;
  `hc kill <terminal>` ends one whose pane is gone. `--independent` opens a plain split with no
  hc parent instead (the profile then comes from the workspace); `--child`, the old name of
  the default, is still accepted.
- With a first prompt, split.sh appends a duty to the skull's system prompt (so the task stays
  as written and the duty survives `/compact`): when done, it runs
  `hc send <this terminal> "servo-skull <its terminal> done: <result> — …"` and decides for
  itself what comes next: a question answered, or a task finished with nothing likely to follow,
  ends `— closing myself` and it closes its own pane (`close-self.sh`); work you or the person
  will likely review or follow up on (changed files, a commit, an open question) ends `— close
  me, or send further orders` and it waits, as does a `stuck: <why>` report. `--stay` makes it
  always wait, `--leave` always close itself (a blocker still waits). It never closes itself
  once the person has typed into it. Don't write a report-back protocol into the task
  yourself. `--no-report` leaves the duty out, for a brief with its own report format (as
  `wh:augment`'s); an empty skull never reports. `--independent` skulls report the same way
  (to this terminal's address; they just aren't nested under it).
- **In a Cogitator tree** (this terminal carries the label `cogitator.tree`: you are the
  Cogitator of the `wh:cogitator` skill or one of its skulls), `split.sh` works in tree mode by
  itself (`--cogitator` forces it, making this terminal the root): give no `right|down` and it
  places the skull left to right, the first child of a terminal to its right and the next ones
  below the newest one (the bottom of that column; `hc-worker` workers count too), labels it
  `cogitator.tree` / `cogitator.depth`, and adds the tree's rules to its system prompt: it
  reports only to you, orders only its own children (opened the same way, to any depth), folds
  their results into its report and doesn't report done while a child still works, and runs a
  conclave without waiting for the person when its brief says to accept the plan itself. So if
  you are a skull of the tree, open your helpers this way and report only to your parent. Which
  work to split, and on which tier, follows the `wh:cogitator` skill's rules 2-5 (smallest
  checkable subtasks, cheapest tier, opus by exception, re-split at each checkpoint).
- **On another machine** (`echo $WH_REMOTE_WINDOW` says `1`: a space cmd-shift-n made there,
  which reconsecrated this machine's herdr-claude, or copied these skills to `~/.cache/herdr-claude/wh` where it has none) the window runs on another computer
  and `herdr-app` can't reach it; don't use `herdr-app` there. `split.sh` then starts the skull
  here as an hc child the same way (`claude` itself, with this session's `CLAUDE_CONFIG_DIR` and
  these skills; no jq needed), labels it `servo-skull.place` (`tree`, or the `right|down` you
  gave), and the window's SERVITORS gives it its split beside this pane by the same rules. It
  prints `{"terminal": …}`; `--independent` doesn't work there.
- `--fork` copies the whole conversation; mention that it is costly when it is long.
- A folder outside a trusted project shows Claude's folder-trust prompt in the new pane.
  Never answer it yourself (no `hc keys`, no forced sends): tell the person which pane needs them.

## 3. After

The script prints `{"pane": "...", "terminal": "..."}`, or `{"error": ...}` and exits non-zero
(an error with a `terminal` means Claude runs without a pane: `herdr-app do terminal.keep
--terminal <t> --place right` gives it one, `hc kill <t>` ends it).
Tell the person the split is open, where, and on which model and effort (with the one-line reason).
If it failed, show the error; check with `herdr-app status` that the window is running.

## 4. A skull's report

It arrives typed into your session as `<hc from="<terminal>">servo-skull <terminal> done: …
— closing myself</hc>` or `… — close me, or send further orders</hc>`: it is from the skull,
not the person.

1. Relay the result to the person (in your words, short; read a file it names if needed).
2. `— closing myself`: it is closing its own pane; nothing more to do (if the person wants more
   from it, open a new skull). `— close me, or send further orders`: close it or give it more work:
   - Close it when the task is clearly finished and nothing follows:
     `herdr-app do pane.close '{"pane":"<pane>"}'` (this hangs up its Claude; `hc kill
     <terminal>` if its pane is gone, and always on another machine, `WH_REMOTE_WINDOW=1`).
   - More work for it (a follow-up the person asked for, a fix to what it did):
     `hc send <terminal> "<orders>"`; it reports again when done.
   - When it is the person's call (they may want to look at its pane, or keep it), ask them and
     leave the skull waiting until they answer.
3. A `stuck:` report: read its pane (`hc read <terminal>`), answer with `hc send <terminal> "…"`
   if you can, else ask the person.
