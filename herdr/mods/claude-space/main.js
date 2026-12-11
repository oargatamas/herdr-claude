// New space with Claude running under the company or personal profile, on this Mac
// or another machine (`hc machine ls`). Its Claude is always the space's Cogitator (the
// wh:cogitator skill: it delegates every instruction to servo-skulls laid out left to right). For
// another machine the dialog first carries the Cogitator's skills there (shipKit), then creates;
// its terminal reconsecrates that machine's own herdr-claude before Claude starts (RECONSECRATE).
// Keyboard only: Up/Down move between the rows (Name, Profile, Machine, Folder, the buttons),
// Left/Right change the Profile or Machine choice (and the button), Enter creates (on the local
// Folder row it opens Choose…, on the buttons it presses the marked one), Cmd-O chooses the
// folder (or takes the typed one on another machine), Esc cancels. Tab switches the profile and
// Shift-Tab the machine from any row. The keys are bound to our own actions, not read in
// on_key_down: the Inputs bind Tab and the arrows themselves and Herdr's root binds Tab to
// focus-next, and a bound action takes the key before any key_down handler hears it. Ours sit
// in the Input's context under ours, so they win only inside this dialog; Left/Right are bound
// outside the Inputs only, so inside one they still move the cursor.
import { View, div } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { run, props, closeOverlay, theme, focused, spaces, machines, home, pickFolder, exec, hc, checking, notify } from "herdr";

// The profile's Claude config folder under the home (null: Claude's default, ~/.claude).
const PROFILES = [
  { id: "company", label: "Company", config: null },
  { id: "personal", label: "Personal", config: ".claude-personal" },
];

// Another machine doesn't have this window's herdr-app. Where it has a herdr-claude clone of its
// own (install.sh ran there), the space's terminal first performs the Rite of Reconsecration
// there (RECONSECRATE: the clone reset to origin/main and install.sh run, only when either moved),
// so its Claude starts on the whole wh plugin, current. Only a machine without the installed
// plugin loads the kit: the cogitator and servo-skull skills, copied there each time (KIT, under
// its $HOME, from install.sh's copy here) and loaded with --plugin-dir. That copy is also named wh,
// so loaded beside the installed plugin it would hide every other wh skill.
// WH_REMOTE_WINDOW tells split.sh that the window is elsewhere: skulls start there as hc
// sub-agents, and this window's SERVITORS gives them their splits.
const KIT = ".cache/herdr-claude/wh";
const KIT_SKILLS = ["skills/cogitator", "skills/servo-skull"];
const SHARE = ".local/share/herdr-claude";

// The remote rite, as wh:reconsecrate does it: dirty files to a stash, unpushed commits to a
// backup branch, the clone reset to origin/main, install.sh. Skipped when the clone is on
// origin/main and the installed plugin matches it; a failure is said and the Claude starts anyway,
// on what is installed.
const RECONSECRATE = String.raw`
r=$(cat "$HOME/${SHARE}/repo" 2>/dev/null)
mp="$HOME/${SHARE}/marketplace/claude/plugins/wh"
if [ -n "$r" ] && [ -d "$r/.git" ]; then
  printf '\033[2m⚙ The Rite of Reconsecration on %s…\033[0m\n' "$(hostname)"
  if git -C "$r" fetch -q --prune origin; then
    if [ "$(git -C "$r" rev-parse HEAD)" = "$(git -C "$r" rev-parse origin/main)" ] && [ -z "$(git -C "$r" status --porcelain)" ] \
      && diff -rq "$r/claude/plugins/wh" "$mp" >/dev/null 2>&1; then
      echo "  ✓ already consecrated: $(git -C "$r" log --oneline -1)"
    else
      s=$(date +%Y%m%d-%H%M%S)
      [ -n "$(git -C "$r" log --oneline origin/main..HEAD 2>/dev/null)" ] && git -C "$r" branch "backup/reconsecrate-$s" HEAD && echo "  · unpushed commits kept on backup/reconsecrate-$s"
      [ -n "$(git -C "$r" status --porcelain)" ] && git -C "$r" stash push -u -q -m "reconsecrate $s" && echo "  · local changes kept in the stash \"reconsecrate $s\""
      { git -C "$r" checkout -q -f main 2>/dev/null || git -C "$r" checkout -q -f -b main origin/main; } \
        && git -C "$r" reset -q --hard origin/main && git -C "$r" clean -fdq \
        && "$r/install.sh" --no-personal --no-switch > "$HOME/${SHARE}/reconsecrate.log" 2>&1 \
        && echo "  ✓ consecrated to $(git -C "$r" log --oneline -1)" \
        || echo "  ! the rite faltered (~/${SHARE}/reconsecrate.log): Claude starts on what is installed"
      grep -E '^ *!' "$HOME/${SHARE}/reconsecrate.log" 2>/dev/null
    fi
  else echo "  ! no word from origin: Claude starts on what is installed"
  fi
fi
if [ -d "$mp" ]; then unset WH_PLUGIN_DIR
elif [ -d "$WH_PLUGIN_DIR" ]; then set -- --plugin-dir "$WH_PLUGIN_DIR" "$@"
else unset WH_PLUGIN_DIR
fi
exec claude "$@"
`;

