---
name: conclave
description: Real parallel development with independent Claude workers in Herdr split panes beside you, coordinated through herdr-core (hc). The orchestrator picks each worker's model and effort (haiku / sonnet / opus) from the task's complexity. Each implementing worker gets its own git worktree; workers can start fresh or as a fork of this conversation; all coordination uses hc send / hc wait / hc read / hc interrupt. Use when the user asks to convene a "conclave" (or says "conclave"), to split work across agents, run tasks in parallel, "spin up workers", fan out implementation, delegate to workers in splits or tabs, or fork this conversation into workers. For one Claude beside you that you work with by hand, use the wh:servo-skull skill instead. Only works inside a Herdr terminal ($HC_TERMINAL_ID set).
---

# Parallel development with hc workers

You are the **orchestrator**. You split the work, start workers in panes beside you (a column of splits in your tab),
answer their questions, and integrate the result. Workers are full, visible Claude sessions
the person can watch, type into and keep; they are not your built-in subagents.

## Preconditions

- `echo $HC_TERMINAL_ID` is set. If not, you are not in Herdr: say so and stop.
- Read `hc --skill` once if you have not this session (it is the hc manual).
- Leftovers from earlier runs are dealt with: run `hc-worker prune`. It removes clean, merged
  `wt/*` worktrees and branches no live worker uses, and lists the rest (uncommitted or unmerged
  work). Tell the person about anything it kept; don't delete those without their say.
- The repo's working tree state is known (`git status`). Workers start from `HEAD`'s
  **commit**: uncommitted changes in the main checkout are NOT in their worktrees. If there
  are any, tell the person and ask whether to commit them first or leave them out.

## Under a Cogitator

