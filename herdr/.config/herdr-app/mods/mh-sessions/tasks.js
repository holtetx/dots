// The tasks list (ctrl-a t): PRs, issues and Jira issues Claude sessions had linked, each with those sessions under it.

import { div, svg } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, ScrollHandle } from "gpui-base";
import { agents, terminals, shared, setShared, props, run, exec, closeOverlay, openOverlay } from "herdr";
import { ago, base, bring, label, missing, resume, startNew, worktree } from "./sessions.js";
import { darkOf, frame, helpKey, keyPanel, mark, panelKeys, statusMarks } from "./pixel.js";
import { track, trackKey, trackSubmit } from "./stats.js";

const ICON = (name) => `mods/workspace-chrome/${name}.svg`;
// Catppuccin [Latte, Mocha] pairs, as in mh-spaces/jira.js.
const GREEN = ["#40a02b", "#a6e3a1"], PURPLE = ["#8839ef", "#cba6f7"], GRAY = ["#7c7f93", "#9399b2"];
const GH = {
  open: { icon: "mods/mh-spaces/git-pull-request.svg", color: GREEN, label: "Open" },
  draft: { icon: "mods/mh-spaces/git-pull-request-draft.svg", color: GRAY, label: "Draft" },
  queued: { icon: "mods/mh-spaces/git-pull-request.svg", color: ["#df8e1d", "#f9e2af"], label: "Merge queued" },
  merged: { icon: "mods/mh-spaces/git-merge.svg", color: PURPLE, label: "Merged" },
  closed: { icon: "mods/mh-spaces/git-pull-request-closed.svg", color: ["#d20f39", "#f38ba8"], label: "Closed" },
  "issue-open": { icon: "mods/mh-spaces/circle-dot.svg", color: GREEN, label: "Open" },
  "issue-done": { icon: "mods/workspace-chrome/circle-check.svg", color: PURPLE, label: "Closed" },
  "issue-skip": { icon: "mods/mh-spaces/circle-slash.svg", color: GRAY, label: "Not planned" },
  "jira-open": { icon: "mods/mh-spaces/circle-dashed.svg", color: ["#1e66f5", "#89b4fa"], label: "Jira" },
  "jira-done": { icon: "mods/workspace-chrome/circle-check.svg", color: PURPLE, label: "Jira, done" },
};
const FINAL = new Set(["merged", "closed", "issue-done", "issue-skip", "jira-done"]);
const FALLBACK = { pr: GH.open.icon, issue: GH["issue-open"].icon };

const idleDot = (t) => div().size(6).rounded_full().bg(t.dim);
const stateIcons = (dark, ...states) => h_flex().gap(6).items_center().children(states.map((k) => svg(GH[k].icon).size(13).text_color(GH[k].color[dark ? 1 : 0])));

const machineOf = (id) => (id.includes("/") ? id.split("/")[0] : null);
const keyOf = (s) => (s.machine ? `${s.machine}/${s.id}` : s.id);

// What a URL mh-spaces hasn't looked up shows: its kind, repo and number; a Jira issue
// its key, and what the board last saw of it.
function guess(url) {
  const key = url.match(/^https:\/\/[a-z0-9-]+\.atlassian\.net\/browse\/([A-Z][A-Z0-9_]*-\d+)$/)?.[1];
  if (key) {
    const j = shared("jira.items")?.[url];
    return { kind: "jira", url, key, repo: "", title: j?.title ?? "", state: j?.statusCategory === "done" ? "jira-done" : "jira-open" };
  }
  const m = url.match(/github\.com\/([^/]+\/[^/]+)\/(pull|issues)\/(\d+)/);
  return { kind: m?.[2] === "issues" ? "issue" : "pr", url, repo: m?.[1] ?? "", number: Number(m?.[3]) || null, title: "" };
}

const refOf = (it) => (it.kind === "jira" ? it.key : `${it.repo.split("/").pop()}#${it.number ?? "?"}`);