// On another machine `home()` is the wrong home: its own $HOME expands there.
function claudeArgv(profile, machine, args) {
  if (!machine) return [...(profile.config ? ["env", `CLAUDE_CONFIG_DIR=${home()}/${profile.config}`] : []), "claude", ...args];
  const config = profile.config ? ` CLAUDE_CONFIG_DIR="$HOME/${profile.config}"` : "";
  return ["sh", "-c", `export PATH="$HOME/.local/bin:$PATH" WH_REMOTE_WINDOW=1 WH_PLUGIN_DIR="$HOME/${KIT}"${config}\n${RECONSECRATE}`,
    "sh", ...args];
}

// Packs the kit here (no macOS metadata for a Linux tar) and unpacks it there through hc, over
// the copy before (the path is spelled out there, never a variable that could come up empty).
const UNPACK = `d="$HOME/${KIT}" && mkdir -p "$d" && rm -rf "$HOME/${KIT}" && mkdir "$d" && tar -xf - -C "$d"`;
async function shipKit(machine) {
  const r = await exec("sh", ["-c",
    'cd "$1" || exit 1; m="$2" unpack="$3"; shift 3; export PATH="$HOME/.local/bin:$PATH"\n'
    + 'COPYFILE_DISABLE=1 tar --no-xattrs --no-mac-metadata -cf - .claude-plugin "$@" | hc exec -i --on "$m" --timeout 60 -- sh -c "$unpack"',
    "sh", `${home()}/.local/share/herdr-claude/marketplace/claude/plugins/wh`, machine, UNPACK, ...KIT_SKILLS], { timeout: 70000 });
  return r.code === 0;
}

// The Cogitator wakes with the wh:cogitator skill: in its system prompt (it survives /compact)
// and as its first prompt, which loads the skill at once.
const COGITATOR_SYSTEM = "You are the Cogitator of this Herdr space, its orchestrating machine-spirit. Follow the wh:cogitator skill: you do no hands-on work yourself; every instruction from the person is split into the smallest checkable subtasks for servo-skulls, and you answer the person with what your skulls report.";
const COGITATOR_FIRST = "Awaken as the Cogitator of this space: load the wh:cogitator skill now, follow it, and await the person's orders.";
const COGITATOR_ARGS = ["--append-system-prompt", COGITATOR_SYSTEM, COGITATOR_FIRST];

const ROWS = ["name", "profile", "machine", "folder", "buttons"];
const BUTTONS = ["cancel", "create"];
const ROW_KEYS = ["ClaudeSpace", "ClaudeSpace > Input"].flatMap((context) => [
  { keystroke: "up", action: "claude_space::Up", context },
  { keystroke: "down", action: "claude_space::Down", context },
  { keystroke: "tab", action: "claude_space::NextProfile", context },
  { keystroke: "shift-tab", action: "claude_space::NextMachine", context },
  { keystroke: "cmd-o", action: "claude_space::Folder", context },
]).concat([
  { keystroke: "left", action: "claude_space::Left", context: "ClaudeSpace" },
  { keystroke: "right", action: "claude_space::Right", context: "ClaudeSpace" },
  { keystroke: "enter", action: "claude_space::Enter", context: "ClaudeSpace" },
]);
let rowKeysBound = false; // the keymap is the app's: install once per load, not per opening

// What `hc machine ls` says of a machine, when it isn't simply connected.
const STATE = { needs_login: "needs login", disconnected: "offline", unreachable: "offline" };
const stateText = (s) => (!s || s === "connected" ? null : STATE[s] ?? s.replace(/_/g, " "));

