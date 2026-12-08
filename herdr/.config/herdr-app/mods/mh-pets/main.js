// The pets strip (layout option "pets", off by default): one small animal per agent at the foot
// of the sidebar, on a cushion in its status colour. An idle one sleeps curled up, a working one
// bobs, a blocked one hops with a "!", a done one has a heart. A click shows that agent.
// Animation is native (.loop, .frames): no timer. The sprites are our own.

import { View, div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { agents, run, shared, terminals, theme } from "herdr";
import { WORDS } from "./pixel.js";
import { track } from "./stats.js";
import { telling } from "./title.js";

// # fur, d darker fur, w belly, p pink, o eye (open), - eye (shut). All 11 wide.
const BODY = [
  ".#######...",
  ".#o###o#..d",
  ".###p###..#",
  ".#######.##",
  ".#wwwww###.",
  ".#wwwww##..",
  ".dd...dd...",
];
const AWAKE = {
  cat: [".d.....d...", ".#p...p#...", ...BODY],
  bear: ["dd.....dd..", "d#######d..", ...BODY.slice(1)],
  bunny: [".#...#.....", ".#...#.....", ".p...p.....", ...BODY],
};
const ASLEEP = {
  cat: ["..d...d....", ".#######...", "#-###-####.", "###p######d", ".#########."],
  bear: [".dd...dd...", ".#######...", "#-###-####.", "###p#######", ".#########."],
  bunny: [".##........", "..##.......", ".#######...", "#-###-####.", "###p######w", ".#########."],
};
const KINDS = Object.keys(AWAKE);
// Fur as [fur, darker]: ginger, grey, cream, brown, charcoal. Drawn colours, the same in light and dark.
const FURS = [["#e8a15a", "#b8703a"], ["#a6adc8", "#7f849c"], ["#ead9b8", "#c9b28f"], ["#b08968", "#7f5539"], ["#6c7086", "#45475a"]];
const BELLY = "#f5efe6", PINK = "#f5a9b8", EYE = "#1e1e2e";
const CELL = 3;
const WIDTH = 11 * CELL;
const ORDER = { blocked: 0, working: 1, done: 2, idle: 3 };

// The same agent is always the same animal.
function hash(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

// A row as runs of one colour, so a pet is about 40 boxes, not 100.
const runsOf = (rows) => rows.map((row) => {
  const out = [];
  for (const c of row) out.at(-1)?.[0] === c ? out.at(-1)[1]++ : out.push([c, 1]);
  return out;
});
const RUNS = Object.fromEntries(KINDS.map((k) => [k, { awake: runsOf(AWAKE[k]), asleep: runsOf(ASLEEP[k]) }]));

function sprite(runs, [fur, dark]) {
  const ink = { "#": fur, d: dark, w: BELLY, p: PINK, o: EYE, "-": dark };
  return div().flex().flex_col().flex_none().children(runs.map((row) =>
    h_flex().h(CELL).children(row.map(([c, n]) => div().h(CELL).w(n * CELL).when(c !== ".", (d) => d.bg(ink[c]))))));
}

export default class Pets extends View {
  render() {
    const t = theme();
    const hide = Boolean(shared("mh.hide"));
    const titles = new Map(terminals().map((k) => [k.address, k.labels?.["mh.description"]]));
    const list = [...agents()].sort((a, b) => (ORDER[a.status] ?? 9) - (ORDER[b.status] ?? 9));
    return h_flex().id("pets").size_full().px(12).gap(8).items_end().pb(5).overflow_x_hidden().border_t(1).border_color(t.border)
      .when(list.length === 0, (el) => el.child(div().pb(8).text_size(11).text_color(t.dim).child("Nobody home yet")))
      .children(list.map((a) => {
        const st = a.status ?? "idle";
        const color = t[st] ?? t.dim;
        const h = hash(a.address);
        const kind = KINDS[h % KINDS.length];
        const asleep = st === "idle";
        const runs = RUNS[kind][asleep ? "asleep" : "awake"];
        const tall = runs.length * CELL;
        // The pet stands on the cushion: its feet at 40 px.
        const top = 40 - tall;
        const name = titles.get(a.address) || telling(a) || a.program?.name || "agent";
        const sign = st === "blocked" ? div().text_color(color).font_bold().child("!").loop("opacity", { from: 0.2, to: 1, period: 700 })
          : st === "working" ? div().w(14).text_color(color).frames(["·", "··", "···"], 400)
          : st === "done" ? div().text_color(PINK).child("♥").loop("opacity", { from: 0.5, to: 1, period: 1800 })
          : div().w(16).text_color(t.dim).frames(["z", " z", "  Z", ""], 700);
        return div().id(`pet-${a.address}`).relative().flex_none().w(WIDTH + 10).h(46).cursor_pointer()
          .tooltip(`${hide ? "agent" : name} · ${asleep ? "asleep" : (WORDS[st] ?? st)}`)
          .on_click(() => { track("mh-pets.pet", "click"); run("agent.focus", { terminal: a.address }); })
          // The cushion, in the status colour.
          .child(div().absolute().left(0).top(38).w(WIDTH + 4).h(7).rounded(4).bg(color).opacity(asleep ? 0.35 : 0.8))
          .child(div().absolute().left(2).top(top)
            .when(st === "working", (d) => d.loop("top", { from: top, to: top - 2, period: 900 }))
            .when(st === "blocked", (d) => d.loop("top", { from: top, to: top - 5, period: 450 }))
            .child(sprite(runs, FURS[Math.floor(h / KINDS.length) % FURS.length])))
          .child(div().absolute().right(0).top(asleep ? 12 : 0).text_size(10).child(sign));
      }));
  }
}