// Every session with links: those mh-tasks kept, and the running ones as they are now.
function sessionsNow() {
  const out = {};
  for (const [id, e] of Object.entries(shared("tasks.sessions") ?? {})) {
    const machine = machineOf(id);
    const sid = machine ? id.slice(machine.length + 1) : id;
    out[id] = { id: sid, machine, cwd: e.cwd ?? "", title: e.title || "Claude", space: e.space ? (machine ? `${machine}/${e.space}` : e.space) : null, spaceName: e.spaceName ?? "", links: e.links ?? [], at: e.at ?? 0 };
  }
  const direct = shared("github")?.shown?.direct ?? {};
  const as = agents();
  const now = Math.floor(Date.now() / 1000);
  for (const t of terminals()) {
    const sid = t.state === "live" && t.labels?.["claude.session"];
    if (!sid) continue;
    const machine = machineOf(t.address);
    const s = { id: sid, machine };
    const was = out[keyOf(s)];
    const links = [...new Set([...(was?.links ?? []), ...(direct[t.address] ?? [])])];
    if (!links.length) continue;
    const a = as.find((a) => a.address === t.address);
    out[keyOf(s)] = {
      ...s,
      cwd: t.labels["claude.cwd"] || was?.cwd || "",
      title: t.labels["mh.description"] || a?.title || was?.title || "Claude",
      space: a?.space ?? was?.space ?? null,
      spaceName: a?.space_name ?? was?.spaceName ?? "",
      links,
      at: now,
      running: { address: t.address, status: a?.status ?? "idle" },
    };
  }
  return out;
}

export function taskInit(view, cx) {
  view.text = "";
  view.at = 0;
  view.childOf = [];
  view.gone = {};
  view.scroll = ScrollHandle.new();
  view.input = InputState.new({ placeholder: props()?.url ? "Search its sessions…" : "Search tasks and their sessions…" });
  view.input.on("change", (_e, cx) => {
    view.text = view.input.value();
    view.at = 0;
    view.error = "";
    cx.notify();
  });
  view.input.on("submit", (e, cx) => { trackSubmit("mh-sessions.tasks", e); go(view, view.rows[view.at], cx, Boolean(e?.shift), Boolean(e?.secondary)); });
  view.input.focus();
  // The preview over it gives the keyboard back when it closes (shared("tasks.focus")).
  view.focusAsk = shared("tasks.focus");
  cx.timer.every(150, () => {
    if (shared("tasks.focus") === view.focusAsk) return;
    view.focusAsk = shared("tasks.focus");
    view.input.focus();
  });
  // Which ended sessions' folders are gone, on each machine.
  const byMachine = {};
  for (const s of Object.values(sessionsNow())) if (!s.running && s.cwd) (byMachine[s.machine ?? ""] ??= new Set()).add(s.cwd);
  for (const [m, dirs] of Object.entries(byMachine)) {
    cx.spawn(async (cx) => {
      const gone = await missing([...dirs], m || null).catch(() => new Set());
      for (const d of dirs) view.gone[`${m}\0${d}`] = gone.has(d);
      cx.notify();
    });
  }
}

const goneOf = (view, s) => view.gone[`${s.machine ?? ""}\0${s.cwd}`];

// [{ name, rows }]: open tasks, then finished ones, each newest first, with their sessions
// running first; filtered by words every one of which is in the task or the session.
function sections(view) {
  const only = props()?.url;
  const items = shared("github")?.items ?? {};
  const words = view.text.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const by = new Map();
  for (const s of Object.values(sessionsNow())) for (const url of s.links) by.set(url, [...(by.get(url) ?? []), s]);
  const tasks = [...by].map(([url, list]) => {
    const it = items[url] ?? guess(url);
    const text = `${refOf(it)} ${it.repo ?? ""} ${it.title ?? ""} ${url} ${GH[it.state]?.label ?? ""}`.toLowerCase();
    const has = (s) => words.every((w) => `${text} ${s.title} ${label(s.cwd)} ${s.cwd} ${s.machine ?? ""} ${s.spaceName}`.toLowerCase().includes(w));
    const shown = words.every((w) => text.includes(w)) ? list : list.filter(has);
    shown.sort((a, b) => Boolean(b.running) - Boolean(a.running) || b.at - a.at);
    return { url, it, sessions: shown, at: Math.max(...list.map((s) => s.at)), done: FINAL.has(it.state) };
  });
  const rowsOf = (list) => list.sort((a, b) => b.at - a.at).flatMap((task) => [...(only ? [] : [{ kind: "task", task }]), ...task.sessions.map((s) => ({ kind: "session", task, s }))]);
  const matching = tasks.filter((t) => t.sessions.length && (!only || t.url === only));
  if (only) return [{ name: "Sessions", rows: rowsOf(matching) }, { name: "New session", rows: newRows(words) }].filter((sec) => sec.rows.length || sec.name === "Sessions");
  return [
    { name: "Open", rows: rowsOf(matching.filter((t) => !t.done)) },
    { name: "Done", rows: rowsOf(matching.filter((t) => t.done)) },
  ].filter((sec) => sec.rows.length);
}

