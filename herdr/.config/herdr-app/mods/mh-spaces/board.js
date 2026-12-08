// The board (ctrl-a T), a mh-spaces overlay { board: true }: open PRs and issues by repo, and one Jira board (jira-data.js).

import { asks, foldStacks, stacked } from "./stack.js";
import { div, svg, image } from "gpui-kit";
import { v_flex, h_flex, ScrollHandle, InputState, Input } from "gpui-base";
import { props, closeOverlay, openOverlay, theme, setShared, shared, terminals } from "herdr";
import { GH, FINAL, markRead, open, prKey, unknown } from "./github.js";
import { boardRepos, fetchIssues, fetchPrs } from "./board-data.js";
import { fetchJira, jiraAssign, jiraSettings } from "./jira-data.js";
import { avatars, loadAvatars } from "./preview-data.js";
import { BLUE, CLAUDE, GREEN, PRIORITY_COLOR, RED, TYPE_COLOR, YELLOW, branchOf, foldKey, hue, initials, jiraItem, jiraKeyOf } from "./jira.js";
import { bindPanelKeys, button, chip, darkOf, frame, helpKey, keyPanel, panelKeys, spinner } from "./pixel.js";
import { track, trackKey } from "./stats.js";
import { toggleWatch, watchButton } from "./watch.js";

const FRESH = 2 * 60000;
const ICON = (name) => `mods/workspace-chrome/${name}.svg`;
const CHECKS = { SUCCESS: ["check", GREEN, "Checks passed"], FAILURE: ["x", RED, "Checks failed"], ERROR: ["x", RED, "Checks failed"], PENDING: [null, YELLOW, "Checks running"], EXPECTED: [null, YELLOW, "Checks expected"] };
const KIND_ORDER = { pr: 0, issue: 1 };
const ROW = 28;
const CARD = 96;
// Folded until z opens them: Backlog, plus mh-jira.folded (this Mac's board); the choice is kept in localStorage.
const FOLDED = () => ["Backlog", ...(shared("mh-jira")?.folded ?? [])];

// What was fetched, the tab shown and each tab's selection ({ url, i }),
// kept between openings (copies share this module).
const memory = { tab: "prs", sel: {}, data: {}, at: {}, errors: {}, stamps: {}, bots: false };

// GraphQL gives the login "dependabot", REST "dependabot[bot]". Hidden until `b` shows them.
const isBot = (it) => it.author?.startsWith("dependabot") ?? false;
const shown = (it) => memory.bots || !isBot(it);

export const ago = (ms) => {
  const d = (Date.now() - ms) / 1000;
  return d < 3600 ? `${Math.max(1, Math.round(d / 60))}m` : d < 86400 ? `${Math.round(d / 3600)}h` : d < 86400 * 60 ? `${Math.round(d / 86400)}d` : `${Math.round(d / 86400 / 30)}mo`;
};
const kindOf = (url, items) => (items[url] ?? unknown(url, 0)).kind;
const refOf = (it) => it.key ?? `${it.repo.split("/").pop()}#${it.number ?? "?"}`;

// Each tab: its items, how a row looks, and its texts. Rows are hoisted functions further down.
const tabsOf = () => [
  { id: "prs", name: "Pull requests", list: () => memory.data.prs?.prs, row: prRow, empty: "No open PRs.", asking: "Asking GitHub…", github: true },
  { id: "issues", name: "Issues", list: () => memory.data.issues?.issues, row: issueRow, empty: "No open issues.", asking: "Asking GitHub…", github: true },
  ...(jiraSettings() ? [{ id: "jira", name: "Jira", list: () => memory.data.jira?.sections.flatMap((s) => s.items), empty: "No issues on the board.", asking: "Asking Jira… (approve 1Password if it asks)" }] : []),
];

export function boardInit(view, cx) {
  // Tab and shift-tab move app focus before on_key_down: our own bindings, deeper in, come first.
  try {
    cx.bind_keys([
      { keystroke: "tab", action: "mh_board_next_tab", context: "MhBoard" },
      { keystroke: "shift-tab", action: "mh_board_prev_tab", context: "MhBoard" },
    ]);
  } catch {}
  bindPanelKeys(cx);
  view.handle = cx.focus_handle();
  view.handle.focus();
  // The session picker over it gives the keyboard back when it closes (shared("board.focus")).
  view.focusAsk = shared("board.focus");
  // A status move (status.js, here or in a preview over it) or a new issue (create.js) reloads the Jira tab.
  view.moveSeen = shared("jira.moved")?.at;
  cx.timer.every(150, (cx) => {
    const moved = shared("jira.moved");
    if (moved && moved.at !== view.moveSeen) {
      view.moveSeen = moved.at;
      view.note = moved.note ?? `${moved.key} moved to ${moved.to}.`;
      // A linked issue moved in the preview may not be on the board: keep the selection then.
      if (moved.created || memory.data.jira?.sections.some((c) => c.items.some((i) => i.url === moved.url))) memory.sel.jira = { url: moved.url };
      memory.at.jira = 0; // due again; force would ask GitHub too
      refresh(view, cx, false);
      cx.notify();
    }
    if (shared("board.focus") === view.focusAsk) return;
    view.focusAsk = shared("board.focus");
    (view.searching ? view.input : view.handle).focus();
  });
  view.text = "";
  view.searching = false;
  view.input = InputState.new({ placeholder: "Search this tab…" });
  view.input.on("change", (_e, cx) => {
    if (view.input.value() === view.text) return;
    view.text = view.input.value();
    memory.sel[memory.tab] = { i: 0 };
    view.reveal = true;
    cx.notify();
  });
  view.input.on("submit", (_e, cx) => {
    view.searching = false;
    view.handle.focus();
    cx.notify();
  });
  view.input.on("focus", (_e, cx) => {
    view.searching = true;
    cx.notify();
  });
  view.input.on("blur", (_e, cx) => {
    if (!view.help) view.searching = false;
    cx.notify();
  });
  view.busy = {};
  view.note = "";
  view.picker = null;
  view.reveal = true;
  view.listScroll = ScrollHandle.new();
  view.pickScroll = ScrollHandle.new();
  // Handles can't be made in render. shortcut: Jira columns past 12 don't follow the selection; raise it for a wider board.
  view.colScroll = Array.from({ length: 12 }, () => ScrollHandle.new());
  refresh(view, cx, false);
}

