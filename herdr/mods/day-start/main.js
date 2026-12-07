// DAY START: a floating window (overlay kind "window": dragged by its header, remembers where it was
// dropped) with the start-of-day triage of the /start-day skill as a dashboard: one widget per group
// (needs a fix from you, ready to merge, waiting on reviewers, tickets with no PR, stale, reviews
// waiting on you), each with its count and one line per item (repo#number, short title, the fact that
// put it there); a click opens the PR (or ticket). Opened by cmd-shift-s.
//
// Data: the GitHub groups are gathered here with gh, as the skill does (gh search prs: authored and
// review-requested; gh pr view per authored PR touched in the last three weeks: review decision,
// mergeable, checks, reviews, review requests and who spoke last, cut down by --jq so no comment or
// PR body ever reaches the mod), and the focused pane's branch (does it have a PR?). Jira is only
// reachable from Claude (an MCP tool), so the tickets come from a file Claude writes,
// ~/.local/share/herdr-claude/day-start.json (shape in the README): ASK THE COGITATOR starts Claude
// (company profile) in a split beside the focused pane, running the start-day skill and asked to
// write that file. Without it the dashboard works on GitHub alone. Titles only, never bodies: PR and
// ticket content can hold customer data. Read-only: gh and git are only asked questions.
//
// One more widget, THE AUGMENTORIUM, shows the wh:augment rite's work from files and Herdr alone (no gh):
// whether the augmentor's space runs or waits for you, each servo-skull and its state, the notes still
// open (todos.md less augment-claimed / augment-skipped) and the commits on the augment branch awaiting
// the petition. It is re-read every few seconds; a click shows the space or the skull's pane, or opens
// the AUGMENTATIONS notes. It joins the NEXT RITE pick only while something there waits for you.
//
// While gh answers, the Rite of Augury plays: the cog-and-skull emblem turning, incense rising,
// binharic cant scrolling and each stage of the rite ticked off; later readings keep the last
// dashboard (kept in shared state) under a scanner sweep. Re-reads every 10 minutes while open.
//
// Opening, closing and resizing as the NOOSPHERIC CENSUS: mod.open shows a launcher (an ordinary
// window of 72% x 80% of the Herdr window) that measures itself, opens the real, frame-less window
// and closes; Esc closes it; its right edge, bottom edge and bottom-right corner stretch it, the
// size kept in shared state (daystart.size, daystart.room: the launcher's measure).

import { View, div, svg, image } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { focused, spaces, terminals, theme, home, exec, run, shared, setShared, props, openOverlay, closeOverlay, readTextFile, window, checking } from "herdr";

const motion = () => shared("mechanicus.motion") !== false;
const DATA = "daystart.data", SIZE = "daystart.size", ROOM = "daystart.room", OPEN = "daystart.open";
// The launcher's share of the Herdr window (mod.json's overlay width / height).
const FW = 0.72, FH = 0.8;
const MIN_W = 520, MIN_H = 360, GRIP = 6, CATCH = 240;
const BEAT = 5000;              // the open window's heartbeat, for the launcher's toggle
const TICK = 15_000;            // re-read the ticket file, refresh the "ago"
const EVERY = 600_000;          // gh again
const STALE_DAYS = 21;          // older authored PRs are stale and not health-checked
const DAY = 86_400_000;
const FILE = () => `${home()}/.local/share/herdr-claude/day-start.json`;
// The AUGMENTORIUM's files (the wh:augment skill's state, read only): the notes, which are taken or
// skipped, the servo-skulls at work, the augment branch and its worktree.
const AUG = () => `${home()}/.local/share/herdr-claude/`;
const AUGMENT_SPACE = "AUGMENTORIUM";   // as AUSPEX's AUGMENT toggle names its space
const WATCHER = "augment-watch\\.sh|litany-watch\\.sh";
const AUG_BEAT = 5000;          // the augmentorium's files (and the live space) are looked at this often
const AUG_GIT = 20_000;         // the augment branch's commits and the watcher outside the space, less often
const AUG_NOTES = 6;            // open notes shown; the rest are counted

// One authored PR's health, cut down by gh's --jq: names and logins only, no comment text.
const HEALTH_JQ = `{
  d: (.reviewDecision // ""), m: (.mergeable // ""),
  checks: ((.statusCheckRollup // []) | length),
  fail: [(.statusCheckRollup // [])[] | select(((.conclusion // "") + " " + (.state // "")) | ascii_upcase | test("FAILURE|ERROR|TIMED_OUT|CANCELLED|ACTION_REQUIRED|STARTUP_FAILURE")) | (.name // .context // "check")] | unique,
  pending: any((.statusCheckRollup // [])[]; (((.status // "COMPLETED") | ascii_upcase) != "COMPLETED") or ((.state // "") | ascii_upcase | test("^(PENDING|EXPECTED|IN_PROGRESS|QUEUED|WAITING)$"))),
  changes: [(.reviews // []) | map(select(.state == "APPROVED" or .state == "CHANGES_REQUESTED" or .state == "DISMISSED")) | group_by(.author.login)[] | last | select(.state == "CHANGES_REQUESTED") | .author.login],
  asked: [(.reviewRequests // [])[] | (.login // .name // .slug // empty)],
  last: ([((.comments // [])[] | {at: .createdAt, who: .author.login}), ((.reviews // [])[] | select(.state != "PENDING") | {at: .submittedAt, who: .author.login})] | sort_by(.at) | last | if . then .who else null end)
}`;

