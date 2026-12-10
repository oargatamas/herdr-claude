// NOOSPHERIC CENSUS: a floating window (overlay kind "window": dragged by its header, remembers where
// it was dropped) reporting every live terminal as a node of the noosphere: parent → child links drawn
// as a graph (hc's parent field, as SERVITORS nests sub-agents), and for each Claude terminal a context
// dial (the last turn's input + cache creation + cache read against its window: 200k, or 1M for a
// [1m] model) and the tokens it spent since its terminal opened (its transcript's turns from then on,
// the session label changing on /clear included). Charts beside it: the token tithe per servitor and
// context saturation. Opened by the census icon in the SERVITORS header or cmd-shift-c.
//
// Canvas: each subgraph (a root and its descendants, laid out left to right) is a block, and the
// blocks are packed into the graph's room: tallest first, in shelves across the width, a block going
// under an earlier one of its shelf when it fits there. Of the shelf widths tried, the packing that
// can be drawn biggest wins, and the whole drawing (cards, text, dials, links) is scaled to fit the
// room (never above 1, nor below MIN_SCALE, where the graph scrolls instead), so a resize redraws
// it to the window's size. Header tiles and charts narrow with the window too.
//
// Data: terminals() for the tree; a Claude terminal's labels herdr.profile (company ~/.claude,
// personal ~/.claude-personal) and herdr.claude-session name its transcript,
// <config>/projects/*/<session>.jsonl. A Claude terminal without them (its hook never ran, or a
// claude started inside it cleared them) is found by its foreground process (hc get: argv[0]
// claude, its folder): the newest transcript of that folder (<config>/projects/<folder with all but
// letters and digits as ->/*.jsonl) not claimed by another terminal, in its profile's config (--profile or
// CLAUDE_CONFIG_DIR in its argv) or else in either. TALLY reads only the bytes added since the last reading
// (whole lines; an assistant message written as several lines counts once) and the tallies are
// kept in shared state, so a reopened census carries on where it stopped. Polls only while open.
// Read-only: it never writes a transcript or a terminal. The first reading waits for the launcher
// to close (closing it cancels the calls started meanwhile, which then never answer), and a reading
// that hangs anyway is given up after STALE ms so the next one can start.
//
// Remote forges: a terminal of another machine (address <machine>/tN) is read there: FIND and TALLY
// run on that machine through herdr-core (exec's `on`), one call each, config dirs under its own
// $HOME, its tallies keyed <machine>/<session>. Each machine reads on its own, apart from the local
// reading and from the others, so a slow one holds up nothing; its cards say so when it is out of
// reach (hc machine ls not "connected", or a rite that failed), keeping what was already tallied,
// or when it lacks jq or awk.
//
// Opening: what mod.open (and the SERVITORS icon) shows is only a launcher, an ordinary window of
// 82% x 80% of the Herdr window that measures itself, opens the real window and closes. The real
// one has frame "none": the mod draws its own frame and the window is as big as the mod says (a
// frame-less window is sized by its content and centered), so the default size is the launcher's
// measure, and a kept size is clamped to the Herdr window. Esc closes the window that has the
// keyboard (focused when it opens and when it's pressed); its right edge, bottom edge and
// bottom-right corner stretch it (Herdr anchors a window at its top left, so left and top can't),
// the size kept in shared state (census.size, census.room: the launcher's measure).

import { View, div, svg, PathBuilder } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { terminals, panes, focused, theme, home, exec, hc, run, shared, setShared, props, openOverlay, closeOverlay, checking } from "herdr";

const motion = () => shared("mechanicus.motion") !== false;
const EVERY = 3000;
// Node cards, the gaps of the graph and between subgraphs, in px at scale 1; the smallest scale.
const W = 264, H = 112, GX = 64, GY = 16, GB = 40, PAD = 22, MIN_SCALE = 0.4;
const STALE = 45000;
// How long one rite may take on another machine before its cards read unreachable.
const REMOTE_WAIT = 20000;
const CONFIG = { company: ".claude", personal: ".claude-personal" };
const SMALL = 200000, BIG = 1000000;
// Window size: its shared key, the limits of a drag, the grip thickness and the margin that catches the moves.
const SIZE = "census.size", ROOM = "census.room", OPEN = "census.open", MIN_W = 560, MIN_H = 340, GRIP = 6, CATCH = 240;

// tally <config dir under $HOME> <session> <offset> <since ISO> [...]: one JSON line per session with
// what the transcript gained after <offset>: the turns' token sums (only turns at or after <since> count),
// the first and last turn (to join a message split across two readings), the main thread's last
// context, its model and the profile's settings model.
const TALLY = String.raw`
for c in jq awk; do command -v $c >/dev/null 2>&1 || { printf '{"wanting":"%s"}\n' $c; exit 0; }; done
while [ $# -ge 4 ]; do
  dir=$HOME/$1 sid=$2 off=$3 since=$4; shift 4
  f=$(ls "$dir"/projects/*/"$sid".jsonl 2>/dev/null | head -n 1)
  if [ -z "$f" ]; then printf '{"session":"%s","missing":true}\n' "$sid"; continue; fi
  size=$(wc -c < "$f" | tr -d ' ')
  reset=false; if [ "$off" -gt "$size" ]; then off=0; reset=true; fi
  len=$((size - off))
  # head -c 0 is an error on macOS: nothing new reads as nothing.
  slice() { if [ "$1" -gt 0 ]; then tail -c +$((off + 1)) "$f" | head -c "$1"; fi; }
  used=$(slice "$len" | LC_ALL=C awk -v t="$len" '{ l = length($0) + 1; n += l } END { if (n > t) n -= l; print n + 0 }')
  model=$(jq -r '.model // ""' "$dir/settings.json" 2>/dev/null)
  slice "$used" | jq -c -n -R --arg s "$sid" --arg since "$since" --arg model "$model" \
    --argjson reset "$reset" --argjson to $((off + used)) '
    def n: [.input_tokens // 0, .cache_creation_input_tokens // 0, .cache_read_input_tokens // 0, .output_tokens // 0];
    [inputs | fromjson? | select(.type == "assistant" and .message.usage != null and .message.model != "<synthetic>")
      | {id: .message.id, side: (.isSidechain == true), model: .message.model, ts: (.timestamp // ""), n: (.message.usage | n)}]
    | reduce .[] as $m ({ids: [], by: {}}; (if .by[$m.id] == null then .ids += [$m.id] else . end) | .by[$m.id] = $m)
    | [.by[.ids[]] | .counted = (.ts >= $since)] as $ms
    | ($ms | map(select(.side | not)) | last) as $main
    | {session: $s, reset: $reset, to: $to, settings: $model, turns: ($ms | map(select(.counted)) | length),
       sum: ([$ms[] | select(.counted) | .n] | transpose | map(add) | if length == 0 then [0, 0, 0, 0] else . end),
       first: ($ms | first | if . then {id, n, counted} else null end),
       last: ($ms | last | if . then {id, n, counted} else null end),
       ctx: (if $main then $main.n[0] + $main.n[1] + $main.n[2] else null end), model: $main.model}'
done
`;