export default class ClaudeSpace extends View {
  init(_props, cx) {
    let last = null, lastMachine = null;
    try { last = localStorage.getItem("profile"); lastMachine = localStorage.getItem("machine"); } catch {}
    this.profile = props()?.profile ?? (PROFILES.some((p) => p.id === last) ? last : "company");
    const f = focused();
    const space = spaces().find((s) => s.id === f?.space) ?? spaces().find((s) => s.active);
    // The focused terminal's folder belongs to its space's machine.
    this.here = space ? { machine: space.machine ?? null, cwd: f?.cwd ?? null } : null;
    const known = (m) => m && this.machines().some((x) => x.name === m);
    this.machine = props()?.machine !== undefined ? (props().machine || null)
      : this.here ? this.here.machine : (known(lastMachine) ? lastMachine : null);
    this.folder = (this.here && !this.here.machine && this.here.cwd) || home();
    this.states = {}; // machine -> hc's state ("connected", "needs_login", ...)
    this.homes = {}; // machine -> its $HOME, for "~/..." typed there
    this.name = "";
    this.done = false; // submit() ran: the space is on its way
    this.shipping = null; // the machine the Cogitator's skills are travelling to
    this.input = InputState.new({ value: "", placeholder: "Workspace name" });
    this.input.on("change", (_e, cx) => { this.name = this.input.value(); cx.notify(); });
    this.input.on("submit", (_e, cx) => this.submit(cx));
    this.input.on("focus", (_e, cx) => { this.row = "name"; cx.notify(); });
    this.remote = InputState.new({ value: "", placeholder: "~  (its home)" });
    this.remote.on("submit", (_e, cx) => this.submit(cx));
    this.remote.on("focus", (_e, cx) => { this.row = "folder"; cx.notify(); });
    this.row = "name"; // the row the keyboard is on
    this.button = "create"; // the marked button on the buttons row
    this.handle = cx.focus_handle();
    if (!rowKeysBound) { cx.bind_keys(ROW_KEYS); rowKeysBound = true; }
    this.pick(this.machine, cx);
    this.input.focus();
    cx.timer.after(600, () => this.focusRow());
    if (checking()) return;
    cx.spawn(async (cx) => {
      try {
        const r = await hc(["machine", "ls", "--json"]);
        for (const m of JSON.parse(r.stdout).machines ?? []) this.states[m.name] = m.state;
        cx.notify();
      } catch {}
    });
  }

  // This Mac first, then every machine Herdr knows (temporary ones are left out).
  machines() {
    return [{ name: null, layout: "ready" }, ...machines().filter((m) => m.name)];
  }

  pick(machine, cx) {
    this.machine = machine;
    if (!machine) return;
    this.remote.set_value(this.here?.machine === machine && this.here.cwd ? this.here.cwd : "");
    if (this.homes[machine] !== undefined || checking()) return;
    this.homes[machine] = null;
    cx.spawn(async () => {
      try {
        const r = await exec("sh", ["-c", 'printf %s "$HOME"'], { on: machine });
        if (r.code === 0 && r.stdout.trim()) this.homes[machine] = r.stdout.trim();
      } catch {}
    });
  }

  close_() { closeOverlay(props().overlay); }

  // The keyboard goes where the row is typed in (the name, the folder on another machine),
  // else to the dialog itself, which hears the arrows and Enter.
  focusRow() {
    if (this.row === "name") this.input.focus();
    else if (this.row === "folder" && this.machine) this.remote.focus();
    else this.handle.focus();
  }

  setRow(row, cx) { this.row = row; this.focusRow(); cx.notify(); }

  moveRow(by, cx) {
    const i = ROWS.indexOf(this.row);
    this.setRow(ROWS[Math.max(0, Math.min(ROWS.length - 1, i + by))], cx);
  }

  stepProfile(by, cx) {
    const i = PROFILES.findIndex((p) => p.id === this.profile);
    this.profile = PROFILES[(i + by + PROFILES.length) % PROFILES.length].id;
    cx.notify();
  }

  stepMachine(by, cx) {
    const list = this.machines();
    const i = list.findIndex((m) => m.name === this.machine);
    this.pick(list[(i + by + list.length) % list.length].name, cx);
    if (this.row === "folder") this.focusRow(); // the folder row changed between a picker and an Input
    cx.notify();
  }