function load(view, cx, key, stamp, work) {
  if (view.busy[key]) return;
  view.busy[key] = true;
  cx.spawn(async (cx) => {
    try {
      memory.data[key] = await work();
      memory.at[key] = Date.now();
      memory.stamps[key] = stamp;
      delete memory.errors[key];
    } catch (e) {
      memory.errors[key] = String(e?.message ?? e);
    }
    view.busy[key] = false;
    cx.notify();
    if (key === "jira" && memory.data.jira) {
      // Names Jira links in the sidebar and the tasks list.
      const was = shared("jira.issues") ?? {};
      const next = { ...was, ...Object.fromEntries(memory.data.jira.sections.flatMap((s) => s.items).map((i) => [i.url, jiraItem(i.url, i)])) };
      if (JSON.stringify(next) !== JSON.stringify(was)) setShared("jira.issues", next);
      await loadAvatars(memory.data.jira.sections.flatMap((s) => s.items.map((i) => i.assigneeAvatar)));
      cx.notify();
    }
  });
}

// What's old (or asked for again: force), or was fetched for other repos.
function refresh(view, cx, force) {
  const now = Date.now();
  const repos = boardRepos();
  const stamp = JSON.stringify(repos);
  const due = (key, s) => force || !memory.data[key] || memory.stamps[key] !== s || now - (memory.at[key] ?? 0) > FRESH;
  if (due("prs", stamp)) load(view, cx, "prs", stamp, () => fetchPrs(repos));
  if (due("issues", stamp)) load(view, cx, "issues", stamp, () => fetchIssues(repos));
  // Only while shown: the first ask of a Herdr run asks 1Password too.
  const jira = jiraSettings();
  const jiraStamp = JSON.stringify(jira);
  if (jira && memory.tab === "jira" && due("jira", jiraStamp)) load(view, cx, "jira", jiraStamp, () => fetchJira(jira));
}

// Every item the board knows: the sidebar's, then its own.
function known(gh) {
  const items = { ...(gh.items ?? {}) };
  for (const p of memory.data.prs?.prs ?? []) items[p.url] = p;
  for (const i of memory.data.issues?.issues ?? []) items[i.url] = i;
  return items;
}

// Each Claude session's links (as the tasks list has them): those mh-tasks kept, and the
// running ones' now.
function sessionLinks(gh) {
  const out = new Map();
  const put = (key, url) => (out.get(key) ?? out.set(key, new Set()).get(key)).add(url);
  for (const [id, e] of Object.entries(shared("tasks.sessions") ?? {})) for (const u of e.links ?? []) put(id, u);
  const direct = gh.shown?.direct ?? {};
  for (const t of terminals()) {
    const sid = t.state === "live" && t.labels?.["claude.session"];
    if (!sid) continue;
    const machine = t.address.includes("/") ? t.address.split("/")[0] : null;
    for (const u of direct[t.address] ?? []) put(machine ? `${machine}/${sid}` : sid, u);
  }
  return out;
}

// links: url -> Map(url -> why it's linked); sessions: url -> how many sessions had it.
function graphOf(items, gh) {
  const links = new Map();
  const add = (a, b, why) => {
    if (!a || !b || a === b) return;
    const m = links.get(a) ?? links.set(a, new Map()).get(a);
    if (!m.has(b)) m.set(b, why);
  };
  for (const it of Object.values(items)) {
    for (const l of it.links ?? []) {
      add(it.url, l, it.kind === "pr" ? "closes" : "closed by");
      add(l, it.url, it.kind === "pr" ? "closed by" : "closes");
    }
  }
  const sessions = new Map();
  for (const urls of sessionLinks(gh).values()) {
    for (const a of urls) {
      sessions.set(a, (sessions.get(a) ?? 0) + 1);
      for (const b of urls) add(a, b, "same session");
    }
  }
  return { links, sessions };
}

const matches = (it, words) => {
  const text = [refOf(it), it.title, it.repo, it.author, it.branch, it.assignee, it.type, it.status, ...(it.assignees ?? []), ...(it.labels ?? []).map((l) => l.name ?? l)].join(" ").toLowerCase();
  return words.every((w) => text.includes(w));
};

// The stacks opened with z or a click on their count (folded is the default), kept in localStorage.
let openStacks = null;
function openSet() {
  if (openStacks) return openStacks;
  try {
    openStacks = new Set(JSON.parse(localStorage.getItem("prs.open")) ?? []);
  } catch {
    openStacks = new Set();
  }
  return openStacks;
}
function toggleStack(url) {
  const s = openSet();
  if (s.has(url)) s.delete(url);
  else s.add(url);
  try {
    localStorage.setItem("prs.open", JSON.stringify([...s]));
  } catch {}
}

// Opened stacks whose root is no longer an open stack.
function forgetStacks(rows) {
  const roots = new Set(rows.filter((p) => p.kids?.length).map((p) => p.url));
  const gone = [...openSet()].filter((u) => !roots.has(u));
  if (!gone.length || !memory.data.prs) return;
  gone.forEach((u) => openSet().delete(u));
  try {
    localStorage.setItem("prs.open", JSON.stringify([...openSet()]));
  } catch {}
}

function sectionsOf(tab, text) {
  const words = text.trim().toLowerCase().split(/\s+/).filter(Boolean);
  // Jira comes grouped by the board's columns.
  if (tab.id === "jira") {
    const secs = memory.data.jira?.sections ?? [];
    return words.length ? secs.map((s) => ({ ...s, items: s.items.filter((i) => matches(i, words)) })) : secs;
  }
  const by = new Map();
  for (const i of tab.list() ?? []) if (shown(i) && matches(i, words)) by.set(i.repo, [...(by.get(i.repo) ?? []), i]);
  const secs = [...by].map(([name, items]) => ({ name, items: tab.id === "prs" ? foldStacks(stacked(items), openSet(), words.length > 0) : items.sort((a, b) => b.updated - a.updated) }));
  if (tab.id === "prs" && !words.length) forgetStacks(secs.flatMap((s) => s.items));
  return secs
    .sort((a, b) => Math.max(...b.items.map((i) => i.updated)) - Math.max(...a.items.map((i) => i.updated)));
}

// The PR and issue tabs: one list, its sections' starts, and the selected row.
function listModel(model) {
  model.rows = model.sections.flatMap((s) => s.items);
  let n = 0;
  model.starts = model.sections.map((s) => ((n += s.items.length), n - s.items.length));
  model.at = listAt(model.tab, model.rows);
  model.item = model.rows[model.at] ?? null;
}

function listAt(tab, rows) {
  const s = memory.sel[tab.id] ?? {};
  const i = rows.findIndex((it) => it.url === s.url);
  return i >= 0 ? i : Math.max(0, Math.min(s.i ?? 0, rows.length - 1));
}

// Tab and shift-tab: the next or previous tab, wrapping. Not while the picker or search has the keyboard.
function stepTab(view, by, cx) {
  if (view.picker || view.searching || view.help) return;
  const tabs = tabsOf();
  const i = tabs.findIndex((t) => t.id === view.model.tab.id);
  showTab(view, tabs[(i + by + tabs.length) % tabs.length].id, cx);
  cx.notify();
}