// find <address> <project folder under $HOME>...: the address and the newest transcripts of those folders,
// newest first (for a Claude terminal without its session label).
const FIND = String.raw`
a=$1; shift
for d in "$@"; do for f in "$HOME/$d"/*.jsonl; do [ -f "$f" ] && printf '%s\n' "$f"; done; done | tr '\n' '\0' \
  | xargs -0 ls -t 2>/dev/null | head -n 12 | sed "s|^|$a |"
`;

const fresh = () => ({ to: 0, sum: [0, 0, 0, 0], turns: 0, lastId: null, lastN: [0, 0, 0, 0], lastCounted: false, ctx: null, model: null, settings: "" });
const add = (a, b, sign = 1) => a.map((v, i) => v + sign * (b?.[i] ?? 0));
const total = (n) => n.reduce((a, b) => a + b, 0);

function fmt(n) {
  if (n == null) return "—";
  if (n < 1000) return String(n);
  if (n < 1e6) return `${(n / 1e3).toFixed(n < 1e4 ? 1 : 0)}k`;
  return `${(n / 1e6).toFixed(n < 1e7 ? 2 : 1)}M`;
}

// As SERVITORS: a title without its status glyph; a servo-skull's title label first.
const clean = (s) => (s ?? "").replace(/^[^\p{L}\p{N}\p{Ps}\p{Pi}]+/u, "").replace(/^\[ [!.] \] /, "").trim();
const rawStatus = (k) => (typeof k.status === "object" ? k.status?.state : k.status) ?? "idle";
// The machine of a terminal address (<machine>/tN), null for this one.
const machineOf = (address) => { const a = String(address), i = a.lastIndexOf("/"); return i < 0 ? null : a.slice(0, i); };
// A session's key in the tallies: apart per machine; this machine's stay bare.
const keyOf = (machine, sid) => (machine ? `${machine}/${sid}` : sid);
// Claude's project folder name for a working folder.
const slug = (cwd) => String(cwd).replace(/[^A-Za-z0-9]/g, "-");
// A profile named by a terminal's argv: claude-ws --profile <p>, or CLAUDE_CONFIG_DIR=<dir>.
function argvProfile(argv) {
  const a = (argv ?? []).map(String);
  const i = a.indexOf("--profile");
  if (i >= 0 && CONFIG[a[i + 1]]) return a[i + 1];
  const env = a.find((x) => x.startsWith("CLAUDE_CONFIG_DIR="));
  return env ? (/claude-personal/.test(env) ? "personal" : "company") : null;
}

function nameOf(k) {
  const skull = k.labels?.["servo-skull.title"];
  if (skull) return skull;
  if (k.name) return k.name;
  const title = clean(k.title);
  if (k.program?.agent && title && !/^[~/]/.test(title)) return title;
  return k.template || k.program?.name || k.agent || k.address;
}
const whereOf = (k) => k.where || k.labels?.where || (k.cwd ?? "").replace(home(), "~");

// The window's size on opening: the launcher's measure (82% x 80% of the Herdr window) by default;
// a kept size may not outgrow the Herdr window (room / 0.82 x room / 0.8).
function startSize() {
  const room = shared(ROOM) ?? { w: 1200, h: 700 }, kept = shared(SIZE);
  const fit = (v, min, max) => Math.round(Math.max(Math.min(min, max), Math.min(v, max)));
  return kept?.w > 0 && kept?.h > 0
    ? { w: fit(kept.w, MIN_W, room.w / 0.82), h: fit(kept.h, MIN_H, room.h / 0.8) }
    : { w: room.w, h: room.h };
}

export default class Census extends View {
  init(_props, cx) {
    // Kept across openings: per session its tally; per terminal its sessions and when it opened.
    const keep = (key) => { const v = shared(key); return v && typeof v === "object" && !Array.isArray(v) ? { ...v } : {}; };
    this.tally = keep("census.tally");
    this.sessions = keep("census.sessions");
    this.born = keep("census.born");
    try { this.servitorsOnly = localStorage.getItem("servitorsOnly") === "1"; } catch { this.servitorsOnly = false; }
    this.launcher = !props()?.doc;
    if (this.launcher) return;
    this.size = startSize();
    this.drag = null; // while resizing: { edge: "e" | "s" | "se", x, y, w, h } at the press
    this.handle = cx.focus_handle();
    this.busy = false;
    this.read = null; // when the last reading finished
    this.error = null;
    this.found = {}; // per terminal without labels: { session, profile } from its foreground Claude
    this.gen = 0;
    this.forges = {}; // per other machine: { busy, down, wanting } of its readings
    if (checking()) return;
    cx.timer.after(200, () => this.handle.focus());
    // The first reading only once the launcher has closed (see the header).
    cx.timer.after(800, (cx) => this.poll(cx));
    cx.timer.every(EVERY, (cx) => this.poll(cx));
  }

  // A terminal's Claude session and profile: its labels, else what its foreground process tells.
  session(k) { return k.labels?.["herdr.claude-session"] || this.found?.[k.address]?.session || null; }
  // Its config folder, under its machine's $HOME.
  configDir(k) {
    const p = k.labels?.["herdr.claude-session"] ? k.labels?.["herdr.profile"] : this.found?.[k.address]?.profile;
    return CONFIG[p] ?? CONFIG.company;
  }