// The groups, most actionable first: lore name, the skill's plain name, colour (theme key), glyph,
// and for the long ones how many lines are shown (the newest; the count says how many there are).
const GROUPS = [
  { id: "fix", name: "RITES OF REPAIR", plain: "needs a fix from you", tone: "blocked", glyph: "⚠" },
  { id: "ready", name: "READY FOR CONSECRATION", plain: "ready to merge or ship", tone: "done", glyph: "✠" },
  { id: "waiting", name: "AWAITING THE MAGI", plain: "waiting on reviewers", tone: "working", glyph: "⧗" },
  { id: "tickets", name: "UNWRITTEN PETITIONS", plain: "tickets with no PR", tone: "accent", glyph: "◈" },
  { id: "stale", name: "DORMANT DATA-STACKS", plain: `stale: untouched ${STALE_DAYS}+ days`, tone: "dim", glyph: "☍", cap: 10 },
  { id: "reviews", name: "JUDGEMENTS OWED", plain: "reviews waiting on you", tone: "muted", glyph: "⚖", cap: 10 },
  { id: "augment", name: "THE AUGMENTORIUM", plain: "augmentor: skulls, notes, commits", tone: "accent", glyph: "⚙", cap: 4 + AUG_NOTES },
];
// Which group the NEXT RITE comes from, in this order (unblocking others before new work).
// The augmentorium joins only while it waits for you (see augmentNext).
const NEXT = ["fix", "ready", "reviews", "augment", "tickets", "waiting"];

// The Rite of Augury's stages, with the litanies shown while each one runs.
const STAGES = [
  ["gh", "Awakening the machine-spirit of gh"],
  ["authored", "Gathering thy pull-petitions"],
  ["reviews", "Gathering petitions that await thy judgement"],
  ["health", "Interrogating each petition's health"],
  ["branch", "Inspecting the current branch"],
  ["tickets", "Reading the cogitator's ticket augury"],
];
const RITES = {
  gh: ["Awakening the machine-spirit", "Anointing the data-conduits", "Reciting the Litany of Ignition"],
  authored: ["Petitioning the data-vaults", "Interrogating the noosphere", "Decoding binharic cant"],
  reviews: ["Petitioning the data-vaults", "Parsing the vox-traffic", "Consulting the archive"],
  health: ["Auguring the petitions' health", "Hearing the verdicts of the Magi", "Weighing the servitors' trials"],
  branch: ["Inspecting the forge's current work", "Reading the branch-runes"],
  tickets: ["Unsealing the data-scroll", "Reading the cogitator's augury"],
};
const riteFrames = (kind) => (RITES[kind] ?? RITES.authored).flatMap((l) => [`${l}.`, `${l}..`, `${l}...`, `${l}...`]);
const PULSE = ["▰▱▱▱▱▱▱", "▰▰▱▱▱▱▱", "▰▰▰▱▱▱▱", "▱▰▰▰▱▱▱", "▱▱▰▰▰▱▱", "▱▱▱▰▰▰▱", "▱▱▱▱▰▰▰", "▱▱▱▱▱▰▰", "▱▱▱▱▱▱▰", "▱▱▱▱▱▱▱"];
// Binharic cant: fixed pseudo-random bytes, so the strings stay the same across renders.
const CANT = Array.from({ length: 16 }, (_, i) => ((i * 197 + 89) % 256).toString(2).padStart(8, "0") + " " + ((i * 71 + 13) % 256).toString(16).padStart(2, "0").toUpperCase());
const cantRow = (r) => Array.from({ length: 16 }, (_, i) => [0, 1, 2, 3, 4].map((j) => CANT[(i + j * 5 + r * 3) % 16]).join("  "));

// Jira issue keys (ABC-123) in a title; common non-issue look-alikes are skipped (as AUSPEX).
const JIRA_RE = /\b([A-Z][A-Z0-9]{1,9})-(\d{1,6})\b/g;
const NOT_JIRA = new Set(["UTF", "ISO", "SHA", "RFC", "HTTP", "TLS", "SSL", "CVE", "GPT", "MD5", "X11", "AES", "RSA"]);
const jiraKeys = (text) => [...new Set([...(text ?? "").toUpperCase().matchAll(JIRA_RE)].filter((m) => !NOT_JIRA.has(m[1])).map((m) => m[0]))];
const BOT = /\[bot\]$|^github-actions$|^claude$|^dependabot|^codecov|^sonarcloud|^renovate/i;