// The new sessions the board's picker offers: in each place the item's repos are checked
// out, in the checkout or in a new worktree.
function newRows(words) {
  const start = props()?.start;
  if (!start) return [];
  const places = shared("board.places") ?? {};
  return start.repos.map((r) => r.toLowerCase()).flatMap((key) =>
    (places[key] ?? []).flatMap((place) =>
      [false, true].map((own) => ({ kind: "new", key: `new:${key}:${place.machine ?? ""}:${place.path}:${own}`, repo: key, place, worktree: own, branch: start.branch, name: start.name, fresh: own && start.fresh })),
    ),
  ).filter((r) => words.every((w) => `new session ${r.worktree ? "worktree" : "checkout"} ${r.repo} ${r.place.path} ${r.place.machine ?? ""} ${r.branch ?? ""}`.toLowerCase().includes(w)));
}

function hide() {
  closeOverlay(props().overlay);
}

// Done: the board this picked a session for goes too.
function done() {
  hide();
  if (props()?.parent) closeOverlay(props().parent);
}

function start(view, s, work, cx) {
  if (view.busy) return;
  view.busy = keyOf(s);
  view.error = "";
  cx.notify();
  cx.spawn(async (cx) => {
    view.error = await work().catch((e) => String(e?.message ?? e));
    view.busy = null;
    if (!view.error) done();
    cx.notify();
  });
}

// ↵: opens a task; goes to a running session, else resumes it where it ran, or (bring)
// copies one from another machine here first; here: in its repo when its folder is gone.
function go(view, row, cx, here = false, bringIt = false) {
  if (!row) return;
  if (row.kind === "new") return start(view, { id: row.key }, () => startNew({ path: row.place.path, machine: row.place.machine, worktree: row.worktree, name: row.name, branch: row.branch, fresh: row.fresh, url: props().url }), cx);
  if (row.kind === "task") {
    hide();
    // Only https: `open` runs files and apps too.
    return /^https:\/\//.test(row.task.url ?? "") && cx.spawn(async () => { await exec("open", [row.task.url]).catch(() => null); });
  }
  const s = row.s;
  if (s.running) {
    done();
    return run("agent.focus", { terminal: s.running.address });
  }
  if (bringIt && s.machine) return start(view, s, () => bring(s, here), cx);
  start(view, s, () => resume(s, here), cx);
}

// ^D: an ended session no longer had the task (kept on its machine by mh-spaces).
function forgetLink(row) {
  if (row?.kind !== "session" || row.s.running) return;
  const id = keyOf(row.s);
  const all = shared("tasks.sessions") ?? {};
  if (all[id]) {
    const links = (all[id].links ?? []).filter((u) => u !== row.task.url);
    const { [id]: _, ...rest } = all;
    setShared("tasks.sessions", links.length ? { ...rest, [id]: { ...all[id], links } } : rest);
  }
  setShared("tasks.forget.ask", [...(shared("tasks.forget.ask") ?? []), { id, url: row.task.url }]);
}

const previewUrl = (row) => row?.task?.url ?? props()?.url;

function preview(row) {
  if (previewUrl(row)) openOverlay({ mod: "mh-spaces", kind: "dialog", width: 0.8, height: 0.86, props: { preview: previewUrl(row), back: "tasks.focus" } });
}

// What ↵ does on a session whose folder is gone; the ? panel has the rest.
function hintOf(view, row) {
  if (view.busy) return view.busy.startsWith("new:") ? "starting…" : "resuming…";
  const s = row?.s;
  if (!s || s.running || !goneOf(view, s)) return "";
  const w = worktree(s.cwd);
  return w ? `↵ recreate workspace · ⇧↵ resume in ${base(w.repo)}` : "↵ resume in a parent folder";
}

