// A pane's header, cloned from Herdr's pane mod. The session chip shows only in a split: the tab already shows it.

import { LAVENDER, pick } from "./colors.js";
import { View, div, svg, image } from "gpui-kit";
import { h_flex } from "gpui-base";
import { chip, mark, WORDS, darkOf } from "./pixel.js";
import { track } from "./stats.js";
import { panes, props, run, theme, home, layout, terminals, shared, layoutOptions } from "herdr";
import { alias, aliasPath } from "./alias.js";

// Match the first visible tab frame, including the active child of a stack.
function paneFrame(node) {
  if (!node || node.hidden) return null;
  if (node.content?.tab && node.content.pane) return node.content.pane;
  let children = node.children ?? [];
  if (node.type === "stack") {
    const visible = children.filter(child => !child.hidden);
    children = [visible.find(child => child.id === node.active) ?? visible[0]];
  }
  for (const child of children) {
    const frame = paneFrame(child);
    if (frame) return frame;
  }
  return null;
}

function icon(p, size, color) {
  if (!p?.icon) return null;
  return p.tint ? svg(p.icon).size(size).flex_none().text_color(color) : image(p.icon).w(size).h(size).flex_none();
}

function folder(cwd) {
  if (!cwd) return "";
  const h = home();
  return cwd === h ? "~" : cwd.startsWith(h + "/") ? "~" + cwd.slice(h.length) : cwd;
}

// Herdr's sheet-pane: black or white text on the program's own background.
function programInk(theme, background) {
  const rgb = [1, 3, 5].map(i => parseInt(background.slice(i, i + 2), 16));
  const linear = channel => {
    const srgb = channel / 255;
    return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
  };
  const light = 0.2126 * linear(rgb[0]) + 0.7152 * linear(rgb[1]) + 0.0722 * linear(rgb[2]);
  const black = (light + 0.05) / 0.05;
  const white = 1.05 / (light + 0.05);
  const ink = black >= white ? 0 : 255;
  const mix = weight => "#" + rgb.map(channel =>
    Math.round(channel + (ink - channel) * weight).toString(16).padStart(2, "0")
  ).join("");
  const foreground = mix(1);
  return {
    ...theme, foreground, muted: foreground, dim: mix(0.78), hover: mix(0.12),
    accent: foreground, working: foreground, blocked: foreground, done: foreground,
  };
}

// Same as mh-toast (mods can't import each other): the title when it says more than the program, a path or user@host.
const clean = (s) => (s ?? "").replace(/^(?:\[ [!.] \] |[✋⏳]️?(?=\s)|(?!(?:\p{Emoji}️|[#*]⃣))[^\p{L}\p{N}\p{Ps}\p{Pi}\p{Emoji_Presentation}])+/u, "").trim();
function telling(p) {
  const live = clean(p.title);
  const path = /^(?:[~/]|[A-Za-z]:\\)\S*$/.test((p.title ?? "").replace(/^[^\p{L}\p{N}~/]+/u, ""));
  return live && live !== p.terminal && live !== p.program?.name && !path && !live.includes("@") && live.toLowerCase() !== p.program?.key ? live : null;
}

export default class Pane extends View {
  init() { this.hovered = false; }

  me() {
    return panes().find((p) => p.pane === props()?.pane);
  }

  button(t, id, icon, command, args) {
    return div()
      .id(id)
      .p(3)
      .rounded(6)
      .text_color(t.dim)
      .hover((s) => s.bg(t.hover).text_color(t.foreground))
      .on_click((_e, cx) => {
        cx.stop_propagation();
        track(`mh-pane.${icon}`, "click");
        run(command, args);
      })
      .child(svg(`mods/mh-pane/${icon}.svg`).size(14));
  }

  render() {
    const hide = Boolean(shared("mh.hide"));
    const p = this.me();
    if (!p) return div();
    const background = p.program_background;
    const t = background ? programInk(theme(), background) : theme();
    const agent = Boolean(p.program?.agent);
    // A program that sets no title leaves the terminal's address ("t16"): that isn't a name.
    const title = p.title && p.title !== p.terminal && !/^t\d+$/.test(p.title) ? p.title : null;
    const name = p.name || ((agent || p.program?.shell) && p.program.name) || title || p.program?.name || "shell";
    const split = panes().filter((x) => x.tab === p.tab).length > 1;
    const session = agent && split ? (terminals().find((x) => x.address === p.terminal)?.labels?.["mh.description"] || telling(p)) : null;
    const pic = icon(p.program, 14, t.dim);
    const st = p.status;
    const color = t[st] ?? t.dim;
    const pane = p.pane;
    const bottom = paneFrame(layout())?.header?.position === "bottom";
    return h_flex()
      .id(`pane-head-${pane}`)
      .size_full()
      .relative()
      // The focused pane's agent is working: a line that breathes on the header's edge (option "pulse").
      .when(p.focused && st === "working" && layoutOptions().pulse !== false, (el) => el.child(
        div().absolute().left(0).right(0)[bottom ? "top" : "bottom"](0).h(2).bg(t.working ?? t.accent).loop("opacity", { from: 0.15, to: 1, period: 1600 })))
      .px(10)
      .gap(8)
      .items_center()
      .when(!background, el => el.bg(t.background)[bottom ? "border_t" : "border_b"](1))
      .border_color(t.border)
      .text_size(12)
      .on_hover((hovered, cx) => { this.hovered = hovered; cx.notify(); })
      .on_click(() => run("pane.focus", { pane }))
      .when(Boolean(pic), (el) => el.child(pic))
      .child(div().flex_none().truncate().max_w(200).font_semibold().text_color(t.foreground).child(name))
      .when(Boolean(session), (el) => el.child(div().min_w(0).flex_shrink(1).child(chip(session, background ? t.foreground : pick(LAVENDER, darkOf(t))).max_w(360).truncate())))
      .child(div().id(`ph-where-${pane}`).flex_1().min_w(0).truncate().text_color(t.dim).tooltip([aliasPath(folder(p.cwd), hide), alias(p.branch, hide)].filter(Boolean).join(" · "))
        .child(aliasPath(folder(p.cwd), hide)))
      .when(this.hovered, el => el
        .child(this.button(t, `ph-r-${pane}`, "split-right", "pane.split", { direction: "right", pane }))
        .child(this.button(t, `ph-d-${pane}`, "split-down", "pane.split", { direction: "down", pane }))
        .child(this.button(t, `ph-z-${pane}`, p.zoomed ? "unzoom" : "zoom", "pane.zoom", { pane }))
        .child(this.button(t, `ph-x-${pane}`, "close", "pane.close", { pane })))
      .when(Boolean(st), (el) => el.child(chip(WORDS[st].toUpperCase(), color, mark(st, t, 11))));
  }
}