function showTab(view, id, cx) {
  memory.tab = id;
  view.reveal = true;
  refresh(view, cx, false);
}

function move(view, dir, by = 1) {
  const md = view.model;
  if (md.cols) return jiraStep(view, dir === "up" ? -by : by);
  const n = md.rows.length;
  if (!n) return;
  let i = md.at;
  if (dir === "down") i = Math.min(n - 1, i + by);
  else if (dir === "up") i = Math.max(0, i - by);
  else {
    const cur = md.starts.filter((s) => s <= i).length - 1;
    i = dir === "right" ? (md.starts[cur + 1] ?? i) : i > md.starts[cur] ? md.starts[cur] : md.starts[Math.max(0, cur - 1)];
  }
  memory.sel[md.tab.id] = { url: md.rows[i].url, i };
  view.reveal = true;
}

function edge(view, last) {
  const md = view.model;
  if (md.cols) return jiraStep(view, last ? Infinity : -Infinity);
  const i = last ? md.rows.length - 1 : 0;
  if (md.rows[i]) memory.sel[md.tab.id] = { url: md.rows[i].url, i };
  view.reveal = true;
}

function openUrl(it, cx) {
  markRead([it]);
  open(it.url, cx);
}

// What a new session for `it` would start in: its repo, a PR's branch, and a worktree's name.
// A Jira issue has no repo: any sidebar repo, in a worktree on a new branch named after it.
function startOf(it) {
  if (it.kind === "jira") return { repos: Object.keys(shared("board.places") ?? {}), branch: null, name: branchOf(it.key, it.title), fresh: true };
  const branch = it.kind === "pr" && !it.fork ? it.branch : null;
  const name = it.kind === "pr" ? it.branch?.replaceAll("/", "-") || `pr-${it.number}` : `issue-${it.number}`;
  return { repos: it.repo ? [it.repo] : [], branch, name };
}

// ↵ and double-click: the item's sessions, in mh-sessions' tasks list for it, with new ones to start in its
// repo; picking one closes the board too.
function sessions(view, it) {
  if (!it) return;
  openOverlay({ mod: "mh-sessions", kind: "dialog", width: 680, height: 440, props: { tasks: true, url: it.url, parent: props().overlay, start: startOf(it), item: it.kind === "jira" ? jiraItem(it.url, it) : { kind: it.kind, repo: it.repo, number: it.number, title: it.title, state: it.state } } });
}

function linkedRows(view, url) {
  const { graph, items } = view.model;
  return [...(graph.links.get(url) ?? new Map())]
    .map(([u, why]) => ({ url: u, why, it: items[u] ?? unknown(u, 0) }))
    .sort((a, b) => KIND_ORDER[a.it.kind] - KIND_ORDER[b.it.kind] || FINAL.has(a.it.state) - FINAL.has(b.it.state));
}

// ⌥↵: what the item is linked to.
function linked(view, it) {
  if (!it) return;
  if (!linkedRows(view, it.url).length) return (view.note = "Nothing is linked to this.");
  view.picker = { it, at: 0 };
}

// The tab and selection that show `url`, or null when the board doesn't have it.
function find(url) {
  if ((memory.data.prs?.prs ?? []).some((p) => p.url === url && shown(p))) return { tab: "prs", sel: { url } };
  if ((memory.data.issues?.issues ?? []).some((i) => i.url === url)) return { tab: "issues", sel: { url } };
  return null;
}

const preview = (it) => it?.url && openOverlay({ mod: "mh-spaces", kind: "dialog", width: it.kind === "jira" ? 0.62 : 0.8, height: it.kind === "jira" ? 0.82 : 0.76, props: { preview: it.url, behind: Boolean(it.behind), back: "board.focus" } });

function pickerKey(view, e, cx) {
  const rows = linkedRows(view, view.picker.it.url);
  const m = e.modifiers;
  if (e.key === "escape") view.picker = null;
  else if (e.key === "space") preview(rows[view.picker.at]?.it);
  else if (e.key === "j" || e.key === "down") view.picker.at = Math.min(rows.length - 1, view.picker.at + 1);
  else if (e.key === "k" || e.key === "up") view.picker.at = Math.max(0, view.picker.at - 1);
  else if (e.key === "enter") {
    const row = rows[view.picker.at];
    if (!row) return true;
    const at = !m.control && find(row.url);
    if (!at) return openUrl(row.it, cx), true;
    clearSearch(view);
    memory.sel[at.tab] = at.sel;
    showTab(view, at.tab, cx);
    view.picker = null;
  } else return false;
  view.pickScroll.scroll_to_item(view.picker?.at ?? 0);
  return true;
}

// Keeps the selected item selected when the full list comes back.
function clearSearch(view) {
  const it = view.model.item;
  if (it) memory.sel[view.model.tab.id] = { url: it.url };
  view.text = "";
  view.input.set_value("");
  view.searching = false;
  view.handle.focus();
  view.reveal = true;
}

// While the field has the keyboard: ↵ (its submit) keeps the filter, esc clears it, other keys type.
function searchKey(view, e) {
  const m = e.modifiers;
  const ctrl = m.control && !m.alt && !m.platform;
  const down = e.key === "down" || (ctrl && e.key === "j");
  if (e.key === "escape") clearSearch(view);
  else if (down || e.key === "up" || (ctrl && e.key === "k")) move(view, down ? "down" : "up");
  else return false;
  return true;
}

