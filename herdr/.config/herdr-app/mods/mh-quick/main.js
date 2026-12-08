// The quick terminal's title bar (mh-tabs opens the window: a shell over the layout, kept
// running while hidden). The bar is what the window is dragged by: a terminal keeps its presses.

import { View, div, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { checking, closeOverlay, home, props, run, setShared, shared, terminals, theme } from "herdr";
import { button } from "./pixel.js";
import { track } from "./stats.js";
import { aliasPath } from "./alias.js";

export default class Quick extends View {
  init() {
    if (checking()) return;
    // mh-tabs' toggle reads this: a kept window comes back by itself after a restart.
    setShared("quick.overlay", props()?.overlay ?? null);
  }

  async close() {
    if (shared("quick.overlay") === props()?.overlay) setShared("quick.overlay", null);
  }

  render() {
    const t = theme();
    const p = props() ?? {};
    const term = terminals().find((k) => k.address === p.terminal);
    const cwd = term?.foreground?.cwd ?? term?.cwd ?? "";
    const folder = cwd === home() ? "~" : cwd.startsWith(`${home()}/`) ? `~${cwd.slice(home().length)}` : cwd;
    const stop = (_e, cx) => cx.stop_propagation();
    const act = (id, label, tip, action) => button(div(), t, false).id(id).flex_none().h(20).px(8).flex().items_center().text_size(10).font_bold().text_color(t.muted)
      .cursor_pointer().hover((s) => s.text_color(t.foreground)).tooltip(tip).on_mouse_down("left", stop)
      .on_click(() => { track(`mh-quick.${id}`, "click"); action(); }).child(label);
    return h_flex().size_full().px(10).gap(8).items_center().bg(t.chrome).border_b(1).border_color(t.border).text_size(11)
      .child(svg("icons/shell.svg").size(12).flex_none().text_color(t.dim))
      .child(div().flex_none().font_semibold().text_color(t.dim).child("QUICK TERMINAL"))
      .child(div().flex_1().min_w(0).truncate().text_color(t.muted).child(aliasPath(folder, Boolean(shared("mh.hide")))))
      .child(act("hide", "HIDE", "Hide it; the shell keeps running (⌃`)", () => closeOverlay(p.overlay)))
      .child(act("end", "END", "End the shell", () => { if (p.terminal) run("terminal.kill", { terminal: p.terminal }); closeOverlay(p.overlay); }));
  }
}