const ago = (ms) => {
  if (!ms) return "";
  const s = Math.max(0, Math.round((Date.now() - ms) / 1000));
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.round(s / 60)}m`;
  if (s < DAY / 1000) return `${Math.round(s / 3600)}h`;
  return `${Math.round(s / 86400)}d`;
};
const first = (s) => String(s ?? "").trim().split("\n")[0];
const list = (xs, n = 2) => xs.slice(0, n).join(", ") + (xs.length > n ? ` +${xs.length - n}` : "");

async function sh(cmd, args, opts) {
  try { return await exec(cmd, args, { timeout: 30_000, ...opts }); }
  catch (e) { return { code: -1, stdout: "", stderr: String(e?.message ?? e) }; }
}
// `n` at a time over `items`.
async function pool(items, n, fn) {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (i < items.length) await fn(items[i++]); }));
}

// The ticket file Claude writes: { updated, jira: "connected" | "disconnected", tickets: [{ key, title, status, priority, url, roles }] },
// roles saying why the ticket is yours: "assignee", "qa" (you are its QA Reviewer). Only those two are shown;
// a ticket without roles (a file from before they were asked for) was asked for as assigned.
const ROLES = { assignee: "assignee", qa: "QA reviewer" };
const rolesOf = (x) => {
  const r = Array.isArray(x.roles) ? x.roles : x.role != null ? [x.role] : ["assignee"];
  return r.map((v) => String(v).toLowerCase().replace(/[^a-z]/g, "")).map((v) => (v.startsWith("qa") ? "qa" : v)).filter((v) => v in ROLES);
};
function parseTickets(text) {
  if (text == null) return { missing: true };
  try {
    const o = JSON.parse(text);
    const tickets = (Array.isArray(o?.tickets) ? o.tickets : [])
      .filter((x) => x && typeof x.key === "string")
      .map((x) => ({ key: x.key.toUpperCase(), title: String(x.title ?? ""), status: String(x.status ?? ""), priority: String(x.priority ?? ""),
        url: /^https:\/\//.test(x.url ?? "") ? x.url : null, roles: rolesOf(x) }))
      .filter((x) => x.roles.length);
    return { updated: Date.parse(o?.updated) || null, jira: o?.jira === "disconnected" ? "disconnected" : "connected", tickets };
  } catch { return { broken: true }; }
}

// Every item in its group, from gh's answers and the ticket file.
function sortOut(data, tk) {
  const g = Object.fromEntries(GROUPS.map((x) => [x.id, []]));
  if (!data) return g;
  const now = Date.now(), me = data.me;
  const linked = new Set();
  const authored = [...(data.authored ?? [])].sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
  for (const pr of authored) {
    const keys = jiraKeys(pr.title);
    keys.forEach((k) => linked.add(k));
    const it = { ref: `${pr.repository?.name ?? "?"}#${pr.number}`, title: pr.title, url: pr.url, repo: pr.repository?.nameWithOwner };
    const age = Math.floor((now - Date.parse(pr.updatedAt)) / DAY);
    if (age >= STALE_DAYS) { g.stale.push({ ...it, fact: `${keys[0] ? `${keys[0]} · ` : ""}untouched ${age}d`, tone: "dim", sort: keys[0] ?? "~" }); continue; }
    const h = data.health?.[pr.url];
    if (!h) { g.waiting.push({ ...it, fact: h === null ? "health unread (gh failed)" : "health not yet read", tone: "dim" }); continue; }
    const fix = [];
    if (h.fail?.length) fix.push(`CI failing: ${list(h.fail)}`);
    if (h.d === "CHANGES_REQUESTED") fix.push(`changes requested${h.changes?.length ? ` by ${list(h.changes.map((x) => `@${x}`))}` : ""}`);
    if (h.m === "CONFLICTING") fix.push("merge conflict");
    if (fix.length) { g.fix.push({ ...it, fact: fix.join(" · "), tone: "blocked" }); continue; }
    if (pr.isDraft) { g.fix.push({ ...it, fact: `draft: not yet up for review${h.pending ? " · checks running" : ""}`, tone: "working" }); continue; }
    if (h.d === "APPROVED" && !h.pending) { g.ready.push({ ...it, fact: `approved · ${h.checks ? "checks green" : "no checks"}`, tone: "done" }); continue; }
    const parts = [h.d === "APPROVED" ? "approved" : h.asked?.length ? `awaiting ${list(h.asked.map((x) => (/\s/.test(x) ? x : `@${x}`)))}` : "no reviewer assigned"];
    if (h.pending) parts.push("checks running");
    const yours = h.last && h.last !== me && !BOT.test(h.last);
    if (yours) parts.push(`last word @${h.last}`);
    g.waiting.push({ ...it, fact: parts.join(" · "), tone: yours || !(h.asked?.length || h.d === "APPROVED") ? "accent" : "working" });
  }
  g.stale.sort((a, b) => (a.sort > b.sort) - (a.sort < b.sort));
  for (const pr of [...(data.reviews ?? [])].sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))) {
    g.reviews.push({ ref: `${pr.repository?.name ?? "?"}#${pr.number}`, title: pr.title, url: pr.url, repo: pr.repository?.nameWithOwner,
      fact: `${pr.author?.login ? `@${pr.author.login} · ` : ""}moved ${ago(Date.parse(pr.updatedAt))} ago`, tone: "muted" });
  }
  const b = data.branch;
  if (b?.name && !b.pr) g.tickets.push({ ref: b.name, title: `${b.repo}: the branch checked out in the focused pane`, fact: "current branch · no PR yet", tone: "working", url: null });
  for (const x of tk?.tickets ?? []) {
    if (linked.has(x.key)) continue;
    const role = x.roles.includes("qa") ? (x.roles.includes("assignee") ? "assignee & QA reviewer" : "QA reviewer") : null;
    g.tickets.push({ ref: x.key, title: x.title, url: x.url, fact: [role, x.status, x.priority].filter(Boolean).join(" · ") || "no PR", tone: "accent" });
  }
  return g;
}

function startSize() {
  const room = shared(ROOM) ?? { w: 1000, h: 700 }, kept = shared(SIZE);
  const fit = (v, min, max) => Math.round(Math.max(Math.min(min, max), Math.min(v, max)));
  return kept?.w > 0 && kept?.h > 0
    ? { w: fit(kept.w, MIN_W, room.w / FW), h: fit(kept.h, MIN_H, room.h / FH) }
    : { w: room.w, h: room.h };
}

export default class DayStart extends View {
  init(_props, cx) {
    this.launcher = !props()?.doc;
    if (this.launcher) return;
    const kept = shared(DATA);
    this.data = kept && typeof kept === "object" && !Array.isArray(kept) ? kept : null;
    this.tickets = { missing: true };
    this.aug = { notes: [], skulls: [], commits: [], branch: null, elsewhere: false };
    this.size = startSize();
    this.drag = null; // while resizing: { edge: "e" | "s" | "se", x, y, w, h } at the press
    this.handle = cx.focus_handle();
    this.busy = false;
    this.stages = {};
    this.health = { done: 0, total: 0 };
    // The pane this was opened over: its folder for the branch and for ASK THE COGITATOR.
    const f = focused();
    this.origin = { cwd: f?.cwd ?? null, machine: spaces().find((s) => s.id === f?.space)?.machine ?? null };
    if (checking()) return;
    cx.timer.after(200, () => this.handle.focus());
    this.beat();
    this.readTickets(cx);
    this.readAugment(cx);
    this.refresh(cx);
    cx.timer.every(BEAT, () => this.beat());
    cx.timer.every(AUG_BEAT, (cx) => this.readAugment(cx));
    cx.timer.every(TICK, (cx) => this.readTickets(cx));
    cx.timer.every(EVERY, (cx) => { if (window()?.visible !== false) this.refresh(cx); });
  }