  // Left/Right: the choice on the Profile and Machine rows, the marked button on the last.
  side(by, cx) {
    if (this.row === "profile") this.stepProfile(by, cx);
    else if (this.row === "machine") this.stepMachine(by, cx);
    else if (this.row === "buttons") { this.button = BUTTONS[by < 0 ? 0 : 1]; cx.notify(); }
  }

  enter(cx) {
    if (this.row === "folder" && !this.machine) this.choose(cx);
    else if (this.row === "buttons" && this.button === "cancel") this.close_();
    else this.submit(cx);
  }

  // Cmd-O: the folder picker here, the typed folder on another machine.
  folderKey(cx) {
    if (this.machine) this.setRow("folder", cx);
    else this.choose(cx);
  }

  // A chosen folder moves on to Create; a cancelled picker leaves the keyboard on the Folder row.
  choose(cx) {
    this.setRow("folder", cx);
    cx.spawn(async (cx) => {
      const f = await pickFolder({ prompt: "Folder for the new space" });
      if (f) { this.folder = f; this.row = "buttons"; this.button = "create"; }
      this.focusRow();
      cx.notify();
    });
  }

  // A folder on another machine: empty or "~" is its home (left to Herdr), "~/x" under it.
  remoteFolder() {
    const v = this.remote.value().trim();
    if (!v || v === "~") return null;
    const h = this.homes[this.machine];
    return v.startsWith("~/") && h ? h.replace(/\/$/, "") + v.slice(1) : v;
  }

  // One Enter reaches submit() twice: the Input's own Enter emits "submit" and, a single-line
  // Input letting the key go on up, the dialog's bound claude_space::Enter calls it as well. The
  // first one creates the space; the rest find the dialog already done.
  submit(cx) {
    if (this.done) return;
    this.done = true;
    const profile = PROFILES.find((p) => p.id === this.profile);
    try {
      localStorage.setItem("profile", this.profile);
      localStorage.setItem("machine", this.machine ?? "");
    } catch {}
    const folder = this.machine ? this.remoteFolder() : this.folder;
    // The sidebar and tab bar show the profile as a badge (spaces-profile, tabs-profile).
    // The space keeps the plain name; its first tab (the Claude one) is "Cogitator <name>".
    const name = this.name.trim();
    const args = { argv: claudeArgv(profile, this.machine, COGITATOR_ARGS), machine: this.machine ?? "", tab: name ? `Cogitator ${name}` : "Cogitator" };
    if (folder) args.folder = folder;
    if (name) args.name = name;
    const machine = this.machine;
    if (!machine || checking()) { this.close_(); run("space.new", args); return; }
    // Another machine: the dialog stays up, saying so, while the skills travel; the space is made
    // before the dialog closes, which would end this task.
    this.shipping = machine;
    cx.notify();
    cx.spawn(async () => {
      const ok = await shipKit(machine).catch(() => false);
      if (!ok) notify({ title: `The Cogitator's skills didn't reach ${machine}`, level: "warning",
        body: "Its Claude starts with the copy left there before, or as a plain session. Check that install.sh has run here and that the machine is connected (hc machine ls)." });
      run("space.new", args);
      this.close_();
    });
  }

  key(e, cx) {
    if (e.key === "escape") { this.close_(); cx.stop_propagation(); }
  }

