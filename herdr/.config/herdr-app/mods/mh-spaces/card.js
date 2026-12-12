// The card a sidebar row shows when the pointer rests on it: what the row has no room for.
// It stays open under the pointer (cardHover in main.js), and its lines can be clicked: a link opens in the
// browser, an agent is shown, a subagent or shell is followed, a port opens in the browser.

import { div, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { exec, home, readTextFile, run } from "herdr";
import { track } from "./stats.js";
import { namedBranch } from "./subagents.js";
import { WORDS, chip, darkOf, frame, mark } from "./pixel.js";
import { CHECK_LOOK, FINAL, GH, badge, colorOf } from "./github.js";
import { GREEN, RED, YELLOW } from "./jira.js";
import { tilde } from "./folders.js";
import { alias, aliasPath } from "./alias.js";

// The session's latest prompt, from the file hooks/herdr-title.sh keeps (this computer only).
export function loadPrompts(view, w, cx) {
  if (w.machine) return;
  view.prompts ??= new Map();
  // Not again for every pass of the pointer over the row.
  view.promptsAt ??= new Map();
  if (Date.now() - (view.promptsAt.get(w.id) ?? 0) < 5000) return;
  view.promptsAt.set(w.id, Date.now());
  for (const a of view.agentsOf.get(w.id) ?? []) cx.spawn(async (cx) => {
    const text = await readTextFile(`${home()}/.cache/herdr-claude/${a.address}.prompts`).catch(() => null);
    let last = null;
    try { last = JSON.parse((text ?? "").trim().split("\n").pop() || "null"); } catch {}
    const line = typeof last === "string" ? last.trim() : "";
    if ((view.prompts.get(a.address) ?? "") === line) return;
    view.prompts.set(a.address, line);
    cx.notify();
  });
}

// The review in a word, from what the sidebar's poll knows (the board knows more: who reviewed).
function review(it, t) {
  const p = (c) => c[darkOf(t) ? 1 : 0];
  if (it.kind !== "pr" || FINAL.has(it.state)) return [GH[it.state]?.label?.toLowerCase() ?? "", t.dim];
  if (it.state === "draft") return ["draft", t.dim];
  if (it.state === "queued") return ["queued", p(YELLOW)];
  if (it.review === "CHANGES_REQUESTED") return ["changes", p(RED)];
  if (it.review === "APPROVED") return ["approved", p(GREEN)];
  return ["needs review", p(YELLOW)];
}

// Something in the card that acts on a click; press() is a whole line of it, with a hover fill.
const click = (el, id, what, act) => el.id(id).cursor_pointer()
  .on_click((_e, cx) => { cx.stop_propagation(); track(`mh-spaces.card.${what}`, "click"); act(cx); });
const press = (el, id, t, what, act) => click(el.px(4).mx(-4).rounded(4).hover((s) => s.bg(t.hover)), id, what, act);
export const browse = (url) => (cx) => cx.spawn(async () => { await exec("open", [url]).catch(() => null); });

const head = (t, text) => div().pt(4).text_size(10).font_semibold().text_color(t.dim).child(text);

// r: the row (main.js); g: the git it shows.
export function spaceCard(view, r, g, t) {
  const { w } = r;
  const mine = view.agentsOf.get(w.id) ?? [];
  const here = view.homes[w.machine ?? ""];
  const folder = g?.top ?? r.g?.top ?? w.folder;
  const urls = view.links?.get(w.id) ?? [];
  const running = view.runsOf(w);
  const context = (a) => Number(view.labels.get(a.address)?.["claude.context"]);
  return frame(v_flex(), t.input, t.popover).w(340).p(10).gap(4).shadow_md().text_size(11.5).text_color(t.muted)
    .child(div().text_size(12.5).font_semibold().text_color(t.foreground).child(view.label(w)))
    .child(h_flex().gap(6).items_center().min_w(0)
      .child(svg("mods/workspace-chrome/folder.svg").size(11).flex_none().text_color(r.line ?? t.dim))
      .child(div().min_w(0).truncate().child([folder && aliasPath(tilde(folder, here), view.hide), w.machine].filter(Boolean).join(" · ") || alias(w.name, view.hide))))
    .when(Boolean(g?.branch), (el) => el.child(h_flex().gap(6).items_center().min_w(0)
      .child(svg("mods/workspace-chrome/git-branch.svg").size(11).flex_none().text_color(t.dim))
      .child(div().min_w(0).truncate().text_color(t.foreground).child(alias(g.branch, view.hide)))
      .when(Boolean(g.linked), (el) => el.child(div().flex_none().text_color(t.dim).child("worktree")))
      .when(g.ahead > 0, (el) => el.child(div().flex_none().text_color(t.ansi2).child(`↑${g.ahead}`)))
      .when(g.behind > 0, (el) => el.child(div().flex_none().text_color(t.ansi1).child(`↓${g.behind}`)))))
    .when(urls.length > 0 && !view.hide, (el) => el.child(head(t, "LINKS")).children(urls.slice(0, 6).map((u, i) => {
      const it = view.items[u];
      const [word, color] = it ? review(it, t) : ["", t.dim];
      const ci = it?.kind === "pr" && !FINAL.has(it.state) ? CHECK_LOOK[it.ci] : null;
      return press(h_flex().gap(6).items_center().min_w(0), `card-link-row-${w.id}-${i}`, t, "link", browse(u))
        .child(badge(u, view.items, view.unreadShown, t, `card-link-${w.id}-${i}`))
        .child(div().flex_1().min_w(0).truncate().child(it?.title ?? u))
        .when(Boolean(word), (el) => el.child(div().flex_none().text_color(color).child(word)))
        .when(Boolean(ci), (el) => el.child(div().flex_none().text_color(colorOf(ci, t)).child(ci.label.replace(/^CI /, ""))));
    })).when(urls.length > 6, (el) => el.child(div().text_color(t.dim).child(`+${urls.length - 6} more`))))
    .when(mine.length > 0, (el) => el.child(head(t, mine.length > 1 ? `${mine.length} AGENTS` : "AGENT")).children(mine.flatMap((a) => {
      const pct = context(a);
      const prompt = !view.hide && view.prompts?.get(a.address);
      const recap = a.status !== "working" && view.recaps.get(a.address);
      const sign = mark(a.status, t, 11);
      return [
        press(h_flex().gap(6).items_center().min_w(0), `card-agent-${w.id}-${a.address}`, t, "agent", () => run("agent.focus", { terminal: a.address }))
          .child(h_flex().w(12).flex_none().justify_center().when(Boolean(sign), (el) => el.child(sign)).when(!sign, (el) => el.child(div().size(5).rounded(3).bg(t.idle ?? t.dim))))
          .child(div().flex_1().min_w(0).truncate().text_color(t.foreground).child(view.agentName(a) ?? a.address))
          .child(div().flex_none().text_color(a.status === "idle" ? t.dim : t[a.status]).child(WORDS[a.status]))
          .when(pct >= 0, (el) => el.child(div().flex_none().text_color(pct >= 80 ? t.blocked : pct >= 60 ? t.ansi3 : t.dim).child(`ctx ${Math.round(pct)}%`))),
        recap && div().pl(18).text_color(t.muted).child(recap),
        prompt && h_flex().pl(18).gap(5).min_w(0).child(div().flex_none().text_color(t.dim).child("❯")).child(div().min_w(0).truncate().child(prompt)),
      ].filter(Boolean);
    })))
    .when(running.length > 0, (el) => el.child(head(t, "RUNNING")).children(running.slice(0, 8).flatMap((it, i) => {
      const line = (x, id, sign, indent) => press(h_flex().gap(6).min_w(0).when(indent, (el) => el.pl(16)), id, t, x.kind === "workflow" ? "workflow" : "running", (cx) => view.follow(w, x, cx))
        .child(div().w(12).flex_none().text_color(t.dim).child(sign))
        .child(div().flex_1().min_w(0).truncate().child(view.subs?.get(x.file)?.name ?? x.name))
        .when(x.kind === "workflow", (el) => el.child(div().flex_none().max_w(170).truncate().text_color(t.dim).child(view.flowWords(x))))
        .when(Boolean(x.detail) && x.kind === "agent" && !x.run, (el) => el.child(div().flex_none().max_w(150).truncate().text_color(t.dim).child(alias(namedBranch(view.subs?.get(x.file)?.branch), view.hide) ?? x.detail)))
        .when(Boolean(x.run) && x.kind === "agent", (el) => el.child(div().flex_none().max_w(150).truncate().text_color(t.dim).child(alias(namedBranch(view.subs?.get(x.file)?.branch), view.hide) ?? view.subs?.get(x.file)?.phase ?? x.phase ?? "")));
      if (it.kind !== "workflow") return [line(it, `card-running-${w.id}-${i}`, it.kind === "shell" ? "$" : it.kind === "monitor" ? "◷" : "↳", false)];
      // A workflow run: its line, what it does and its phases, then its agents.
      const steps = view.flowSteps(it);
      return [
        line(it, `card-running-${w.id}-${i}`, "⧉", false),
        it.detail && div().pl(18).text_color(t.dim).child(it.detail),
        steps && div().pl(18).text_color(t.dim).child(steps),
        ...it.agents.slice(0, 8).map((a, j) => line(a, `card-running-${w.id}-${i}-${j}`, "↳", true)),
        it.agents.length > 8 && div().pl(34).text_color(t.dim).child(`+${it.agents.length - 8} more`),
      ].filter(Boolean);
    })))
    .when(Boolean(r.ports?.length), (el) => el.child(head(t, "LISTENING")).child(h_flex().gap(4).flex_wrap().children(r.ports.map((p) => click(chip(`:${p}`, t.accent).hover((s) => s.opacity(0.8)), `card-port-${w.id}-${p}`, "port", browse(`http://localhost:${p}`))))));
}