  // Claude terminals of one machine (null: this one) without a session label: hc get names the
  // foreground process and its folder; the newest transcript there not claimed by another terminal
  // is taken as theirs.
  async findUnlabelled(machine, terms) {
    const found = {};
    const candidates = terms.filter((k) => !k.labels?.["herdr.claude-session"] && (k.agent || k.program?.agent));
    const claimed = new Set(terms.map((k) => k.labels?.["herdr.claude-session"]).filter(Boolean));
    const runs = []; // per terminal: its address and the project folders to look in
    const want = new Map();
    await Promise.all(candidates.map(async (k) => {
      const r = await hc(["get", k.address, "--json"]).catch(() => null);
      let g = null;
      try { g = JSON.parse(r?.stdout ?? ""); } catch { return; }
      const fg = g?.foreground;
      if (!fg?.argv?.length || !/(^|\/)claude$/.test(String(fg.argv[0]))) return;
      const profile = k.labels?.["herdr.profile"] || argvProfile(fg.argv) || argvProfile(g.argv ?? k.argv);
      const dirs = (profile ? [profile] : ["company", "personal"]).map((p) => `${CONFIG[p]}/projects/${slug(fg.cwd ?? g.cwd ?? k.cwd)}`);
      want.set(k.address, profile);
      runs.push([k.address, ...dirs]);
    }));
    const lists = await Promise.all(runs.map((a) => exec("sh", ["-c", FIND, "census", ...a], { on: machine, timeout: machine ? REMOTE_WAIT : 10000 }).catch(() => null)));
    for (const r of lists) {
      for (const line of (r?.stdout ?? "").split("\n")) {
        const m = line.match(/^(\S+) (.*\/(\.claude(?:-personal)?)\/projects\/[^/]+\/([\w-]+)\.jsonl)$/);
        if (!m || found[m[1]] || claimed.has(m[4])) continue;
        found[m[1]] = { session: m[4], profile: want.get(m[1]) ?? (m[3] === ".claude-personal" ? "personal" : "company") };
        claimed.add(m[4]);
      }
    }
    for (const a of Object.keys(this.found)) if (machineOf(a) === machine) delete this.found[a];
    Object.assign(this.found, found);
  }

  // The window's beat, for the launcher to tell it is open; its goodbye when it closes.
  beat() {
    const id = props()?.overlay;
    if (id) setShared(OPEN, { id, at: Date.now() });
  }
  close() { setShared(OPEN, null); }

  // One machine's reading (null: this one): finds, dates and tallies its Claude terminals.
  // Returns the rite's complaint, if any; `mine` is false once the reading was given up on.
  async gather(machine, terms, mine) {
    const wait = machine ? REMOTE_WAIT : STALE - 5000;
    await this.findUnlabelled(machine, terms);
    if (!mine()) return null;
    const claude = terms.filter((k) => this.session(k));
    // When each terminal opened: terminals() may not carry it, hc get does. Unanswered, it is
    // asked again next time, and the terminal waits: tallied undated, it would count everything.
    await Promise.all(claude.filter((k) => this.born[k.address] == null).map(async (k) => {
      let ms = Number(k.created_ms) || null;
      if (!ms) {
        const r = await hc(["get", k.address, "--json"]).catch(() => null);
        try { ms = Number(JSON.parse(r?.stdout ?? "").created_ms) || 0; } catch { return; }
      }
      this.born[k.address] = ms;
    }));
    if (!mine()) return null;
    const args = [];
    const wanted = new Set();
    for (const k of claude) {
      const born = this.born[k.address];
      if (born == null) continue;
      const sid = this.session(k);
      const list = this.sessions[k.address] ?? [];
      if (!list.includes(sid)) this.sessions[k.address] = [...list, sid];
      for (const s of this.sessions[k.address]) {
        if (wanted.has(s)) continue;
        wanted.add(s);
        args.push(this.configDir(k), s, String(this.tally[keyOf(machine, s)]?.to ?? 0), born ? new Date(born).toISOString() : "");
      }
    }
    if (!args.length) return null;
    const r = await exec("sh", ["-c", TALLY, "census", ...args], { on: machine, timeout: wait });
    if (!mine()) return null;
    let wanting = null;
    for (const line of (r.stdout ?? "").split("\n")) {
      if (!line.trim()) continue;
      try {
        const o = JSON.parse(line);
        if (o.wanting) wanting = o.wanting;
        else this.merge(o, machine);
      } catch {}
    }
    if (machine) {
      this.forges[machine] = { ...this.forges[machine], wanting };
      if (r.code !== 0 && !r.stdout?.trim()) throw new Error("no answer from the forge");
    }
    const fault = r.code === 0 ? null : (r.stderr || "the tally rite faltered").trim().split("\n")[0];
    return wanting && !machine ? `${wanting} wanting` : fault;
  }

  // The state of the other machines, as hc machine ls tells it; null if it didn't answer.
  async machineStates() {
    const r = await hc(["machine", "ls", "--json"]).catch(() => null);
    try { return new Map(JSON.parse(r.stdout).machines.map((m) => [m.name, m.state])); } catch { return null; }
  }

  // Reads one other machine, on its own beat: it neither waits for the others nor holds them up.
  forge(machine, terms, cx) {
    const f = this.forges[machine];
    if (f?.busy && Date.now() - f.busy < STALE) return;
    const at = Date.now();
    this.forges[machine] = { ...f, busy: at };
    cx.spawn(async (cx) => {
      const mine = () => this.forges[machine]?.busy === at;
      let down = false;
      try {
        await this.gather(machine, terms, mine);
      } catch {
        down = true; // unreachable, or the rite outlasted REMOTE_WAIT
      }
      if (!mine()) return;
      this.forges[machine] = { ...this.forges[machine], busy: false, down };
      this.keep();
      cx.notify();
    });
  }

  // Forgets closed terminals and the tallies nobody holds; those of a machine out of reach stay.
  prune(live, states) {
    const liveSet = new Set(live.map((k) => k.address));
    const gone = (a) => {
      const m = machineOf(a);
      return !liveSet.has(a) && (!m || (!!states && (!states.has(m) || states.get(m) === "connected")));
    };
    for (const a of Object.keys(this.born)) if (gone(a)) delete this.born[a];
    for (const a of Object.keys(this.sessions)) if (gone(a)) delete this.sessions[a];
    for (const a of Object.keys(this.found)) if (gone(a)) delete this.found[a];
    const held = new Set(Object.entries(this.sessions).flatMap(([a, list]) => list.map((s) => keyOf(machineOf(a), s))));
    for (const key of Object.keys(this.tally)) if (!held.has(key)) delete this.tally[key];
  }

  keep() {
    setShared("census.tally", this.tally);
    setShared("census.sessions", this.sessions);
    setShared("census.born", this.born);
  }