  beat() {
    const id = props()?.overlay;
    if (id) setShared(OPEN, { id, at: Date.now() });
  }
  close() { if (!this.launcher) setShared(OPEN, null); } // Herdr calls it too when the window goes; the launcher leaves OPEN to the window
  shut() { this.close(); closeOverlay(props()?.overlay); }

  readTickets(cx) {
    cx.spawn(async (cx) => {
      const text = await readTextFile(FILE()).catch(() => null);
      if (text !== this.ticketText) {
        this.ticketText = text;
        this.tickets = parseTickets(text);
      }
      this.stages.tickets = this.tickets.missing || this.tickets.broken ? "fail" : "done";
      cx.notify();
    });
  }

  // The augmentorium's work, from files (and, rarely, git log in the augment worktree and pgrep): the
  // open notes, the skulls at work, the commits waiting for the petition. The space and the skulls'
  // state are read live from Herdr in augmentItems().
  readAugment(cx) {
    if (this.augBusy) return;
    this.augBusy = true;
    cx.spawn(async (cx) => {
      try {
        const D = AUG(), read = (f) => readTextFile(D + f).catch(() => null);
        const [todos, claimed, skipped, skulls, branch] = await Promise.all(["todos.md", "augment-claimed", "augment-skipped", "augment-skulls", "augment-branch"].map(read));
        const taken = new Set([...(claimed ?? "").split("\n"), ...(skipped ?? "").split("\n")].filter(Boolean));
        const notes = [];
        for (const l of (todos ?? "").split("\n")) {
          const m = l.match(/^\s*[-*] \[ \] (.*)$/);
          if (m && !taken.has(m[1])) notes.push(m[1]);
        }
        const mine = (skulls ?? "").split("\n").filter(Boolean).map((l) => {
          const [id, terminal, pane, ...note] = l.split("\t");
          return { id, terminal, pane, note: note.join("\t") };
        });
        const next = { ...this.aug, notes, skulls: mine, branch: branch?.trim() || null };
        if (Date.now() - (this.augGitAt ?? 0) > AUG_GIT || next.branch !== this.aug.branch) {
          this.augGitAt = Date.now();
          next.commits = [];
          if (next.branch) {
            const r = await sh("git", ["log", "--format=%h %s", "origin/main..HEAD"], { cwd: `${D}augment` });
            if (r.code === 0) next.commits = r.stdout.split("\n").filter(Boolean);
          }
          next.elsewhere = !spaces().some((s) => s.named && s.name === AUGMENT_SPACE) && (await sh("pgrep", ["-f", WATCHER])).code === 0;
        }
        if (JSON.stringify(next) !== JSON.stringify(this.aug)) this.aug = next;
      } finally {
        this.augBusy = false;
        cx.notify();
      }
    });
  }

  // The AUGMENTORIUM widget's lines: the augmentor, each skull, the commits awaiting the petition,
  // the open notes. A click shows the space / the skull's pane, or opens the AUGMENTATIONS notes.
  augmentItems() {
    const a = this.aug, out = [];
    const sp = spaces().find((s) => s.named && s.name === AUGMENT_SPACE);
    const waits = (st) => st === "blocked";
    const show = () => { if (sp) run("space.select", { id: sp.id }); };
    if (sp) {
      const w = waits(sp.status);
      out.push({ ref: "AUGMENTOR", title: `the ${AUGMENT_SPACE} ${w ? "waits for thee" : "watches the notes"}`, fact: w ? "a question awaits: click to show it" : "working", tone: w ? "blocked" : "working", act: show, hint: "Show the AUGMENTORIUM" });
    } else if (a.elsewhere) {
      out.push({ ref: "AUGMENTOR", title: "a watcher runs outside the AUGMENTORIUM", fact: "another session augments", tone: "working" });
    } else {
      out.push({ ref: "AUGMENTOR", title: "slumbers: no augmentor runs", fact: "AUGMENT in AUSPEX starts it", tone: "dim" });
    }
    for (const k of a.skulls) {
      const term = terminals().find((x) => x.address === k.terminal);
      const raw = term ? (typeof term.status === "object" ? term.status?.state : term.status) ?? "idle" : null;
      const w = waits(raw);
      out.push({ ref: `skull ${k.id.slice(-4)}`, title: k.note, tone: !term ? "dim" : w ? "blocked" : raw === "working" ? "working" : "muted",
        fact: !term ? "no longer in the noosphere" : w ? "waits for thee" : raw === "working" ? "at work" : raw,
        act: term ? () => { show(); run("pane.focus", k.pane ? { pane: k.pane } : { terminal: k.terminal }); } : null, hint: "Show the skull's pane" });
    }
    if (a.commits.length) {
      out.push({ ref: "PETITION", title: `${a.commits.length} note${a.commits.length > 1 ? "s" : ""} await the petition`, fact: "wh:petition publishes them", tone: "done",
        detail: a.commits.slice(0, 12).join("\n") });
    }
    for (const n of a.notes) out.push({ ref: "note", title: n, fact: "awaits a skull", tone: "muted", act: () => this.openNotes(), hint: "Open the AUGMENTATIONS notes" });
    return out;
  }

  openNotes() {
    openOverlay({ mod: "auspex", kind: "dialog", width: 760, height: 0.7, props: { notes: true } });
  }