function helpPanel(t, dark, only) {
  const keys = [
    ["type", only ? "search its sessions" : "search tasks and their sessions"], ["↓↑ ^J ^K ^N ^P", "move"],
    ["↵", only ? "go to or resume a session, start a new one" : "open a task; go to or resume a session"],
    ["⇧↵", "resume in its repo when its folder is gone"], ["⌘↵", "bring a session from another machine here"],
    ["^space", "preview the task"], ["^D", "forget an ended session's link"], ["esc", "close"],
  ];
  const marks = [
    ...(only ? [] : [
      [stateIcons(dark, "open", "draft", "queued"), "PR: open, draft, in the merge queue"],
      [stateIcons(dark, "merged", "closed"), "PR: merged, closed"],
      [stateIcons(dark, "issue-open", "issue-done", "issue-skip"), "issue: open, closed, not planned"],
    ]),
    [statusMarks(t).child(idleDot(t)), "running session: working, needs you, done, idle"],
    [svg(ICON("clock")).size(12).text_color(t.dim), "ended session"],
    [div().text_size(11.5).text_color(t.dim).child("gone"), "its folder is gone"],
    ...(only ? [[svg(ICON("plus")).size(12).text_color(t.dim), "a new session, in the checkout or a new worktree"]] : []),
  ];
  return keyPanel(t, [["KEYS", keys], ["MARKS", marks]]);
}

