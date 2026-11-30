// New space with Claude running under the company or personal profile, on this Mac
// or another machine (`hc machine ls`).
// Enter creates, Esc cancels, Tab switches the profile, Shift-Tab the machine.
// Tab is a keymap action (focus_next) that the name Input takes before on_key_down sees it,
// so Tab and Shift-Tab are bound to our own actions (as help-plus does), not read in key().
import { View, div } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { run, props, closeOverlay, theme, focused, spaces, machines, home, pickFolder, exec, hc, checking } from "herdr";

// On another machine `home()` is the wrong home: its own $HOME expands there.
const PROFILES = [
  { id: "company", label: "Company", argv: () => ["claude"] },
  { id: "personal", label: "Personal", argv: (machine) => machine
    ? ["sh", "-c", 'CLAUDE_CONFIG_DIR="$HOME/.claude-personal" exec claude']
    : ["env", `CLAUDE_CONFIG_DIR=${home()}/.claude-personal`, "claude"] },
];

// What `hc machine ls` says of a machine, when it isn't simply connected.
const STATE = { needs_login: "needs login", disconnected: "offline", unreachable: "offline" };
const stateText = (s) => (!s || s === "connected" ? null : STATE[s] ?? s.replace(/_/g, " "));

const SWITCH_KEYS = ["ClaudeSpace", "ClaudeSpace > Input"].flatMap((context) => [
  { keystroke: "tab", action: "claude_space::NextProfile", context },
  { keystroke: "shift-tab", action: "claude_space::NextMachine", context },
]);
let switchKeysBound = false; // the keymap is the app's: install once per load, not per opening

export default class ClaudeSpace extends View {
  init(_props, cx) {
    let last = null, lastMachine = null;
    try { last = localStorage.getItem("profile"); lastMachine = localStorage.getItem("machine"); } catch {}
    if (!switchKeysBound) { cx.bind_keys(SWITCH_KEYS); switchKeysBound = true; }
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
    this.input = InputState.new({ value: "", placeholder: "Workspace name" });
    this.input.on("change", (_e, cx) => { this.name = this.input.value(); cx.notify(); });
    this.input.on("submit", (_e, cx) => this.submit(cx));
    this.remote = InputState.new({ value: "", placeholder: "~  (its home)" });
    this.remote.on("submit", (_e, cx) => this.submit(cx));
    this.pick(this.machine, cx);
    this.input.focus();
    cx.timer.after(600, () => this.input.focus());
    this.handle = cx.focus_handle();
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

  // A folder on another machine: empty or "~" is its home (left to Herdr), "~/x" under it.
  remoteFolder() {
    const v = this.remote.value().trim();
    if (!v || v === "~") return null;
    const h = this.homes[this.machine];
    return v.startsWith("~/") && h ? h.replace(/\/$/, "") + v.slice(1) : v;
  }

  submit() {
    const profile = PROFILES.find((p) => p.id === this.profile);
    try {
      localStorage.setItem("profile", this.profile);
      localStorage.setItem("machine", this.machine ?? "");
    } catch {}
    const folder = this.machine ? this.remoteFolder() : this.folder;
    this.close_();
    // The sidebar and tab bar show the profile as a badge (spaces-profile, tabs-profile).
    // The space keeps the plain name; its first tab (the Claude one) is "Cogitator <name>".
    const name = this.name.trim();
    const args = { argv: profile.argv(this.machine), machine: this.machine ?? "", tab: name ? `Cogitator ${name}` : "Cogitator" };
    if (folder) args.folder = folder;
    if (name) args.name = name;
    run("space.new", args);
  }

  key(e, cx) {
    if (e.key === "escape") { this.close_(); cx.stop_propagation(); }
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
    cx.notify();
  }

  render() {
    const t = theme();
    const label = (text) => div().pt(16).pb(7).text_size(11.5).text_color(t.dim).child(text);
    const button = (id, text, primary, action) => h_flex().id(id).h(32).px(14).items_center().rounded(8)
      .border_1().border_color(primary ? t.solid : t.input).bg(primary ? t.solid : t.raised)
      .text_color(primary ? t.solid_foreground : t.foreground).text_size(12.5).font_medium().cursor_pointer()
      .hover((s) => s.opacity(0.88)).on_click(action).child(text);
    const tile = (id, on, text, note, action) => h_flex().id(id).flex_1().min_w(110).h(34).px(10).gap(6)
      .items_center().justify_center().rounded(8).cursor_pointer()
      .border_1().border_color(on ? t.accent : t.input).bg(on ? t.selected : t.background)
      .text_size(12.5).text_color(on ? t.foreground : t.muted).when(on, (el) => el.font_semibold())
      .hover((s) => s.bg(t.hover))
      .on_click(action)
      .child(div().truncate().child(text))
      .when(Boolean(note), (el) => el.child(div().flex_none().text_size(10.5).font_normal().text_color(t.dim).child(note)));
    const choice = (p) => tile(`cs-${p.id}`, p.id === this.profile, p.label, null,
      (_e, cx) => { this.profile = p.id; cx.notify(); });
    const machineChoice = (m) => tile(`cs-m-${m.name ?? ""}`, m.name === this.machine, m.name ?? "This Mac",
      m.name && (stateText(this.states[m.name]) ?? (m.layout === "unavailable" ? "offline" : null)),
      (_e, cx) => { this.pick(m.name, cx); cx.notify(); });
    const list = this.machines();
    const shortFolder = this.folder.startsWith(home()) ? "~" + this.folder.slice(home().length) : this.folder;
    return v_flex().id("claude-space").key_context("ClaudeSpace").track_focus(this.handle)
      .on_action("claude_space::NextProfile", (_e, cx) => this.stepProfile(1, cx))
      .on_action("claude_space::NextMachine", (_e, cx) => this.stepMachine(1, cx))
      .on_key_down((e, cx) => this.key(e, cx))
      .w_full().min_h(0).p(18).bg(t.popover).text_color(t.foreground)
      .child(h_flex().items_center()
        .child(div().flex_1().text_size(15).font_semibold().child("New Claude space"))
        .child(div().text_size(11).text_color(t.dim).child("Esc")))
      .child(label("Name"))
      .child(Input.new(this.input).h(36).px(10).rounded(9).border_1().border_color(t.accent)
        .bg(t.background).text_size(12.8).text_color(t.foreground))
      .child(label("Profile  ·  Tab to switch"))
      .child(h_flex().gap(8).children(PROFILES.map(choice)))
      .child(label(list.length > 1 ? "Machine  ·  Shift-Tab to switch" : "Machine  ·  wh:noosphere links another"))
      .child(h_flex().flex_wrap().gap(8).children(list.map(machineChoice)))
      .child(label(this.machine ? `Folder on ${this.machine}` : "Folder"))
      .child(this.machine
        ? Input.new(this.remote).h(32).px(10).rounded(8).border_1().border_color(t.input)
          .bg(t.background).text_size(12.5).text_color(t.foreground)
        : h_flex().gap(8).items_center()
          .child(div().flex_1().truncate().text_size(12.5).text_color(t.muted).child(shortFolder))
          .child(button("cs-browse", "Choose…", false, (_e, cx) => {
            cx.spawn(async (cx) => {
              const f = await pickFolder({ prompt: "Folder for the new space" });
              if (f) { this.folder = f; cx.notify(); }
              this.input.focus();
            });
          })))
      .child(h_flex().pt(20).gap(8).justify_end()
        .child(button("cs-cancel", "Cancel", false, () => this.close_()))
        .child(button("cs-create", "Create", true, () => this.submit())));
  }
}
