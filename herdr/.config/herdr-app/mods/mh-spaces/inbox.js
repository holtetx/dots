// The sidebar's inbox and agents list.
// UNREAD: pinned above the folder list, a card per agent that waits on you (needsYou()).
// AGENTS: the header's switch swaps the folder list for every agent by status, the deck's columns
// as a list; next/previous agent then follow that order.

import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { agents, focused, run, setAgentOrder, setShared, shared } from "herdr";
import { chip, frame } from "./pixel.js";
import { track } from "./stats.js";
import { alias } from "./alias.js";
import { age, columns, order } from "./deck.js";
import { needsYou } from "./unread.js";

const MODE = "sidebar.mode";
// Shared, so the key (mh-tabs.agents) can switch it too.
export const agentsMode = () => shared(MODE) === "agents";
const setAgentsMode = (on) => setShared(MODE, on ? "agents" : "spaces");

const go = (a, what) => { track(`mh-spaces.sidebar.${what}`, "click"); run("agent.focus", { terminal: a.address }); };

function station(a, t) {
  return div().size(9).flex_none().rounded(3).border_2().border_color(t[a.status] ?? t.dim).bg(a.status === "idle" ? t.chrome : t[a.status])
    .when(a.status === "blocked", (d) => d.loop("opacity", { from: 0.3, to: 1, period: 700 }));
}

// title, then age; under it the recap (what it asks or ended on), else its space.
function card(view, a, t, id, what, now, shownPane) {
  const recap = a.status !== "working" && view.recaps?.get(a.address);
  const on = shownPane === a.pane;
  return frame(v_flex(), on ? t.accent : t.border, on ? t.selected : t.background).id(id).rounded(8).flex_none().px(8).py(6).gap(3).cursor_pointer()
    .when(!on, (el) => el.hover((st) => st.bg(t.hover)))
    .on_click(() => go(a, what))
    .child(h_flex().gap(7).items_center()
      .child(station(a, t))
      .child(div().flex_1().min_w(0).truncate().text_size(12.5).text_color(t.foreground).child(view.agentName(a) || a.address))
      .child(div().flex_none().text_size(10.5).text_color(t.dim).child(age(a.since, now))))
    .child(div().pl(16).truncate().text_size(11).text_color(recap ? t.muted : t.dim).child(recap || alias(a.space_name, view.hide)));
}

// The switch in the sidebar's header.
export function modeSwitch(t) {
  const on = agentsMode();
  const n = agents().length;
  const side = (id, label, active, tip) => div().id(`mode-${id}`).h(20).px(7).flex().items_center().rounded(6).cursor_pointer()
    .text_color(active ? t.foreground : t.dim).when(active, (el) => el.bg(t.selected)).when(!active, (el) => el.hover((s) => s.text_color(t.foreground)))
    .tooltip(tip)
    .on_click((_e, cx) => { track(`mh-spaces.sidebar.mode-${id}`, "click"); setAgentsMode(id === "agents"); cx.notify(); })
    .child(label);
  return h_flex().gap(2).items_center().font_semibold()
    .child(side("spaces", "SPACES", !on, "Spaces by folder"))
    .child(side("agents", `AGENTS ${n}`, on, "Every agent, by status"));
}

// The one place that sets the agent order (next/previous agent): the deck's columns while the
// agents list or the deck layout shows, else the app's own order. The sidebar is in both layouts.
// null: a fresh copy (after a layout switch) always sends once, so a deck order does not linger.
let sent = null;
// all: the sidebar's agents (view.agents, with withFlows applied).
export function syncOrder(byStatus, all) {
  const list = byStatus ? order(columns(all)) : [];
  const text = JSON.stringify(list);
  if (text !== sent) setAgentOrder(list);
  sent = text;
}

export function inboxSection(view, t, collapsed) {
  // The agents list has its own Needs you group.
  if (collapsed || agentsMode()) return null;
  const shownPane = focused()?.pane ?? null;
  const list = needsYou(agents(), shared("mh.unread") ?? [], shownPane);
  if (!list.length) return null;
  const now = Date.now();
  return v_flex().flex_none().mx(8).mb(6).pb(8).gap(5).border_b_1().border_color(t.border)
    .child(h_flex().h(24).px(8).gap(7).items_center().text_size(11).font_semibold().text_color(t.muted)
      .child("UNREAD").child(chip(String(list.length), t.accent)))
    .child(v_flex().gap(5).max_h(260).overflow_y_scrollbar()
      .children(list.map((a) => card(view, a, t, `inbox-${a.address}`, "inbox", now, shownPane))));
}

const HEAD = { blocked: "blocked", working: "working", done: "done", idle: "dim" };

// The rows for the sidebar's list in AGENTS mode.
export function agentRows(view, t) {
  const cols = columns(view.agents);
  const now = Date.now();
  const shownPane = focused()?.pane ?? null;
  const rows = cols.filter((c) => c.cards.length).flatMap((c) => [
    h_flex().h(26).mt(4).px(8).gap(7).items_center().flex_none().text_size(11).font_semibold().text_color(t[HEAD[c.status]])
      .child(c.label).child(chip(String(c.cards.length), t[HEAD[c.status]])),
    ...c.cards.map((a) => div().pb(5).flex_none().child(card(view, a, t, `agent-${a.address}`, "agent", now, shownPane))),
  ]);
  return rows.length ? rows : [div().px(8).py(8).text_size(12).text_color(t.dim).child("No agents yet")];
}
