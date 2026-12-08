// The link dialog of a space or an agent, a mh-spaces overlay { link: spaceId, agent?: terminalAddress }; links are kept by docs.js.

import { div, svg } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, ScrollHandle } from "gpui-base";
import { props, closeOverlay, theme, spaces, panes, agents, terminals, exec, shared, setShared } from "herdr";
import { GH, badge, expand, githubRepo, open, openPrs, resolve, stateMarks, unknown } from "./github.js";
import { editLinks, forgetHistory, linksOf, split } from "./docs.js";
import { bindPanelKeys, darkOf, frame, helpKey, keyPanel, panelKeys, spinner } from "./pixel.js";
import { track, trackKey, trackSubmit } from "./stats.js";
import { GREEN, RED, jiraKeyOf } from "./jira.js";
import { fetchJiraItem, jiraSettings, jiraUnlocked } from "./jira-data.js";

const spaceOf = () => spaces().find((s) => s.id === props()?.link);
const agentOf = () => agents().find((a) => a.address === props()?.agent);
const nameOf = (a) => a.tab_name || a.title || a.address;
const targetOf = () => (props()?.agent ? { agent: props().agent } : { space: props()?.link });

export function linkInit(view, cx) {
  bindPanelKeys(cx);
  view.resolved = {}; // url -> item, until the sidebar has asked GitHub itself
  view.error = "";
  view.busy = false;
  view.repo = undefined;
  view.open = undefined; // the repo's open PRs; null when there are none to list
  view.at = 0;
  view.rows = [];
  view.childOf = [];
  view.scroll = ScrollHandle.new();
  view.handle = cx.focus_handle();
  view.input = InputState.new({ placeholder: `Filter open PRs, or paste a PR${jiraSettings() ? ", issue or Jira" : " or issue"} URL, owner/repo#12 or #12` });
  view.input.on("change", (_e, cx) => { view.error = ""; view.at = 0; cx.notify(); });
  view.input.on("submit", (e, cx) => { trackSubmit("mh-spaces.link", e); enter(view, cx); });
  view.input.focus();
  const s = spaceOf();
  if (!s) return;
  const mates = agents().filter((a) => a.space === s.id);
  const kept = shared("github.agent-links") ?? {}, found = shared("github")?.agents ?? {};
  nameJira([...(shared("github.links")?.[s.id] ?? []), ...mates.flatMap((a) => [...(kept[a.address] ?? []), ...(found[a.address] ?? [])])], cx);
  // The latest from its machine, once the sidebar has moved this screen's own links there.
  const [on] = split(s.id);
  if ((shared("github.links.moved") ?? []).includes(on ?? "")) {
    cx.spawn(async (cx) => {
      try {
        const { value } = await linksOf(on);
        cache({ space: s.id }, value.spaces[split(s.id)[1]]);
        for (const a of agents().filter((a) => a.space === s.id)) cache({ agent: a.address }, value.agents[split(a.address)[1]]);
      } catch {}
      cx.notify();
    });
  }
  const tabs = new Set((s.tabs ?? []).map((c) => c.id));
  const folder = panes().find((p) => tabs.has(p.tab) && p.cwd)?.cwd || s.folder;
  cx.spawn(async (cx) => {
    const r = await exec("git", ["remote", "get-url", "origin"], { cwd: folder, on: s.machine }).catch(() => null);
    view.repo = r?.code === 0 ? githubRepo(r.stdout) : null;
    cx.notify();
    if (!view.repo) return (view.open = null);
    try {
      view.open = await openPrs(view.repo);
    } catch (e) {
      view.open = null;
      view.error = String(e?.message ?? e);
    }
    cx.notify();
  });
}

// Where this screen keeps a space's or an agent's copy: { key: list } by its id.
const keysOf = (target) => (target.agent ? { links: "github.agent-links" } : { links: "github.links", hidden: "github.hidden" });

// A space's { links, hidden } or an agent's { links } into this screen's copy of them.
function cache(target, entry) {
  const id = target.agent ?? target.space;
  for (const [field, key] of Object.entries(keysOf(target))) {
    const list = entry?.[field] ?? [];
    const { [id]: _, ...rest } = shared(key) ?? {};
    const next = list.length ? { ...rest, [id]: list } : rest;
    if (JSON.stringify(next) !== JSON.stringify(shared(key) ?? {})) setShared(key, next);
  }
}