  poll(cx) {
    this.beat();
    if (this.busy && Date.now() - this.busy < STALE) return;
    const gen = ++this.gen;
    this.busy = Date.now();
    cx.spawn(async (cx) => {
      const mine = () => gen === this.gen; // a reading given up on drops what it brings back late
      try {
        const live = terminals().filter((k) => k.state === "live");
        const byMachine = new Map();
        for (const k of live) {
          const m = machineOf(k.address);
          byMachine.set(m, [...(byMachine.get(m) ?? []), k]);
        }
        const remote = [...byMachine.keys(), ...Object.keys(this.sessions).map(machineOf)].some(Boolean);
        const states = remote ? await this.machineStates() : null;
        if (!mine()) return;
        this.prune(live, states);
        for (const [machine, terms] of byMachine) {
          if (!machine) continue;
          if (states && states.get(machine) !== "connected") this.forges[machine] = { down: true };
          else this.forge(machine, terms, cx);
        }
        const error = await this.gather(null, byMachine.get(null) ?? [], mine);
        if (!mine()) return;
        this.error = error;
        this.keep();
        this.read = Date.now();
      } catch (e) {
        if (mine()) this.error = String(e?.message ?? e);
      } finally {
        if (mine()) { this.busy = false; cx.notify(); }
      }
    });
  }

  // Adds one reading to its session's tally. A message cut by the last reading comes again whole:
  // what was counted for it is taken back first.
  merge(o, machine) {
    if (!o?.session) return;
    const key = keyOf(machine, o.session);
    if (o.missing) { this.tally[key] = { ...(this.tally[key] ?? fresh()), missing: true }; return; }
    const st = o.reset || !this.tally[key] ? fresh() : { ...this.tally[key] };
    st.missing = false;
    if (o.first && st.lastId === o.first.id && st.lastCounted) { st.sum = add(st.sum, st.lastN, -1); st.turns -= 1; }
    st.sum = add(st.sum, o.sum);
    st.turns += o.turns ?? 0;
    if (o.last) { st.lastId = o.last.id; st.lastN = o.last.n; st.lastCounted = o.last.counted; }
    if (o.ctx != null) st.ctx = o.ctx;
    if (o.model) st.model = o.model;
    st.settings = o.settings ?? "";
    st.to = o.to;
    this.tally[key] = st;
  }

  // One terminal's reading: tokens over all its sessions, context of the current one.
  reading(k) {
    const sid = this.session(k);
    if (!sid) return null;
    const machine = machineOf(k.address);
    const now = this.tally[keyOf(machine, sid)];
    const forge = machine ? this.forges?.[machine] : null;
    // Out of reach or ill equipped: say so, unless an earlier reading still has figures to show.
    if (!now && forge?.wanting) return { quiet: `remote forge: ${forge.wanting} wanting` };
    if (!now && forge?.down) return { quiet: "remote forge: unreachable", lost: true };
    let sum = [0, 0, 0, 0], turns = 0;
    for (const s of this.sessions[k.address] ?? [sid]) { const st = this.tally[keyOf(machine, s)]; if (st) { sum = add(sum, st.sum); turns += st.turns; } }
    const argv = [...(k.argv ?? []), ...(k.foreground?.argv ?? [])].join(" ");
    const big = /\[1m\]/i.test(`${argv} ${now?.settings ?? ""} ${now?.model ?? ""}`) || (now?.ctx ?? 0) > SMALL;
    return { sum, turns, ctx: now?.ctx ?? null, window: big ? BIG : SMALL, model: now?.model || now?.settings || "", missing: now?.missing, pending: !now,
      guessed: !k.labels?.["herdr.claude-session"], stale: forge?.down ? "unreachable: the last reading" : null };
  }

  setFilter(on, cx) {
    this.servitorsOnly = on;
    try { localStorage.setItem("servitorsOnly", on ? "1" : "0"); } catch {}
    cx.notify();
  }

  // The launcher: once laid out, its size is the default window size; then the real window, centered.
  launch(size, cx) {
    if (this.launched || checking()) return;
    this.launched = true;
    if (size?.width > 0 && size?.height > 0) setShared(ROOM, { w: Math.round(size.width), h: Math.round(size.height) });
    cx.spawn(async () => {
      // Open already (its beat is fresh): the launcher closes it, so mod.open toggles as it does for any mod.
      const open = shared(OPEN);
      if (open?.id && Date.now() - open.at < 2 * EVERY + 1000) {
        closeOverlay(open.id);
        setShared(OPEN, null);
        closeOverlay(props().overlay);
        return;
      }
      // Centered in the Herdr window, whose size follows from the launcher's.
      const room = shared(ROOM), sz = startSize();
      const at = { x: Math.max(0, Math.round((room.w / 0.82 - sz.w) / 2)), y: Math.max(0, Math.round((room.h / 0.8 - sz.h) / 2)) };
      const id = openOverlay({ mod: "noospheric-census", kind: "window", frame: "none", key: "noospheric-census-window", at, props: { doc: true } });
      setShared(OPEN, { id, at: Date.now() });
      closeOverlay(props().overlay);
    });
  }

  // Resizing. A press on a grip starts it (and isn't a window drag); while it lasts, the window grows
  // a transparent margin and a layer over everything, so the moves and the release reach this mod
  // even when the pointer runs ahead of the edge or crosses the graph.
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

