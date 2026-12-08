// The deck (layouts/mh-deck.json): every agent as a card in a column per status. A click shows
// that agent in the layout's agent block below; a double-click goes back to the mh layout on it.
// Titles, branches and PRs come from the mh-spaces sidebar copy (the rail in this layout).

import { View, div, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { agents, focused, panes, run, shared, spaces, terminals, theme, window as appWindow } from "herdr";
import { chip, darkOf, frame } from "./pixel.js";
import { track } from "./stats.js";
import { telling } from "./title.js";
import { age, columns, folderOf, prOf } from "./deck.js";
import { alias } from "./alias.js";

// Same as MARK in mh-spaces/folders.js (mods can't import each other).
const MARK = { ansi6: "#6fc7bd", ansi3: "#8fa3f0", ansi4: "#7aa7e8", ansi5: "#b394f0", ansi2: "#8fcf94", ansi1: "#e49ac8", yellow: "#e6c98a", peach: "#eaa37f", red: "#e3889a", sky: "#7cc4e0", sand: "#c9b28f", slate: "#9aa5c4" };
// The folder colours are pastels for the dark theme: on a light one, the same hue darker.
const markOf = (name, dark) => {
  const c = MARK[name];
  if (!c || dark) return c;
  return "#" + [1, 3, 5].map((i) => Math.round(parseInt(c.slice(i, i + 2), 16) * 0.66).toString(16).padStart(2, "0")).join("");
};
// GitHub states and CI as in mh-spaces/github.js: Catppuccin [Latte, Mocha].
const RED = ["#d20f39", "#f38ba8"], GREEN = ["#40a02b", "#a6e3a1"], YELLOW = ["#df8e1d", "#f9e2af"], PURPLE = ["#8839ef", "#cba6f7"], GRAY = ["#7c7f93", "#9399b2"];
const PR = {
  open: ["git-pull-request", GREEN], draft: ["git-pull-request-draft", GRAY], queued: ["git-pull-request", YELLOW],
  merged: ["git-merge", PURPLE], closed: ["git-pull-request-closed", RED],
};
const CI = { failed: ["circle-x", RED, "CI failed"], running: ["circle-dashed", YELLOW, "CI running"], passed: ["circle-check", GREEN, "CI passed"], skipped: ["circle-minus", GRAY, "CI skipped"] };

export default class Deck extends View {
  init(_props, cx) {
    // Ages count minutes.
    cx.timer.every(30000, (cx) => appWindow()?.visible !== false && cx.notify());
  }

  // focus: the terminal below shows it. open: also back to the mh layout, on its space and tab.
  pick(a, open) {
    track(open ? "mh-deck.card-open" : "mh-deck.card", "click");
    run("agent.focus", { terminal: a.address });
    if (open) run("layout.switch", { name: "mh" });
  }

  pr(it, t, id) {
    const pick = (pair) => pair[darkOf(t) ? 1 : 0];
    const [icon, color] = PR[it.state] ?? PR.open;
    const ci = it.state === "merged" || it.state === "closed" ? null : CI[it.ci];
    return h_flex().id(id).flex_none().gap(3).items_center().text_size(11).text_color(pick(color))
      .tooltip([`#${it.number} ${it.title}`, ci?.[2]].filter(Boolean).join("\n"))
      .child(svg(`mods/mh-spaces/${icon}.svg`).size(11).flex_none())
      .child(`#${it.number}`)
      .when(Boolean(ci), (el) => el.child(svg(`mods/mh-spaces/${ci[0]}.svg`).size(10).flex_none().text_color(pick(ci[1]))));
  }

  card(a, x, t) {
    const on = x.shown === a.address;
    const s = x.spaceOf.get(a.space);
    const g = x.places?.places?.[x.places?.terms?.[a.address]] ?? x.gitSpaces[a.space];
    const branch = alias(g?.branch ?? x.paneOf.get(a.pane)?.branch ?? null, x.hide);
    const spaceName = alias(a.space_name, x.hide);
    const folder = s && folderOf(x.folders, s, [s.folder, x.gitSpaces[a.space]?.top]);
    const named = folder?.color ?? x.colors[a.space] ?? "ansi6";
    const color = named.startsWith("#") ? named : (markOf(named, darkOf(t)) ?? t[named] ?? t.dim);
    const title = x.titles.get(a.address) || telling(a) || a.program?.name || a.address;
    const it = prOf(x.gh.shown?.direct?.[a.address], x.gh.items);
    const busy = a.status !== "idle";
    return frame(v_flex(), on ? t.accent : t.border, on ? t.selected : t.background)
      .id(`deck-${a.address}`).rounded(8).flex_none().px(9).py(7).gap(5).cursor_pointer()
      .when(!on, (el) => el.hover((st) => st.bg(t.hover)))
      .tooltip([title, [alias(folder?.name, x.hide), spaceName].filter(Boolean).join(" / "), "Double-click: open it in the main layout"].join("\n"))
      .on_mouse_down("left", (e, cx) => { cx.stop_propagation(); this.pick(a, e.click_count === 2); })
      .child(h_flex().gap(7).items_center()
        // The sidebar's station: framed in the folder's color, filled with the status.
        .child(div().size(10).flex_none().rounded(3).border_2().border_color(color).bg(busy ? t[a.status] : t.chrome)
          .when(a.status === "working", (d) => d.loop("opacity", { from: 0.5, to: 1, period: 1400 }))
          .when(a.status === "blocked", (d) => d.loop("opacity", { from: 0.3, to: 1, period: 700 })))
        .child(div().flex_1().min_w(0).truncate().text_size(12.5).text_color(t.foreground).when(on, (el) => el.font_medium()).child(title))
        .child(div().flex_none().text_size(10.5).text_color(t.dim).child(age(a.since, x.now))))
      .child(h_flex().gap(5).items_center().pl(17).text_size(11).text_color(t.dim)
        .child(div().flex_shrink(1).min_w(0).max_w(120).truncate().child(spaceName))
        .when(Boolean(branch), (el) => el
          .child(svg("mods/workspace-chrome/git-branch.svg").size(10).flex_none())
          .child(div().flex_shrink(2).min_w(0).truncate().text_color(t.muted).child(branch)))
        .child(div().flex_1())
        .when(Boolean(it) && !x.hide, (el) => el.child(this.pr(it, t, `deck-pr-${a.address}`))));
  }

  render() {
    const t = theme();
    const cols = columns(agents());
    // The agent order follows these columns: the sidebar rail sets it (syncOrder in mh-spaces/inbox.js).
    const ps = panes();
    const x = {
      now: Date.now(),
      hide: Boolean(shared("mh.hide")),
      shown: focused()?.agent ?? null,
      spaceOf: new Map(spaces().map((s) => [s.id, s])),
      paneOf: new Map(ps.map((p) => [p.pane, p])),
      titles: new Map(terminals().filter((k) => k.labels?.["mh.description"]?.trim()).map((k) => [k.address, k.labels["mh.description"].trim()])),
      places: shared("git.places"),
      gitSpaces: shared("git.spaces") ?? {},
      gh: shared("github") ?? {}, // once per draw: it is a large copy
      folders: shared("space-folders"),
      colors: shared("space.colors") ?? {},
    };
    return h_flex().id("deck").size_full().min_h(0).px(10).pt(6).pb(8).gap(10).bg(t.chrome).text_size(12)
      .children(cols.map((c) => v_flex().flex_1().min_w(0).h_full().gap(6)
        .child(h_flex().h(22).flex_none().px(2).gap(7).items_center().text_size(11).font_semibold().text_color(c.cards.length ? t.muted : t.dim)
          .child(div().size(6).flex_none().rounded(3).bg(c.cards.length ? t[c.status] : t.border))
          .child(c.label)
          .when(c.cards.length > 0, (el) => el.child(chip(String(c.cards.length), t[c.status]))))
        .child(v_flex().id(`deck-col-${c.status}`).flex_1().min_h(0).gap(5).overflow_y_scrollbar()
          .children(c.cards.map((a) => this.card(a, x, t)))
          .when(!c.cards.length, (el) => el.child(div().px(2).text_size(11).text_color(t.dim).child("none"))))));
  }
}