// Shows a change at once, then makes it on the space's machine.
function save(view, target, change, cx) {
  const id = target.agent ?? target.space;
  cache(target, change({ links: shared(keysOf(target).links)?.[id] ?? [], hidden: shared("github.hidden")?.[id] ?? [] }));
  cx.spawn(async (cx) => {
    try {
      const doc = await editLinks(target, change);
      cache(target, doc[target.agent ? "agents" : "spaces"][split(id)[1]]);
    } catch (e) {
      view.error = `Couldn't save it on ${split(id)[0] ?? "this computer"}: ${e?.message ?? e}`;
    }
    cx.notify();
  });
}

// Jira issues the board hasn't named this run: their title and status, one try per issue per
// Herdr run, into shared("jira.issues"). Only with mh-jira (the work Mac). Opening the dialog
// asks only once the token is read (no 1Password prompt); linking one may read it (prompt).
const asked = new Set();
function nameJira(urls, cx, prompt = false) {
  const todo = [...new Set(urls)].filter((u) => jiraKeyOf(u) && !asked.has(u) && !shared("jira.issues")?.[u]);
  if (!todo.length || !jiraSettings() || (!prompt && !jiraUnlocked())) return;
  todo.forEach((u) => asked.add(u));
  cx.spawn(async (cx) => {
    const got = await Promise.all(todo.map((u) => fetchJiraItem(u).catch(() => null)));
    const found = got.filter(Boolean);
    if (found.length) setShared("jira.issues", { ...shared("jira.issues"), ...Object.fromEntries(found.map((it) => [it.url, it])) });
    cx.notify();
  });
}

const add = (list, url) => (list.includes(url) ? list : [...list, url]);
const without = (list, url) => list.filter((u) => u !== url);

function link(view, it, cx) {
  if (!props()?.link) return;
  view.resolved[it.url] = it;
  nameJira([it.url], cx, true);
  save(view, targetOf(), (e) => ({ ...e, links: add(e.links, it.url) }), cx);
  view.input.set_value("");
}

// ↵: links the chosen open PR, opens the chosen linked one, or looks up what's typed.
function enter(view, cx) {
  const sel = view.rows[view.at];
  if (sel?.pr) return link(view, sel.pr, cx);
  if (sel) return open(sel.url, cx);
  const text = view.input.value();
  if (view.busy || !text.trim()) return;
  view.busy = true;
  view.error = "";
  cx.notify();
  cx.spawn(async (cx) => {
    try {
      link(view, await resolve(text, view.repo), cx);
    } catch (e) {
      view.error = String(e?.message ?? e);
    }
    view.busy = false;
    cx.notify();
  });
}

// Unlinks a row from the space or agent it was linked to by hand; hides or shows
// again one from the branch or Claude, in the space. What's unlinked or hidden is
// forgotten by the Claude sessions it was on too (mh-tasks).
function drop(view, id, r, cx) {
  if (!r || r.pr) return;
  if (r.owner) save(view, r.owner, (e) => ({ ...e, links: without(e.links, r.url) }), cx);
  else save(view, { space: id }, (e) => ({ ...e, hidden: r.hidden ? without(e.hidden, r.url) : add(e.hidden, r.url) }), cx);
  if (!r.owner && r.hidden) return;
  const on = r.owner?.agent ? [r.owner.agent] : agents().filter((a) => a.space === id).map((a) => a.address);
  const sids = terminals().filter((t) => on.includes(t.address)).map((t) => t.labels?.["claude.session"]).filter(Boolean);
  if (sids.length) forgetHistory(split(id)[0], sids, r.url).catch(() => null);
}

const REFERENCE = /github\.com\/|\.atlassian\.net\/|^[\w.-]+\/[\w.-]+#\d+$/;
const via = (it) => `#${it?.number ?? "?"}`;