  // The Rite of Augury: gh asked in stages; the dashboard is replaced once all have answered.
  refresh(cx) {
    if (this.busy) return;
    this.busy = true;
    this.error = null;
    this.stages = { tickets: this.stages.tickets };
    this.health = { done: 0, total: 0 };
    cx.notify();
    cx.spawn(async (cx) => {
      const step = (k, s) => { this.stages[k] = s; cx.notify(); };
      const errors = [];
      try {
        step("gh", "run");
        const who = await sh("gh", ["api", "user", "--jq", ".login"]);
        if (who.code !== 0) { step("gh", "fail"); throw new Error(`gh: ${first(who.stderr) || "not signed in (gh auth login)"}`); }
        step("gh", "done");
        const me = who.stdout.trim();
        step("authored", "run"); step("reviews", "run");
        const [mine, asked] = await Promise.all([
          sh("gh", ["search", "prs", "--author", "@me", "--state", "open", "--limit", "50", "--json", "repository,number,title,url,isDraft,updatedAt"]),
          sh("gh", ["search", "prs", "--review-requested", "@me", "--state", "open", "--limit", "30", "--json", "repository,number,title,url,updatedAt,author"]),
        ]);
        const parse = (r, k) => {
          if (r.code !== 0) { step(k, "fail"); errors.push(`gh search (${k}): ${first(r.stderr)}`); return []; }
          try { const v = JSON.parse(r.stdout || "[]"); step(k, "done"); return Array.isArray(v) ? v : []; }
          catch { step(k, "fail"); errors.push(`gh search (${k}): unreadable answer`); return []; }
        };
        const authored = parse(mine, "authored"), reviews = parse(asked, "reviews");
        const fresh = authored.filter((p) => Date.now() - Date.parse(p.updatedAt) < STALE_DAYS * DAY);
        this.health = { done: 0, total: fresh.length };
        step("health", "run"); step("branch", "run");
        const health = {};
        let failed = 0;
        await Promise.all([
          pool(fresh, 6, async (p) => {
            const r = await sh("gh", ["pr", "view", String(p.number), "-R", p.repository?.nameWithOwner ?? "",
              "--json", "reviewDecision,mergeable,statusCheckRollup,reviews,comments,reviewRequests", "--jq", HEALTH_JQ]);
            try { health[p.url] = r.code === 0 ? JSON.parse(r.stdout) : null; } catch { health[p.url] = null; }
            if (!health[p.url]) failed++;
            this.health.done++;
            cx.notify();
          }),
          this.branch().then((b) => { this.branchInfo = b; step("branch", "done"); }),
        ]);
        if (failed) errors.push(`gh pr view failed for ${failed} of ${fresh.length} petitions`);
        step("health", failed === fresh.length && fresh.length ? "fail" : "done");
        this.data = { at: Date.now(), me, authored, reviews, health, branch: this.branchInfo ?? null, errors };
        setShared(DATA, this.data);
      } catch (e) {
        this.error = String(e?.message ?? e);
      } finally {
        this.busy = false;
        cx.notify();
      }
    });
  }

  // The focused pane's branch (local spaces only): its name and repo, and whether it has a PR.
  async branch() {
    const cwd = this.origin.cwd;
    if (!cwd || this.origin.machine) return null;
    const b = await sh("git", ["branch", "--show-current"], { cwd });
    const name = b.code === 0 ? b.stdout.trim() : "";
    if (!name || ["main", "master", "develop", "trunk"].includes(name)) return null;
    const head = await sh("git", ["symbolic-ref", "--short", "refs/remotes/origin/HEAD"], { cwd });
    if (head.code === 0 && head.stdout.trim() === `origin/${name}`) return null;
    const top = await sh("git", ["rev-parse", "--show-toplevel"], { cwd });
    const repo = top.stdout.trim().split("/").pop() || cwd;
    const pr = await sh("gh", ["pr", "list", "--head", name, "--state", "all", "--limit", "1", "--json", "number,url"], { cwd });
    let found = null;
    try { found = pr.code === 0 ? JSON.parse(pr.stdout || "[]")[0] ?? null : { unknown: true }; } catch { found = { unknown: true }; }
    return { name, repo, pr: found };
  }

  // A PR or ticket in the browser (only on a click).
  open(url) {
    if (!url) return;
    const p = window()?.platform;
    sh(p === "macos" ? "open" : p === "windows" ? "explorer" : "xdg-open", [url]);
  }

  // ASK THE COGITATOR: Claude (company profile: the skill lives there) beside the focused pane, in its
  // folder, running start-day and asked to leave the tickets in the file this dashboard reads.
  summon() {
    const prompt = "Start my day: run the start-day skill. When you have the Jira tickets, also write them to " +
      `${FILE()} (overwrite it) as JSON for the Day Start dashboard: {"updated": "<ISO time now>", "jira": "connected", ` +
      `"tickets": [{"key": "ABC-123", "title": "<short summary>", "status": "<status>", "priority": "<priority>", "url": "<browse link>", "roles": ["assignee" and/or "qa"]}]}, ` +
      "with only the tickets that aren't Done and where I am the assignee or the QA Reviewer (the \"QA Reviewer\" user field: " +
      "e.g. JQL (assignee = currentUser() OR \"QA Reviewer\" = currentUser()) AND statusCategory != Done; look the field up if it is named differently), " +
      "roles saying which: summary only, never descriptions or comments. " +
      `If Jira isn't connected, write {"updated": "<ISO time now>", "jira": "disconnected", "tickets": []}.`;
    run("terminal.open", { place: "right", folder: (!this.origin.machine && this.origin.cwd) || home(), name: "start-day",
      argv: [`${home()}/.local/bin/claude-ws`, "--profile", "company", "--", prompt] });
  }

  // The launcher: once laid out, its size is the default window size; then the real window, centered.
  launch(size, cx) {
    if (this.launched || checking()) return;
    this.launched = true;
    if (size?.width > 0 && size?.height > 0) setShared(ROOM, { w: Math.round(size.width), h: Math.round(size.height) });
    cx.spawn(async () => {
      // Open already (its beat is fresh): the launcher closes it, so the shortcut toggles.
      const open = shared(OPEN);
      if (open?.id && Date.now() - open.at < 2 * BEAT + 1000) {
        closeOverlay(open.id);
        setShared(OPEN, null);
        closeOverlay(props().overlay);
        return;
      }
      const room = shared(ROOM), sz = startSize();
      const at = { x: Math.max(0, Math.round((room.w / FW - sz.w) / 2)), y: Math.max(0, Math.round((room.h / FH - sz.h) / 2)) };
      const id = openOverlay({ mod: "day-start", kind: "window", frame: "none", key: "day-start-window", at, props: { doc: true } });
      setShared(OPEN, { id, at: Date.now() });
      closeOverlay(props().overlay);
    });
  }