If this terminal carries the label `cogitator.tree` (you are a servo-skull of the `wh:cogitator`
skill's tree) and your brief tells you to accept the plan yourself: your parent stands in for
the person. Show the plan in your pane as usual, then start the workers without waiting for a
go-ahead; decide the preconditions yourself (uncommitted changes in the checkout: leave them out
of the workers' base and say so in your report); merge into the current branch after your
review; and report the outcome only to your parent (your system prompt says how), never to the
Cogitator or the person directly. The workers' splits stack in the column to your right, below
any child skulls of yours, as the Cogitator's layout wants.

In the tree you are the judging skull and the conclave is a loop, not one pass (this overrides
steps 1 and 4 where they differ):

- **Plan** the smallest chunks that each have a clear goal, scope and "done", one worker each:
  `haiku`/`low` for mechanical or read-only work, `sonnet`/`medium` for implementation with a
  clear spec. `opus`/`high` only for a chunk that needs real judgment over large or tangled
  input, with a one-line reason. Independent chunks run in parallel; dependent ones in later
  rounds, each task carrying what the earlier one produced.
- **Tell your parent the split** at every round:
  `hc send <parent> "servo-skull $HC_TERMINAL_ID split: <part → model/effort; …>"`.
- **Review**: once a round is merged and checked, a reviewer worker (`--no-worktree`,
  `sonnet`/`medium`; `opus` only for a large or risky diff) returns its findings as a list.
- **Re-plan** what is left: each finding, or group of related ones, and anything unfinished or
  still too big becomes a new small worker (new name, from the merged `HEAD`), not a rework of
  the whole by one big worker. `hc-worker stop` the finished ones first. Repeat until the review
  is clean; a chunk that fails twice is split smaller or goes up a tier, saying why.

## Which tool to use

| Need | Use |
|---|---|
| Start a worker (split pane, worktree, profile, task) | `hc-worker start` (below). Do not hand-roll `herdr-app do tab.new`/`terminal.keep`, `hc run` or `git worktree add`: the helper does the placement, labels, trusted worktree folder, profile, readiness wait and reporting rules. |
| Worker that needs this conversation's context | `hc-worker start --fork` (copies the whole conversation: costly, use deliberately) |
| Worker that only needs a clear brief | `hc-worker start` without `--fork` (cheaper, cleaner context) |
| Read-only worker (review, research, tests) | `--no-worktree` |
| Quick lookups that don't need a visible, steerable session | Claude's built-in subagents, not hc workers |
| Messages, waiting, steering | `hc send`, `hc wait`, `hc read`, `hc interrupt`, nothing else (no files as chat, no polling, no sleep) |

## 1. Plan, then confirm

Split the work into parts that can be built **independently**:
- Each part has an exact scope: what to build and which files or directories it owns.
  Scopes must not overlap; if two parts must touch the same file, either give the file to one
  of them or do that change yourself first, commit it, then start the workers.
- Shared interfaces (types, API shapes, function signatures) are decided **before** starting,
  and written into every affected worker's task.
- 2 to 4 workers is usually right. More workers means more integration, not more speed.
- Each worker gets a **model and effort chosen for its task** (next section). Always pass both
  explicitly; never leave a worker on the default.

### Choosing each worker's model

Judge the task, not the project. The deciding questions: how much must the worker figure out
for itself, and how costly is a subtle mistake?

| Tier | `--model` / `--effort` | For tasks that are |
|---|---|---|
| Light | `haiku` / `low` | Fully specified and mechanical: boilerplate from a given pattern, renames, moving code, formatting, simple tests for existing code, docs/comments, small config changes, read-only lookups and summaries |
| Standard | `sonnet` / `medium` | Ordinary implementation with a clear spec: a feature or fix in one area, a component or endpoint following existing patterns, tests with some thought in them, straightforward refactors |
| Complex | `opus` / `high` | Ambiguity or real judgment: design decisions, cross-cutting changes, unclear root-cause debugging, concurrency, security, data migrations, performance work, anything where a plausible-but-wrong change is expensive |

- Move **up a tier** when: the spec leaves gaps the worker must fill, the code area is unfamiliar
  or tangled, failures would be silent (data, auth, money), or the worker is a `--fork` that must
  reason over a long conversation. Use `opus` / `xhigh` (or `max`) only for the hardest single
  problem in the plan, and say why.
- Move **down a tier** when: you can write the change down almost line by line in the task, or
  the worker only reads (review checklists, inventory, summaries).
- Reviewers: `sonnet` / `medium` for routine diffs, `opus` / `high` for risky ones.
- Other models (for example `fable`, or a full model name) only when the person asks for them.
- If the person names a model or a budget ("keep it cheap", "use opus for everything"), that
  overrides this table.

Escalate rather than guess: if a worker reports `blocked` on something a stronger model would
reason through, or its work fails review twice for reasoning (not scope) reasons, tell the person
and either `hc send` it narrower instructions or replace it one tier up: ask it to commit what it
has, `hc-worker stop <name>` (its unmerged branch is kept), then start a successor under a new name
on top of that work, e.g. `hc-worker start --name api-2 --base wt/api --model opus --effort high -- "..."`.
Never switch models silently.

Show the person the plan: worker names (short, `a-z0-9-`), each scope, **model and effort with a
one-line reason**, fresh or `--fork`, the branches (`wt/<name>`), and that workers will **commit on their own branches** and you
will merge them into the current branch only after their review. Wait for their go-ahead.

## 2. Start the workers

Run from the repo (your own terminal), one call per worker:

```sh
hc-worker start --name api --model sonnet --effort medium -- "Implement ... Scope: only src/api/** and its tests. Interface: ... Done when: tests in src/api pass."
hc-worker start --name ui --fork --model opus --effort high -- "From the plan we agreed, build the UI part. Scope: only frontend/src/filing/**. Done when: ..."
hc-worker start --name docs --model haiku --effort low -- "Add the new endpoint to docs/api.md following the existing entries. Scope: only docs/api.md."
```

- The task you write is the worker's whole brief: goal, scope (files it may touch), agreed
  interfaces, how to verify, what "done" is. Don't add reporting rules: `hc-worker` appends
  them (report with `hc send <you>`, commit on its branch, never push or merge, no sub-workers).
- Output is JSON. `task_sent: false` with a `status` means the worker stopped at a dialog
  (permissions, login, trust). **Never answer a worker's dialogs yourself** (no `hc keys`,
  no `--force` sends): tell the person which pane needs them, then `hc send <name> "<task>"`
  once they've dealt with it (`hc read <name>` first to check).
- `--model` and `--effort` as chosen in the plan (required by this skill, see above).
- Options: `--tab` (own tab instead of a split), `--profile company|personal` (default: yours), `--base REF` (default: `HEAD`),
  `--branch NAME` (default: `wt/<name>`).

Placement: by default each worker is a split in your tab: the first to your right, the next ones
stacked below it in that column; focus goes back to where it was. With more than ~4 workers the
panes get small: start the extra ones with `--tab` (their own tab in this space) instead.
Workers inherit your Claude profile, so they show the same COMPANY/PERSONAL badge.

## 3. Coordinate while they work

Keep doing useful work yourself (the parts you kept, preparing integration), then:

```sh
hc wait --children any      # wakes on the next report or a worker going idle/blocked
```

- Reports arrive as your next input, tagged: `<hc from="t1g api">api: done; details: ...</hc>`.
  Process each, then wait again. `reason: timeout` is a check-in, not a failure: wait again.
- `hc-worker list` shows every worker: status, model, effort, branch, commits ahead.
- `hc read <name> --lines 60` to see what a worker is doing without disturbing it.
- Answer questions and redirect with `hc send <name> "..."`. Use `hc interrupt <name>` only to
  stop a worker going the wrong way, then send the correction.
- A `blocked` notice from hc means a dialog: that is the person's to answer (see above).
- Workers may message each other directly to agree on an interface; they must mention it in
  their next report. If two workers disagree, you decide and `hc send` both the decision.

## 4. Review and integrate

When a worker reports done:

```sh
git log --oneline HEAD..wt/<name>
git diff HEAD...wt/<name>
```

- Review like a code review: scope respected, interface as agreed, tests run. Send fixes back
  with `hc send <name> "..."` rather than fixing in its worktree yourself.
- Merge only after the person agreed in step 1, one branch at a time, into the current branch:
  `git merge --no-ff wt/<name>` (or the repo's usual way). Run the project's checks after each
  merge. On conflicts: resolve them yourself if trivial, otherwise ask the owning worker.
- Never push, and never merge into a branch other than the one the person is on, unless asked.

## 5. Clean up

```sh
hc-worker stop <name>          # ends it, removes its worktree if clean, deletes its branch if merged
```

- `stop` refuses if the worktree has uncommitted changes: ask the worker to commit, or, if the
  person agrees to discard them, `hc-worker stop <name> --force`.
- An unmerged branch is kept; mention it in your summary (the person may want it).
- Finish with `hc-worker prune`: it catches anything `stop` missed (a worker that ended on its
  own, a run interrupted earlier) and reports what is still there.
- Workers also end when you end, unless started otherwise, but their worktrees and branches
  stay; the `prune` at the start of the next run picks those up.

## 6. Report to the person

Short summary: what each worker did (branch, commits, the model and effort it ran on, and any
escalation), what was merged, checks run and their
results, anything left (unmerged branches, open questions, workers still running).

## Reference

- `hc-worker start|list|stop|prune` lives in `~/.local/bin/hc-worker`; `hc-worker` with no
  arguments prints its usage. `prune --dry-run` shows what it would do.
- `prune` only touches `wt/*` worktrees under `<repo>/.claude/worktrees/` and `wt/*` branches:
  other worktrees (Claude's own `agent-*`, other tools') are never its business.
- Worktrees: `<repo>/.claude/worktrees/<name>`, inside the already-trusted repo so Claude
  starts there without a trust prompt. `claude --worktree` is not used: it starts from the
  remote's default branch, not the current branch.
- Profiles: `claude-ws` starts Claude with a profile; the SessionStart hook labels each Claude
  terminal with `herdr.profile` and `herdr.claude-session` (which `--fork` uses).
- The person's own shortcuts do the same by hand: `cmd-shift-t` forks into a tab,
  `cmd-ctrl-<arrow>` forks into a split, `cmd-shift-<arrow>` opens a fresh Claude split
  (`cmd-shift-h` lists them). They act on the focused pane, so don't trigger them yourself;
  use `hc-worker`.