// What's typed: nothing (everything), a number (that one), a reference elsewhere
// (nothing here: ↵ looks it up), or words every one of which must appear.
function filter(text) {
  const s = text.trim().toLowerCase();
  const n = s.match(/^#?(\d+)$/);
  if (!s) return () => true;
  if (n) return (it) => it?.number === Number(n[1]);
  if (REFERENCE.test(s)) return () => false;
  const words = s.split(/\s+/);
  return (it, url) => words.every((w) => `#${it?.number ?? ""} ${it?.title ?? ""} ${it?.branch ?? ""} ${it?.author ?? ""} ${url}`.toLowerCase().includes(w));
}

// The board's Jira tab names a Jira issue; until it has shown this run, the key is all there is.
const titleOf = (url, items) => {
  const it = items[url] ?? unknown(url, 0);
  return it.title || (it.kind === "jira" ? "Jira issue" : url.replace(/^https:\/\/(github\.com\/)?/, ""));
};

export function linkRender(view) {
  const t = theme();
  const dark = darkOf(t);
  const s = spaceOf();
  const id = props()?.link;
  const agent = props()?.agent ? agentOf() ?? { address: props().agent } : null;
  const gh = shared("github") ?? {};
  const items = { ...view.resolved, ...(shared("jira.issues") ?? {}), ...(gh.items ?? {}) };
  const hidden = new Set(shared("github.hidden")?.[id] ?? []);
  const text = view.input.value().trim();
  const wanted = filter(text);
  const linked = [];
  const seen = new Set();
  const push = (url, from, owner) => {
    if (!url || seen.has(url)) return;
    seen.add(url);
    linked.push({ url, from, owner, hidden: !owner && hidden.has(url) });
  };
  const handLinks = (a) => shared("github.agent-links")?.[a.address] ?? [];
  if (agent) {
    for (const url of handLinks(agent)) push(url, "linked", { agent: agent.address });
    for (const url of gh.agents?.[agent.address] ?? []) push(url, "Claude session");
    for (const url of shared("github.links")?.[id] ?? []) push(url, "space", { space: id });
    push(gh.places?.[shared("git.places")?.terms?.[agent.address]], "branch");
    push(gh.branches?.[id], "space's branch");
  } else {
    const mates = agents().filter((a) => a.space === id);
    for (const url of shared("github.links")?.[id] ?? []) push(url, "linked", { space: id });
    for (const a of mates) for (const url of handLinks(a)) push(url, nameOf(a), { agent: a.address });
    push(gh.branches?.[id], "branch");
    for (const a of mates) push(gh.places?.[shared("git.places")?.terms?.[a.address]], `branch · ${nameOf(a)}`);
    for (const a of mates) for (const url of gh.agents?.[a.address] ?? []) push(url, `Claude · ${nameOf(a)}`);
  }
  const shown = linked.filter((r) => !r.hidden).map((r) => r.url);
  for (const e of expand(shown, items, { related: shared("mh-links")?.related ?? true })) if (e.via) push(e.url, `via ${via(items[e.via])}`);
  const mine = linked.filter((r) => wanted(items[r.url], r.url));
  const candidates = (view.open ?? []).filter((p) => !seen.has(p.url));
  const others = candidates.filter((p) => wanted(p, p.url)).map((p) => ({ url: p.url, pr: p }));
  view.rows = [...mine, ...others];
  view.at = Math.min(view.at, Math.max(0, view.rows.length - 1));
  const selected = view.rows[view.at];

  const base = (r, i) => h_flex()
    .id(`${r.pr ? "open" : "link"}-${r.url}`)
    .h(30)
    .px(8)
    .gap(8)
    .flex_none()
    .items_center()
    .rounded(6)
    .cursor_pointer()
    .when(i === view.at, (el) => el.bg(t.selected))
    .when(i !== view.at, (el) => el.hover((el) => el.bg(t.hover)));
  const linkedRow = (r, i) => base(r, i)
    .when(r.hidden, (el) => el.opacity(0.5))
    .on_click((_e, cx) => { track("mh-spaces.link.open-click", "click"); open(r.url, cx); })
    .child(div().min_w(64).flex_none().child(badge(r.url, items, gh.unread, t, `link-badge-${r.url}`)))
    .child(div().flex_1().min_w(0).truncate().text_color(t.foreground).child(titleOf(r.url, items)))
    .child(div().flex_none().max_w(160).truncate().text_size(11).text_color(t.dim).child(r.hidden ? `hidden · ${r.from}` : r.from))
    .child(div().id(`drop-${r.url}`).flex_none().p(2).rounded(6).text_color(t.dim)
      .hover((el) => el.bg(t.selected).text_color(t.foreground))
      .tooltip(r.owner ? "Unlink" : r.hidden ? "Show in the sidebar" : "Hide from the sidebar")
      .on_click((_e, cx) => { cx.stop_propagation(); track("mh-spaces.link.drop-click", "click"); drop(view, id, r, cx); })
      .child(svg(`mods/workspace-chrome/${r.hidden ? "plus" : "x"}.svg`).size(12)));
  const openRow = (r, i) => base(r, i)
    .on_click((_e, cx) => { track("mh-spaces.link.link-click", "click"); link(view, r.pr, cx); cx.notify(); })
    .child(div().w(64).flex_none().child(badge(r.url, { [r.url]: r.pr }, gh.unread, t, `open-badge-${r.url}`)))
    .child(div().flex_1().min_w(0).truncate().text_color(t.foreground).child(r.pr.title))
    .child(div().flex_none().max_w(200).truncate().text_size(11).text_color(t.dim).child(r.pr.mine ? r.pr.branch : `${r.pr.author} · ${r.pr.branch}`));
  const header = (label) => h_flex().h(26).px(8).pt(6).flex_none().items_center().text_size(11).font_semibold().text_color(t.dim).child(label);

  const children = [];
  view.childOf = [];
  let n = 0;
  if (mine.length) children.push(header("LINKED"));
  for (const r of mine) { view.childOf[n] = children.length; children.push(linkedRow(r, n++)); }
  if (view.repo) {
    const count = others.length === candidates.length ? `${candidates.length}` : `${others.length} of ${candidates.length}`;
    children.push(header(view.open === undefined ? `OPEN IN ${view.repo} · loading…` : `OPEN IN ${view.repo} · ${count}`));
  }
  for (const r of others) { view.childOf[n] = children.length; children.push(openRow(r, n++)); }
  const empty = !view.rows.length && view.open !== undefined;
  const why = !text
    ? agent
      ? "Nothing linked to this agent yet. PRs its Claude session opens show up here too, with their issues."
      : "Nothing linked yet. Its branch's PR and PRs its Claude sessions open show up here too, with their issues."
    : REFERENCE.test(text) ? "↵ looks it up."
    : /^#?\d+$/.test(text) ? `${text.replace(/^#?/, "#")} isn't here: ↵ looks it up on GitHub.`
    : "Nothing matches.";

  const hint = view.busy ? "looking it up…" : "↵ link · ^D unlink · ? keys · esc close";

  return v_flex()
    .id("links")
    .track_focus(view.handle)
    .map((el) => panelKeys(el, Boolean(view.help)))
    .on_key_down((e, cx) => {
      trackKey("mh-spaces.link", e, true);
      const m = e.modifiers;
      const ctrl = m.control && !m.platform && !m.alt && !m.shift;
      const count = view.rows.length;
      if (helpKey(view, e, view.input, !view.input.value())) {
        cx.stop_propagation();
        return cx.notify();
      }
      if (e.key === "escape") return closeOverlay(props().overlay);
      if ((e.key === "down" || (ctrl && (e.key === "j" || e.key === "n"))) && count) view.at = (view.at + 1) % count;
      else if ((e.key === "up" || (ctrl && (e.key === "k" || e.key === "p"))) && count) view.at = (view.at + count - 1) % count;
      else if (ctrl && e.key === "d") drop(view, id, selected, cx);
      else return;
      view.scroll.scroll_to_item(view.childOf[view.at] ?? 0);
      cx.stop_propagation();
      cx.notify();
    })
    .size_full()
    .relative()
    .p(16)
    .gap(10)
    .bg(t.popover)
    .text_size(13)
    .child(div().flex_none().truncate().font_semibold().text_color(t.foreground)
      .child(agent ? `LINKS OF ${agent.pane ? nameOf(agent) : "THE AGENT"}${s ? ` IN ${s.name}` : ""}` : `LINKS${s ? ` OF ${s.name}` : ""}`))
    .child(frame(Input.new(view.input), t.accent, t.background).flex_none().h(32).px(12).items_center().text_color(t.foreground))
    .when(Boolean(view.error), (el) => el.child(div().flex_none().text_color(t.blocked).child(view.error)))
    .child(v_flex().id("link-list").flex_1().min_h(0).overflow_y_scrollbar().track_scroll(view.scroll)
      .children(children)
      .when(empty, (el) => el.child(div().p(8).text_color(t.dim).child(why))))
    .child(h_flex().flex_none().justify_end().gap(6).text_size(11).text_color(t.dim)
      .when(view.busy, (el) => el.child(spinner(11).text_color(t.dim)))
      .child(hint))
    .when(Boolean(view.help), (el) => el.child(keyPanel(t, [
      ["KEYS", [
        ["↑↓ ^J ^K", "choose (^N ^P too)"], ["↵", "link an open PR, open a linked one, look up #12"],
        ["^D", "unlink, or hide or show a found one"], ["type", "filter the open PRs"], ["?", "this list, in an empty field"], ["esc", "close"],
      ]],
      ["MARKS", [
        ...stateMarks(t),
        [svg("mods/workspace-chrome/check.svg").size(10).text_color(GREEN[dark ? 1 : 0]), "after the icon: approved"],
        [svg("mods/mh-spaces/file-diff.svg").size(10).text_color(RED[dark ? 1 : 0]), "after the icon: changes requested"],
        [div().relative().child(svg(GH.open.icon).size(11).text_color(t.dim)).child(div().absolute().top(-2).right(-3).size(4).bg(t.ansi3)), "new activity since you last opened it"],
        [div().opacity(0.5).text_size(11).text_color(t.dim).child("hidden · branch"), "hidden from the sidebar"],
      ]],
    ])));
}