  // Resizing, as the census: a press on a grip starts it; while it lasts, a margin and a layer over
  // everything catch the moves and the release.
  grab(edge, e, cx) {
    cx.stop_propagation();
    this.handle.focus();
    this.drag = { edge, x: e.position.x, y: e.position.y, w: this.size.w, h: this.size.h };
    cx.notify();
  }
  stretch(e, cx) {
    const d = this.drag;
    if (!d) return;
    const w = d.edge === "s" ? d.w : Math.max(MIN_W, Math.round(d.w + e.position.x - d.x));
    const h = d.edge === "e" ? d.h : Math.max(MIN_H, Math.round(d.h + e.position.y - d.y));
    if (w === this.size.w && h === this.size.h) return;
    this.size = { w, h };
    cx.notify();
  }
  release(cx) {
    if (!this.drag) return;
    this.drag = null;
    setShared(SIZE, this.size);
    cx.notify();
  }

  tone(t, name) { return t[name] ?? t.foreground; }

  // The cog-and-skull of the sidebar brand, at any size: the brass cog turning, the bionic eye pulsing.
  emblem(t, s) {
    const on = motion(), k = s / 30;
    return div().relative().size(s).flex_none()
      .child(svg("mods/chrome-mechanicus/gear.svg").absolute().left(0).top(0).size(s).text_color(t.accent).when(on, (el) => el.spin(s > 40 ? 7000 : 9000)))
      .child(image("mods/chrome-mechanicus/skull.svg").absolute().left(7 * k).top(6 * k).w(16 * k).h(18 * k))
      .child(div().absolute().left(16.4 * k).top(12.9 * k).size(2.5 * k).rounded_full().bg("#ff4a3a")
        .when(on, (el) => el.loop("opacity", { from: 0.25, to: 1, period: 1600 })));
  }

  stageMark(t, state) {
    if (state === "run") return motion() ? svg("mods/chrome-mechanicus/spinner.svg").size(11).flex_none().text_color(t.working).spin(900)
      : div().size(7).flex_none().bg(t.working);
    if (state === "done") return svg("mods/chrome-mechanicus/check.svg").size(11).flex_none().text_color(t.done);
    if (state === "fail") return svg("mods/chrome-mechanicus/x.svg").size(11).flex_none().text_color(t.blocked);
    return div().size(7).flex_none().border(1).border_color(t.dim);
  }

  // The stage being worked (for the litany).
  current() { return (STAGES.find(([k]) => this.stages[k] === "run") ?? STAGES[1])[0]; }

  // The Rite of Augury, shown until the first dashboard: emblem with rising incense, the litany of the
  // stage at work, binharic cant scrolling past and the stages ticked off.
  rite(t) {
    const on = motion();
    const mote = (x, period, delay) => div().absolute().left(x).top(40).size(3).rounded_full().bg(t.muted).opacity(0.5)
      .when(on, (el) => el.loop("top", { from: 34 + delay, to: 0, period, easing: "linear" }).loop("opacity", { from: 0.05, to: 0.55, period: period / 2 }));
    const censer = div().relative().w(150).h(150).flex_none().flex().items_end().justify_center()
      .child(mote(48, 3400, 0)).child(mote(72, 2600, 6)).child(mote(97, 3900, 3)).child(mote(60, 3000, 10)).child(mote(86, 2200, 8))
      .child(this.emblem(t, 96));
    const cant = (r, ms) => div().text_size(10).text_color(t.border).when(on, (el) => el.frames(cantRow(r), ms)).when(!on, (el) => el.child(cantRow(r)[0]));
    const kind = this.current();
    const steps = v_flex().gap(5).w(380).children(STAGES.map(([k, label]) => {
      const s = this.stages[k] ?? "wait";
      const extra = k === "health" && this.health.total ? ` ${this.health.done}/${this.health.total}` : k === "tickets" && s === "fail" ? ": no augury yet" : "";
      return h_flex().gap(8).items_center().text_size(11)
        .child(div().w(12).flex_none().flex().justify_center().child(this.stageMark(t, s)))
        .child(div().text_color(s === "run" ? t.foreground : s === "done" ? t.muted : t.dim).child(label + extra));
    }));
    return v_flex().size_full().items_center().justify_center().gap(14)
      .child(div().text_size(10.5).text_color(t.dim).child("+++ RITE OF AUGURY +++"))
      .child(censer)
      .child(div().text_size(14).text_color(t.accent).when(on, (el) => el.frames(riteFrames(kind), 420)).when(!on, (el) => el.child(RITES[kind][0] + "…")))
      .child(div().text_size(10).text_color(t.accent).when(on, (el) => el.frames(PULSE, 140)).when(!on, (el) => el.child(PULSE[3])))
      .child(v_flex().items_center().gap(2).child(cant(0, 130)).child(cant(1, 190)).child(cant(2, 160)))
      .child(steps)
      .when(!!this.error, (el) => el.child(div().max_w(520).text_size(11).text_color(t.blocked).child(`The rite faltered: ${this.error}`)));
  }

