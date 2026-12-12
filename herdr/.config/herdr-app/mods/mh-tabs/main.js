import { LAVENDER } from "./colors.js";
import { View, div, svg, image, PathBuilder, Background } from "gpui-kit";
import { h_flex, v_flex, ScrollHandle } from "gpui-base";
import { button, chip, darkOf, mark } from "./pixel.js";
import { track } from "./stats.js";
import { watchUsage, closedByKey } from "./usage.js";
import { find } from "./usage-data.js";
import { can, empty, go, visit } from "./nav.js";
import { closedOf, push, reopen, tabsOf } from "./closed.js";
import { runsFor } from "./runs.js";
import { spaces, panes, agents, terminals, run, openOverlay, theme, window, shared, setShared, layout, settings, focused, nextCommand, exec, hc, home, appHome, notify, setBadge, machines, props, closeOverlay } from "herdr";

const CI = { failed: ["circle-x", "ansi1"], running: ["circle-dashed", "ansi3"], passed: ["circle-check", "ansi2"] };

// Shows that side panel, or hides the panel when it already shows it. True when it shows it.
function togglePanel(id) {
  const root = layout(), panel = find(root, "panel"), body = find(root, "panel-body");
  if (panel && !panel.hidden && body?.active === id) return run("layout.hide", { id: "panel" }), false;
  run("layout.select", { stack: "panel-body", child: id });
  run("layout.show", { id: "panel" });
  return true;
}

// mh and the deck (layouts/mh-deck.json) are the two layouts in use: Herdr's layout.switch would walk its own too.
const toggleDeck = () => run("layout.switch", { name: shared("layout") === "mh-deck" ? "mh" : "mh-deck" });