function key(view, e, cx) {
  trackKey(`mh-spaces.board.${view.picker ? "picker" : memory.tab}`, e, view.searching);
  if (view.picker) return pickerKey(view, e, cx);
  if (helpKey(view, e, view.searching ? view.input : null, !view.searching || !view.input.value())) return true;
  if (view.searching) return searchKey(view, e);
  const m = e.modifiers;
  const plain = !m.control && !m.alt && !m.platform;
  const tabs = tabsOf();
  const it = view.model.item;
  view.note = "";
  if (e.key === "escape") return view.text ? clearSearch(view) : closeOverlay(props().overlay), true;
  if (e.key === "/" && plain) return (view.searching = true), view.input.focus(), true;
  if (e.key === "space" && plain) return preview(it), true;
  if (e.key === "enter") {
    if (m.control) it && openUrl(it, cx);
    else if (m.alt) linked(view, it);
    else if (it) sessions(view, it);
    return true;
  }
  if (view.model.tab.id === "jira" && jiraKey(view, e, cx)) return true;
  if (m.control && !m.alt && !m.platform) {
    const half = Math.max(1, Math.floor((view.listHeight ?? 340) / 2 / ROW));
    const by = { d: half, u: half, j: 5, k: 5 }[e.key];
    if (by) return move(view, e.key === "d" || e.key === "j" ? "down" : "up", by), true;
  }
  if (!plain) return false;
  if (/^[1-9]$/.test(e.key) && tabs[Number(e.key) - 1]) return showTab(view, tabs[Number(e.key) - 1].id, cx), true;
  if (e.key === "r") return refresh(view, cx, true), true;
  if (e.key === "b") return (memory.bots = !memory.bots), (view.reveal = true), true;
  if (view.model.tab.id === "prs" && it && (it.root || it.kids?.length)) {
    const root = it.root ?? it.url;
    const open = openSet().has(root);
    const want = e.key === "z" ? !open : ["l", "right"].includes(e.key) ? true : ["h", "left"].includes(e.key) ? false : null;
    if (want !== null && (want !== open || e.key === "z")) {
      toggleStack(root);
      memory.sel.prs = { url: root };
      return (view.reveal = true), true;
    }
  }
  if (e.key === "w" && it?.url?.includes("/pull/")) return toggleWatch(it.url), true;
  if (e.key === "y" && it?.url) return copyRef(view, cx, it.url), true;
  if (e.key === "g" || e.key === "G") return edge(view, m.shift || e.key === "G"), true;
  const dir = { h: "left", left: "left", j: "down", down: "down", k: "up", up: "up", l: "right", right: "right" }[e.key];
  if (!dir) return false;
  move(view, dir);
  return true;
}

export function copyRef(view, cx, url) {
  const text = jiraKeyOf(url) ?? url;
  cx.write_to_clipboard(text);
  view.note = `Copied ${text}`;
}

// Read once, then kept here: render asks on every live data change.
let folded = null;
function foldedSet() {
  if (folded) return folded;
  let raw = FOLDED();
  try {
    raw = JSON.parse(localStorage.getItem("jira.folded")) ?? FOLDED();
  } catch {}
  return (folded = new Set(raw.map(foldKey)));
}

function toggleFold(name) {
  const f = foldedSet();
  const k = foldKey(name);
  f.has(k) ? f.delete(k) : f.add(k);
  try {
    localStorage.setItem("jira.folded", JSON.stringify([...f]));
  } catch {}
}

// The columns, the selected column (col) and card in it (at; -1 on a folded or empty column).
function jiraModel(model) {
  const f = foldedSet();
  const cols = model.sections.map((s) => ({ ...s, folded: f.has(foldKey(s.name)) }));
  const s = memory.sel.jira ?? {};
  let c = cols.findIndex((x) => x.name === s.col);
  // Clearing the search keeps only the card's url: find its column.
  if (c < 0) c = cols.findIndex((x) => x.items.some((i) => i.url === s.url));
  if (c < 0) c = Math.max(0, cols.findIndex((x) => !x.folded && x.items.length));
  const col = cols[c];
  let at = -1;
  if (col && !col.folded && col.items.length) {
    at = col.items.findIndex((i) => i.url === s.url);
    if (at < 0) at = Math.max(0, Math.min(s.i ?? 0, col.items.length - 1));
  }
  Object.assign(model, { cols, col: c, at, item: at >= 0 ? col.items[at] : null });
}

function jiraGo(view, c, i) {
  const x = view.model.cols[c];
  memory.sel.jira = { col: x.name, url: x.items[i]?.url, i };
  view.reveal = true;
}

// Up or down in the selected column, by cards (±Infinity: to its end).
function jiraStep(view, by) {
  const { cols, col, at } = view.model;
  if (at >= 0) jiraGo(view, col, Math.max(0, Math.min(cols[col].items.length - 1, at + by)));
}

// hjkl, g G, ^D ^U ^J ^K, s, a, n and z on the Jira columns. Other keys go on to key().
function jiraKey(view, e, cx) {
  const md = view.model;
  const m = e.modifiers;
  const plain = !m.control && !m.alt && !m.platform;
  const ctrl = m.control && !m.alt && !m.platform;
  const col = md.cols[md.col];
  if (!col) return false;
  const side = plain && { h: -1, left: -1, l: 1, right: 1 }[e.key];
  if (side) return md.cols[md.col + side] && jiraGo(view, md.col + side, memory.sel.jira?.i ?? 0), true;
  if (plain && e.key === "s") return md.item && openStatus(md.item, "board.focus"), true;
  if (plain && e.key === "a") return md.item && toggleAssign(md.item, cx, (note) => (view.note = note)), true;
  if (plain && e.key === "n") return openCreate(view, md), true;
  if (plain && e.key === "z") return toggleFold(col.name), (memory.sel.jira = { ...memory.sel.jira, col: col.name }), (view.reveal = true), true;
  const half = Math.max(1, Math.floor((view.listHeight ?? 400) / 2 / CARD));
  const by = plain ? { j: 1, down: 1, k: -1, up: -1, g: -Infinity, G: Infinity }[e.key] : ctrl ? { d: half, u: -half, j: 5, k: -5 }[e.key] : 0;
  if (!by) return false;
  jiraStep(view, e.key === "g" && m.shift ? Infinity : by);
  return true;
}

// What you have on an item: "2 sessions", "1 linked PR", ... (the dot's tooltip).
function yoursOf(url, view) {
  const { graph, items } = view.model;
  const k = { pr: 0, issue: 0, jira: 0 };
  for (const u of graph.links.get(url)?.keys() ?? []) k[kindOf(u, items)]++;
  const sessions = graph.sessions.get(url) ?? 0;
  return [[sessions, "session"], [k.pr, "linked PR"], [k.issue, "linked issue"], [k.jira, "linked Jira issue"]].filter(([n]) => n).map(([n, w]) => `${n} ${w}${n === 1 ? "" : "s"}`);
}

function counts(url, view, t, comments) {
  const yours = yoursOf(url, view);
  return h_flex().flex_none().gap(8).items_center().text_size(11).text_color(t.dim)
    .when(comments !== undefined, (el) => el.child(h_flex().w(32).flex_none().gap(3).items_center().opacity(0.7)
      .when(comments > 0, (c) => c.child(svg("mods/mh-spaces/comment.svg").size(11)).child(String(comments)))))
    .child(h_flex().id(`yours-${url}`).w(8).flex_none().justify_center()
      .when(yours.length > 0, (el) => el.tooltip(yours.join(" · ")).child(div().size(6).rounded_full().bg(CLAUDE))));
}

import { pick } from "./colors.js";
export { pick };

const stateIcon = (it, dark, t, size = 13) => {
  const s = GH[it.state];
  const fallback = it.kind === "issue" ? GH["issue-open"].icon : GH.open.icon;
  return svg(s?.icon ?? fallback).size(size).text_color(s ? pick(s.color, dark) : t.dim);
};