  // One widget: a header plate (glyph, lore name, the skill's name, count) and one line per item.
  widget(t, grp, items, stop) {
    const c = this.tone(t, grp.tone);
    const row = (it, i) => h_flex().id(`it-${grp.id}-${i}`).h(22).flex_none().px(10).gap(8).items_center()
      .when(!!(it.url || it.act), (el) => el.cursor_pointer().hover((s) => s.bg(t.hover)).on_click(() => (it.act ? it.act() : this.open(it.url))))
      .on_mouse_down("left", stop)
      .tooltip([`${it.repo ? `${it.repo} · ` : ""}${it.ref}`, it.title, it.fact, it.detail, it.act ? it.hint : null, it.url ? `Open ${it.url}` : null].filter(Boolean).join("\n"))
      .child(div().size(6).flex_none().bg(this.tone(t, it.tone)))
      .child(div().flex_none().text_size(10.5).text_color(t.muted).child(it.ref))
      .child(div().flex_1().min_w(0).truncate().text_size(11).text_color(t.foreground).child(it.title))
      .child(div().flex_none().max_w(260).truncate().text_size(10).text_color(this.tone(t, it.tone === "muted" ? "dim" : it.tone)).child(it.fact));
    const empty = grp.id === "tickets" ? this.ticketNote() : "none: the Omnissiah is pleased";
    return v_flex().flex_none().border(1).border_color(items.length ? t.input : t.border).bg(t.popover)
      .child(h_flex().h(28).flex_none().pr(10).gap(8).items_center().bg(t.chrome).border_b(1).border_color(t.border)
        .child(div().w(3).h_full().flex_none().bg(items.length ? c : t.border))
        .child(div().w(14).flex_none().text_size(12).text_color(items.length ? c : t.dim).child(grp.glyph))
        .child(div().flex_none().text_size(11).text_color(items.length ? t.foreground : t.dim).child(grp.name))
        .child(div().flex_1().min_w(0).truncate().text_size(9.5).text_color(t.dim).child(grp.plain))
        .child(div().flex_none().min_w(24).px(5).text_size(12).text_color(items.length ? c : t.dim).border(1)
          .border_color(items.length ? c : t.border).flex().justify_center().child(String(items.length))))
      .when(!items.length, (el) => el.child(div().px(12).py(6).text_size(10.5).text_color(t.dim).child(empty)))
      .children(items.slice(0, grp.cap ?? items.length).map(row))
      .when(items.length > (grp.cap ?? Infinity), (el) => el.child(div().px(12).py(3).text_size(10).text_color(t.dim)
        .child(`… and ${items.length - grp.cap} more`)));
  }

  // What the tickets widget says about its source.
  ticketNote() {
    const tk = this.tickets;
    if (tk.missing) return "No ticket augury yet: ASK THE COGITATOR runs /start-day and leaves the Jira tickets here.";
    if (tk.broken) return "The ticket augury is unreadable: ASK THE COGITATOR writes it again.";
    if (tk.jira === "disconnected") return "Jira isn't connected: run /mcp in Claude to sign in, then ASK THE COGITATOR.";
    return "none: every ticket has its petition";
  }

  // What wasn't checked, as the skill reports it.
  notes(groups) {
    const out = [];
    const tk = this.tickets, d = this.data;
    if (this.error) out.push(`the rite faltered: ${this.error}`);
    for (const e of d?.errors ?? []) out.push(e);
    if (tk.missing) out.push("tickets: no augury yet (ASK THE COGITATOR)");
    else if (tk.broken) out.push("tickets: the augury file is unreadable");
    else if (tk.jira === "disconnected") out.push("tickets: Jira not connected (/mcp in Claude)");
    else out.push(`tickets: augury of ${ago(tk.updated) || "?"} ago${tk.updated && Date.now() - tk.updated > DAY ? " (stale: ask again)" : ""}`);
    if (groups.stale.length) out.push(`${groups.stale.length} older petitions not health-checked`);
    if (d?.branch?.pr?.unknown) out.push("current branch: gh couldn't say whether it has a PR");
    out.push("titles only: no PR or ticket body is read");
    return out;
  }