  render() {
    const t = theme();
    // The row the keyboard is on wears an accent bar and an accent label, like a selected tile.
    const section = (row, text, control) => v_flex().border_l_2().pl(10)
      .border_color(this.row === row ? t.accent : t.popover)
      .child(div().pt(16).pb(7).text_size(11.5).text_color(this.row === row ? t.accent : t.dim).child(text))
      .child(control);
    const button = (id, text, primary, marked, action) => div().p(2).rounded(10).border_1()
      .border_color(marked ? t.accent : t.popover)
      .child(h_flex().id(id).h(32).px(14).items_center().rounded(8)
        .border_1().border_color(primary ? t.solid : t.input).bg(primary ? t.solid : t.raised)
        .text_color(primary ? t.solid_foreground : t.foreground).text_size(12.5).font_medium().cursor_pointer()
        .hover((s) => s.opacity(0.88)).on_click(action).child(text));
    const tile = (id, on, text, note, action) => h_flex().id(id).flex_1().min_w(110).h(34).px(10).gap(6)
      .items_center().justify_center().rounded(8).cursor_pointer()
      .border_1().border_color(on ? t.accent : t.input).bg(on ? t.selected : t.background)
      .text_size(12.5).text_color(on ? t.foreground : t.muted).when(on, (el) => el.font_semibold())
      .hover((s) => s.bg(t.hover))
      .on_click(action)
      .child(div().truncate().child(text))
      .when(Boolean(note), (el) => el.child(div().flex_none().text_size(10.5).font_normal().text_color(t.dim).child(note)));
    const choice = (p) => tile(`cs-${p.id}`, p.id === this.profile, p.label, null,
      (_e, cx) => { this.profile = p.id; this.setRow("profile", cx); });
    const machineChoice = (m) => tile(`cs-m-${m.name ?? ""}`, m.name === this.machine, m.name ?? "This Mac",
      m.name && (stateText(this.states[m.name]) ?? (m.layout === "unavailable" ? "offline" : null)),
      (_e, cx) => { this.pick(m.name, cx); this.setRow("machine", cx); });
    const list = this.machines();
    const shortFolder = this.folder.startsWith(home()) ? "~" + this.folder.slice(home().length) : this.folder;
    const onButtons = this.row === "buttons";
    return v_flex().id("claude-space").key_context("ClaudeSpace").track_focus(this.handle)
      .on_action("claude_space::Up", (_e, cx) => this.moveRow(-1, cx))
      .on_action("claude_space::Down", (_e, cx) => this.moveRow(1, cx))
      .on_action("claude_space::Left", (_e, cx) => this.side(-1, cx))
      .on_action("claude_space::Right", (_e, cx) => this.side(1, cx))
      .on_action("claude_space::NextProfile", (_e, cx) => this.stepProfile(1, cx))
      .on_action("claude_space::NextMachine", (_e, cx) => this.stepMachine(1, cx))
      .on_action("claude_space::Folder", (_e, cx) => this.folderKey(cx))
      .on_action("claude_space::Enter", (_e, cx) => this.enter(cx))
      .on_key_down((e, cx) => this.key(e, cx))
      .w_full().min_h(0).p(18).bg(t.popover).text_color(t.foreground)
      .child(h_flex().pl(12).items_center()
        .child(div().flex_1().text_size(15).font_semibold().child("New Claude space"))
        .child(div().text_size(11).text_color(t.dim).child("Esc")))
      .child(section("name", "Name  ·  ↑↓ move between rows",
        Input.new(this.input).h(36).px(10).rounded(9).border_1().border_color(this.row === "name" ? t.accent : t.input)
          .bg(t.background).text_size(12.8).text_color(t.foreground)))
      .child(section("profile", "Profile  ·  ←→ or Tab to switch",
        h_flex().gap(8).children(PROFILES.map(choice))))
      .child(section("machine", list.length > 1 ? "Machine  ·  ←→ or Shift-Tab to switch" : "Machine  ·  wh:noosphere links another",
        h_flex().flex_wrap().gap(8).children(list.map(machineChoice))))
      .child(section("folder", this.machine ? `Folder on ${this.machine}  ·  Cmd-O to type it` : "Folder  ·  Enter or Cmd-O to choose",
        this.machine
          ? Input.new(this.remote).h(32).px(10).rounded(8).border_1().border_color(this.row === "folder" ? t.accent : t.input)
            .bg(t.background).text_size(12.5).text_color(t.foreground)
          : h_flex().gap(8).items_center()
            .child(div().flex_1().truncate().text_size(12.5).text_color(t.muted).child(shortFolder))
            .child(button("cs-browse", "Choose…", false, this.row === "folder", (_e, cx) => this.choose(cx)))))
      .child(h_flex().pt(18).pl(12).gap(6).items_center()
        .child(div().flex_1().text_size(11).text_color(t.dim)
          .child(this.shipping ? `Consecrating ${this.shipping}: the Cogitator's skills travel there…`
            : onButtons ? "←→ pick  ·  Enter to press" : "Enter creates  ·  Esc cancels"))
        .child(button("cs-cancel", "Cancel", false, onButtons && this.button === "cancel", () => this.close_()))
        .child(button("cs-create", "Create", true, onButtons && this.button === "create", (_e, cx) => this.submit(cx))));
  }
}
