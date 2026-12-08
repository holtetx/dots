// The pets strip (layout option "pets", off by default): one small creature per agent at the
// foot of the sidebar, in its status colour. A working one bobs, a blocked one blinks "!".
// A click shows that agent. Animation is native (.loop, .frames): no timer.

import { View, div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { agents, run, shared, terminals, theme } from "herdr";
import { WORDS } from "./pixel.js";
import { track } from "./stats.js";
import { telling } from "./title.js";

// Our own sprite: # body, o eye.
const SPRITE = [
  "..#...#..",
  ".#######.",
  "#########",
  "##o###o##",
  "#########",
  "#########",
  ".#######.",
  ".##...##.",
];
const CELL = 3;
const ORDER = { blocked: 0, working: 1, done: 2, idle: 3 };

// A row as runs of the same cell, so a pet is about 30 boxes, not 72.
const RUNS = SPRITE.map((row) => {
  const out = [];
  for (const c of row) out.at(-1)?.[0] === c ? out.at(-1)[1]++ : out.push([c, 1]);
  return out;
});

function sprite(body, eye) {
  return div().flex().flex_col().flex_none().children(RUNS.map((runs) =>
    h_flex().h(CELL).children(runs.map(([c, n]) => div().h(CELL).w(n * CELL).when(c !== ".", (d) => d.bg(c === "o" ? eye : body))))));
}

export default class Pets extends View {
  render() {
    const t = theme();
    const hide = Boolean(shared("mh.hide"));
    const titles = new Map(terminals().map((k) => [k.address, k.labels?.["mh.description"]]));
    const list = [...agents()].sort((a, b) => (ORDER[a.status] ?? 9) - (ORDER[b.status] ?? 9));
    return h_flex().id("pets").size_full().px(10).gap(10).items_end().pb(8).overflow_x_hidden().border_t(1).border_color(t.border)
      .when(list.length === 0, (el) => el.child(div().pb(6).text_size(11).text_color(t.dim).child("No agents yet")))
      .children(list.map((a) => {
        const st = a.status ?? "idle";
        const color = t[st] ?? t.dim;
        const name = titles.get(a.address) || telling(a) || a.program?.name || "agent";
        const sign = st === "blocked" ? div().text_color(color).font_bold().child("!").loop("opacity", { from: 0.2, to: 1, period: 700 })
          : st === "working" ? div().w(14).text_color(color).frames(["·", "··", "···"], 400)
          : st === "done" ? div().text_color(color).child("✓")
          : div().text_color(t.dim).child("z");
        return div().id(`pet-${a.address}`).relative().flex_none().w(SPRITE[0].length * CELL + 12).h(40).cursor_pointer()
          .tooltip(`${hide ? "agent" : name} · ${WORDS[st] ?? st}`)
          .on_click(() => { track("mh-pets.pet", "click"); run("agent.focus", { terminal: a.address }); })
          .child(div().absolute().left(0).top(16).when(st === "working", (d) => d.loop("top", { from: 16, to: 13, period: 900 }))
            .when(st === "idle", (d) => d.opacity(0.55))
            .child(sprite(color, t.chrome)))
          .child(div().absolute().right(0).top(0).text_size(10).child(sign));
      }));
  }
}
