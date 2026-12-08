// The pets strip (layout option "pets", off by default): one small animal per agent at the foot
// of the sidebar, on a cushion in its status colour. An idle one sleeps curled up, a working one
// bobs, a blocked one hops with a "!", a done one has a heart. A click shows that agent.
// Animation is native (.loop, .frames): no timer. The sprites are our own.

import { View, div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { agents, layout, run, shared, terminals, theme } from "herdr";
import { WORDS, darkOf } from "./pixel.js";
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
// Fur as [fur, darker]: ginger, grey, cream, brown, charcoal. One set per appearance, [light, dark]:
// the pale furs are deeper on a light sidebar, the charcoal one paler on a dark one.
const FURS = [
  [["#e08a3c", "#a85f2a"], ["#7c7f93", "#5c5f77"], ["#d9b98a", "#b0905f"], ["#9c7352", "#6f4a30"], ["#5c5f77", "#3c3f52"]],
  [["#e8a15a", "#b8703a"], ["#a6adc8", "#7f849c"], ["#ead9b8", "#c9b28f"], ["#b08968", "#7f5539"], ["#7f849c", "#585b70"]],
];
const BELLIES = ["#f2dcb8", "#f5efe6"], PINKS = ["#ea76a0", "#f5a9b8"], EYE = "#1e1e2e";

// The sidebar's rail goes by its width (as in mh-footer): there is room for one pet.
const narrow = () => (find(layout(), "sidebar")?.size?.px ?? Infinity) < 160;
function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}
const CELL = 3;
const WIDTH = BODY[0].length * CELL;
// Where the feet are, and the cushion they stand on (2 px into it).
const FEET = 40;
const CUSHION = { top: FEET - 2, h: 7 };

// What each status looks like. order: left to right. hop: [px up, period]. sign(t, color): the mark beside it.
const LOOK = {
  blocked: { order: 0, pose: "awake", cushion: 0.8, hop: [5, 450], sign: (_t, c) => div().text_color(c).font_bold().child("!").loop("opacity", { from: 0.2, to: 1, period: 700 }) },
  working: { order: 1, pose: "awake", cushion: 0.8, hop: [2, 900], sign: (_t, c) => div().w(14).text_color(c).frames(["·", "··", "···"], 400) },
  done: { order: 2, pose: "awake", cushion: 0.8, hop: null, sign: (t) => div().text_color(PINKS[darkOf(t) ? 1 : 0]).child("♥").loop("opacity", { from: 0.5, to: 1, period: 1800 }) },
  idle: { order: 3, pose: "asleep", cushion: 0.35, hop: null, word: "asleep", sign: (t) => div().w(16).text_color(t.dim).frames(["z", " z", "  Z", ""], 700) },
};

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
  // Rows are left-aligned: an empty run at the end draws nothing.
  if (out.at(-1)?.[0] === ".") out.pop();
  return out;
});
const RUNS = Object.fromEntries(KINDS.map((k) => [k, { awake: runsOf(AWAKE[k]), asleep: runsOf(ASLEEP[k]) }]));

function sprite(runs, [fur, dark], at) {
  const ink = { "#": fur, d: dark, w: BELLIES[at], p: PINKS[at], o: EYE, "-": dark };
  return div().flex().flex_col().flex_none().children(runs.map((row) =>
    h_flex().h(CELL).children(row.map(([c, n]) => div().h(CELL).w(n * CELL).when(c !== ".", (d) => d.bg(ink[c]))))));
}

export default class Pets extends View {
  render() {
    const t = theme();
    const hide = Boolean(shared("mh.hide"));
    const titles = new Map(terminals().map((k) => [k.address, k.labels?.["mh.description"]]));
    const lookOf = (a) => LOOK[a.status] ?? LOOK.idle;
    const rail = narrow(), at = darkOf(t) ? 1 : 0;
    // In the rail: the one that most needs you.
    const list = [...agents()].sort((a, b) => lookOf(a).order - lookOf(b).order).slice(0, rail ? 1 : undefined);
    return h_flex().id("pets").size_full().when(!rail, (el) => el.px(12)).when(rail, (el) => el.justify_center()).gap(8).items_end().pb(5).overflow_x_hidden().border_t(1).border_color(t.border)
      .when(list.length === 0, (el) => el.child(div().pb(8).text_size(11).text_color(t.dim).child("Nobody home yet")))
      .children(list.map((a) => {
        const look = lookOf(a);
        const color = t[a.status] ?? t.dim;
        const h = hash(a.address);
        const runs = RUNS[KINDS[h % KINDS.length]][look.pose];
        const top = FEET - runs.length * CELL;
        const name = titles.get(a.address) || telling(a) || a.program?.name || "agent";
        return div().id(`pet-${a.address}`).relative().flex_none().w(WIDTH + 10).h(CUSHION.top + CUSHION.h + 1).cursor_pointer()
          .tooltip(`${hide ? "agent" : name} · ${LOOK[a.status]?.word ?? WORDS[a.status] ?? a.status ?? "idle"}`)
          .on_click(() => { track("mh-pets.pet", "click"); run("agent.focus", { terminal: a.address }); })
          // The cushion, in the status colour.
          .child(div().absolute().left(0).top(CUSHION.top).w(WIDTH + 4).h(CUSHION.h).rounded(4).bg(color).opacity(look.cushion))
          .child(div().absolute().left(2).top(top)
            .when(Boolean(look.hop), (d) => d.loop("top", { from: top, to: top - look.hop[0], period: look.hop[1] }))
            .child(sprite(runs, FURS[at][Math.floor(h / KINDS.length) % FURS[at].length], at)))
          // The mark sits just above the animal's head.
          .child(div().absolute().right(0).top(Math.max(0, top - 10)).text_size(10).child(look.sign(t, color)));
      }));
  }
}