function select(view, tabId, sel, e, cx, it) {
  track(`mh-spaces.board.${tabId}.${e.modifiers.control ? "ctrl-click" : e.click_count >= 2 ? "double-click" : "click"}`, "click");
  memory.sel[tabId] = sel;
  view.note = "";
  if (e.modifiers.control) openUrl(it, cx);
  else if (e.click_count >= 2) sessions(view, it);
  cx.notify();
}

function rowBase(id, on, t) {
  return h_flex()
    .id(id)
    .h(ROW)
    .flex_none()
    .px(10)
    .gap(10)
    .items_center()
    .rounded(6)
    .cursor_pointer()
    .when(on, (el) => el.bg(t.selected))
    .when(!on, (el) => el.hover((s) => s.bg(t.hover)));
}

// "in review": a person other than the author reviewed or commented; bots do not count.
export function verdict(p, t, dark) {
  if (p.state === "draft") return ["draft", t.dim];
  if (p.state === "queued") return ["queued", pick(YELLOW, dark)];
  if (p.review === "CHANGES_REQUESTED" || (p.changes && p.review !== "APPROVED")) return ["changes", pick(RED, dark)];
  if (p.review === "APPROVED" || (!p.review && p.approvals)) return ["approved", pick(GREEN, dark)];
  if (p.discussed) return ["in review", t.foreground];
  return ["needs review", pick(YELLOW, dark)];
}

// Lines, not text: the font draws the └ and ├ characters with different weight.
const branchMark = (last, t) =>
  div().relative().w(10).h(14).flex_none()
    .child(div().absolute().left(2).top(0).w(1).h(last ? 7 : 14).bg(t.dim))
    .child(div().absolute().left(2).top(7).w(6).h(1).bg(t.dim));

// view.unread: set by boardRender, once per draw.
function prRow(view, p, i, on, t, dark) {
  const unread = view.unread?.[prKey(p)];
  // A folded stack's root speaks for the PRs it hides, in its own columns.
  const hid = p.folded ? p.kids : [];
  const nums = (l) => l.map((k) => `#${k.number}`).join(", ");
  const failing = CHECKS[p.checks]?.[1] === RED ? [] : hid.filter((k) => CHECKS[k.checks]?.[1] === RED);
  const check = failing.length ? CHECKS.FAILURE : CHECKS[p.checks];
  const checkTip = failing.length ? `Checks failed in ${nums(failing)}` : check?.[2];
  const behind = [p, ...hid].filter((k) => k.behind);
  const asked = [p, ...hid].filter(asks);
  const [word, color] = asked.length ? ["your review", t.ansi3] : verdict(p, t, dark);
  return rowBase(`pr-${p.url}`, on, t)
    .on_click((e, cx) => select(view, "prs", { url: p.url, i }, e, cx, p))
    .child(div().size(4).mx(1).flex_none().when(Boolean(unread), (el) => el.bg(t.ansi3)))
    .child(div().w(52).flex_none().text_size(11.5).text_color(t.dim).child(`#${p.number}`))
    // A stacked PR keeps the columns; its tree mark sits in the title's column.
    .child(h_flex().flex_1().min_w(0).gap(4).items_center()
      .when(p.depth > 0, (el) => el.child(div().w((p.depth - 1) * 14).flex_none()).child(branchMark(p.last, t)))
      .child(div().flex_1().min_w(0).truncate().text_color(t.foreground).when(p.state === "draft", (el) => el.text_color(t.muted)).child(p.title)))
    .child(h_flex().w(118).flex_none().when(p.kids?.length > 0, (el) => el.child(div().id(`fold-${p.url}`).cursor_pointer().tooltip(`${p.folded ? "Open" : "Fold"} the stack · l h z`)
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => {
        cx.stop_propagation();
        track("mh-spaces.board.prs.stack-click", "click");
        toggleStack(p.url);
        // A selected PR the fold hides hands the selection to the root, as h and z do.
        if (view.model.item?.root === p.url) memory.sel.prs = { url: p.url };
        cx.notify();
      })
      .child(chip(`${p.kids.length} STACKED`, t.muted, div().child(p.folded ? "▸" : "▾"))))))
    .child(counts(p.url, view, t, p.comments ?? 0))
    .child(div().w(140).flex_none().truncate().text_size(11.5).text_color(t.dim).child(p.mine ? "you" : p.author))
    .child(h_flex().w(84).flex_none().justify_end().gap(4).text_size(11)
      .child(div().text_color(pick(GREEN, dark)).child(`+${p.additions ?? 0}`))
      .child(div().text_color(pick(RED, dark)).child(`-${p.deletions ?? 0}`)))
    .child(div().w(30).flex_none().text_right().text_size(11).text_color(t.dim).child(ago(p.updated)))
    .child(h_flex().id(`rv-${p.url}`).w(112).flex_none().when(asked.length > 0, (el) => el.tooltip(`Your review is asked in ${nums(asked)}`)).child(chip(word.toUpperCase(), color)))
    .child(h_flex().id(`behind-${p.url}`).w(12).flex_none().justify_center().text_size(12).font_bold().text_color(t.ansi3)
      .when(behind.length > 0, (el) => el.tooltip(`Your checkout is behind in ${nums(behind)}`).child("↓")))
    .child(h_flex().id(`ci-${p.url}`).w(16).flex_none().justify_center().when(Boolean(check), (el) => el.tooltip(checkTip).child(
      check[0] === "check" ? svg("mods/mh-spaces/px-tick.svg").size(11).text_color(pick(check[1], dark))
      : check[0] ? svg(ICON(check[0])).size(12).text_color(pick(check[1], dark)) : div().size(7).rounded_full().bg(pick(check[1], dark)))))
    .child(watchButton(p.url, t, `watch-${p.url}`));
}

function issueRow(view, it, i, on, t, dark, login) {
  const who = it.assignees.length ? it.assignees : [it.author];
  const me = who.includes(login);
  return rowBase(`is-${it.url}`, on, t)
    .on_click((e, cx) => select(view, "issues", { url: it.url, i }, e, cx, it))
    .child(div().w(52).flex_none().text_size(11.5).text_color(t.dim).child(`#${it.number}`))
    .child(div().flex_1().min_w(0).truncate().text_color(t.foreground).child(it.title))
    .children(it.labels.slice(0, 2).map((l) => h_flex().flex_none().max_w(140).gap(4).items_center().text_size(11).text_color(t.muted)
      .child(div().size(8).flex_none().rounded(4).bg(`#${l.color}`))
      .child(div().truncate().child(l.name))))
    .child(div().flex_none().max_w(130).truncate().text_size(11.5).text_color(me ? t.foreground : t.dim).when(me, (el) => el.font_semibold()).child(me ? "you" : who.join(", ")))
    .child(counts(it.url, view, t))
    .child(div().w(30).flex_none().text_right().text_size(11).text_color(t.dim).child(ago(it.updated)));
}