  // Context dial: a cog of twelve teeth around a ring filled by the share of the window in use.
  dial(t, size, frac, color) {
    const p = (v) => `${v}%`;
    const k = size / 44; // drawn for 44 px, scaled with the card
    const r = 13.5 * k, sw = Math.max(1, 4 * k);
    const R = (r / size) * 100;
    const ringPath = () => PathBuilder.stroke(sw).move_to(p(50), p(50 - R))
      .arc_to(p(R), p(R), 0, false, true, p(50), p(50 + R))
      .arc_to(p(R), p(R), 0, false, true, p(50), p(50 - R)).build();
    let teeth = PathBuilder.stroke(Math.max(1, 3 * k));
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * 2 * Math.PI, s = Math.sin(a), c = Math.cos(a);
      teeth = teeth.move_to(p(50 + ((r + 4 * k) / size) * 100 * s), p(50 - ((r + 4 * k) / size) * 100 * c))
        .line_to(p(50 + ((r + 7.5 * k) / size) * 100 * s), p(50 - ((r + 7.5 * k) / size) * 100 * c));
    }
    const layer = (path, color) => window.paint_path(path, color).absolute().top(0).left(0).size_full();
    let el = div().relative().size(size).flex_none()
      .child(layer(teeth.build(), t.dim))
      .child(layer(ringPath(), t.raised));
    const f = Math.max(0, Math.min(1, frac ?? 0));
    if (f >= 0.999) el = el.child(layer(ringPath(), color));
    else if (f > 0.004) {
      const a = f * 2 * Math.PI;
      el = el.child(layer(PathBuilder.stroke(sw).move_to(p(50), p(50 - R))
        .arc_to(p(R), p(R), 0, f > 0.5, true, p(50 + R * Math.sin(a)), p(50 - R * Math.cos(a))).build(), color));
    }
    return el.child(div().absolute().top(0).left(0).size_full().flex().items_center().justify_center()
      .text_size(9.5 * k).text_color(frac == null ? t.dim : t.foreground).child(frac == null ? "—" : `${Math.round(f * 100)}`));
  }

  // Colour of a context share: green, amber from half, red from four fifths.
  heat(t, frac) {
    if (frac == null) return t.dim;
    return frac >= 0.8 ? t.blocked : frac >= 0.5 ? t.working : (t.ansi2 ?? t.done);
  }

  // Tokens as one bar: cache read, cache creation, fresh input, output.
  tithe(t, n, width, max, h = 6) {
    const colors = this.titheColors(t);
    const tot = total(n);
    const full = max > 0 ? Math.max(tot ? 2 : 0, Math.round((tot / max) * width)) : 0;
    const order = [2, 1, 0, 3];
    let used = 0;
    const segs = order.map((i, j) => {
      const w = j === order.length - 1 ? full - used : tot ? Math.round((n[i] / tot) * full) : 0;
      used += w;
      return div().w(Math.max(0, w)).h_full().flex_none().bg(colors[i]);
    });
    return h_flex().w(width).h(h).flex_none().bg(t.raised).children(segs);
  }

  titheColors(t) {
    return [t.done, t.muted, t.dim, t.accent]; // input, cache creation, cache read, output
  }

  status(t, s, z = (v) => v) {
    if (s === "working") return svg("mods/chrome-mechanicus/spinner.svg").size(z(11)).flex_none().text_color(t.working).spin(900);
    if (s === "blocked" || s === "error") return div().size(z(8)).flex_none().bg(t.blocked);
    if (s === "done") return div().size(z(7)).flex_none().bg(t.done);
    return div().size(z(7)).flex_none().border(Math.max(1, z(1.5))).border_color(t.idle ?? t.dim);
  }

  focus(k) {
    if (panes().some((p) => p.terminal === k.address)) run("pane.focus", { terminal: k.address });
    else run("terminal.peek", { terminal: k.address });
  }

  // A model id in its short form: claude-opus-5-5 → "Opus 5.5", a [1m] suffix → "1M"; unknown ids trimmed.
  modelName(id) {
    if (!id) return "";
    const big = /\[1m\]/i.test(id);
    const bare = id.replace(/\[1m\]/i, "").trim().replace(/^claude-/, "").replace(/-\d{8}$/, "");
    const m = bare.match(/^(opus|sonnet|haiku|fable)(?:-(\d+(?:-\d+)?))?$/i) ?? bare.match(/^(\d+(?:-\d+)?)-(opus|sonnet|haiku|fable)$/i);
    let name;
    if (m) {
      const fam = /^\d/.test(m[1]) ? m[2] : m[1], ver = (/^\d/.test(m[1]) ? m[1] : m[2] ?? "").replace("-", ".");
      name = fam[0].toUpperCase() + fam.slice(1).toLowerCase() + (ver ? ` ${ver}` : "");
    } else name = bare.length > 18 ? `${bare.slice(0, 17)}…` : bare;
    return big ? `${name} 1M` : name;
  }

  // A node card, one framed unit that keeps everything inside its border: a header plate (glyph,
  // name, address, status), the readings (context dial beside CTX and Σ) and a footer with the
  // token tithe bar across the card's width. Every measure is z()'d: the card is drawn at scale s.
  node(t, n, maxTokens, stop, s) {
    const z = (v) => Math.round(v * s * 10) / 10;
    const k = n.k, r = n.r;
    const frac = r?.ctx != null ? r.ctx / r.window : null;
    const sub = !!k.parent;
    const edge = n.on ? t.accent : r ? t.input : t.border;
    const glyph = r
      ? div().size(z(18)).flex_none().bg(sub ? t.raised : t.accent).flex().items_center().justify_center()
        .child(svg(`mods/spaces-profile/skulls/${sub ? "skull-06" : "skull-01"}.svg`).size(z(13)).text_color(sub ? t.accent : t.accent_foreground))
      : div().size(z(18)).flex_none().border(1).border_color(t.border).flex().items_center().justify_center()
        .child(svg("mods/chrome-mechanicus/terminal.svg").size(z(11)).text_color(t.dim));
    let tip = `${nameOf(k)}\n${k.address} · ${whereOf(k)}`;
    if (r && !r.quiet) {
      tip += `\ncontext ${fmt(r.ctx)} of ${fmt(r.window)}${r.model ? ` · ${r.model}` : ""}`;
      tip += `\nsince opening: ${fmt(total(r.sum))} tokens in ${r.turns} turns`;
      tip += `\n  input ${fmt(r.sum[0])} · cache write ${fmt(r.sum[1])} · cache read ${fmt(r.sum[2])} · output ${fmt(r.sum[3])}`;
      if (r.guessed) tip += "\nno session label: its folder's newest transcript";
      if (r.stale) tip += `\nremote forge ${r.stale}`;
    }
    const tallied = r && !r.quiet && !r.missing;
    const model = r && !r.quiet ? this.modelName(r.model) : "";
    const quiet = (text, color) => div().flex_1().min_h(0).px(z(10)).flex().items_center().text_size(z(10)).text_color(color).child(text);
    const row = (label, value, color, rest) => h_flex().gap(z(4)).items_center().text_size(z(10.5))
      .child(div().w(z(26)).flex_none().text_color(t.dim).child(label))
      .child(div().text_color(color).child(value))
      .child(div().min_w(0).truncate().text_color(t.dim).child(rest));
    const body = !r ? quiet(k.program?.agent ? "no cogitator link" : "plain terminal: no cogitator", t.dim)
      : r.quiet ? quiet(r.quiet, r.lost ? t.blocked : t.dim)
      : r.missing ? quiet("data-stack not found", t.blocked)
      : h_flex().flex_1().min_h(0).px(z(8)).gap(z(10)).items_center()
        .child(this.dial(t, z(44), frac, this.heat(t, frac)))
        .child(v_flex().flex_1().min_w(0).gap(z(5))
          .child(row("CTX", r.pending ? "reading…" : fmt(r.ctx), this.heat(t, frac), `/ ${fmt(r.window)}${frac != null ? ` · ${Math.round(Math.min(1, frac) * 100)}%` : ""}`))
          .child(row("Σ", fmt(total(r.sum)), t.foreground, `· ${r.turns} turns${r.stale ? " · unreachable" : ""}`)));
    const w = z(W);
    return v_flex()
      .id(`node-${k.address}`)
      .absolute().left(z(n.x)).top(z(n.y)).w(w).h(z(H)).overflow_hidden()
      .bg(t.popover).border(1).border_color(edge)
      .cursor_pointer().hover((el) => el.bg(t.hover))
      .tooltip(tip)
      .on_mouse_down("left", stop)
      .on_click(() => this.focus(k))
      .child(h_flex().h(z(34)).flex_none().px(z(8)).gap(z(6)).items_center().bg(t.chrome).border_b(1).border_color(edge)
        .child(glyph)
        .child(v_flex().flex_1().min_w(0)
          .child(div().truncate().text_size(z(11.5)).text_color(t.foreground).child(nameOf(k)))
          .child(div().truncate().text_size(z(9)).text_color(t.dim).child(`${k.address} · ${whereOf(k)}`)))
        .when(!!model, (el) => el.child(div().flex_none().px(z(5)).py(z(1)).border(1).border_color(t.border).text_size(z(8.5)).text_color(t.dim).child(model.toUpperCase())))
        .child(this.status(t, rawStatus(k), z)))
      .child(body)
      .when(tallied, (el) => el.child(h_flex().h(z(14)).flex_none().px(z(8)).gap(z(6)).items_center().border_t(1).border_color(t.border)
        .child(div().text_size(z(8.5)).text_color(t.dim).child("TITHE"))
        .child(this.tithe(t, r.sum, Math.max(0, Math.floor(w - 2 - z(16) - z(6) - z(30))), maxTokens, Math.max(2, z(4))))));
  }

  // One subgraph, laid out left to right in its own frame: a leaf takes the next row, a parent
  // sits midway along its children.
  tree(root, kids) {
    const nodes = [];
    let row = 0, depth = 0;
    const place = (k, d) => {
      depth = Math.max(depth, d);
      const ch = (kids.get(k.address) ?? []).map((c) => place(c, d + 1));
      const y = ch.length ? (ch[0].row + ch[ch.length - 1].row) / 2 : row++;
      const n = { k, row: y, d, kids: ch };
      nodes.push(n);
      return n;
    };
    place(root, 0);
    for (const n of nodes) { n.x = n.d * (W + GX); n.y = n.row * (H + GY); }
    return { nodes, w: (depth + 1) * W + depth * GX, h: row * (H + GY) - GY };
  }

  // Packs the blocks (tallest first) into shelves no wider than `limit`: a block goes under an
  // earlier one of the current shelf when that column is wide enough and the shelf has the height
  // left, else to the right of the shelf, else on a new shelf. Returns the spots and the extent.
  shelve(blocks, limit) {
    const spots = [];
    let shelf = null, w = 0, h = 0;
    for (const b of blocks) {
      const col = shelf?.cols.find((c) => b.w <= c.w && c.bottom + GB + b.h <= shelf.y + shelf.h);
      let x, y;
      if (col) { x = col.x; y = col.bottom + GB; col.bottom = y + b.h; }
      else if (shelf && shelf.right + GB + b.w <= limit) {
        x = shelf.right + GB; y = shelf.y;
        shelf.cols.push({ x, w: b.w, bottom: y + b.h });
        shelf.right = x + b.w;
      } else {
        y = shelf ? shelf.y + shelf.h + GB : 0; x = 0;
        shelf = { y, h: b.h, right: b.w, cols: [{ x, w: b.w, bottom: y + b.h }] };
      }
      spots.push({ b, x, y });
      w = Math.max(w, x + b.w);
      h = Math.max(h, y + b.h);
    }
    return { spots, w, h };
  }

  // The canvas: every subgraph packed into the room (w x h px), at the biggest scale that fits.
  layout(roots, kids, room) {
    const blocks = roots.map((k) => this.tree(k, kids)).sort((a, b) => b.h - a.h || b.w - a.w);
    if (!blocks.length) return { nodes: [], w: 0, h: 0, s: 1 };
    // Shelf widths worth trying: the widest block, and every run of blocks side by side.
    const limits = new Set([Math.max(...blocks.map((b) => b.w))]);
    let run = -GB;
    for (const b of blocks) { run += GB + b.w; limits.add(run); }
    let best = null;
    for (const limit of limits) {
      const p = this.shelve(blocks, limit);
      const fw = p.w + PAD * 2, fh = p.h + PAD * 2;
      const s = Math.min(1, room.w / fw, room.h / fh);
      // Biggest scale first; at the same scale the smaller area, then the lower one.
      if (!best || s > best.s + 1e-6 || (Math.abs(s - best.s) <= 1e-6 && (fw * fh < best.fw * best.fh - 1 || (fw * fh <= best.fw * best.fh + 1 && fh < best.fh)))) best = { p, s, fw, fh };
    }
    const nodes = [];
    for (const { b, x, y } of best.p.spots) for (const n of b.nodes) { n.x = PAD + x + n.x; n.y = PAD + y + n.y; nodes.push(n); }
    return { nodes, w: best.fw, h: best.fh, s: Math.max(MIN_SCALE, best.s) };
  }

  // The links, drawn in the canvas's own units (percentages of it), so they scale with it.
  graph(t, g, maxTokens, stop) {
    const s = g.s;
    const edges = g.nodes.flatMap((n) => n.kids.map((c) => [n, c]));
    const px = (v) => `${(v / g.w) * 100}%`, py = (v) => `${(v / g.h) * 100}%`;
    let canvas = div().relative().w(Math.ceil(g.w * s)).h(Math.ceil(g.h * s)).flex_none();
    if (edges.length) {
      let path = PathBuilder.stroke(Math.max(1, 1.5 * s));
      for (const [a, b] of edges) {
        const x1 = a.x + W, y1 = a.y + H / 2, x2 = b.x, y2 = b.y + H / 2, mx = x1 + GX / 2;
        path = path.move_to(px(x1), py(y1)).line_to(px(mx), py(y1)).line_to(px(mx), py(y2)).line_to(px(x2), py(y2));
      }
      canvas = canvas.child(window.paint_path(path.build(), t.input).absolute().top(0).left(0).size_full());
      // Junctions: a node where a link leaves its parent, a socket where it enters the child.
      const j = Math.max(3, 6 * s), q = Math.max(2, 4 * s);
      for (const [a, b] of edges) {
        canvas = canvas.child(div().absolute().left((a.x + W + GX / 2) * s - j / 2).top((a.y + H / 2) * s - j / 2).size(j).bg(t.accent))
          .child(div().absolute().left(b.x * s - q).top((b.y + H / 2) * s - q / 2).size(q).bg(t.muted));
      }
    }
    return canvas.children(g.nodes.map((n) => this.node(t, n, maxTokens, stop, s)));
  }

  // The scanner line of AUSPEX and SERVITORS, sweeping the graph; its box is the graph's room.
  withSweep(t, inner) {
    return div().id("census-sweep").relative().flex_1().min_w(0).min_h(0)
      .on_size_change((size, cx) => {
        const r = this.room;
        if (r && Math.abs(r.w - size.width) <= 1 && Math.abs(r.h - size.height) <= 1) return;
        this.room = { w: size.width, h: size.height };
        this.sweepH = size.height;
        cx.notify();
      })
      .child(inner)
      .when(motion() && (this.sweepH ?? 0) > 20, (el) => el.child(div().absolute().left(0).right(0).top(0).h(2).bg(t.muted).opacity(0.18)
        .loop("top", { from: 0, to: this.sweepH - 2, period: 12000, easing: "linear" })));
  }

  render(cx) {
    if (this.launcher) return div().id("census-launcher").size_full().on_size_change((size, cx) => this.launch(size, cx));
    const t = theme();
    // Controls and the graph don't drag the window; pressing them still gives it the keyboard.
    const stop = (_e, cx) => { cx.stop_propagation(); this.handle.focus(); };
    const live = terminals().filter((k) => k.state === "live");
    const byAddr = new Map(live.map((k) => [k.address, k]));
    const kids = new Map();
    for (const k of live) {
      const p = k.parent && byAddr.has(k.parent) ? k.parent : null;
      kids.set(p, [...(kids.get(p) ?? []), k]);
    }
    const readings = new Map(live.map((k) => [k.address, this.reading(k)]));
    // Servitors only: agents, and whatever has one below it.
    const keeps = (k) => !this.servitorsOnly || k.program?.agent || this.session(k) || (kids.get(k.address) ?? []).some(keeps);
    const shownKids = new Map([...kids].map(([p, ks]) => [p, ks.filter(keeps)]));
    const roots = shownKids.get(null) ?? [];
    const { w, h } = this.size;
    // Narrow windows: a narrower chart column, header and tiles that give way.
    const chartW = Math.round(Math.max(200, Math.min(302, w * 0.2))), bar = chartW - 26;
    const narrow = w < 1100;
    // The graph's room: measured, else what the window leaves it (header, tiles, section title).
    const room = this.room ?? { w: w - chartW - 2, h: h - 36 - 64 - 24 - 2 };
    const g = this.layout(roots, shownKids, { w: Math.max(1, room.w - 2), h: Math.max(1, room.h - 2) });
    const shown = focused()?.terminal;
    for (const n of g.nodes) { n.r = readings.get(n.k.address); n.on = n.k.address === shown; }
    const claude = g.nodes.filter((n) => n.r && !n.r.quiet && !n.r.missing);
    const maxTokens = Math.max(0, ...claude.map((n) => total(n.r.sum)));
    const sumAll = claude.reduce((s, n) => add(s, n.r.sum), [0, 0, 0, 0]);
    const held = claude.reduce((s, n) => s + (n.r.ctx ?? 0), 0);

    const tile = (label, value, color) => v_flex().px(narrow ? 8 : 12).py(6).gap(2).border(1).border_color(t.border).bg(t.chrome)
      .map((el) => (narrow ? el.flex_1().min_w(0) : el.min_w(120)))
      .child(div().truncate().text_size(9.5).text_color(t.dim).child(label))
      .child(div().truncate().text_size(narrow ? 14 : 16).text_color(color ?? t.foreground).child(value));
    const legend = h_flex().gap(10).items_center().text_size(9.5).text_color(t.dim)
      .children([["CACHE READ", 2], ["CACHE WRITE", 1], ["INPUT", 0], ["OUTPUT", 3]].map(([label, i]) => h_flex().gap(4).items_center()
        .child(div().size(8).bg(this.titheColors(t)[i])).child(label)));

    const section = (label) => h_flex().h(24).flex_none().px(12).items_center().gap(6).text_size(10.5).text_color(t.accent)
      .border_b(1).border_color(t.border).child(div().child("◆")).child(label);

    const ranked = [...claude].sort((a, b) => total(b.r.sum) - total(a.r.sum));
    const titheChart = v_flex().gap(8).px(12).py(10)
      .when(!ranked.length, (el) => el.child(div().text_size(11).text_color(t.dim).child("No Claude servitor in the noosphere.")))
      .children(ranked.map((n) => v_flex().id(`tithe-${n.k.address}`).gap(3).cursor_pointer().on_mouse_down("left", stop).on_click(() => this.focus(n.k))
        .child(h_flex().gap(6).text_size(10.5)
          .child(div().flex_1().min_w(0).truncate().text_color(t.foreground).child(nameOf(n.k)))
          .child(div().text_color(t.muted).child(fmt(total(n.r.sum)))))
        .child(this.tithe(t, n.r.sum, bar, maxTokens, 8))));
    const saturation = v_flex().gap(8).px(12).py(10)
      .children([...claude].sort((a, b) => (b.r.ctx ?? 0) / b.r.window - (a.r.ctx ?? 0) / a.r.window).map((n) => {
        const f = n.r.ctx != null ? Math.min(1, n.r.ctx / n.r.window) : 0;
        const c = this.heat(t, n.r.ctx != null ? f : null);
        return v_flex().gap(3)
          .child(h_flex().gap(6).text_size(10.5)
            .child(div().flex_1().min_w(0).truncate().text_color(t.foreground).child(nameOf(n.k)))
            .child(div().text_color(c).child(n.r.ctx != null ? `${Math.round(f * 100)}%` : "—"))
            .child(div().text_color(t.dim).child(`${fmt(n.r.ctx)}/${fmt(n.r.window)}`)))
          .child(div().relative().w(bar).h(8).bg(t.raised)
            .child(div().absolute().left(0).top(0).h_full().w(Math.round(bar * f)).bg(c))
            .child(div().absolute().left(Math.round(bar * 0.5)).top(0).h_full().w(1).bg(t.chrome))
            .child(div().absolute().left(Math.round(bar * 0.8)).top(0).h_full().w(1).bg(t.chrome)));
      }));

    const toggle = (id, label, on, action) => div().id(id).px(6).h(20).flex().items_center().text_size(10.5)
      .border(1).border_color(on ? t.accent : t.input).text_color(on ? t.accent_foreground : t.dim).when(on, (el) => el.bg(t.accent))
      .cursor_pointer().hover((el) => (on ? el : el.text_color(t.foreground)))
      .on_mouse_down("left", stop).on_click((_e, cx) => action(cx)).child(label);
    const note = this.error ? `the rite faltered: ${this.error}` : this.read ? `augury ${Math.max(0, Math.round((Date.now() - this.read) / 1000))}s ago` : "consulting the data-stacks…";

    const d = this.drag;
    const card = v_flex().id("census").w(w).h(h)
      .bg(t.canvas).border(1).border_color(t.accent)
      .track_focus(this.handle)
      .on_mouse_down("left", () => this.handle.focus())
      .on_key_down((e, cx) => { if (e.key === "escape") { cx.stop_propagation(); this.close(); closeOverlay(props()?.overlay); } })
      .child(h_flex().h(36).flex_none().px(14).gap(8).items_center().border_b(1).border_color(t.input).bg(t.chrome)
        .text_size(12).text_color(t.accent)
        .child(svg("mods/chrome-mechanicus/gear.svg").size(13).flex_none().when(motion(), (el) => el.spin(9000)))
        .child(div().flex_none().child("NOOSPHERIC CENSUS"))
        .when(!narrow, (el) => el.child(div().flex_none().text_size(10.5).text_color(t.dim).child("+++ cogitator report +++")))
        .child(div().flex_1().min_w(0).flex().justify_end()
          .child(div().min_w(0).truncate().text_size(10).text_color(this.error ? t.blocked : t.dim)
            .when(this.busy && motion(), (el) => el.loop("opacity", { from: 0.4, to: 1, period: 1000 })).child(note)))
        .child(h_flex().gap(0).flex_none()
          .child(toggle("filter-all", "ALL TERMINALS", !this.servitorsOnly, (cx) => this.setFilter(false, cx)))
          .child(toggle("filter-servitors", "SERVITORS", this.servitorsOnly, (cx) => this.setFilter(true, cx))))
        .child(div().id("close-census").px(6).cursor_pointer().text_color(t.dim)
          .hover((el) => el.text_color(t.foreground)).tooltip("Close the census (Esc)")
          .on_mouse_down("left", stop).on_click(() => { this.close(); closeOverlay(props()?.overlay); })
          .child(svg("mods/chrome-mechanicus/x.svg").size(13))))
      .child(h_flex().flex_none().px(14).py(10).gap(narrow ? 6 : 10).items_center().overflow_hidden().border_b(1).border_color(t.border)
        .child(tile("TERMINALS", String(g.nodes.length)))
        .child(tile("CLAUDE SERVITORS", String(claude.length), t.accent))
        .child(tile("TOKENS SINCE AWAKENING", fmt(total(sumAll))))
        .child(tile("OUTPUT", fmt(sumAll[3]), t.accent))
        .child(tile("CONTEXT HELD", fmt(held), t.muted))
        .when(!narrow, (el) => el.child(div().flex_1()).child(legend)))
      .child(h_flex().flex_1().min_h(0).items_stretch()
        .child(v_flex().flex_1().min_w(0).min_h(0)
          .child(section(`NOOSPHERE LINKS · parent → child${g.s < 0.999 ? ` · ${Math.round(g.s * 100)}%` : ""}`))
          .child(this.withSweep(t, div().id("census-graph").size_full().overflow_scrollbar().on_mouse_down("left", stop)
            .child(g.nodes.length ? this.graph(t, g, maxTokens, stop)
              : div().p(16).text_size(12).text_color(t.dim).child("The noosphere is silent: no live terminal.")))))
        .child(v_flex().w(chartW).flex_none().min_h(0).border_l(1).border_color(t.border).bg(t.chrome)
          .child(div().id("census-charts").flex_1().min_h(0).overflow_y_scrollbar().on_mouse_down("left", stop)
            .child(section("TOKEN TITHE · since opening"))
            .child(titheChart)
            .child(section("CONTEXT SATURATION"))
            .child(saturation))));
    // The grips: a strip just outside the right and bottom edges (over the border) and the corner,
    // marked with a brass bracket.
    const grip = (id, edge, el) => el.id(id).absolute().on_mouse_down("left", (e, cx) => this.grab(edge, e, cx));
    const cursor = (el, edge) => (edge === "e" ? el.cursor_ew_resize() : edge === "s" ? el.cursor_ns_resize() : el.cursor_nwse_resize());
    return div().id("census-frame").relative().pr(GRIP).pb(GRIP)
      .when(d, (el) => el.pr(CATCH).pb(CATCH))
      .child(card)
      .child(grip("grip-e", "e", div().left(w - 2).top(0).w(GRIP + 2).h(h - 12).cursor_ew_resize()))
      .child(grip("grip-s", "s", div().left(0).top(h - 2).w(w - 12).h(GRIP + 2).cursor_ns_resize()))
      .child(grip("grip-se", "se", div().left(w - 12).top(h - 12).size(12 + GRIP).cursor_nwse_resize())
        .child(div().absolute().left(1).top(1).size(9).border_r(2).border_b(2).border_color(d ? t.accent : t.dim)))
      // While resizing: one layer over the window and its margin takes every move and the release.
      .when(d, (el) => el.child(cursor(div().id("resize-catch").absolute().left(0).top(0).size_full(), d.edge)
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .on_mouse_move((e, cx) => this.stretch(e, cx))
        .on_mouse_up("left", (_e, cx) => this.release(cx))
        .on_hover((over, cx) => { if (!over) this.release(cx); })));
  }
}