  render(cx) {
    if (this.launcher) return div().id("day-start-launcher").size_full().on_size_change((size, cx) => this.launch(size, cx));
    const t = theme();
    const on = motion();
    const stop = (_e, cx) => { cx.stop_propagation(); this.handle.focus(); };
    const { w, h } = this.size;
    const d = this.drag;
    const groups = sortOut(this.data, this.tickets);
    groups.augment = this.augmentItems();

    const button = (id, label, tip, action, opts = {}) => div().id(id).px(8).h(22).flex().flex_none().items_center().gap(5).text_size(10.5)
      .border(1).border_color(opts.strong ? t.accent : t.input).text_color(opts.off ? t.dim : opts.strong ? t.accent : t.muted)
      .when(!opts.off, (el) => el.cursor_pointer().hover((s) => s.bg(t.hover).text_color(t.foreground)).on_click((_e, cx) => action(cx)))
      .on_mouse_down("left", stop).tooltip(tip).child(label);
    const note = this.busy
      ? div().text_size(10).text_color(t.muted).when(on, (el) => el.frames(riteFrames(this.current()), 420)).when(!on, (el) => el.child("auguring…"))
      : div().text_size(10).text_color(this.error ? t.blocked : t.dim).child(this.error ? "the rite faltered" : this.data ? `augury ${ago(this.data.at)} ago` : "");

    const header = h_flex().h(36).flex_none().px(14).gap(8).items_center().border_b(1).border_color(t.input).bg(t.chrome)
      .text_size(12).text_color(t.accent)
      .child(this.emblem(t, 22))
      .child(div().flex_none().child("DAY START"))
      .child(div().flex_none().text_size(10.5).text_color(t.dim).child("+++ litany of the morning +++"))
      .child(div().flex_1())
      .child(note)
      .when(this.busy && on, (el) => el.child(div().flex_none().text_size(9).text_color(t.accent).frames(PULSE, 140)))
      .child(button("re-augur", "⟳ RE-AUGUR", "Ask gh again", (cx) => this.refresh(cx), { off: this.busy }))
      .child(button("summon", "ASK THE COGITATOR", "Claude in a split beside the focused pane runs /start-day and leaves the Jira tickets for this dashboard",
        () => this.summon(), { strong: true }))
      .child(div().id("close-day-start").px(6).cursor_pointer().text_color(t.dim)
        .hover((el) => el.text_color(t.foreground)).tooltip("Close (Esc)")
        .on_mouse_down("left", stop).on_click(() => this.shut())
        .child(svg("mods/chrome-mechanicus/x.svg").size(13)));

    let body;
    if (!this.data) body = this.rite(t);
    else {
      // NEXT RITE: the first item of the most pressing group.
      // The augmentorium only counts when the augmentor or a skull waits for you (amber).
      const nextGroup = NEXT.find((id) => (id === "augment" ? groups.augment.some((x) => x.tone === "blocked") : groups[id].length));
      const next = nextGroup === "augment" ? groups.augment.find((x) => x.tone === "blocked") : nextGroup ? groups[nextGroup][0] : null;
      const tile = (grp) => {
        const n = groups[grp.id].length, c = n ? this.tone(t, grp.tone) : t.dim;
        return v_flex().px(10).py(5).gap(1).border(1).border_color(n ? t.input : t.border).bg(t.chrome).min_w(74).flex_none()
          .tooltip(`${grp.name}: ${grp.plain}`)
          .child(div().text_size(16).text_color(c).child(String(n)))
          .child(div().text_size(8.5).text_color(t.dim).child(grp.plain.split(":")[0].toUpperCase()));
      };
      const nextBox = h_flex().id("next-rite").flex_1().min_w(160).h_full().px(12).gap(10).items_center().border(1)
        .border_color(next ? this.tone(t, next.tone) : t.border).bg(t.popover)
        .when(!!(next?.url || next?.act), (el) => el.cursor_pointer().hover((s) => s.bg(t.hover)).on_click(() => (next.act ? next.act() : this.open(next.url))))
        .on_mouse_down("left", stop)
        .child(div().flex_none().text_size(10).text_color(t.accent).child("NEXT RITE"))
        .child(next
          ? v_flex().flex_1().min_w(0)
            .child(div().truncate().text_size(11.5).text_color(t.foreground).child(`${next.ref} · ${next.title}`))
            .child(div().truncate().text_size(10).text_color(this.tone(t, next.tone === "muted" ? "dim" : next.tone))
              .child(`${GROUPS.find((x) => x.id === nextGroup).plain}: ${next.fact}`))
          : div().flex_1().text_size(11).text_color(t.dim).child("Nothing awaits: the forge is quiet."));
      const strip = h_flex().flex_none().h(52).px(14).py(8).gap(8).items_center().border_b(1).border_color(t.border)
        .children(GROUPS.map(tile)).child(nextBox);

      // The widgets in columns as wide as the window allows, each next one into the shortest column.
      const cols = w >= 1180 ? 3 : w >= 760 ? 2 : 1;
      const columns = Array.from({ length: cols }, () => ({ h: 0, items: [] }));
      for (const grp of GROUPS) {
        const col = columns.reduce((a, b) => (b.h < a.h ? b : a));
        col.items.push(this.widget(t, grp, groups[grp.id], stop));
        col.h += 30 + Math.max(1, groups[grp.id].length) * 22 + 10;
      }
      const grid = h_flex().w_full().items_start().gap(10).p(12)
        .children(columns.map((c) => v_flex().flex_1().min_w(0).gap(10).children(c.items)));
      const scroll = div().id("day-start-widgets").size_full().overflow_y_scrollbar().on_mouse_down("left", stop).child(grid);
      const sweep = div().id("day-start-sweep").relative().flex_1().min_h(0)
        .on_size_change((size, cx) => { if (Math.abs((this.sweepH ?? 0) - size.height) > 1) { this.sweepH = size.height; cx.notify(); } })
        .child(scroll)
        .when(this.busy && on && (this.sweepH ?? 0) > 20, (el) => el.child(div().absolute().left(0).right(0).top(0).h(2).bg(t.accent).opacity(0.3)
          .loop("top", { from: 0, to: this.sweepH - 2, period: 3000, easing: "linear" })));
      const footer = h_flex().flex_none().h(24).px(14).gap(14).items_center().border_t(1).border_color(t.border).bg(t.chrome)
        .text_size(9.5).text_color(t.dim)
        .child(div().flex_1().min_w(0).truncate().child(this.notes(groups).join("  ·  ")));
      body = v_flex().flex_1().min_h(0).child(strip).child(sweep).child(footer);
    }

    const card = v_flex().id("day-start").w(w).h(h)
      .bg(t.canvas).border(1).border_color(t.accent)
      .track_focus(this.handle)
      .on_mouse_down("left", () => this.handle.focus())
      .on_key_down((e, cx) => { if (e.key === "escape") { cx.stop_propagation(); this.shut(); } })
      .child(header)
      .child(body);
    // The grips: a strip just outside the right and bottom edges and the corner, with a brass bracket.
    const grip = (id, edge, el) => el.id(id).absolute().on_mouse_down("left", (e, cx) => this.grab(edge, e, cx));
    const cursor = (el, edge) => (edge === "e" ? el.cursor_ew_resize() : edge === "s" ? el.cursor_ns_resize() : el.cursor_nwse_resize());
    return div().id("day-start-frame").relative().pr(GRIP).pb(GRIP)
      .when(d, (el) => el.pr(CATCH).pb(CATCH))
      .child(card)
      .child(grip("grip-e", "e", div().left(w - 2).top(0).w(GRIP + 2).h(h - 12).cursor_ew_resize()))
      .child(grip("grip-s", "s", div().left(0).top(h - 2).w(w - 12).h(GRIP + 2).cursor_ns_resize()))
      .child(grip("grip-se", "se", div().left(w - 12).top(h - 12).size(12 + GRIP).cursor_nwse_resize())
        .child(div().absolute().left(1).top(1).size(9).border_r(2).border_b(2).border_color(d ? t.accent : t.dim)))
      .when(d, (el) => el.child(cursor(div().id("resize-catch").absolute().left(0).top(0).size_full(), d.edge)
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .on_mouse_move((e, cx) => this.stretch(e, cx))
        .on_mouse_up("left", (_e, cx) => this.release(cx))
        .on_hover((over, cx) => { if (!over) this.release(cx); })));
  }
}