// The person's picture once downloaded, else initials on a color per person; an empty ring when nobody.
export const avatar = (name, t, size, url) => {
  const el = div().size(size).flex_none().flex().items_center().justify_center().rounded_full().overflow_hidden();
  if (url && avatars[url]) return el.child(image(avatars[url]).size(size).rounded_full());
  if (!name) return el.border_1().border_color(t.border);
  return el.text_size(size * 0.45).font_semibold().bg(hue(name, t)).text_color(t.background).child(initials(name));
};
export const colorOf = (map, key, dark, t) => (map[key] ? pick(map[key], dark) : t.dim);
// A see-through version of a #rrggbb or #rrggbbaa color, for soft backgrounds.
const tint = (c, alpha = "26") => (/^#[0-9a-f]{6}([0-9a-f]{2})?$/i.test(c) ? c.slice(0, 7) + alpha : c);

const STATUS_COLOR = { done: GREEN, indeterminate: BLUE };
export const statusChip = (text, category, t, dark) => chip(text, STATUS_COLOR[category] ? pick(STATUS_COLOR[category], dark) : t.muted);
export const statusLegend = (t, dark) => [["To Do", "new", "not started"], ["In Progress", "indeterminate", "in progress"], ["Done", "done", "done"]]
  .map(([name, category, text]) => [statusChip(name, category, t, dark), `status: ${text}`]);

// back: the shared key the status dialog sets when it closes, so the view under it takes the keyboard back.
export const openStatus = (it, back) => openOverlay({ mod: "mh-spaces", kind: "dialog", width: 420, height: 440, props: { status: it.key, url: it.url, title: it.title ?? "", from: { id: it.statusId, name: it.status, category: it.statusCategory }, back } });

// { key, at }: a teammate's issue that a second a within TAKE_MS takes.
let taking = null;
const TAKE_MS = 5000;
// One assign at a time: two fast presses would both read the old assignee.
let assigning = false;

export function toggleAssign(it, cx, say) {
  if (assigning) return;
  assigning = true;
  const take = taking?.key === it.key && Date.now() - taking.at < TAKE_MS;
  taking = null;
  track("mh-spaces.jira.assign", "key");
  cx.spawn(async (cx) => {
    try {
      const r = await jiraAssign(it.key, take);
      if (r.theirs) {
        taking = { key: it.key, at: Date.now() };
        say(`${it.key} is assigned to ${r.theirs}. Press a again to take it.`);
      } else setShared("jira.moved", { key: it.key, url: it.url, note: r.note, at: Date.now() });
    } catch (e) {
      say(String(e?.message ?? e));
    }
    assigning = false;
    cx.notify();
  });
}

// n: the create dialog (create.js), the selected column chosen first.
function openCreate(view, md) {
  const project = memory.data.jira?.project;
  if (!project) return (view.note = "This board has no project to create issues in.");
  openOverlay({ mod: "mh-spaces", kind: "dialog", width: 520, height: 460, props: { create: project, columns: md.cols.map((c) => ({ name: c.name, statuses: c.statuses })), col: md.col, back: "board.focus" } });
}

// An epic's chip: muted text after a dot in its color.
export const epic = (text, color, t) => chip(text, color, div().size(6).flex_none().rounded(1).bg(color)).text_color(t.muted);

function jiraCard(view, it, col, i, on, t, dark) {
  const done = it.statusCategory === "done";
  const yours = yoursOf(it.url, view);
  const p = it.parent;
  const priority = colorOf(PRIORITY_COLOR, it.priority, dark, t);
  const tags = [
    it.blockedBy.length && div().id(`jb-${it.key}`).child(chip("blocked", pick(RED, dark))).tooltip(`blocked by ${it.blockedBy.join(", ")}`),
    p && div().id(`jp-${it.key}`).min_w(0).child(epic(p.title, hue(p.key, t), t)).tooltip(p.key),
  ].filter(Boolean);
  return v_flex()
    .id(`jira-${it.key}`)
    .flex_none()
    .relative()
    .gap(8)
    .pt(10)
    .pb(9)
    .pl(15)
    .pr(10)
    .rounded(8)
    .border_1()
    .border_color(on ? t.accent : "#00000000")
    .bg(on ? t.selected : t.raised)
    .shadow_sm()
    .cursor_pointer()
    .when(!on, (el) => el.hover((s) => s.bg(t.hover)))
    .on_click((e, cx) => select(view, "jira", { col: col.name, url: it.url, i }, e, cx, it))
    .child(div().absolute().left(5).top(10).bottom(10).w(3).rounded(2).bg(tint(priority, done ? "44" : "cc")))
    .child(div().text_size(13).text_color(done ? t.muted : t.foreground).child(it.title))
    .when(tags.length > 0, (el) => el.child(h_flex().min_w(0).gap(6).flex_wrap().children(tags)))
    .child(h_flex().gap(6).items_center().text_size(11).text_color(t.dim)
      .child(div().id(`jt-${it.key}`).size(8).flex_none().rounded(2).bg(colorOf(TYPE_COLOR, it.type, dark, t)).tooltip(it.type || "no type"))
      .child(div().when(done, (el) => el.line_through()).child(it.key))
      .child(div().text_color(t.border).child("·"))
      .child(div().child(it.priority))
      .child(div().flex_1())
      .when(yours.length > 0, (el) => el.child(div().id(`js-${it.key}`).size(6).flex_none().rounded_full().bg(CLAUDE).tooltip(yours.join(" · "))))
      .child(avatar(it.assignee, t, 20, it.assigneeAvatar).id(`ja-${it.key}`).tooltip(it.assignee || "unassigned")));
}

function jiraColumns(view, t, dark) {
  const { tab, cols, col: sel, at } = view.model;
  if (!cols.some((c) => c.items.length)) {
    const none = !memory.data.jira ? (view.busy.jira ? tab.asking : "") : view.text.trim() ? "Nothing matches the search." : tab.empty;
    return v_flex().flex_1().min_h(0).child(div().p(10).text_color(t.dim).child(none));
  }
  const fold = (c) => (_e, cx) => {
    toggleFold(c.name);
    memory.sel.jira = { ...memory.sel.jira, col: c.name };
    view.reveal = true;
    cx.notify();
  };
  const red = pick(RED, dark);
  const count = (c, over, short) => chip(over && !short ? `${c.items.length} / ${c.max}` : String(c.items.length), over ? red : t.muted);
  return h_flex()
    .id("jira-cols")
    .on_size_change((size) => (view.listHeight = size.height))
    .flex_1()
    .min_h(0)
    .gap(10)
    .items_stretch()
    .children(cols.map((c, ci) => {
      const over = c.max != null && c.items.length > c.max;
      const ring = ci === sel && at < 0 ? t.accent : "#00000000";
      if (c.folded) {
        return v_flex().id(`jf-${c.name}`).w(32).flex_none().pt(10).gap(10).items_center().rounded(6).border_1().border_color(ring).bg(t.surface)
          .cursor_pointer().hover((s) => s.bg(t.hover)).on_click(fold(c)).tooltip(`${c.name}${over ? ` · over max ${c.max}` : ""} · z open`)
          .child(count(c, over, true))
          .child(v_flex().gap(1).items_center().text_size(10).font_semibold().text_color(t.dim)
            .children([...c.name.toUpperCase()].map((ch) => (ch === " " ? div().h(6) : div().child(ch)))));
      }
      const scroll = view.colScroll[ci];
      if (scroll && view.reveal && ci === sel && at >= 0) scroll.scroll_to_item(at);
      return v_flex().id(`jc-${c.name}`).flex_1().min_w(0).min_h(0).px(8).pt(4).pb(8).gap(4).rounded(6).border_1().border_color(ring).bg(t.surface)
        .child(h_flex().id(`jh-${c.name}`).flex_none().h(32).px(6).gap(8).items_center().rounded(6).cursor_pointer()
          .on_click(fold(c)).tooltip(over ? `over the board's max of ${c.max} · z fold` : "z · fold")
          .child(div().min_w(0).truncate().text_size(11).font_semibold().text_color(over ? red : t.muted).child(c.name.toUpperCase()))
          .child(count(c, over)))
        .child(v_flex().id(`jl-${c.name}`).flex_1().min_h(0).gap(8).overflow_y_scrollbar().when(Boolean(scroll), (el) => el.track_scroll(scroll))
          .children(c.items.map((it, i) => jiraCard(view, it, c, i, ci === sel && i === at, t, dark))));
    }));
}

function listBody(view, t, dark) {
  const { tab, sections } = view.model;
  const children = [];
  const childOf = [];
  const login = memory.data[tab.id]?.login ?? "";
  let n = 0;
  const short = (name) => name.split("/").pop();
  for (const sec of sections) {
    // The owner only when two repos share a name.
    const name = sections.filter((s) => short(s.name) === short(sec.name)).length > 1 ? sec.name : short(sec.name);
    children.push(h_flex().h(28).px(10).pt(8).gap(6).flex_none().items_center().text_size(11)
      .child(div().font_semibold().text_color(t.muted).child(name.toUpperCase()))
      .child(div().text_color(t.dim).child(String(sec.items.length))));
    for (const it of sec.items) {
      childOf[n] = children.length;
      const on = n === view.model.at;
      children.push(tab.row(view, it, n, on, t, dark, login));
      n++;
    }
  }
  view.model.childOf = childOf;
  const none = view.text.trim() ? "Nothing matches the search."
    : tab.github && !boardRepos().length ? "No repos yet: put repos in a sidebar folder, or add them in the spacing dialog's Board tab."
    : tab.empty;
  return v_flex()
    .id(`list-${tab.id}`)
    .on_size_change((size) => (view.listHeight = size.height))
    .flex_1()
    .min_h(0)
    .overflow_y_scrollbar()
    .track_scroll(view.listScroll)
    .children(children)
    .when(!n, (el) => el.child(div().p(10).text_color(t.dim).child(memory.data[tab.id] ? none : view.busy[tab.id] ? tab.asking : "")));
}

function pickerPanel(view, t, dark) {
  const { it, at } = view.picker;
  const rows = linkedRows(view, it.url);
  return div()
    .absolute()
    .top(0)
    .left(0)
    .right(0)
    .bottom(0)
    .flex()
    .items_center()
    .justify_center()
    .bg("#00000055")
    .child(v_flex()
      .id("linked")
      .w(620)
      .p(14)
      .gap(8)
      .rounded(6)
      .border_1()
      .border_color(t.border)
      .bg(t.popover)
      .shadow_lg()
      .child(div().flex_none().truncate().font_semibold().text_color(t.foreground).child(`Linked to ${refOf(it)} ${it.title ?? ""}`))
      .child(v_flex().id("linked-list").h(Math.min(360, rows.length * ROW)).flex_none().overflow_y_scrollbar().track_scroll(view.pickScroll)
        .children(rows.map((r, i) => rowBase(`ln-${r.url}`, i === at, t)
          .on_click((e, cx) => {
            view.picker.at = i;
            if (e.modifiers.control) openUrl(r.it, cx);
            else if (e.click_count >= 2) pickerKey(view, { key: "enter", modifiers: e.modifiers }, cx);
            cx.notify();
          })
          .child(h_flex().w(14).flex_none().justify_center().child(stateIcon(r.it, dark, t)))
          .child(div().w(150).flex_none().truncate().text_size(11.5).text_color(t.dim).child(refOf(r.it)))
          .child(div().flex_1().min_w(0).truncate().text_color(t.foreground).child(r.it.title || r.url))
          .child(div().flex_none().text_size(11).text_color(t.dim).child(r.why)))))
      .child(h_flex().flex_none().justify_end().text_size(11).text_color(t.dim).child("space preview · ↵ go to · ^↵ open · esc back")));
}

export function boardRender(view) {
  const t = theme();
  const dark = darkOf(t);
  const tabs = tabsOf();
  const tab = tabs.find((x) => x.id === memory.tab) ?? tabs[0];
  memory.tab = tab.id;
  const github = shared("github") ?? {}; // once per draw: see unreadOf in github.js
  view.unread = github.unread;
  const items = known(github);
  const model = { tab, items, graph: graphOf(items, github) };
  model.sections = sectionsOf(tab, view.text);
  if (tab.id === "jira") jiraModel(model);
  else listModel(model);
  view.model = model;
  const body = tab.id === "jira" ? jiraColumns(view, t, dark) : listBody(view, t, dark);
  if (view.reveal) {
    view.reveal = false;
    view.listScroll.scroll_to_item(model.childOf?.[model.at] ?? 0);
  }
  const countOf = (x) => x.list()?.filter(shown).length;
  const bots = (tab.list() ?? []).filter(isBot).length;
  // Tabs in a fixed order, the shown one highlighted; the same text either way, so nothing moves.
  const tabEl = (x, i) => button(h_flex(), t, x.id === tab.id).id(`tab-${x.id}`).flex_none().px(9).py(3).gap(6).items_center().cursor_pointer()
    .text_size(11.5).font_semibold()
    .text_color(x.id === tab.id ? t.foreground : t.muted).hover((s) => s.text_color(t.foreground))
    .on_click((_e, cx) => { track(`mh-spaces.board.tab-${x.id}`, "click"); showTab(view, x.id, cx); view.note = ""; cx.notify(); })
    .child(x.name.toUpperCase())
    .when(countOf(x) != null, (el) => el.child(div().text_size(11).text_color(t.dim).child(String(countOf(x)))))
    .tooltip(i < 9 ? `${i + 1} · tab` : "tab");
  const error = memory.errors[tab.id];
  const status = view.busy[tab.id]
    ? h_flex().gap(6).items_center().child(spinner(11).text_color(t.dim)).child("refreshing")
    : error ? div().max_w(360).truncate().text_color(t.blocked).child(error)
    : memory.at[tab.id] ? div().child(Date.now() - memory.at[tab.id] < 60000 ? "updated now" : `updated ${ago(memory.at[tab.id])} ago`) : div();
  const gh = memory.data[tab.id];
  const notes = [
    view.note,
    gh?.missing?.length ? `Not on GitHub, or gh can't see: ${gh.missing.join(", ")}` : "",
    gh?.partial ? "Some repos couldn't be asked." : "",
  ].filter(Boolean);
  const keys = view.picker || view.help || view.searching ? ""
    : (tab.id === "prs" ? ["space preview", "↵ sessions", "w watch", "/ search"] : tab.github ? ["space preview", "↵ sessions", "/ search"] : ["space preview", "↵ sessions", "s status", "n new"]).join(" · ");
  const hint = view.picker || view.help ? "" : view.searching
    ? ["↓↑ ^J ^K move", "↵ keep filter", "esc clear"].join(" · ")
    : `${keys ? "· " : ""}? keys · ${view.text ? "esc clear search" : "esc close"}`;
  return v_flex()
    .id("board")
    .relative()
    .track_focus(view.handle)
    .key_context("MhBoard")
    .map((el) => panelKeys(el, Boolean(view.help)))
    .on_action("mh_board_next_tab", (_e, cx) => stepTab(view, 1, cx))
    .on_action("mh_board_prev_tab", (_e, cx) => stepTab(view, -1, cx))
    .on_key_down((e, cx) => {
      if (!key(view, e, cx)) return;
      cx.stop_propagation();
      cx.notify();
    })
    .size_full()
    .min_h(0)
    .p(14)
    .gap(8)
    .bg(t.popover)
    .text_size(12.5)
    .child(h_flex().flex_none().gap(10).items_center()
      .child(h_flex().flex_none().gap(4).items_center().children(tabs.map(tabEl)))
      .child(div().id("status").flex_none().text_size(11).text_color(t.dim).child(status).tooltip("r · refresh"))
      .when(bots > 0, (el) => el.child(button(div(), t, false).id("bots").flex_none().px(7).py(2).cursor_pointer().text_size(11).text_color(t.muted).hover((s) => s.text_color(t.foreground))
        .on_click((_e, cx) => { track("mh-spaces.board.bots-click", "click"); memory.bots = !memory.bots; view.reveal = true; cx.notify(); })
        .child(memory.bots ? `Dependabot shown ${bots}` : `Dependabot hidden ${bots}`).tooltip("b · show or hide Dependabot PRs")))
      .child(h_flex().flex_1().min_w(0).justify_end().gap(4).text_size(11).text_color(t.dim)
        .when(Boolean(keys), (el) => el.child(div().min_w(0).truncate().child(keys)))
        .child(div().min_w(0).truncate().when(Boolean(keys), (el) => el.flex_none()).child(hint))))
    .when(view.searching || Boolean(view.text), (el) => el.child(
      frame(h_flex(), view.searching ? t.accent : t.input, t.background).h(30).flex_none().px(12).gap(8).items_center()
        .child(svg(ICON("search")).size(13).text_color(t.dim))
        .child(Input.new(view.input).flex_1().h_full().text_size(12.5).text_color(t.foreground))))
    .child(body)
    .when(notes.length > 0, (el) => el.child(div().flex_none().truncate().text_size(11).text_color(view.note ? t.muted : t.dim).child(notes.join(" · "))))
    .when(Boolean(view.picker), (el) => el.child(pickerPanel(view, t, dark)))
    .when(Boolean(view.help), (el) => el.child(helpPanel(tab, t, dark)));
}

// ?: the board's keys, and what its marks mean, for the shown tab.
function helpPanel(tab, t, dark) {
  const keys = [
    ["h j k l", "move; on a stack, l and h open and fold it"], ["^D ^U ^J ^K", "scroll"], ["g G", "first, last"], ["/", "search"],
    ...(tab.github
      ? [["space", "preview"], ["↵", "sessions"], ["^↵", "open on GitHub"], ["⌥↵", "linked items"], ["z", "fold or open a stack"], ["w", "watch the PR in the sidebar, or stop"], ["y", "copy the URL"], ["b", "show or hide Dependabot"]]
      : [["z", "fold or open a column"], ["s", "change status"], ["a", "assign to me, or unassign"], ["y", "copy the key"], ["n", "new issue"], ["space", "preview"], ["↵", "sessions"], ["^↵", "open in Jira"]]),
    ["tab, 1-9", "next tab, a tab"], ["r", "refresh"], ["esc", "close"],
  ];
  const marks = tab.github
    ? [
      [div().size(4).bg(t.ansi3), "new activity since you last opened it"],
      [div().size(6).rounded_full().bg(CLAUDE), "you have Claude sessions or links on it"],
      [chip("2 STACKED", t.muted, div().child("▸")), "PRs stacked on it, folded"],
      [chip("YOUR REVIEW", t.ansi3), "your review is asked"],
      [svg("mods/workspace-chrome/pin.svg").size(12).text_color(t.accent), "watched in the sidebar; click the pin, or w, to watch or stop"],
      [div().text_size(12).font_bold().text_color(t.ansi3).child("↓"), "your checkout is behind the PR"],
      [svg(ICON("x")).size(12).text_color(pick(RED, dark)), "checks failed (on a folded stack: in a PR it hides)"],
    ]
    : [
      [div().w(3).h(12).rounded(2).bg(pick(RED, dark)), "left edge: priority"],
      [div().size(8).rounded(2).bg(pick(BLUE, dark)), "issue type"],
      [chip("blocked", pick(RED, dark)), "an open issue blocks it"],
      [div().size(6).rounded_full().bg(CLAUDE), "you have Claude sessions or links on it"],
    ];
  return keyPanel(t, [["KEYS", keys], ["MARKS", marks]]);
}