export function taskRender(view, t) {
  const only = props()?.url;
  const dark = darkOf(t);
  const secs = sections(view);
  view.rows = secs.flatMap((sec) => sec.rows);
  view.at = Math.min(view.at, Math.max(0, view.rows.length - 1));
  const selected = view.rows[view.at];
  const line = (id, i, row) =>
    h_flex()
      .id(id)
      .h(32)
      .flex_none()
      .px(10)
      .gap(9)
      .items_center()
      .rounded(6)
      .cursor_pointer()
      .when(i === view.at, (el) => el.bg(t.selected))
      .when(i !== view.at, (el) => el.hover((st) => st.bg(t.hover)))
      .on_click((e, cx) => { track("mh-sessions.tasks.click", "click"); go(view, row, cx, e.modifiers.shift, e.modifiers.platform); });
  const taskRow = (task, i, row) => {
    const { it } = task;
    const s = GH[it.state];
    const color = s ? s.color[dark ? 1 : 0] : t.dim;
    return line(`tk-${task.url}`, i, row)
      .child(h_flex().id(`tk-state-${task.url}`).w(14).flex_none().justify_center().when(Boolean(s), (el) => el.tooltip(s.label)).child(svg(s?.icon ?? FALLBACK[it.kind] ?? FALLBACK.pr).size(13).text_color(color)))
      .child(div().flex_none().text_size(11.5).text_color(t.dim).child(refOf(it)))
      .child(div().flex_1().min_w(0).truncate().text_color(task.done ? t.muted : t.foreground).child(it.title || task.url));
  };
  const newRow = (r, i, row) => {
    const where = view.busy === r.key ? "starting…" : `${r.place.machine ? `${r.place.machine} · ` : ""}${label(r.worktree ? `${r.place.path}/.claude/worktrees/${r.name}` : r.place.path)}`;
    return line(r.key, i, row)
      .child(h_flex().w(14).flex_none().justify_center().child(svg(ICON("plus")).size(12).text_color(t.dim)))
      .child(div().flex_1().min_w(0).truncate().text_color(t.foreground).child(`New session${r.worktree ? " in a new worktree" : ""}${r.branch || r.fresh ? ` on ${r.branch ?? r.name}` : ""}`))
      .child(div().flex_none().max_w(260).truncate().text_size(11.5).text_color(t.dim).child(where))
      .child(h_flex().flex_none().w(60).justify_end().text_size(11).text_color(t.dim).child(r.worktree ? "worktree" : "checkout"));
  };
  const sessionRow = (task, s, i, row) => {
    const gone = goneOf(view, s);
    // The task's line names the repo; a session adds only its machine, or that its folder is gone.
    const where = view.busy === keyOf(s) ? "resuming…" : [s.machine, gone && "gone"].filter(Boolean).join(" · ");
    return line(`tk-${task.url}-${keyOf(s)}`, i, row)
      .when(!props()?.url, (el) => el.pl(33))
      .child(h_flex().w(14).flex_none().justify_center().child(s.running ? (mark(s.running.status, t) ?? idleDot(t)) : svg(ICON("clock")).size(12).text_color(t.dim)))
      .child(div().id(`tk-title-${keyOf(s)}`).flex_1().min_w(0).truncate().text_color(gone ? t.dim : t.foreground).child(s.title).tooltip(label(s.cwd)))
      .when(Boolean(where), (el) => el.child(div().flex_none().max_w(220).truncate().text_size(11.5).text_color(t.dim).child(where)))
      .when(!s.running, (el) => el.child(h_flex().flex_none().w(52).justify_end().text_size(11).text_color(t.dim).child(ago(s.at))));
  };
  const children = [];
  view.childOf = [];
  let n = 0;
  for (const sec of secs) {
    const head = !only
      ? `${sec.name.toUpperCase()} · ${sec.rows.filter((r) => r.kind === "task").length}`
      : sec.name !== "Sessions" ? sec.name.toUpperCase()
      : sec.rows.length ? `SESSIONS · ${sec.rows.length}`
      : view.text.trim() ? "No matching sessions" : "No Claude session has had this yet";
    children.push(h_flex().h(26).px(10).pt(6).flex_none().items_center().text_size(11).font_semibold().text_color(t.dim).child(head));
    for (const row of sec.rows) {
      view.childOf[n] = children.length;
      children.push(row.kind === "task" ? taskRow(row.task, n, row) : row.kind === "new" ? newRow(row, n, row) : sessionRow(row.task, row.s, n, row));
      n++;
    }
  }
  const empty = !view.rows.length && !only;
  const places = shared("board.places") ?? {};
  const unplaced = (props()?.start?.repos ?? []).filter((r) => !places[r.toLowerCase()]?.length);
  const it = only ? (props()?.item?.kind === "jira" ? guess(only) : props()?.item ?? shared("github")?.items?.[only] ?? guess(only)) : null;
  const none = !Object.keys(shared("tasks.sessions") ?? {}).length && !view.text.trim();
  return v_flex()
    .id("tasks")
    .relative()
    .track_focus(view.handle)
    .map((el) => panelKeys(el, Boolean(view.help)))
    .on_key_down((e, cx) => {
      trackKey("mh-sessions.tasks", e, true);
      if (helpKey(view, e, view.input, !view.text)) return cx.stop_propagation(), cx.notify();
      const count = view.rows.length;
      const ctrl = e.modifiers.control && !e.modifiers.platform && !e.modifiers.alt && !e.modifiers.shift;
      const down = e.key === "down" || (ctrl && (e.key === "j" || e.key === "n"));
      const up = e.key === "up" || (ctrl && (e.key === "k" || e.key === "p"));
      if (e.key === "escape") return hide();
      if (ctrl && e.key === "space") preview(selected);
      else if (down && count) view.at = (view.at + 1) % count;
      else if (up && count) view.at = (view.at + count - 1) % count;
      else if (e.key === "d" && e.modifiers.control) forgetLink(selected);
      else return;
      view.scroll.scroll_to_item(view.childOf[view.at] ?? 0);
      cx.stop_propagation();
      cx.notify();
    })
    .size_full()
    .min_h(0)
    .p(18)
    .gap(10)
    .bg(t.popover)
    .text_size(13)
    .child(div().text_size(15).font_semibold().text_color(t.foreground).truncate().child(it ? `SESSIONS · ${refOf(it)}${it.title ? ` ${it.title}` : ""}` : "TASKS"))
    .child(
      frame(h_flex(), t.accent, t.background)
        .h(36)
        .flex_none()
        .px(12)
        .gap(8)
        .items_center()
        .child(svg(ICON("search")).size(15).text_color(t.dim))
        .child(Input.new(view.input).flex_1().h_full().text_size(12.8).text_color(t.foreground)),
    )
    .child(
      v_flex()
        .id("tk-list")
        .flex_1()
        .min_h(0)
        .overflow_y_scrollbar()
        .track_scroll(view.scroll)
        .children(children)
        .when(only && unplaced.length > 0, (el) => el.child(div().px(10).pt(8).text_size(12).text_color(t.dim).child(`No checkout of ${unplaced.join(", ")} in the sidebar's folders or spaces to start a session in.`)))
        .when(only && !props()?.start?.repos?.length, (el) => el.child(div().px(10).pt(8).text_size(12).text_color(t.dim).child("No repo to start a session in.")))
        .when(empty, (el) => el.child(div().p(10).text_color(t.dim).child(none ? "No linked tasks yet. Link a PR or issue to an agent with ctrl-a g, or to its space with ctrl-a G." : "No matching tasks."))),
    )
    .when(Boolean(view.error), (el) => el.child(div().text_color(t.blocked).child(view.error)))
    .child(h_flex().justify_end().text_size(11).text_color(t.dim).child([hintOf(view, selected) || (previewUrl(selected) ? "^space preview" : ""), "? keys", "esc close"].filter(Boolean).join(" · ")))
    .when(Boolean(view.help), (el) => el.child(helpPanel(t, dark, only)));
}