// Same as mh-spaces/title.js (mods can't import each other): drops a status glyph, keeps a leading bracket or quote.
const clean = (s) => (s ?? "").replace(/^(?:\[ [!.] \] |[✋⏳]\uFE0F?(?=\s)|(?!(?:\p{Emoji}\uFE0F|[#*]\u20E3))[^\p{L}\p{N}\p{Ps}\p{Pi}\p{Emoji_Presentation}])+/u, "").trim();

// A tab Herdr named (unnamed, or after its program) follows its agent's session title
// (mh.description) or live title, as the sidebar rows do; a name the person gave stays.
// given() reads the label only for a tab that follows its agent.
function label(tab, lead, given) {
  const prog = lead?.program?.name;
  const base = tab.named ? tab.name : prog ?? "Terminal";
  if (!lead?.program?.agent || (tab.named && tab.name !== prog)) return base;
  const title = given();
  if (title) return title;
  const live = clean(lead.title);
  // clean() would strip a path's leading ~ or /: test the title with only its status glyph gone.
  // No spaces, so a slash command ("/review-all with x") is a title, not a path.
  const path = /^(?:[~/]|[A-Za-z]:\\)\S*$/.test((lead.title ?? "").replace(/^[^\p{L}\p{N}~/]+/u, ""));
  const telling = live && live !== lead.terminal && live !== prog && !path && !live.includes("@") && live.toLowerCase() !== lead.program.key;
  return telling ? live : base;
}

// Space and agent next/prev, as the sidebar lists them (shared("spaces.order"): folders'
// spaces, but those folded away).
function spaceOrder(all = spaces()) {
  const ids = all.map((s) => s.id);
  const known = new Set(ids);
  const listed = shared("spaces.order");
  return Array.isArray(listed) && listed.length ? listed.filter((id) => known.has(id)) : ids;
}

function step(order, current, by) {
  if (!order.length) return null;
  const i = order.indexOf(current);
  return i === -1 ? (by > 0 ? order[0] : order.at(-1)) : order[(i + by + order.length) % order.length];
}

// ctrl-a N: a sample of each kind of toast in turn, to see how they look.
let sample = 0;
function testToast() {
  const a = agents().find((x) => x.address === focused()?.terminal) ?? agents()[0];
  const name = a?.program?.name ?? "Agent";
  const where = a && { body: `${a.space_name} / ${a.tab_name}`, action: { name: "agent.focus", args: { terminal: a.address } } };
  const kinds = [
    where && { ...where, title: `${name} needs you` },
    where && { ...where, title: `${name} finished` },
    { title: "Sample info toast", body: "Something happened that you may want to know.", level: "info" },
    { title: "Sample warning toast", body: "Something may need a look.", level: "warning" },
    { title: "Sample error toast", body: "Something failed.", level: "error" },
  ].filter(Boolean);
  notify(kinds[sample++ % kinds.length]);
}

// When the shown space closes, Herdr picks another by its own history. Show the
// one below it in the sidebar instead (the one above when it was last), from the
// order the sidebar had before the close. Its own folder is emptied first: the
// spaces below it there, then those above, and only then the next folder.
// A remote space whose machine dropped was not closed: it comes back with the
// connection, so it is left to Herdr.
let before = { space: null, order: [], groups: {}, machine: null };
function followClose(all, active) {
  let next;
  const gone = before.space && !all.some((s) => s.id === before.space);
  const closed = gone && (!before.machine || machines().find((m) => m.name === before.machine)?.layout === "ready");
  if (closed) {
    const ids = new Set(all.map((s) => s.id));
    const i = before.order.indexOf(before.space);
    const group = before.groups[before.space];
    const near = i >= 0 ? [...before.order.slice(i + 1), ...before.order.slice(0, i).reverse()].filter((id) => ids.has(id)) : [];
    next = (group && near.find((id) => before.groups[id] === group)) ?? near[0];
  }
  before = active ? { space: active, order: spaceOrder(all), groups: shared("spaces.groups") ?? {}, machine: all.find((s) => s.id === active).machine } : { space: null, order: [], groups: {}, machine: null };
  if (next && next !== active) {
    track("mh-tabs.close.follow", "auto");
    run("space.select", { id: next });
  }
}

// A visit moves a space up the sidebar, so a run of steps keeps the order it started with.
let held = { order: [], last: null };

function navigate(command) {
  const by = command.endsWith("-next") ? 1 : -1;
  const spaceStep = command.startsWith("space-");
  // The sidebar's agents list sets the app's agent order (syncOrder in mh-spaces/inbox.js): follow it.
  if (!spaceStep && shared("sidebar.mode") === "agents" && shared("layout") === "mh") { run(by > 0 ? "agent.next" : "agent.prev"); return; }
  const current = spaceStep ? (focused()?.space ?? spaces().find((s) => s.active)?.id) : focused()?.terminal;
  if (current !== held.last) held.order = spaceOrder();
  const ids = new Set(spaces().map((s) => s.id));
  const order = held.order.filter((id) => ids.has(id));
  if (spaceStep) {
    held.last = step(order, current, by);
    if (held.last) run("space.select", { id: held.last });
  } else {
    const list = agents().filter((a) => order.includes(a.space)).sort((a, b) => order.indexOf(a.space) - order.indexOf(b.space));
    held.last = step(list.map((a) => a.address), current, by);
    if (held.last) run("agent.focus", { terminal: held.last });
  }
}

// Back and forward (nav.js): the spaces and tabs shown. Kept across a layout switch, which starts mods fresh.
const nav = { ...empty(), ...JSON.parse(localStorage.getItem("nav") ?? "null"), pending: null };
let navText = "";
function keepNav() {
  const text = JSON.stringify({ list: nav.list, at: nav.at });
  if (text !== navText) localStorage.setItem("nav", text);
  navText = text;
}
const alive = (e) => spaces().some((s) => s.id === e.space && s.tabs.some((tab) => tab.id === e.tab));
function travel(by) {
  const to = go(nav, by, alive);
  if (!to) return;
  run("space.select", { id: to.space });
  run("tab.select", { id: to.tab });
}

// The quick terminal: one shell per window, shown over the layout and hidden again by the same
// key. It has no herdr.space label, so it is in no space, tab or sidebar; --keep and the label
// mh.quick let the next press, and the next start, find it again.
async function quick(cx) {
  const open = shared("quick.overlay");
  if (open) {
    closeOverlay(open);
    setShared("quick.overlay", null);
    const from = shared("quick.from");
    if (from && panes().some((p) => p.pane === from)) run("pane.focus", { pane: from });
    return;
  }
  let terminal = terminals().find((k) => k.state === "live" && k.labels?.["mh.quick"] && !k.address.includes("/"))?.address;
  if (!terminal) {
    const space = spaces().find((s) => s.active);
    const folder = (!space?.machine && (focused()?.cwd || space?.folder)) || home();
    const r = await hc(["run", "--json", "--bg", "--keep", "--no-parent", "--no-notify", "--cwd", folder, "--label", "mh.quick=1"]);
    terminal = r.code === 0 ? JSON.parse(r.stdout).address : null;
    if (!terminal) throw new Error((r.stderr || r.stdout || "hc run failed").trim());
    for (let waited = 0; waited < 3000 && !terminals().some((k) => k.address === terminal); waited += 25) await new Promise((done) => cx.timer.after(25, done));
  }
  setShared("quick.from", focused()?.pane ?? null);
  openOverlay({ kind: "window", key: "quick", keep: true, width: 0.7, height: 0.5, layout: { type: "column", children: [
    { type: "block", size: { px: 28 }, content: { mod: "mh-quick", props: { terminal } } },
    { type: "block", content: { terminal } },
  ] } });
  // A window does not take the keyboard when it opens, and pane.focus {terminal} knows only
  // panes and layout blocks ("no such pane"): a click in it does.
}

// The run button: this folder's commands from shared("mh-run") (mh-state.json), the one
// picked last first. Local spaces only: the list is this Mac's.
let picked = {};
function runs() {
  const space = spaces().find((s) => s.active);
  if (!space || space.machine) return { list: [], at: 0 };
  const place = focused()?.cwd || space.folder;
  const list = runsFor(shared("mh-run"), place, home());
  return { list, at: Math.min(picked[space.id] ?? 0, Math.max(0, list.length - 1)), space: space.id };
}
function runNow(via) {
  const { list, at } = runs();
  const c = list[at];
  if (!c) { notify({ title: "No run command for this folder", body: "Add one under mh-run in mh-state.json", level: "info", timeout: 4000 }); return; }
  // An implicit split fails while a layout block or a window has the keyboard.
  const pane = focused()?.pane;
  if (!pane) { notify({ title: "Click a pane first", body: "The run command starts in a split below the focused pane", level: "info", timeout: 4000 }); return; }
  track("mh-tabs.run", via);
  run("pane.split", { direction: "down", pane, argv: c.argv });
}

function unreadNext() {
  const shown = spaces().find((s) => s.active)?.id;
  const next = (shared("mh.unread") ?? []).find((e) => e.space !== shown);
  if (!next) return notify({ title: "Nothing unread", level: "info", timeout: 3000 });
  if (next.terminal) run("agent.focus", { terminal: next.terminal });
  else run("space.select", { id: next.space });
}

// Catppuccin lavender: [Latte, Mocha].
const HOVERS = ["#0000000d", "#ffffff0d"];
// The tab row's gap, counted in hidden().
const GAP = 6;

export default class Tabs extends View {
  init(_props, cx) {
    // Opened as the popup listing the tabs scrolled out of view (a count beside the tabs).
    if (props()?.hidden) {
      this.menu = { ids: props().hidden, at: 0, focus: cx.focus_handle(), scroll: ScrollHandle.new() };
      this.menu.focus.focus();
      return;
    }
    this.pressed = null;
    this.shown = [];
    this.widths = new Map();
    this.edges = { left: [], right: [] };
    this.hovered = null;
    this.scroll = ScrollHandle.new();
    try { this.panels = JSON.parse(localStorage.getItem("panels") ?? "{}"); } catch { this.panels = {}; }
    if (!this.panels || typeof this.panels !== "object" || Array.isArray(this.panels)) this.panels = {};
    this.swipe = { acc: 0, steps: 0, at: 0, last: 0 };
    watchUsage(cx);
    // Closed tabs, for cmd-shift-t: every tab is noted on each pass, since a tab closed by
    // the menu or by its program ending is seen only once its labels are gone. Shared, so
    // the + menu can offer it; only the main window keeps it.
    if (appHome() === `${home()}/.config/herdr-app`) {
      let seen = null;
      cx.timer.every(2000, () => {
        const now = tabsOf(spaces(), panes(), terminals());
        // An empty list is the app starting or a core away.
        if (seen && Object.keys(now).length) {
          const gone = closedOf(seen, now);
          if (gone.length) setShared("closed.tabs", push(shared("closed.tabs") ?? [], gone, Date.now()));
        }
        if (Object.keys(now).length) seen = now;
      });
    }
    // Keys (keys.json "mh-tabs.<command>"); copy-mode and fingers act on the focused terminal through mh-copy.
    cx.spawn(async (cx) => {
      for (;;) {
        // "<command>-click": a click somewhere ran it and logged itself there. Bare, it came from a key.
        const [, command, clicked] = (await nextCommand()).match(/^(.*?)(-click)?$/);
        const key = !clicked;
        if (command === "quick") {
          if (key) track("mh-tabs.quick", "key");
          await quick(cx).catch((e) => notify({ title: "Couldn't open the quick terminal", body: String(e?.message ?? e), level: "error" }));
          continue;
        }
        // back-mouse, forward-mouse: a side button pressed over the sidebar (mh-spaces).
        const move = command.match(/^(back|forward)(-mouse)?$/);
        if (key || move?.[2]) track(`mh-tabs.${move?.[1] ?? command}`, move?.[2] ? "mouse" : "key");
        if (move) {
          travel(move[1] === "back" ? -1 : 1);
          continue;
        }
        // The sidebar (mh-spaces) runs these; see shared("spaces.command") there.
        if (["tasks", "board", "link", "link-space", "new-session", "watch", "workflows"].includes(command)) {
          setShared("spaces.command", { command, at: Date.now() });
          continue;
        }
        if (/^(space|agent)-(next|prev)$/.test(command)) {
          navigate(command);
          continue;
        }
        // ctrl-1..9: the Nth space as the sidebar shows them.
        const nth = command.match(/^space-([1-9])$/);
        if (nth) {
          const id = spaceOrder()[Number(nth[1]) - 1];
          if (id) run("space.select", { id });
          continue;
        }
        if (command === "pr") {
          // Opening it from the keyboard gives it the keyboard (mh-spaces/pr.js).
          if (togglePanel("pr")) setShared("pr.focus", Date.now());
          continue;
        }
        // The space that has waited longest unread (mh-spaces keeps the list), but the shown one.
        if (command === "unread-next") {
          unreadNext();
          continue;
        }
        // Screen-share mode: fake folder, repo and branch names in every mh-* mod (alias.js).
        if (command === "hide") {
          setShared("mh.hide", !shared("mh.hide"));
          continue;
        }
        if (command === "agents") { setShared("sidebar.mode", shared("sidebar.mode") === "agents" ? "spaces" : "agents"); continue; }
        if (command === "run") { runNow("key"); continue; }
        if (command === "reopen") {
          const list = shared("closed.tabs") ?? [];
          const rec = list.at(-1);
          if (!rec) { notify({ title: "No closed tab to reopen", level: "info", timeout: 3000 }); continue; }
          setShared("closed.tabs", list.slice(0, -1));
          const { command: name, args } = reopen(rec, spaces().map((s) => s.id));
          run(name, args);
          continue;
        }
        if (command === "layout") {
          toggleDeck();
          continue;
        }
        if (command === "usage") {
          openOverlay({ mod: "mh-help", kind: "dialog", width: 0.7, height: 0.85, props: { usage: true } });
          continue;
        }
        if (command === "close") {
          const f = focused();
          closedByKey();
          if (f?.pane && panes().filter((p) => p.tab === f.tab).length > 1) run("pane.close", { pane: f.pane });
          else run("tab.close");
          continue;
        }
        if (command === "test-toast") {
          testToast();
          continue;
        }
        // Another window onto the same spaces (new-window.sh, in the main app home).
        if (command === "new-window") {
          exec("sh", [`${home()}/.config/herdr-app/new-window.sh`])
            .then((r) => r.code === 0 || notify({ title: "Couldn't open a window", body: (r.stderr || r.stdout).trim(), level: "error" }))
            .catch((e) => notify({ title: "Couldn't open a window", body: String(e?.message ?? e), level: "error" }));
          continue;
        }
        const terminal = focused()?.terminal;
        if (!terminal) continue;
        if (command === "copy-mode") openOverlay({ mod: "mh-copy", kind: "dialog", width: 0.92, height: 0.88, props: { action: "copy", terminal } });
        else if (command === "fingers" && focused()?.pane) openOverlay({ mod: "mh-copy", kind: "window", frame: "none", width: 2, height: 2, at: { x: 0, y: 0 }, props: { action: "fingers", terminal, pane: focused().pane, cwd: focused().cwd } });
      }
    });
  }

  // The scroll position only settles after layout: look once things have moved (from Herdr's sheet-tabs).
  measure(cx) {
    if (!this.shown.length || this.measuring) return;
    this.measuring = cx.timer.after(30, cx => {
      this.measuring = null;
      const next = this.hidden(), key = e => `${e.left}|${e.right}`;
      if (key(next) !== key(this.edges)) { this.edges = next; cx.notify(); }
    });
  }

  // Tabs at least partly scrolled out of view on each side, nearest first.
  hidden() {
    const off = this.scroll.offset().x, view = this.scroll.viewport_size().width;
    const left = [], right = [];
    if (view <= 0) return { left, right };
    let x = 0;
    for (const { id } of this.shown) {
      const w = this.widths.get(id);
      if (w === undefined) return this.edges;
      if (x < off - 1) left.unshift(id);
      else if (x + w > off + view + 1) right.push(id);
      x += w + GAP;
    }
    return { left, right };
  }

  // The popup: the hidden tabs of one side, up/down and enter or a click.
  renderMenu(t) {
    const lavender = LAVENDER[darkOf(t) ? 1 : 0], hover = HOVERS[darkOf(t) ? 1 : 0];
    const close = () => closeOverlay(props().overlay);
    const all = panes();
    const tabs = (spaces().find(s => s.active)?.tabs ?? []).filter(tab => this.menu.ids.includes(tab.id));
    const pick = tab => { close(); run("tab.select", { id: tab.id }); };
    return v_flex().id("hidden-tabs").track_focus(this.menu.focus).w_full().min_h(0).p(5).gap(2).bg(t.popover).text_size(12.5)
      .when(tabs.length > 9, el => el.h(300).overflow_y_scrollbar().mode("hover").track_scroll(this.menu.scroll))
      .on_key_down((e, cx) => {
        if (e.key === "escape") close();
        else if ((e.key === "up" || e.key === "down") && tabs.length) {
          this.menu.at = (this.menu.at + (e.key === "down" ? 1 : tabs.length - 1)) % tabs.length;
          if (tabs.length > 9) this.menu.scroll.scroll_to_item(this.menu.at);
        }
        else if (e.key === "enter") { if (tabs[this.menu.at]) pick(tabs[this.menu.at]); }
        else return;
        cx.stop_propagation();
        cx.notify();
      })
      .children(tabs.map((tab, i) => {
        const lead = all.find(p => p.tab === tab.id && p.program?.agent) ?? all.find(p => p.tab === tab.id);
        const program = lead?.program;
        const name = label(tab, lead, () => terminals().find((k) => k.address === lead.terminal)?.labels?.["mh.description"]?.trim());
        // Nothing for idle or a plain terminal (status null).
        const status = mark(tab.status, t);
        return h_flex().id(`hidden-tab-${tab.id}`).h(29).px(8).gap(8).rounded(6).items_center().flex_none().border_1()
          .border_color(i === this.menu.at ? lavender + "4d" : "#00000000").when(i === this.menu.at, el => el.bg(lavender + "29"))
          .text_color(t.foreground).hover(s => s.bg(hover)).cursor_pointer()
          .on_click(() => pick(tab))
          .child(div().size(14).flex_none().when(Boolean(program?.icon), el => el.child(program.tint ? svg(program.icon).size(14).text_color(t.muted) : image(program.icon).size(14))))
          .child(div().flex_1().min_w(0).truncate().child(name))
          .when(Boolean(status), el => el.child(status));
      }));
  }

  // One tab per wheel notch. A touchpad or smooth-scrolling mouse sends many
  // small events per gesture: a short swipe or one smoothed notch (about
  // 25 px) switches one tab, a longer swipe keeps going a tab per 60 px, at
  // most one every 100 ms so each shows.
  wheel(e) {
    if (e.delta_lines) {
      if (e.delta_lines.y) {
        track("mh-tabs.wheel", "wheel");
        run(e.delta_lines.y > 0 ? "tab.prev" : "tab.next");
      }
      return;
    }
    const s = this.swipe, now = Date.now();
    // Phases often arrive only as moves (a macOS touchpad included): a pause
    // or a turn starts a new gesture.
    if (e.touch_phase === "started" || now - s.at > 250 || e.delta.y * s.acc < 0) Object.assign(s, { acc: 0, steps: 0 });
    s.at = now;
    s.acc += e.delta.y;
    const need = s.steps ? 60 : 20;
    if (Math.abs(s.acc) < need || now - s.last < 100) return;
    s.acc -= Math.sign(s.acc) * need;
    s.steps++;
    s.last = now;
    track("mh-tabs.wheel", "wheel");
    run(e.delta.y > 0 ? "tab.prev" : "tab.next");
  }

  // The side panel is remembered per space: switching shows that space's choice
  // (closed if it never had one), and opening or closing it records it.
  syncPanel(space, panel, body, enabled) {
    if (!space || !panel) return;
    const now = panel.hidden ? null : body?.active ?? null;
    if (space.id !== this.space) {
      const first = this.space === undefined;
      this.space = space.id; this.pending = null;
      if (!(first && !(space.id in this.panels))) {
        const stored = this.panels[space.id] ?? null, want = enabled.includes(stored) ? stored : null;
        if (want !== now) {
          this.pending = { want, until: Date.now() + 1000 };
          if (want) { run("layout.select", { stack: "panel-body", child: want }); run("layout.show", { id: "panel" }); }
          else run("layout.hide", { id: "panel" });
          return;
        }
      }
    }
    // Until the restore lands (or something else won), the old state isn't a choice.
    if (this.pending) {
      if (this.pending.want !== now && Date.now() < this.pending.until) return;
      this.pending = null;
    }
    if (this.panels[space.id] === now) return;
    this.panels[space.id] = now;
    localStorage.setItem("panels", JSON.stringify(this.panels));
  }

  render(cx) {
    const t = theme();
    const lavender = LAVENDER[darkOf(t) ? 1 : 0], hover = HOVERS[darkOf(t) ? 1 : 0];
    if (this.menu) return this.renderMenu(t);
    const blocked = agents().filter((a) => a.status === "blocked").length;
    if (blocked !== this.badge) {
      this.badge = blocked;
      setBadge(blocked ? String(blocked) : null);
    }
    const all = spaces();
    const space = all.find(p => p.active);
    followClose(all, space?.id);
    const shown = space?.tabs ?? [];
    const active = shown.findIndex(tab => tab.active);
    const selected = shown[active]?.id;
    if (space && selected) visit(nav, { space: space.id, tab: selected });
    keepNav();
    if (selected !== this.selected || active !== this.selectedIndex) {
      this.selected = selected;
      this.selectedIndex = active;
      if (active >= 0) this.scroll.scroll_to_item(active);
    }
    const stop = (_e, cx) => cx.stop_propagation();
    const square = (id, label, action) => button(div(), t, false).id(id).size(24).flex_none().flex().items_center().justify_center().text_color(t.muted).hover(s => s.text_color(t.foreground))
      .on_mouse_down("left", stop).on_click(action).child(label);
    const arrow = (id, by, glyph, tip) => {
      const on = can(nav, by, alive);
      return button(div(), t, false).id(id).size(24).flex_none().flex().items_center().justify_center().text_size(15)
        .text_color(on ? t.muted : t.border).when(on, el => el.cursor_pointer().hover(s => s.text_color(t.foreground))).tooltip(tip)
        .on_mouse_down("left", stop).on_click(() => { track(`mh-tabs.${id}`, "click"); travel(by); }).child(glyph);
    };
    const item = (c, i) => {
      const lead = panes().find(p => p.tab === c.id && p.program?.agent) ?? panes().find(p => p.tab === c.id);
      const program = lead?.program;
      const name = label(c, lead, () => terminals().find((k) => k.address === lead.terminal)?.labels?.["mh.description"]?.trim());
      return h_flex().id(`tab-${c.id}`).h(26).px(10).gap(7).items_center().flex_none().rounded(10).border_1().text_size(12.5)
        .border_color(c.active ? lavender + "4d" : "#00000000").when(c.active, el => el.bg(lavender + "29").font_medium())
        // A rename or status dot on this or an earlier tab can push the active one out.
        .on_size_change((size, cx) => {
          this.widths.set(c.id, size.width / settings().zoom);
          if (i <= active) { this.scroll.scroll_to_item(active); cx.notify(); }
          this.measure(cx);
        })
        .text_color(c.active ? t.foreground : t.muted)
        .hover(s => s.text_color(t.foreground).bg(c.active ? lavender + "29" : hover))
        .on_hover((on, cx) => { if (on) this.hovered = c.id; else if (this.hovered === c.id) this.hovered = null; cx.notify(); })
        .on_mouse_down("left", (e, cx) => { cx.stop_propagation(); this.pressed = i; if (e.click_count === 2) run("tab.rename", { id: c.id }); })
        .on_mouse_up("left", () => {
          const from = this.pressed; this.pressed = null;
          if (from !== null && from !== i) run("tab.move", { id: shown[from].id, index: space.tabs.findIndex(x => x.id === c.id) + 1 });
          else run("tab.select", { id: c.id });
        })
        .on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); openOverlay({ mod: "menu", kind: "popup", width: 200, props: { tab: "tab", target: { id: c.id, space: space.id } } }); })
        .when(Boolean(program?.icon), el => el.child(program.tint ? svg(program.icon).size(12).text_color(t.muted) : image(program.icon).size(12)))
        .child(div().max_w(170).truncate().child(name))
        .when(c.zoomed, el => el.child(h_flex().flex_none().gap(3).items_center().font_bold().text_color(lavender)
          .child(svg("mods/mh-pane/zoom.svg").size(11)).child(`+${c.panes - 1}`)))
        .when(Boolean(t[c.status]) && c.status !== "idle", el => el.child(div().size(7).flex_none().rounded_full().bg(t[c.status])
          .when(c.status === "working", d => d.loop("opacity", { from: 0.35, to: 1, period: 1400 }))
          .when(c.status === "blocked", d => d.loop("opacity", { from: 0.3, to: 1, period: 700 }))))
        .when(c.active || this.hovered === c.id, el => el.child(div().id(`close-${c.id}`).text_color(lavender + "b3").hover(s => s.text_color(lavender)).on_mouse_down("left", stop).on_click((_e, cx) => { cx.stop_propagation(); run("tab.close", { id: c.id }); }).child(svg("mods/pane/close.svg").size(10))));
    };
    this.shown = shown;
    const ids = new Set(shown.map(tab => tab.id));
    for (const id of this.widths.keys()) if (!ids.has(id)) this.widths.delete(id);
    if (!shown.length) {
      this.measuring?.cancel();
      this.measuring = null;
      this.edges = { left: [], right: [] };
    }
    const shape = `${[...ids]}|${selected}|${this.rowWidth}`;
    if (shape !== this.shape) { this.shape = shape; this.measure(cx); }
    const hiddenLeft = this.edges.left.filter(id => ids.has(id)), hiddenRight = this.edges.right.filter(id => ids.has(id));
    // How many tabs are off that side; a click lists them.
    const more = (side, hidden) => button(h_flex(), t, false).id(`more-${side}`).h(24).px(8).flex_none().items_center()
      .text_size(10.5).font_bold().text_color(t.muted).hover(s => s.text_color(t.foreground))
      .accessibility_label(`${hidden.length} more tabs`).tooltip(`${hidden.length} more`)
      .on_mouse_down("left", stop).on_click(() => {
        track("mh-tabs.more", "click");
        openOverlay({ mod: "mh-tabs", kind: "popup", width: 240, height: Math.min(310, hidden.length * 31 + 10), props: { hidden } });
      })
      .child(side === "left" ? `‹ ${hidden.length}` : `${hidden.length} ›`);
    const rect = PathBuilder.fill().move_to("0%", "0%").line_to("100%", "0%").line_to("100%", "100%").line_to("0%", "100%").close().build();
    const fade = side => div().absolute().top(0).h_full().w(28).when(side === "left", el => el.left(0)).when(side === "right", el => el.right(0))
      .child(globalThis.window.paint_path(rect, Background.linear_gradient(side === "left" ? 270 : 90, `${t.chrome}00`, t.chrome)).absolute().top(0).left(0).size_full());
    const root = layout(), sidebar = find(root, "sidebar"), w = window();
    // Old saved rails and a dragged-narrow sidebar can be smaller than the window buttons.
    const lightsPadding = w?.platform === "macos" && w.titlebar === "none" && !w.fullscreen && root?.traffic_lights
      ? Math.max(10, (root.traffic_lights[0] + 64) / settings().zoom - (sidebar?.hidden ? 0 : sidebar?.size?.px ?? 0))
      : 10;
    const panel = find(root, "panel"), body = find(root, "panel-body");
    // PR (mh-spaces) is ours, so Herdr's panel list doesn't name it.
    const enabled = [...(shared("workspace.panels") ?? ["files", "changes"]), "pr"];
    this.syncPanel(space, panel, body, enabled);
    const panelButton = (id, label, icon, color) => {
      const on = panel && !panel.hidden && body?.active === id;
      return button(h_flex(), t, on).id(`panel-${id}`).h(24).px(9).gap(5).flex_none().items_center()
        .text_size(10.5).font_bold().text_color(on ? t.foreground : t.muted)
        .hover(s => s.text_color(t.foreground)).on_mouse_down("left", stop)
        .on_click(() => { track(`mh-tabs.panel-${id}`, "click"); togglePanel(id); })
        .child(svg(icon).size(13).when(Boolean(color), el => el.text_color(color))).child(label);
    };
    // Set by mh-spaces' git bar.
    const ci = CI[shared("pr.ci")];
    const deck = shared("layout") === "mh-deck";
    const todo = runs();
    return h_flex().size_full().min_w(0).px(10).pl(lightsPadding).gap(6).items_center().bg(t.chrome)
      .on_mouse_up("left", () => { this.pressed = null; })
      // The mouse's side buttons, over the bar only: over a terminal they go to its program.
      .on_mouse_down("back", (_e, cx) => { cx.stop_propagation(); track("mh-tabs.back", "mouse"); travel(-1); })
      .on_mouse_down("forward", (_e, cx) => { cx.stop_propagation(); track("mh-tabs.forward", "mouse"); travel(1); })
      .child(h_flex().flex_none().gap(3)
        .child(arrow("back", -1, "‹", "Back to the space and tab shown before (⌃⌘,)"))
        .child(arrow("forward", 1, "›", "Forward (⌃⌘.)")))
      .on_size_change(({ width }, cx) => { if (width !== this.rowWidth) { this.rowWidth = width; cx.notify(); } })
      .on_scroll_wheel((e, cx) => { this.wheel(e); this.measure(cx); })
      .when(hiddenLeft.length > 0, el => el.child(more("left", hiddenLeft)))
      .child(div().relative().flex_1().min_w(0).h_full()
        .child(h_flex().id("tab-scroll").size_full().items_center().gap(GAP).overflow_x_scroll().track_scroll(this.scroll)
          .on_size_change((_size, cx) => { if (active >= 0) { this.scroll.scroll_to_item(active); cx.notify(); } this.measure(cx); })
          .children(shown.map(item)))
        .when(hiddenLeft.length > 0, el => el.child(fade("left")))
        .when(hiddenRight.length > 0, el => el.child(fade("right"))))
      .when(hiddenRight.length > 0, el => el.child(more("right", hiddenRight)))
      .child(square("tab-new", "+", () => openOverlay({ mod: "mh-new-menu", kind: "popup", width: 250, height: 574 })))
      .when(Boolean(shared("mh.hide")), el => el.child(chip("NAMES HIDDEN", t.ansi3).id("hide-off").cursor_pointer()
        .tooltip("Folder, repo and branch names are faked for screen sharing. Terminal text is not hidden. Click to show names again (⌃A H).")
        .on_mouse_down("left", stop).on_click(() => { track("mh-tabs.hide", "click"); setShared("mh.hide", false); })))
      .when(todo.list.length > 0 && !deck, el => el.child(button(h_flex(), t, false).id("run").h(24).flex_none().items_center().text_size(10.5).font_bold().text_color(t.muted)
        .child(h_flex().id("run-go").h_full().pl(9).pr(todo.list.length > 1 ? 5 : 9).gap(5).items_center().cursor_pointer().hover(s => s.text_color(t.foreground))
          .tooltip(`Run ${todo.list[todo.at].argv.join(" ")} in a split below (⌃A R)`)
          .on_mouse_down("left", stop).on_click(() => runNow("click"))
          .child(div().text_color(t.ansi2).child("▶")).child(div().max_w(110).truncate().child(todo.list[todo.at].name.toUpperCase())))
        .when(todo.list.length > 1, x => x.child(div().id("run-next").h_full().pr(8).pl(3).flex().items_center().cursor_pointer().hover(s => s.text_color(t.foreground))
          .tooltip(`Next command: ${todo.list[(todo.at + 1) % todo.list.length].name}`)
          .on_mouse_down("left", stop).on_click((_e, cx) => { track("mh-tabs.run-next", "click"); picked[todo.space] = (todo.at + 1) % todo.list.length; cx.notify(); })
          .child("▾")))))
      .child(button(h_flex(), t, deck).id("deck-toggle").h(24).px(9).gap(5).flex_none().items_center()
        .text_size(10.5).font_bold().text_color(deck ? t.foreground : t.muted).hover(s => s.text_color(t.foreground))
        .tooltip(deck ? "Back to the main layout (⌘⇧L)" : "Deck: every agent as a card, by status (⌘⇧L)")
        .on_mouse_down("left", stop).on_click(() => { track("mh-tabs.layout", "click"); toggleDeck(); })
        .child(svg("mods/workspace-chrome/layers.svg").size(13)).child("DECK"))
      // The deck layout has no side panel.
      .when(Boolean(panel) && enabled.includes("files"), el => el.child(panelButton("files", "FILES", "mods/files/file.svg")))
      .when(Boolean(panel) && enabled.includes("changes"), el => el.child(panelButton("changes", "CHANGES", "mods/changes/changes.svg")))
      .when(Boolean(panel), el => el.child(panelButton("pr", "PR", ci ? `mods/mh-spaces/${ci[0]}.svg` : "mods/mh-spaces/circle-check.svg", ci && t[ci[1]])))
      .when(w?.buttons, el => el.child(square("minimize", w.platform === "windows" ? svg("mods/mh-tabs/win-min.svg").size(16) : "−", () => run("window.minimize")))
        .child(square("maximize", w.platform === "windows" ? svg(`mods/mh-tabs/${w.maximized ? "win-restore" : "win-max"}.svg`).size(16) : "□", () => run("window.maximize")))
        .child(square("close-window", w.platform === "windows" ? svg("mods/mh-tabs/win-close.svg").size(16) : svg("mods/pane/close.svg").size(13), () => run("window.close"))));
  }
}
