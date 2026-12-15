// The sidebar: every machine's spaces in folders (folders.js), Other and SSH. This copy also shares GitHub,
// board and git state (shared("github"), "board.repos", "board.places", "git.spaces") with the other mh-spaces views.

import { View, div, image, svg } from "gpui-kit";
import { v_flex, h_flex, ScrollHandle, Popup } from "gpui-base";
import { action, button, darkOf, frame, ink, mark, spinner } from "./pixel.js";
import { age, parsedRunning, withFlows } from "./deck.js";
import { track } from "./stats.js";
import { spaces, machines, panes, terminals, agents, focused, props, nextCommand, run, openOverlay, closeOverlay, exec, hc, home, appHome, readTextFile, theme, shared, setShared, window, layout, notify, checking } from "herdr";
import { branchName, expand, kinds, scanAgent, spacePr } from "./github.js";
import { githubDue, unreadDue } from "./github-poll.js";
import { refreshGit, sameRepo } from "./git-poll.js";
import { backfillHistory, canon, editLinks, edited, forgetHistory, split, updateHistory, updateLinks } from "./docs.js";
import { linkInit, linkRender } from "./links.js";
import { applyChange, empty, folderOf, foldersOf, live, matchOf, merge, nextRank, ownPaths, pathsOn, tidy, tilde, updateFolders, writeChange } from "./folders.js";
import { folderInit, folderRender } from "./folder-dialog.js";
import { boardInit, boardRender } from "./board.js";
import { previewInit, previewRender } from "./preview.js";
import { statusInit, statusRender } from "./status.js";
import { createInit, createRender } from "./create.js";
import { workflowsInit, workflowsRender } from "./workflows.js";
import { barInit, barRender, plural } from "./bar.js";
import { prInit, prRender } from "./pr.js";
import { find } from "./find.js";
import { commandOf, recapOf, telling } from "./title.js";
import { metaOf, metaPath, namedBranch } from "./subagents.js";
import { agentIdOf, grouped, journalOf, phasesOf, progressOf } from "./flows.js";
import { fillOf } from "./colors.js";
import { BLUE } from "./jira.js";
import { discoverRepos } from "./board-data.js";
import { toggleWatch, watchDue, watchInit, watchSection } from "./watch.js";
import { loadPrompts, spaceCard } from "./card.js";
import { marksIn, spaceOfTerminal, unreadOf } from "./unread.js";
import { parseLsof, parsePs, portsByTerminal } from "./ports.js";
import { alias, aliasPath } from "./alias.js";
import { agentRows, agentsMode, inboxSection, modeSwitch, syncOrder } from "./inbox.js";


// The sidebar's rail goes by its width, not a flag: dragging its edge narrows it too.
const narrow = () => (find(layout(), "sidebar")?.size?.px ?? Infinity) < 160;

// Where a space is now: its first terminal's live folder, else where it was made.
// `ps`: panes(), read once by the caller (each read copies every pane).
function place(s, ps) {
  const tabs = new Set((s.tabs ?? []).map((c) => c.id));
  const p = ps.find((p) => tabs.has(p.tab) && p.cwd);
  return claudeCwd.get(p?.terminal) || p?.cwd || s.folder;
}
// claude --worktree works in claude.cwd, not in its terminal's folder. Set on each render.
const claudeCwd = new Map();
const RAIL_CELL = 32;
const railCell = (el) => h_flex().flex_none().justify_center().child(el);
const where = (s, ps) => JSON.stringify([s.machine ?? null, place(s, ps)]);
// Where each space and terminal works, built once per pass: a space's tabs can each be in
// another worktree. terms: terminal (each agent, the focused one) -> where() of its
// claude.cwd, else its live folder. owned: space -> its where() (its folder and badges)
// first, then its agents' places. spaces: owned and, on the shown space, the focused terminal's.
function indexPlaces(sp, ps) {
  const f = focused(), as = agents();
  const cwdOf = new Map(ps.filter((p) => p.terminal).map((p) => [p.terminal, p.cwd]));
  const terms = new Map();
  for (const t of [...as.map((a) => a.address), f?.terminal].filter(Boolean)) {
    const cwd = claudeCwd.get(t) || cwdOf.get(t);
    if (cwd) terms.set(t, JSON.stringify([machineOf(t), cwd]));
  }
  const mates = new Map();
  for (const a of as) mates.set(a.space, [...(mates.get(a.space) ?? []), a.address]);
  const main = new Map(sp.map((s) => [s.id, where(s, ps)]));
  const of = (s, ts) => [...new Set([main.get(s.id), ...ts.map((t) => terms.get(t))].filter(Boolean))];
  const owned = new Map(sp.map((s) => [s.id, of(s, mates.get(s.id) ?? [])]));
  const spaces = new Map(sp.map((s) => [s.id, of(s, [...(mates.get(s.id) ?? []), f?.space === s.id && f.terminal])]));
  return { as, focused: f, terms, main, owned, spaces };
}
// Changes made outside Herdr (an editor's save, a commit in another app): looked
// for this often, in repos the list shows, while the window is in front.
const FALLBACK = 60000;
// Listening ports are looked for this often while the window shows.
const PORTS = 10000;
// Places the sidebar keeps the git of after focus leaves them.
const RECENT = 8;

const parsed = (key, fallback) => {
  try {
    const v = JSON.parse(localStorage.getItem(key) ?? "null");
    return v && typeof v === "object" && Array.isArray(v) === Array.isArray(fallback) ? v : fallback;
  } catch { return fallback; }
};

// Each machine's Claude transcripts are read for mh-tasks this often while the window is in front.
const BACKFILL = 15 * 60000;
// The sidebar folders' repos are looked for this often.
const BOARD_REPOS = 10 * 60000;
// mh-spacing's Sidebar tab keeps what differs from these.
const PREF_DEFAULTS = { icon: "shown" };
const pref = (key) => shared("mh-spaces")?.[key] ?? PREF_DEFAULTS[key];
const machineOf = (id) => (id.includes("/") ? id.split("/")[0] : null);

// The links a machine's Claude transcripts show (history.mjs, run there).
const nodes = {};
async function transcriptLinks(on) {
  const script = await readTextFile(`${appHome()}/mods/mh-spaces/history.mjs`);
  nodes[on ?? ""] ??= (await exec("sh", ["-lc", "command -v node || mise which node 2>/dev/null"], { on })).stdout.trim() || "node";
  const r = await exec(nodes[on ?? ""], ["--input-type=module", "-e", script], { on, timeout: 300000 });
  return r.code === 0 ? JSON.parse(r.stdout) : [];
}

// A space's repo: the main checkout's folder, for a worktree too.
const rootOf = (g) => {
  if (!g) return null;
  const repo = JSON.parse(g.repo)[1];
  return repo.endsWith("/.git") ? repo.slice(0, -5) : g.top;
};

// When an agent in the space last changed state (0: not since Herdr started).
const activity = (w) => Math.max(0, ...w.tabs.map((t) => t.changed_at ?? 0));
const URGENT = { blocked: 3, done: 2, working: 1 };
// A folder color 60/40 over the chrome, solid: tree lines that overlap where rows meet do not show it.
const mix = (c, bg) => {
  const rgb = (x) => (/^#[0-9a-f]{6}/i.test(x ?? "") ? [1, 3, 5].map((i) => parseInt(x.slice(i, i + 2), 16)) : null);
  const [a, b] = [rgb(c), rgb(bg)];
  return a && b ? "#" + a.map((v, i) => Math.round(v * 0.6 + b[i] * 0.4).toString(16).padStart(2, "0")).join("") : c;
};
// A row under a card's header on its tree line: down from the row above, a tick to this one, on down unless last.
// The line runs under the header's machine icon: its center is 12 px in, `x` more after the letter tile.
// tick: where the tick meets the row (its middle; a two-line row's first line).
const treeRow = (el, h, last, color, x, tick = h / 2) => h_flex().relative().flex_none().pl(16 + x)
  .child(div().absolute().left(11.25 + x).top(-2).w(1.5).bg(color).h(last ? tick + 2.75 : h + 2))
  .child(div().absolute().left(11.25 + x).top(tick - 0.75).w(6).h(1.5).bg(color))
  .child(el.flex_1().min_w(0));
// The program's icon from Herdr's program table (the Claude mark): a one-color glyph or a picture.
// A card in the sidebar's list: a faint tint of its color, edged in it; all of the color while lit. No color: neutral.
const card = (color, lit, t) => {
  const c = (color ?? t.foreground).slice(0, 7);
  return frame(v_flex(), lit ? (color ?? t.accent) : color ? `${c}59` : t.border, `${c}${color ? "14" : "0a"}`).flex_none().p(3).rounded(10);
};
const programIcon = (p, t) => (!p?.icon ? null : p.tint ? svg(p.icon).size(14).flex_none().text_color(t.foreground) : image(p.icon).size(14).flex_none());
// An agent's status: mark() for working, blocked and done; a ring when idle.
const statusOf = (a, t) => mark(a.status, t, 12) ?? div().size(7).mx(2).flex_none().rounded(4).border(1.5).border_color(t.idle ?? t.dim);
// How many spaces a section header holds; nothing when none.
const count = (members, t) => div().flex_none().text_size(11).text_color(t.dim).child(members.length ? String(members.length) : "");
// A section's fold mark; folded, it takes the most urgent status's color.
const chevron = (folded, top, t) => svg(`mods/workspace-chrome/chevron-${folded ? "right" : "down"}.svg`).size(11).flex_none().when(Boolean(folded && top), (el) => el.text_color(t[top]));


// The agent a row goes by: its most urgent one.
const leadOf = (mine) => mine.reduce((a, b) => ((URGENT[b.status] ?? 0) > (URGENT[a.status] ?? 0) ? b : a), mine[0]);
const urgent = (rows) => rows.map((r) => r.w.status).reduce((m, st) => ((URGENT[st] ?? 0) > (URGENT[m] ?? 0) ? st : m), null);

function loadState() {
  try {
    return { ...empty(), ...JSON.parse(localStorage.getItem("folders.state") ?? "null") };
  } catch {
    return empty();
  }
}

// The link dialog for a space, or for one of its agents.
function openLinks(id, agent) {
  if (id) openOverlay({ mod: "mh-spaces", kind: "dialog", width: 560, height: 0.7, props: { link: id, ...(agent && { agent }) } });
}

export default class Spaces extends View {
  init(_props, cx) {
    const area = ["link", "folder", "board", "preview", "status", "create", "workflows"].find((k) => props()?.[k]);
    if (area) track(`mh-spaces.${area}`, "open");
    if (props()?.link) return linkInit(this, cx);
    if (props()?.folder) return folderInit(this, cx);
    if (props()?.board) return boardInit(this, cx);
    if (props()?.preview) return previewInit(this, cx);
    if (props()?.status) return statusInit(this, cx);
    if (props()?.create) return createInit(this, cx);
    if (props()?.workflows) return workflowsInit(this, cx);
    if (props()?.bar) return barInit(this, cx);
    if (props()?.pr) return prInit(this, cx);
    this.git = {}; // where() -> { name, branch, ahead, behind, repo, linked, gh: "owner/repo" }, null: not a repo
    this.checked = {}; // where() -> when it was last looked at
    this.unsure = new Set(); // where()s git couldn't answer for (a machine away)
    this.pending = new Set(); // where()s to look at next
    this.busy = {}; // pane -> an agent working or a program in front of its shell
    this.ready = {}; // machine -> its layout was readable at the last look
    this.at = {}; // space -> its where() at the last look
    this.watching = new Map(); // local repos' pending folder watches
    this.scroll = ScrollHandle.new(); // brings the active space into view
    this.activeAt = -1; // the active space's place among the list's children, -1 when not drawn
    this.pressed = null; // a space dragged
    this.over = null; // the space row under the pointer
    this.overFolder = null; // the folder (or "other") it would go in
    this.moving = null; // a folder header pressed (or "other")
    this.overMove = null; // the folder header it would land next to
    this.hoverHead = null;
    this.hidden = new Set(); // spaces in folded folders
    this.folderState = loadState(); // folders.js's, every machine's merged
    this.folderWrites = []; // changes made here, not written yet
    this.folderMissing = new Set();
    this.foldersAt = 0;
    this.foldersReady = null;
    this.homes = { ...parsed("folders.homes", {}), "": home() };
    this.machines = [];
    this.reconnecting = parsed("machines.reconnecting", {});
    for (const state of Object.values(this.reconnecting)) state.busy = false;
    const gh = shared("github") ?? {};
    this.items = gh.items ?? {}; // url -> { kind, url, repo, number, title, state, at }
    this.agentLinks = gh.agents ?? {}; // terminal -> PR urls its Claude session recorded
    this.branchPrs = {}; // "owner/repo\0branch" -> { url, at }
    this.published = JSON.stringify(gh);
    this.claude = {}; // terminal -> { sid, working } at the last look
    this.scanQueue = new Set();
    this.stale = new Set(); // urls to ask GitHub about again now
    this.ghRetry = 0;
    this.unread = gh.unread ?? {}; // prKey -> { id, reason, at }: GitHub's unread notifications about PRs
    this.dismissed = {}; // prKey -> the news opened from a badge (its at)
    this.unreadAt = 0;
    this.unreading = false;
    this.linksAt = 0;
    this.syncing = 0;
    this.backfilled = {}; // machine ("" here) -> when its transcripts were last read
    this.missing = new Set(); // "machine\0space" with links whose space wasn't there at the last sync
    this.boardRepos = {}; // machine ("" here) -> the GitHub repos in its sidebar folders: [{ repo, path }]
    this.reposAt = 0;
    this.reposOf = null; // shared("space-folders") they were looked for in
    watchInit(this);
    this.ports = new Map(); // space -> the TCP ports its terminals' programs listen on (this computer)
    this.sshUp = null; // SSH host -> connected, for the hosts the last poll asked about; null before the first answer
    this.refreshPorts(cx);
    cx.timer.every(PORTS, (cx) => window()?.visible !== false && this.refreshPorts(cx));
    this.card = null; // the space whose hover card shows
    this.cardOver = new Set(); // what the pointer is over: "row:<space>", "card:<space>"
    this.subs = new Map(); // a running subagent's transcript -> { name, worktree, branch } (this computer)
    this.flows = new Map(); // a running workflow's journal.jsonl -> { journal: journalOf(), phases } (this computer; flows.js)
    cx.timer.every(4000, (cx) => window()?.visible !== false && this.refreshSubs(cx));
    this.refreshMachines(cx);
    cx.timer.every(15000, cx => window()?.visible !== false && this.refreshMachines(cx));
    // The agents' ages ("5m") change with no event to redraw on.
    cx.timer.every(30000, (cx) => window()?.visible !== false && cx.notify());
    // Since mh-spaces is focusable, Herdr gives its commands only to a copy with the keyboard: keys go to mh-tabs, which hands them on.
    this.commandAt = shared("spaces.command")?.at; // a reload must not run the last one again
    // Refresh only when the refs could have changed (see `due`).
    cx.timer.every(250, (cx) => {
      this.checkNew(cx);
      const c = shared("spaces.command");
      if (c && c.at !== this.commandAt) {
        this.commandAt = c.at;
        this.command(c.command);
      }
    });
    cx.spawn(async () => {
      for (;;) {
        const command = await nextCommand();
        // focusable (mod.json) is for the PR panel: alt-h onto the sidebar goes straight back.
        if (command === "focus") run("pane.go", { direction: "right" });
      }
    });
  }

  // "link": the focused agent's, else the space's; "link-space": the space's.
  command(command) {
    // Shared, as the tasks list's: the board is another copy of this mod, and Esc closes it there.
    if (command === "board") setShared("board.overlay", shared("board.overlay") ? closeOverlay(shared("board.overlay")) : openOverlay({ mod: "mh-spaces", kind: "dialog", width: 0.8, height: 0.8, props: { board: true } }));
    // The tasks list (mh-sessions) clears shared("tasks.overlay") when it closes.
    if (command === "tasks") setShared("tasks.overlay", shared("tasks.overlay") ? closeOverlay(shared("tasks.overlay")) : openOverlay({ mod: "mh-sessions", kind: "dialog", width: 680, height: 0.7, props: { tasks: true } }));
    if (command === "new-session") this.newSession();
    if (command === "workflows") setShared("workflows.overlay", shared("workflows.overlay") ? closeOverlay(shared("workflows.overlay")) : openOverlay({ mod: "mh-spaces", kind: "dialog", width: 620, height: 0.75, props: { workflows: true } }));
    if (command === "watch") toggleWatch(spacePr(focused()?.space ?? spaces().find((s) => s.active)?.id, shared("github") ?? {}));
    if (command !== "link" && command !== "link-space") return;
    const space = focused()?.space ?? spaces().find((s) => s.active)?.id;
    openLinks(space, command === "link" ? agents().find((a) => a.focused && a.space === space)?.address : null);
  }

  checkNew(cx) {
    // Polls pause while the window is hidden; queued asks wait for the next tick.
    if (window()?.visible === false) return;
    const now = Date.now();
    const sp = spaces();
    const ps = panes();
    this.reindex(sp, ps);
    const due = this.due(now, sp, ps);
    if (due.size) refreshGit(this, due, cx);
    this.publishGit(sp, ps);
    this.claudeDue(cx);
    githubDue(this, now, sp, ps, cx);
    unreadDue(this, now, cx);
    watchDue(this, now, cx);
    this.linksDue(now, cx);
    this.forgetDue(cx);
    this.backfillDue(now, cx);
    this.foldersDue(now, cx);
    this.boardDue(now, cx);
    this.unreadSpaces(sp);
  }

  // shared("mh.unread"): the unread spaces, oldest first (unread.js), for mh-tabs' unread-next and
  // the git bar's count. A mark set by hand goes when its space is shown; one set on the shown
  // space stays until it is shown again.
  unreadSpaces(sp) {
    const ts = terminals();
    const active = sp.find((s) => s.active)?.id ?? null;
    if (this.shownSpace !== undefined && active && active !== this.shownSpace) for (const t of marksIn(ts, active)) hc(["label", t, "mh.unread="]).catch(() => null);
    if (active || this.shownSpace === undefined) this.shownSpace = active;
    const list = unreadOf(agents(), ts);
    const text = JSON.stringify(list);
    if (text !== this.unreadText) setShared("mh.unread", list);
    this.unreadText = text;
  }

  close() {
    if (props()?.board) setShared("board.overlay", null);
    if (props()?.workflows) setShared("workflows.overlay", null);
    if ((props()?.preview || props()?.status || props()?.create) && props().back) setShared(props().back, Date.now());
  }

  // The GitHub repos in the sidebar folders on every machine that answers (one that doesn't
  // keeps what it had).
  boardDue(now, cx) {
    const sf = shared("space-folders");
    const text = JSON.stringify(sf?.folders ?? []);
    if (sf && !this.discovering && (now > this.reposAt || text !== this.reposOf)) {
      this.discovering = true;
      this.reposOf = text;
      this.reposAt = now + BOARD_REPOS;
      const on = [null, ...this.machines.filter((m) => m.state === "connected").map((m) => m.name)];
      cx.spawn(async (cx) => {
        for (const m of on) {
          try {
            this.boardRepos[m ?? ""] = await discoverRepos(sf.folders ?? [], m);
          } catch {}
        }
        const all = new Map(Object.values(this.boardRepos).flat().reverse().map(({ repo }) => [repo.toLowerCase(), repo]));
        const list = [...all.values()].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }));
        if (JSON.stringify(list) !== JSON.stringify(shared("board.repos") ?? [])) setShared("board.repos", list);
        this.discovering = false;
        cx.notify();
      });
    }
    if (now > (this.placesAt ?? 0)) {
      this.placesAt = now + 5000;
      this.publishPlaces();
    }
    this.linkAsksDue();
  }

  publishGit(sp, ps) {
    const git = {};
    for (const s of sp) {
      const g = this.git[where(s, ps)];
      if (g) git[s.id] = { machine: s.machine ?? null, top: g.top, branch: g.branch, ahead: g.ahead, behind: g.behind, linked: g.linked, gh: g.gh, base: this.branchPrs[this.branchKeyAt(where(s, ps))]?.base ?? null };
    }
    const text = JSON.stringify(git);
    if (text !== this.gitPublished) {
      this.gitPublished = text;
      setShared("git.spaces", git);
    }
    // For the git bar, which follows the focused terminal: each terminal's place and each place's git.
    const places = {};
    // null: no repo there; missing: not looked at yet.
    for (const k of new Set([...this.idx.terms.values(), ...this.idx.recent])) {
      if (!(k in this.git)) continue;
      const g = this.git[k];
      places[k] = g && { machine: JSON.parse(k)[0], top: g.top, branch: g.branch, ahead: g.ahead, behind: g.behind, linked: g.linked, gh: g.gh, base: this.branchPrs[this.branchKeyAt(k)]?.base ?? null };
    }
    const at = { terms: Object.fromEntries(this.idx.terms), places };
    const atText = JSON.stringify(at);
    if (atText !== this.placesPublished) {
      this.placesPublished = atText;
      setShared("git.places", at);
    }
  }

  // Where each GitHub repo is checked out, by "owner/repo" in lower case: [{ machine, path }],
  // those in the sidebar folders and those the spaces are in.
  publishPlaces() {
    const places = {};
    const add = (repo, machine, path) => {
      const list = (places[repo.toLowerCase()] ??= []);
      if (path && !list.some((p) => p.machine === machine && p.path === path)) list.push({ machine, path });
    };
    for (const [m, found] of Object.entries(this.boardRepos)) for (const { repo, path } of found) add(repo, m || null, path);
    for (const [key, g] of Object.entries(this.git)) if (g?.gh) add(g.gh, JSON.parse(key)[0] ?? null, rootOf(g));
    const text = canon(places);
    if (text !== canon(shared("board.places") ?? {})) setShared("board.places", places);
  }

  // shared("board.link.ask"): [{ url, cwd, machine, known, at }], sessions the board's session
  // picker started. Each is linked to its item, as the link dialog would, once a Claude
  // terminal that wasn't in `known` runs in `cwd`; forgotten after half an hour.
  linkAsksDue() {
    const asks = shared("board.link.ask") ?? [];
    if (!asks.length) return;
    const now = Date.now();
    const live = terminals().filter((t) => t.state === "live" && (t.labels?.["claude.session"] || t.argv?.[0] === "claude"));
    const left = asks.filter((a) => {
      const there = (c) => c && (c === a.cwd || c.startsWith(`${a.cwd}/`));
      const t = live.find((t) => !a.known.includes(t.address) && (split(t.address)[0] ?? null) === (a.machine ?? null) && [t.labels?.["claude.cwd"], t.cwd].some(there));
      if (!t) return now - a.at < 30 * 60000;
      const kept = shared("github.agent-links") ?? {};
      const mine = kept[t.address] ?? [];
      if (!mine.includes(a.url)) setShared("github.agent-links", { ...kept, [t.address]: [...mine, a.url] });
      editLinks({ agent: t.address }, (e) => ({ ...e, links: e.links.includes(a.url) ? e.links : [...e.links, a.url] })).catch(() => null);
      return false;
    });
    if (left.length !== asks.length) setShared("board.link.ask", left);
  }

  // Links the tasks list (mh-sessions) asked ended sessions to forget, in
  // shared("tasks.forget.ask"): [{ id: "<machine>/<session id>", url }].
  forgetDue(cx) {
    const asks = shared("tasks.forget.ask") ?? [];
    if (!asks.length || this.forgetting) return;
    setShared("tasks.forget.ask", []);
    this.forgetting = true;
    cx.spawn(async (cx) => {
      for (const ask of asks) {
        const [on, sid] = split(ask.id);
        try {
          await forgetHistory(on, [sid], ask.url);
        } catch (e) {
          notify({ title: "Couldn't forget the link", body: String(e?.message ?? e), level: "error" });
        }
      }
      this.forgetting = false;
      this.linksAt = 0;
      cx.notify();
    });
  }

  // Each machine's transcripts' links into its mh-tasks, for sessions from before it was
  // kept or outside Herdr: once it's in, then every 15 minutes while the window is in front.
  backfillDue(now, cx) {
    if (this.backfilling) return;
    const due = machines().filter((m) => {
      const at = this.backfilled[m.name ?? ""];
      return m.layout === "ready" && (!at || (window().active && now - at > BACKFILL));
    });
    if (!due.length) return;
    this.backfilling = true;
    cx.spawn(async (cx) => {
      for (const m of due) {
        this.backfilled[m.name ?? ""] = Date.now();
        try {
          const found = await transcriptLinks(m.name ?? null);
          if (found.length) await backfillHistory(m.name ?? null, found);
        } catch {}
      }
      this.backfilling = false;
      this.linksAt = 0;
      cx.notify();
    });
  }

  // Every link mh-tasks' sessions had, on every machine.
  historyLinks() {
    return [...new Set(Object.values(shared("tasks.sessions") ?? {}).flatMap((e) => e.links ?? []))];
  }

  // This machine's live Claude sessions with links, into its mh-tasks: every link each
  // has had, and where and what it is, newer when it gains one or hourly. Not while the
  // link dialog edits, so an unlink isn't put back. Its sessions as they now are.
  async recordHistory(on, mine, before) {
    const now = Math.floor(Date.now() / 1000);
    const as = agents();
    const direct = shared("github")?.shown?.direct ?? {};
    const rows = terminals()
      .filter((t) => t.state === "live" && mine(t.address) && t.labels?.["claude.session"] && direct[t.address]?.length)
      .map((t) => {
        const a = as.find((a) => a.address === t.address);
        return {
          sid: t.labels["claude.session"],
          links: direct[t.address],
          cwd: t.labels["claude.cwd"] ?? "",
          title: t.labels["mh.description"] || a?.title || t.title || a?.tab_name || "",
          space: a ? split(a.space)[1] : "",
          spaceName: a?.space_name ?? "",
          terminal: split(t.address)[1],
        };
      });
    const doc = await updateHistory(on, (doc) => {
      if (edited() !== before) return doc;
      for (const { sid, ...r } of rows) {
        const was = doc.sessions[sid];
        const links = [...new Set([...(was?.links ?? []), ...r.links])];
        const off = (was?.off ?? []).filter((u) => !r.links.includes(u));
        if (was && links.length === was.links.length && off.length === (was.off?.length ?? 0) && now - (was.at ?? 0) < 3600) continue;
        doc.sessions[sid] = { ...r, links, ...(off.length && { off }), at: now };
      }
      return doc;
    });
    return doc.sessions;
  }

  // Folder edits asked for by the menu and the folder dialog (shared("space-folders.ask"))
  // and made here, written to the machines; then every machine's folders read again, now
  // and then and when one comes back.
  foldersDue(now, cx) {
    const asks = shared("space-folders.ask") ?? [];
    if (asks.length) {
      setShared("space-folders.ask", []);
      for (const a of asks) this.ask(a);
    }
    if (this.foldering) return;
    const ready = machines().filter((m) => m.layout === "ready").map((m) => m.name ?? "").sort().join("\0");
    const stale = ready !== this.foldersReady || now - this.foldersAt > (window().active ? 10000 : 60000);
    if (!stale && !this.folderWrites.length) return;
    this.foldersReady = ready;
    this.foldering = true;
    cx.spawn(async (cx) => {
      try {
        while (this.folderWrites.length) await this.writeFolders(this.folderWrites.splice(0));
        await this.syncFolders();
      } catch (e) {
        console.log(`mh-spaces: folders: ${e?.stack ?? e}`);
      } finally {
        this.foldersAt = Date.now();
        this.foldering = false;
      }
      cx.notify();
    });
  }

  ask(a) {
    const st = this.folderState;
    const now = Date.now();
    if (a.op === "save") {
      const id = a.id ?? `f${now.toString(36)}${Math.random().toString(36).slice(2, 6)}`;
      const was = st.folders[id];
      const rec = { name: a.name, color: a.color ?? null, rank: was && !was.gone ? was.rank : nextRank(st), at: now };
      this.change([{ kind: "folder", id, rec }, ...Object.entries(a.paths ?? {}).map(([key, paths]) => ({ kind: "path", key, id, paths: paths ?? [] }))]);
    } else if (a.op === "delete" && st.folders[a.id]) {
      this.change([{ kind: "folder", id: a.id, rec: { ...st.folders[a.id], gone: true, at: now } }]);
    } else if (a.op === "unpin") {
      const [on, bare] = split(a.space);
      this.change([{ kind: "pin", key: on ?? "", bare, folder: null }]);
    }
  }

  // Shown at once, written by foldersDue.
  change(changes) {
    for (const c of changes) applyChange(this.folderState, c);
    this.folderWrites.push(...changes);
  }

  async writeFolders(changes) {
    const ready = new Set(machines().filter((m) => m.layout === "ready").map((m) => m.name ?? ""));
    const by = {};
    for (const c of changes) for (const key of c.kind === "folder" ? ready : [c.key]) (by[key] ??= []).push(c);
    for (const [key, cs] of Object.entries(by)) {
      try {
        if (!ready.has(key)) throw new Error(`${key || "This computer"} isn't connected.`);
        await updateFolders(key || null, (doc) => tidy(cs.reduce(writeChange, doc), this.folderState.folders));
      } catch (e) {
        notify({ title: "Couldn't save the folders", body: String(e?.message ?? e), level: "error" });
      }
    }
  }

  // Every machine's document read and merged; one behind (a folder changed while it was
  // away, one gone, a space missing at two reads in a row) is brought up to date.
  async syncFolders() {
    const docs = {};
    for (const m of machines().filter((m) => m.layout === "ready")) {
      try {
        docs[m.name ?? ""] = await foldersOf(m.name);
      } catch {}
    }
    const state = merge(docs, this.folderState);
    const missing = new Set();
    for (const [key, doc] of Object.entries(docs)) {
      const present = new Set(spaces().filter((s) => (s.machine ?? "") === key).map((s) => split(s.id)[1]));
      const drop = new Set();
      for (const bare of Object.keys(doc.spaces)) {
        if (present.has(bare)) continue;
        const k = `${key}\0${bare}`;
        if (this.folderMissing.has(k)) drop.add(bare);
        else missing.add(k);
      }
      const fix = (d) => tidy(d, state.folders, drop);
      if (canon(fix(JSON.parse(JSON.stringify(doc)))) === canon(doc)) continue;
      try {
        const fresh = await updateFolders(key || null, fix);
        state.paths[key] = fresh.paths;
        state.pins[key] = fresh.spaces;
      } catch {}
    }
    this.folderMissing = missing;
    for (const c of this.folderWrites) applyChange(state, c);
    this.folderState = state;
    const text = JSON.stringify(state);
    if (text !== localStorage.getItem("folders.state")) localStorage.setItem("folders.state", text);
  }

  // What the menu and the folder dialog read: the folders with where they are on each
  // machine, spaces moved by hand, homes and machines.
  publishFolders() {
    const st = this.folderState;
    const keys = ["", ...this.machines.map((m) => m.name)];
    const folders = live(st).map((f) => ({ id: f.id, name: f.name, color: f.color ?? null, paths: Object.fromEntries(keys.map((k) => [k, pathsOn(st, f.id, k, this.homes)]).filter(([, at]) => at)) }));
    const pins = {};
    for (const [key, of] of Object.entries(st.pins)) for (const [bare, id] of Object.entries(of)) if (id === "" || (st.folders[id] && !st.folders[id].gone)) pins[key ? `${key}/${bare}` : bare] = id;
    const value = { folders, pins, homes: this.homes, machines: this.machines.map((m) => ({ name: m.name, state: m.state })) };
    const text = JSON.stringify(value);
    if (text !== this.foldersPublished) {
      this.foldersPublished = text;
      setShared("space-folders", value);
    }
  }

  // A space dropped on a folder ("" for Other). Where its path already takes it, it just
  // follows its path again. A folder with nothing on the space's machine yet (no paths of
  // its own there, no space of it) learns its repo as a path there, for its neighbours
  // too; otherwise the space is pinned there.
  dropSpace(id, folder) {
    track("mh-spaces.sidebar.drop-space", "drag");
    const s = spaces().find((x) => x.id === id);
    const st = this.folderState;
    if (!s || (folder && (!st.folders[folder] || st.folders[folder].gone))) return;
    const key = s.machine ?? "";
    const bare = split(id)[1];
    const ps = panes();
    const g = this.git[where(s, ps)] ?? null;
    const places = [place(s, ps), rootOf(g)];
    const auto = matchOf(st, this.homes, key, places);
    const was = st.pins[key]?.[bare] ?? null;
    const pin = (to) => (to === was ? [] : [{ kind: "pin", key, bare, folder: to }]);
    if (!folder) return this.change(pin(auto ? "" : null));
    if (auto === folder) return this.change(pin(null));
    const path = places[1] ?? places[0];
    const others = [...(this.rowsById?.values() ?? [])].some((r) => r.folder === folder && r.w.id !== id && (r.w.machine ?? "") === key);
    if (ownPaths(st, folder, key).length || others || !path || path === "/" || path === this.homes[key]) return this.change(pin(folder));
    const teach = { kind: "path", key, id: folder, paths: [path] };
    const taught = matchOf(applyChange(JSON.parse(JSON.stringify(st)), teach), this.homes, key, places) === folder;
    this.change([teach, ...pin(taught ? null : folder)]);
    notify({ title: st.folders[folder].name, body: `Spaces in ${tilde(path, this.homes[key])}${key ? ` on ${key}` : ""} go in this folder now.`, level: "info" });
  }

  // A space dropped on row r goes into r's folder.
  files(from, r) {
    const source = this.rowsById?.get(from);
    return Boolean(this.filed && source && !source.ssh && !r.ssh && source.folder !== r.folder);
  }

  // A folder dragged onto another: it goes where that one is.
  reorder(from, to) {
    track("mh-spaces.sidebar.move-folder", "drag");
    const ids = live(this.folderState).map((f) => f.id);
    const i = ids.indexOf(from);
    const j = ids.indexOf(to);
    if (i === -1 || j === -1 || i === j) return;
    const rank = (id) => this.folderState.folders[id].rank ?? 0;
    const rest = ids.filter((id) => id !== from);
    const k = rest.indexOf(to) + (i < j ? 1 : 0);
    const before = k > 0 ? rank(rest[k - 1]) : null;
    const after = k < rest.length ? rank(rest[k]) : null;
    const at = before === null ? after - 1 : after === null ? before + 1 : (before + after) / 2;
    this.change([{ kind: "folder", id: from, rec: { ...this.folderState.folders[from], rank: at, at: Date.now() } }]);
  }

  fold(id) {
    track("mh-spaces.sidebar.fold", "click");
    const now = shared("space-folders.folded") ?? [];
    setShared("space-folders.folded", now.includes(id) ? now.filter((x) => x !== id) : [...now, id]);
  }

  // Where a new space in a folder starts: this computer, else a connected machine it's on.
  newIn(f) {
    const keys = ["", ...this.machines.filter((m) => m.state === "connected").map((m) => m.name)];
    for (const key of keys) {
      const path = pathsOn(this.folderState, f.id, key, this.homes)?.paths[0];
      if (path) return { args: { folder: path, machine: key, argv: ["claude"] }, tip: `New session in ${aliasPath(tilde(path, this.homes[key]), Boolean(shared("mh.hide")))}${key ? ` on ${key}` : ""}` };
    }
    return null;
  }

  // A new session in the shown space's repo (the main checkout, for a worktree too), on its machine.
  newSession() {
    const s = spaces().find((x) => x.active);
    if (!s) return run("space.new", { argv: ["claude"] });
    run("space.new", { folder: rootOf(this.git[where(s, panes())]) ?? s.folder, machine: s.machine ?? "", argv: ["claude"] });
  }

  // Hand-made links from each machine's core into shared("github.links"),
  // shared("github.hidden") and shared("github.agent-links"),
  // where the rows and the dialog read them. A space or agent missing at two syncs in a row on a
  // machine whose layout is in loses its links there; the first time per machine, what
  // this screen kept itself is moved in. Its live Claude sessions' links go in its
  // mh-tasks, and every machine's sessions there into shared("tasks.sessions").
  linksDue(now, cx) {
    // The pass's start time. A pass a mod reload strands never settles: after 2 min, start a new one.
    if (now - this.syncing < 120000 || now - this.linksAt < (window().active ? 10000 : 60000)) return;
    const started = (this.syncing = now);
    this.linksAt = now;
    const before = edited();
    cx.spawn(async (cx) => {
      try {
        const known = machines();
        const names = new Set(known.map((m) => m.name ?? null));
        const cache = { "github.links": {}, "github.hidden": {}, "github.agent-links": {} };
        for (const [key, into] of Object.entries(cache))
          for (const [id, urls] of Object.entries(shared(key) ?? {})) if (urls?.length && names.has(machineOf(id))) into[id] = urls;
        const tasks = Object.fromEntries(Object.entries(shared("tasks.sessions") ?? {}).filter(([id]) => names.has(machineOf(id))));
        const moved = new Set(shared("github.links.moved") ?? []);
        const missing = new Set(), prev = this.missing;
        for (const m of known.filter((m) => m.layout === "ready")) {
          const on = m.name ?? null;
          const mine = (id) => machineOf(id) === on;
          const full = (bare) => (on ? `${on}/${bare}` : bare);
          const live = {
            spaces: new Set(spaces().filter((s) => (s.machine ?? null) === on).map((s) => split(s.id)[1])),
            agents: new Set(terminals().filter((t) => t.state === "live" && mine(t.address)).map((t) => split(t.address)[1])),
          };
          const move = !moved.has(on ?? "");
          try {
            const doc = await updateLinks(on, (doc) => {
              if (move) {
                const ids = new Set([...Object.keys(cache["github.links"]), ...Object.keys(cache["github.hidden"])].filter(mine));
                for (const id of ids) {
                  const bare = split(id)[1];
                  const join = (key, field) => [...new Set([...(doc.spaces[bare]?.[field] ?? []), ...(cache[key][id] ?? [])])];
                  doc.spaces[bare] = { links: join("github.links", "links"), hidden: join("github.hidden", "hidden") };
                }
              }
              for (const kind of ["spaces", "agents"]) {
                for (const bare of Object.keys(doc[kind])) {
                  if (live[kind].has(bare)) continue;
                  const k = `${kind}\0${on ?? ""}\0${bare}`;
                  if (prev.has(k)) delete doc[kind][bare];
                  else missing.add(k);
                }
              }
              return doc;
            });
            for (const into of Object.values(cache)) for (const id of Object.keys(into)) if (mine(id)) delete into[id];
            for (const [bare, e] of Object.entries(doc.spaces)) {
              if (e.links?.length) cache["github.links"][full(bare)] = e.links;
              if (e.hidden?.length) cache["github.hidden"][full(bare)] = e.hidden;
            }
            for (const [bare, e] of Object.entries(doc.agents)) if (e.links?.length) cache["github.agent-links"][full(bare)] = e.links;
            moved.add(on ?? "");
          } catch {}
          try {
            const sessions = await this.recordHistory(on, mine, before);
            for (const id of Object.keys(tasks)) if (mine(id)) delete tasks[id];
            for (const [sid, e] of Object.entries(sessions)) tasks[full(sid)] = { ...e, machine: on };
          } catch {}
        }
        // A pass the 2 min fallback replaced writes nothing: the newer one's result wins.
        if (this.syncing !== started) return;
        this.missing = missing;
        if (edited() === before) {
          for (const [key, value] of Object.entries(cache)) if (JSON.stringify(value) !== JSON.stringify(shared(key) ?? {})) setShared(key, value);
          if (moved.size !== (shared("github.links.moved") ?? []).length) setShared("github.links.moved", [...moved]);
          if (canon(tasks) !== canon(shared("tasks.sessions") ?? {})) setShared("tasks.sessions", tasks);
        } else this.linksAt = 0;
      } catch (e) {
        console.log(`mh-spaces: links: ${e?.stack ?? e}`);
      } finally {
        if (this.syncing === started) this.syncing = 0;
      }
      cx.notify();
    });
  }

  // Claude sessions to read for PR links: new ones, and those whose turn just ended.
  claudeDue(cx) {
    const seen = {};
    for (const t of terminals()) {
      const sid = t.state === "live" && t.labels?.["claude.session"];
      if (!sid) continue;
      const working = t.status === "working";
      const was = this.claude[t.address];
      seen[t.address] = { sid, working };
      if (!was || was.sid !== sid || (was.working && !working)) this.scanQueue.add(t.address);
    }
    this.claude = seen;
    const gone = Object.keys(this.agentLinks).filter((address) => !seen[address]);
    for (const address of gone) delete this.agentLinks[address];
    if (gone.length) cx.notify();
    if (!this.scanQueue.size || this.scanning) return;
    this.scanning = true;
    cx.spawn(async (cx) => {
      while (this.scanQueue.size) {
        const [address] = this.scanQueue;
        this.scanQueue.delete(address);
        const c = this.claude[address];
        if (!c) continue;
        try {
          const urls = await scanAgent(c.sid, machineOf(address));
          if (urls.length) this.agentLinks[address] = urls;
          else delete this.agentLinks[address];
          for (const url of urls) this.stale.add(url);
        } catch {}
      }
      this.scanning = false;
      cx.notify();
    });
  }

  // The GitHub repo and branch a space's PR would be on: "owner/repo\0branch".
  branchKeyAt(place) {
    const g = place && this.git[place];
    const branch = g?.gh && branchName(g.branch);
    return branch ? `${g.gh}\0${branch}` : null;
  }
  // Every branch a space's places are on, where() first. owned: not the focused terminal's,
  // which says nothing about what the space works on.
  branchKeys(id, owned = false) {
    return [...new Set((this.idx[owned ? "owned" : "spaces"].get(id) ?? []).map((k) => this.branchKeyAt(k)).filter(Boolean))];
  }

  // The place index for this pass, plus the last focused places: their git is kept, so
  // going back to a tab shows its branch at once.
  reindex(sp, ps) {
    this.idx = indexPlaces(sp, ps);
    const here = this.idx.terms.get(this.idx.focused?.terminal);
    if (here) this.recent = [here, ...(this.recent ?? []).filter((k) => k !== here)].slice(0, RECENT);
    this.idx.recent = this.recent ?? [];
  }

  // What the other mods read: every linked item's state, agents' PRs, spaces' branch
  // PRs and the PRs with unread news. Written only when it changed.
  publish(sp, ps) {
    const kept = shared("github.links") ?? {};
    const hidden = shared("github.hidden") ?? {};
    const agentKept = shared("github.agent-links") ?? {};
    const idx = this.idx;
    const as = idx.as;
    // An SSH space's Claude starts in a local folder (mh-ssh's `folder`) but works on the host: that folder's
    // branch and its PR are not the space's, and it does not share the checkout with the spaces that work there.
    const ssh = this.sshHost;
    const count = {};
    for (const s of sp) if (!ssh.has(s.id)) for (const k of this.branchKeys(s.id, true)) count[k] = (count[k] ?? 0) + 1;
    // Spaces that share a checkout share its branch, which says nothing about which of them works on its PR.
    const places = {}; // place -> its branch's PR, for the git bar and each agent
    for (const ks of idx.spaces.values()) for (const p of ks) {
      const k = this.branchKeyAt(p);
      if (k && count[k] === 1 && this.branchPrs[k]?.url) places[p] = this.branchPrs[k].url;
    }
    const branches = {}; // space -> its where()'s branch PR
    for (const [id, p] of idx.main) if (places[p] && !ssh.has(id)) branches[id] = places[p];
    const spaceBranches = Object.fromEntries([...idx.owned].map(([id, ks]) => [id, ssh.has(id) ? [] : ks.map((p) => places[p]).filter(Boolean)]));
    // Kept whatever the Links tab says, so turning something back on shows it at once.
    const direct = [...Object.values(kept).flat(), ...Object.values(agentKept).flat(), ...Object.values(this.agentLinks).flat(), ...Object.values(spaceBranches).flat(), ...this.historyLinks()];
    const used = new Set(expand([...new Set(direct)], this.items).map((e) => e.url));
    for (const u of Object.keys(this.items)) if (!used.has(u)) delete this.items[u];
    // Each space's links: by hand on it and on its agents, then its branch's PR and its
    // Claude sessions', less those hidden, then what they bring along.
    const cfg = { related: shared("mh-links")?.related ?? true };
    const mineOf = (own, auto, off) => [...new Set([...own, ...auto.filter((u) => u && !off.has(u))])];
    const shownOf = (own, auto, off) => {
      const mine = mineOf(own, auto, off);
      return expand(mine, this.items, cfg).map((e) => e.url).filter((u) => mine.includes(u) || !off.has(u));
    };
    this.links = new Map(sp.map((s) => {
      const mates = as.filter((a) => a.space === s.id);
      const own = [...(kept[s.id] ?? []), ...mates.flatMap((a) => agentKept[a.address] ?? [])];
      const auto = [...spaceBranches[s.id], ...mates.flatMap((a) => this.agentLinks[a.address] ?? [])];
      return [s.id, shownOf(own, auto, new Set(hidden[s.id] ?? []))];
    }));
    const unexpanded = {}; // terminal -> its links before what they bring along, for mh-tasks
    for (const a of as) {
      const own = [...(agentKept[a.address] ?? []), ...(kept[a.space] ?? [])];
      // Its own checkout's PR: a worktree's agent is not working on the space's branch.
      const auto = [...(this.agentLinks[a.address] ?? []), ssh.has(a.space) ? null : (places[idx.terms.get(a.address)] ?? null)];
      const mine = mineOf(own, auto, new Set(hidden[a.space] ?? []));
      if (mine.length) unexpanded[a.address] = mine;
    }
    const unread = Object.fromEntries(Object.entries(this.unread).filter(([k, u]) => !(this.dismissed[k] >= u.at)));
    this.unreadShown = unread;
    const gh = { items: this.items, agents: this.agentLinks, branches, places, ssh: [...ssh.keys()], shown: { direct: unexpanded, spaces: Object.fromEntries(this.links) }, unread };
    const text = JSON.stringify(gh);
    if (text !== this.published) {
      this.published = text;
      setShared("github", gh);
    }
  }

  // Places whose git could have changed: new ones (a new space, a cd), where a
  // command or an agent's turn just ended (a checkout, a commit, edits), those on
  // a machine that is back, and repos in view whose fallback is due.
  due(now, sp, ps) {
    // Moved there: what it knew of that place may be old.
    const idx = this.idx;
    const at = Object.fromEntries(idx.main);
    const keys = new Set([...idx.spaces.values(), idx.recent].flat().filter((k) => JSON.parse(k)[1]));
    for (const k of Object.keys(this.git)) if (!keys.has(k)) {
      delete this.git[k];
      delete this.checked[k];
      this.unsure.delete(k);
    }
    const due = new Set([...keys].filter((k) => !(k in this.git)));
    for (const [id, k] of Object.entries(at)) if (this.at[id] && this.at[id] !== k && keys.has(k)) due.add(k);
    this.at = at;
    const spaceOf = {};
    for (const s of sp) for (const t of s.tabs ?? []) spaceOf[t.id] = s;
    const busy = {};
    for (const p of ps) {
      if (!p.terminal || !spaceOf[p.tab]) continue;
      busy[p.pane] = p.status === "working" || !(p.program?.shell || p.program?.agent);
      if (this.busy[p.pane] && !busy[p.pane]) sameRepo(this, at[spaceOf[p.tab].id], keys).forEach((k) => due.add(k));
    }
    this.busy = busy;
    for (const m of machines()) {
      const ready = m.layout === "ready";
      if (ready && this.ready[m.name] === false) for (const k of keys) if (JSON.parse(k)[0] === m.name) due.add(k);
      this.ready[m.name] = ready;
    }
    if (window().active) {
      const shown = new Set(sp.filter((s) => !this.hidden.has(s.id)).flatMap((s) => idx.spaces.get(s.id)));
      for (const k of keys) {
        const asks = this.git[k] || this.unsure.has(k);
        if (asks && shown.has(k) && now - (this.checked[k] ?? 0) > FALLBACK) due.add(k);
      }
    }
    return due;
  }

  // Port chips: what listens under each local terminal (ports.js), by space.
  // Subagents: their own description (the hook's can be another agent's) and their worktree's branch.
  // The meta file is read once; the branch until the agent has named it (it starts on Claude Code's own name).
  refreshSubs(cx) {
    const local = [...(this.running?.entries() ?? [])].filter(([address]) => !address.includes("/")).map(([, list]) => list);
    const files = new Set(local.flatMap((list) => list.filter((it) => it.kind === "agent" && metaPath(it.file)).map((it) => it.file)));
    for (const file of this.subs.keys()) if (!files.has(file)) this.subs.delete(file);
    // Workflow runs: their journal every pass (agents, phase), parsed when it changed; their script's phases once.
    const runs = new Map(local.flatMap((list) => grouped(list)).filter((g) => g.kind === "workflow" && g.file).map((g) => [g.file, g.script]));
    for (const file of this.flows.keys()) if (!runs.has(file)) this.flows.delete(file);
    if ((!files.size && !runs.size) || this.subbing) return;
    this.subbing = true;
    cx.spawn(async (cx) => {
      try {
        let changed = false;
        await Promise.all([...runs].map(async ([file, script]) => {
          const was = this.flows.get(file);
          const text = await readTextFile(file).catch(() => null);
          // The script is read once it is known (the run's entry can come after its agents'); a failed read again.
          const fresh = script && was?.script !== script;
          if (was && text === was.text && !fresh) return;
          const source = fresh ? await readTextFile(script).catch(() => null) : null;
          const phases = fresh ? phasesOf(source) : was?.phases ?? [];
          this.flows.set(file, { text, journal: journalOf(text), phases, script: fresh && source === null ? null : script || was?.script });
          changed = true;
        }));
        await Promise.all([...files].map(async (file) => {
          let sub = this.subs.get(file);
          if (!sub) {
            const text = await readTextFile(metaPath(file)).catch(() => null);
            // Not there yet, or caught half written: again on the next pass.
            const meta = text === null ? null : metaOf(text);
            if (!meta) return;
            this.subs.set(file, sub = { ...meta, branch: null, asked: 0 });
            changed = true;
          }
          // The agent names its branch once: a process every pass for the first minute, then every eighth
          // pass (one that keeps Claude Code's own name is still asked, but rarely), and none once it is named.
          if (!sub.worktree || namedBranch(sub.branch)) return;
          if (sub.asked++ >= 15 && sub.asked % 8) return;
          const r = await exec("git", ["symbolic-ref", "--short", "-q", "HEAD"], { cwd: sub.worktree, timeout: 3000 }).catch(() => null);
          const branch = r?.stdout?.trim() || null;
          if (branch !== sub.branch) { sub.branch = branch; changed = true; }
        }));
        if (changed) cx.notify();
      } finally {
        this.subbing = false;
      }
    });
  }

  refreshPorts(cx) {
    if (checking() || this.porting) return;
    this.porting = true;
    cx.spawn(async (cx) => {
      try {
        // Also which SSH spaces are connected: mh-ssh's control master answers on its socket (asked locally, no network).
        const all = terminals();
        const hosts = [...new Set(all.filter((k) => !k.address.includes("/")).map((k) => k.labels?.["mh.ssh"]).filter(Boolean))].sort();
        // Its own exec and limit: a master that does not answer must not cost the ports their result. null: no answer.
        const [r, up] = await Promise.all([
          exec("sh", ["-c", "lsof -iTCP -sTCP:LISTEN -P -n -Fpn 2>/dev/null; echo ---; ps -axo pid=,ppid="], { timeout: 8000 }),
          exec("sh", ["-c", 'for h in "$@"; do (ssh -S "$HOME/.ssh/mh-$h.sock" -O check -- "$h" </dev/null >/dev/null 2>&1 && echo "$h") & done; wait', "sh", ...hosts], { timeout: 4000 }).then((x) => x.stdout.split("\n"), () => null),
        ]);
        const [lsof, ps = ""] = r.stdout.split("\n---\n");
        const sshUp = up ? new Map(hosts.map((h) => [h, up.includes(h)])) : this.sshUp;
        const sshChanged = JSON.stringify([...(sshUp ?? [])]) !== JSON.stringify([...(this.sshUp ?? [])]);
        this.sshUp = sshUp;
        const local = all.filter((t) => t.state === "live" && !t.address.includes("/"));
        const by = portsByTerminal(parseLsof(lsof), parsePs(ps), local);
        const ports = new Map();
        for (const t of local) if (by.has(t.address)) {
          const space = spaceOfTerminal(t);
          if (space) ports.set(space, [...new Set([...(ports.get(space) ?? []), ...by.get(t.address)])].sort((a, b) => a - b));
        }
        const changed = JSON.stringify([...ports]) !== JSON.stringify([...this.ports]);
        this.ports = ports;
        if (changed || sshChanged) cx.notify();
      } catch {}
      this.porting = false;
    });
  }

  refreshMachines(cx) {
    cx.spawn(async cx => {
      try { const r = await hc(["machine", "ls", "--json"]); if (r.code === 0) this.machines = (JSON.parse(r.stdout).machines ?? []).filter((m) => !m.temporary); } catch {}
      // Homes, for folders on one machine at the same place under another's home.
      for (const m of this.machines.filter((m) => m.state === "connected" && !this.homes[m.name])) {
        const r = await exec("printenv", ["HOME"], { on: m.name }).catch(() => null);
        if (r?.code !== 0 || !r.stdout.trim()) continue;
        this.homes[m.name] = r.stdout.trim();
        localStorage.setItem("folders.homes", JSON.stringify(this.homes));
      }
      cx.notify();
    });
  }

  rebuilt(machine) {
    return machine?.state === "unreachable" && /^a different core answers there \("[^"]+"\)$/.test(machine.why ?? "");
  }

  reconnect(machine, cx) {
    track("mh-spaces.sidebar.reconnect", "click");
    const name = machine.name;
    if (this.reconnecting[name]?.busy) return;
    const state = this.reconnecting[name] ??= { machine, removed: false };
    state.busy = true;
    state.error = null;
    localStorage.setItem("machines.reconnecting", JSON.stringify(this.reconnecting));
    cx.notify();
    cx.spawn(async cx => {
      try {
        const ask = async args => {
          const r = await hc([...args, "--json"]);
          if (r.code !== 0) {
            let error;
            try { error = JSON.parse(r.stdout || r.stderr).error?.message; } catch {}
            throw new Error(error || r.stderr || r.stdout || "Couldn't connect.");
          }
        };
        if (!state.removed) {
          await ask(["machine", "rm", name]);
          state.removed = true;
          localStorage.setItem("machines.reconnecting", JSON.stringify(this.reconnecting));
        }
        const args = ["machine", "add"];
        if (machine.via) args.push("--via", machine.target);
        else args.push(machine.target);
        args.push("--name", name);
        if (machine.session) args.push("--session", machine.session);
        if (machine.temporary) args.push("--temp");
        await ask(args);
        delete this.reconnecting[name];
      } catch (e) {
        state.error = String(e.message ?? e);
        state.busy = false;
      }
      localStorage.setItem("machines.reconnecting", JSON.stringify(this.reconnecting));
      this.refreshMachines(cx);
      cx.notify();
    });
  }

  menu(w) {
    track("mh-spaces.sidebar.menu", "click");
    // A popup is as tall as its items; height is only the most.
    openOverlay({ mod: "mh-menu", kind: "popup", width: 220, height: 380, props: { tab: "space", target: { id: w.id } } });
  }

  // Where each space goes: SSH (mh-ssh labels its ssh terminal), a folder
  // (by hand, else by path), or Other.
  tree(sp, ps) {
    const st = this.folderState;
    const list = live(st);
    const inside = new Map(list.map((f) => [f.id, []]));
    const other = [];
    const ssh = [];
    sp.forEach((w) => {
      const g = this.git[where(w, ps)] ?? null;
      const r = { w, g, folder: null };
      if (!w.machine && this.sshHost.has(w.id)) return ssh.push({ ...r, ssh: this.sshHost.get(w.id) }); // ssh: its host
      r.folder = folderOf(st, this.homes, w.machine ?? "", split(w.id)[1], [place(w, ps), rootOf(g)]);
      const bucket = inside.get(r.folder);
      if (!bucket) r.folder = null;
      (bucket ?? other).push(r);
    });
    const recent = (a, b) => activity(b.w) - activity(a.w);
    for (const members of [...inside.values(), other, ssh]) members.sort(recent);
    return { list, inside, other, ssh };
  }

  // Folders, each with its spaces (folded: only the shown one), then Other, SSH and machines
  // that need you. Publishes the order next/prev and ctrl-1..9 go by
  // (shared("spaces.order")) and every space in list order with the folder it is under
  // (shared("spaces.groups"): id -> folder id, "other" or "ssh").
  grouped(t, collapsed, ts) {
    const sp = spaces();
    const ps = panes();
    claudeCwd.clear();
    for (const k of ts) if (k.labels?.["claude.cwd"]) claudeCwd.set(k.address, k.labels["claude.cwd"]);
    const tree = this.tree(sp, ps);
    this.rowsById = new Map([...tree.inside.values(), tree.other, tree.ssh].flat().map((r) => [r.w.id, r]));
    this.filed = tree.list.length > 0;
    this.agentsOf = new Map();
    // A title a skill gave the session (hc label <terminal> mh.description=<title>).
    this.titles = new Map(ts.filter((k) => k.labels?.["mh.description"]?.trim()).map((k) => [k.address, k.labels["mh.description"].trim()]));
    // Claude Code's subagents and background shells, which have no terminal of their own (hooks/herdr-activity.sh sets claude.running).
    this.running = new Map(ts.filter((k) => k.labels?.["claude.running"]).map((k) => [k.address, parsedRunning(k.labels["claude.running"])]));
    this.labels = new Map(ts.map((k) => [k.address, k.labels ?? {}]));
    this.fg = new Map(ts.map((k) => [k.address, k.foreground])); // terminal -> the program in front: { argv, cwd, name, pid }
    // What each agent says it waits on or did (its own report), for the line under its row.
    this.recaps = new Map(ts.map((k) => [k.address, recapOf(k.report, k.status)]).filter(([, text]) => text));
    this.unreadIds = new Set((shared("mh.unread") ?? []).map((e) => e.space));
    this.hide = Boolean(shared("mh.hide")); // screen-share mode: alias.js
    // A Claude waiting idle on its workflow counts as working everywhere (withFlows).
    this.agents = withFlows(agents(), ts);
    for (const a of this.agents) this.agentsOf.set(a.space, [...(this.agentsOf.get(a.space) ?? []), a]);
    // The terminal a space with no agent shows in its row: the first that runs a program, else its first shell.
    const tabSpace = new Map(sp.flatMap((s) => (s.tabs ?? []).map((tb) => [tb.id, s.id])));
    this.termOf = new Map();
    for (const p of ps) {
      const id = p.terminal && tabSpace.get(p.tab);
      if (id && (!this.termOf.has(id) || (this.termOf.get(id).program?.shell && !p.program?.shell))) this.termOf.set(id, p);
    }
    const folded = new Set(shared("space-folders.folded") ?? []);
    const out = [];
    const order = [];
    const groups = {};
    const hidden = new Set();
    // A space is a row: in its folder's card (group()) or, with no agent, on a line of its own. Only a space with an
    // agent and no folders at all is a card itself. Under the row, with two or more agents, a row per agent, then
    // its running subagents and shells, on tree lines.
    const now = Date.now();
    const tileX = pref("icon") !== "hidden" ? 26 : 0; // the letter tile (18) and its gap (8)
    const draw = (r) => {
      if (collapsed) return [this.compact(r, t)];
      const mine = this.agentsOf.get(r.w.id) ?? [];
      const kids = [...(mine.length > 1 ? mine.map((a) => [this.agentRow(a, t, now), 26]) : []), ...this.runningRows(r, t)];
      const el = r.boxed ? v_flex() : !mine.length ? v_flex().px(3) : card(null, r.w.active, t).mt(6);
      return [this.dropZone(el.id(`space-card-frame-${r.w.id}`), r).rounded(10).flex_none()
        .child(this.row(r, t, now))
        .children(kids.map(([el, h, tick], i) => treeRow(el, h, i === kids.length - 1, r.treeLine ?? t.input, tileX, tick)))];
    };
    // Where the active space's row lands among the list's children: it scrolls by them.
    this.activeAt = -1;
    // busy: an agent of its is doing something (or waits on its workflow: withFlows).
    // calm: idle, read and not shown; such a row is drawn dimmer (row()).
    const busy = (r) => (this.agentsOf.get(r.w.id) ?? []).some((a) => a.status !== "idle");
    const calm = (r) => !r.w.active && !this.unreadIds.has(r.w.id) && !busy(r);
    const drawnIds = new Set();
    const rows = (all, shut, into = out) => {
      // Spaces with no agent go last in their group.
      const plain = (r) => !this.agentsOf.get(r.w.id)?.length;
      const members = [...all.filter((r) => !plain(r)), ...all.filter(plain)];
      let hit = false; // the shown space is drawn in this group
      for (const r of members) {
        Object.assign(r, { calm: calm(r), boxed: into !== out });
        groups[r.w.id] = r.ssh ? "ssh" : (r.folder ?? "other");
        if (shut && !r.w.active) {
          hidden.add(r.w.id);
          continue;
        }
        r.n = order.push(r.w.id);
        drawnIds.add(r.w.id);
        if (r.w.active && into === out) this.activeAt = out.length;
        if (r.w.active) hit = true;
        into.push(...draw(r));
      }
      return hit;
    };
    // A folder: one card in its color, its header and its spaces as rows in it. [the card, has the shown space]
    const group = (head, members, shut, color) => {
      const box = [head];
      const hit = rows(members, shut, box);
      return [card(color, hit, t).children(box), hit];
    };
    // A folder in the list: a line on the rail, else its card.
    const section = (id, name, line, head, members, color) => {
      const shut = folded.has(id);
      if (collapsed) {
        out.push(this.railHead(id, name, line, shut, members, t));
        rows(members, shut);
        return;
      }
      const [el, hit] = group(head(shut), members, shut, color);
      if (hit) this.activeAt = out.length;
      out.push(el.id(`folder-card-${id}`).mt(6));
    };
    for (const f of tree.list) {
      const members = tree.inside.get(f.id);
      const color = f.color ? fillOf(f.color, t, darkOf(t)) : t.dim;
      const treeLine = mix(color, t.chrome);
      for (const r of members) Object.assign(r, { line: color, treeLine, folderName: f.name });
      section(f.id, f.name, color, (shut) => this.folderHead(f, color, members, shut, t, tree.list), members, f.color ? color : null);
    }
    const dragging = this.pressed !== null && Boolean(this.rowsById.get(this.pressed)?.folder);
    if (this.filed && (tree.other.length || dragging)) section("other", "Other", t.border, (shut) => this.otherHead(tree.other, shut, t), tree.other, null);
    else rows(tree.other, false);
    // SSH spaces: one card pinned under the list (render()), in the list only on the rail. The section has one color.
    this.pinned = null;
    if (tree.ssh.length) {
      const color = fillOf("ansi6", t, darkOf(t));
      const shut = folded.has("ssh");
      for (const r of tree.ssh) Object.assign(r, { line: color, treeLine: mix(color, t.chrome) });
      if (collapsed) {
        out.push(this.railHead("ssh", "SSH", color, shut, tree.ssh, t));
        rows(tree.ssh, shut);
      } else this.pinned = group(this.sshHead(tree.ssh, shut, t, color), tree.ssh, shut, color)[0];
    }
    if (!sp.length) out.push(machines().find((m) => m.name === null)?.layout === "loading" ? this.loadingRow(t, collapsed) : this.emptyRow(t, collapsed));
    out.push(...this.machineRows(t, collapsed));
    this.hidden = hidden;
    // A row that went away under the pointer (folded, closed, the rail) never says "left": its card would stay open.
    if (this.card && !drawnIds.has(this.card)) this.card = null;
    for (const k of this.cardOver) if (!drawnIds.has(k.slice(k.indexOf(":") + 1))) this.cardOver.delete(k);
    for (const [key, value] of [["spaces.order", order], ["spaces.groups", groups]]) if (JSON.stringify(value) !== JSON.stringify(shared(key))) setShared(key, value);
    return out;
  }

  endDrag() {
    this.pressed = this.over = this.overFolder = this.moving = this.overMove = null;
  }

  // A header under a dragged space (it would go in there) or a dragged folder.
  overHead(id, cx) {
    let changed = false;
    if (this.pressed !== null && !this.rowsById?.get(this.pressed)?.ssh && (this.overFolder !== id || this.over !== null)) {
      this.overFolder = id;
      this.over = null;
      changed = true;
    }
    if (this.moving && this.moving !== "other" && id !== "other" && this.overMove !== id) {
      this.overMove = id;
      changed = true;
    }
    if (changed) cx.notify();
  }

  // Released on a header: a space goes in, a folder goes there, a click folds.
  upOnHead(id, cx) {
    const { pressed, moving, overMove } = this;
    this.endDrag();
    if (pressed !== null) { if (!this.rowsById?.get(pressed)?.ssh) this.dropSpace(pressed, id === "other" ? "" : id); }
    else if (moving === id) this.fold(id);
    else if (moving && moving !== "other" && id !== "other" && overMove === id) this.reorder(moving, id);
    cx.notify();
  }

  folderHead(f, color, members, folded, t, list) {
    const top = urgent(members);
    const moving = this.moving && this.moving !== "other" ? this.moving : null;
    const from = list.findIndex((x) => x.id === moving);
    const to = list.findIndex((x) => x.id === f.id);
    const add = this.hoverHead === f.id ? this.newIn(f) : null;
    return h_flex().id(`folder-${f.id}`).relative().h(26).flex_none().px(8).gap(7).items_center().rounded(6)
      .text_size(12).text_color(t.muted).cursor_pointer().hover((st) => st.bg(t.hover).text_color(t.foreground))
      .when(this.pressed !== null && this.overFolder === f.id, (el) => el.bg(t.selected).text_color(t.foreground))
      .when(moving === f.id && this.overMove !== f.id, (el) => el.opacity(0.5))
      .when(Boolean(moving) && moving !== f.id && this.overMove === f.id, (el) => el.child(div().absolute().left(0).right(0).h(2).bg(t.accent)
        .when(from < to, (line) => line.bottom(0))
        .when(from > to, (line) => line.top(0))))
      .on_hover((hovered, cx) => {
        const next = hovered ? f.id : this.hoverHead === f.id ? null : this.hoverHead;
        if (next !== this.hoverHead) {
          this.hoverHead = next;
          cx.notify();
        }
      })
      .on_mouse_down("left", () => { this.moving = f.id; this.overMove = f.id; })
      .on_mouse_down("right", () => openOverlay({ mod: "mh-menu", kind: "popup", width: 240, height: 260, props: { tab: "folder", target: { id: f.id } } }))
      .on_mouse_move((_e, cx) => this.overHead(f.id, cx))
      .on_mouse_up("left", (_e, cx) => this.upOnHead(f.id, cx))
      .child(svg("mods/workspace-chrome/folder.svg").size(12).flex_none().text_color(color))
      .child(div().flex_1().min_w(0).truncate().child(alias(f.name, this.hide)))
      .when(Boolean(add), (el) => el.child(div().id(`folder-add-${f.id}`).flex_none().px(4).rounded(6).tooltip(add.tip)
        .hover((st) => st.bg(t.selected).text_color(t.foreground))
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .on_click((_e, cx) => { cx.stop_propagation(); track("mh-spaces.sidebar.folder-new", "click"); run("space.new", add.args); })
        .child("+")))
      .child(count(members, t))
      .child(chevron(folded, top, t));
  }

  // Spaces in no folder; spaces dragged onto it leave theirs.
  otherHead(members, folded, t) {
    const top = urgent(members);
    return h_flex().id("other-head").h(26).flex_none().px(8).gap(7).items_center().rounded(6)
      .text_size(12).text_color(t.muted).cursor_pointer().hover((st) => st.bg(t.hover).text_color(t.foreground))
      .when(this.pressed !== null && this.overFolder === "other", (el) => el.bg(t.selected).text_color(t.foreground))
      .on_mouse_down("left", () => { this.moving = "other"; })
      .on_mouse_move((_e, cx) => this.overHead("other", cx))
      .on_mouse_up("left", (_e, cx) => this.upOnHead("other", cx))
      .child(div().flex_1().child("Other"))
      .child(count(members, t))
      .child(chevron(folded, top, t));
  }

  // Spaces mh-ssh opened (ctrl-a s): click folds.
  sshHead(members, folded, t, color) {
    const top = urgent(members);
    return h_flex().id("ssh-head").h(26).flex_none().px(8).gap(7).items_center().rounded(6)
      .text_size(11).font_semibold().text_color(t.dim).cursor_pointer().hover((st) => st.bg(t.hover).text_color(t.foreground))
      .on_click(() => this.fold("ssh"))
      .child(svg("mods/workspace-chrome/server.svg").size(12).flex_none().text_color(color))
      .child(div().flex_1().child("SSH"))
      .child(count(members, t))
      .child(chevron(folded, top, t));
  }

  // A folder on the rail: a line (thicker folded) that folds it.
  railHead(id, name, color, folded, members, t) {
    const top = urgent(members);
    return railCell(h_flex().id(`rail-${id}`).w(RAIL_CELL).h(12).mt(4).px(6).items_center().rounded(6).cursor_pointer()
      .hover((st) => st.bg(t.hover))
      .tooltip(`${alias(name, this.hide && !["Other", "SSH"].includes(name))} · ${members.length}`)
      .on_click(() => this.fold(id))
      .child(div().flex_1().h(folded ? 3 : 1).rounded(1).bg(folded && top ? t[top] : color)));
  }

  loadingRow(t, collapsed) {
    return h_flex().id("spaces-loading").h(28).flex_none().px(collapsed ? 0 : 8).items_center().when(collapsed, (el) => el.justify_center())
      .text_size(12).text_color(t.dim).child(collapsed ? "…" : "Loading…");
  }

  emptyRow(t, collapsed) {
    const el = h_flex().id("spaces-new").h(28).flex_none().px(collapsed ? 0 : 8).gap(7).items_center().rounded(6)
      .text_size(12).text_color(t.dim).hover((st) => st.bg(t.hover).text_color(t.foreground))
      .on_click(() => { track("mh-spaces.sidebar.empty-new", "click"); run("space.new", { machine: "" }); })
      .when(collapsed, (el) => el.w(RAIL_CELL).justify_center().tooltip("New space")
        .child(button(h_flex(), t, false).size(18).items_center().justify_center()
          .child(svg("mods/workspace-chrome/plus.svg").size(10))))
      .when(!collapsed, (el) => el.child(svg("mods/workspace-chrome/plus.svg").size(12)).child("New space"));
    return collapsed ? railCell(el) : el;
  }

  // A row per machine that needs you: asleep, a login, rebuilt or loading.
  machineRows(t, collapsed) {
    const names = [...new Set([...spaces().map((s) => s.machine).filter(Boolean), ...this.machines.map((m) => m.name), ...Object.keys(this.reconnecting)])].sort();
    return names.flatMap((m) => {
      const repair = this.reconnecting[m];
      const machine = this.machines.find((k) => k.name === m) ?? repair?.machine;
      const layout = machines().find((k) => k.name === m)?.layout;
      const connected = machine?.state === "connected";
      const rebuilt = this.rebuilt(machine) || !!repair;
      const loading = connected && (!layout || layout === "loading");
      if (connected && !rebuilt && layout === "ready") return [];
      const login = machine?.state === "needs_login" ? `hc machine login ${m}` : null;
      const state = loading ? "loading…" : connected ? "unavailable" : (machine?.state ?? "asleep").replace(/_/g, " ");
      const icon = svg("mods/workspace-chrome/server.svg").size(13).flex_none();
      const badge = div().absolute().right(-3).bottom(-2).size(6).rounded(1).border_1().border_color(t.chrome).bg(connected ? t.ansi2 : t.dim);
      const head = h_flex().id(`machine-${m}`).h(26).mt(6).flex_none().px(collapsed ? 0 : 8).gap(7).items_center().rounded(6).text_size(11).font_semibold().text_color(t.dim)
        .when(!rebuilt && !loading, (el) => el.cursor_pointer().hover((st) => st.bg(t.hover)).on_click(() => { track("mh-spaces.sidebar.machines", "click"); run("app.settings", { section: "machines" }); }))
        .when(collapsed, (el) => el.w(RAIL_CELL).justify_center().tooltip(login ? `${m} needs a login: run ${login}. Click for Settings.` : `${m} · ${rebuilt ? "rebuilt" : state}`)
          .child(div().relative().flex_none().child(icon).child(badge)))
        .when(!collapsed, (el) => el.child(icon).child(div().flex_1().truncate().child(m.toUpperCase()))
          .when(!rebuilt && !login, (el) => el.child(div().flex_none().child(state)))
          .when(rebuilt, (el) => el.child(h_flex().flex_none().gap(3).items_center()
            .child(div().max_w(140).truncate().child(repair?.error || "rebuilt ·"))
            .child(div().id(`machine-connect-${m}`).text_color(repair?.error ? t.blocked : t.muted)
              .hover((st) => st.text_color(t.foreground))
              .tooltip(repair?.error || "This machine was rebuilt or replaced. Click to connect to the new one.")
              .on_click((_e, cx) => { cx.stop_propagation(); this.reconnect(machine, cx); })
              .child(repair?.busy ? "Connecting…" : "Connect"))))
          .child(div().size(6).rounded(1).flex_none().bg(connected ? t.ansi2 : t.dim)));
      const guidance = !collapsed && login ? [v_flex().px(8).pb(6).gap(3).flex_none()
        .child(div().text_size(11).text_color(t.blocked).child("needs a login: run"))
        .child(h_flex().gap(5).items_center()
          .child(div().flex_1().min_w(0).truncate().tooltip(login).text_size(11).text_color(t.muted).child(login))
          .child(action(t, `machine-login-copy-${m}`, this.copiedLogin === login ? "Copied" : "Copy", false, (_e, cx) => {
            cx.stop_propagation();
            cx.write_to_clipboard(login);
            this.copiedLogin = login;
            cx.notify();
          })))] : [];
      return [collapsed ? railCell(head) : head, ...guidance];
    });
  }

  // An agent's session title, else what it tells, else its program.
  agentName(a) {
    return a && (this.titles.get(a.address) || telling(a) || a.program?.name);
  }

  // Its name if someone named it, else its most urgent agent's given or own title, else where it is.
  label(w) {
    const mine = this.agentsOf.get(w.id) ?? [];
    const lead = leadOf(mine);
    return (!w.named && (this.titles.get(lead?.address) || telling(lead))) || alias(w.name, this.hide);
  }

  // The git a row shows: on the shown space the focused terminal's, so it follows the tab.
  rowGit(r) {
    const f = r.w.active && this.idx.focused;
    const here = f?.space === r.w.id && this.idx.terms.get(f.terminal);
    return (here && this.git[here]) || r.g;
  }

  // An agent under its space's header: program icon, name, age since its last state change, status. A click shows it.
  agentRow(a, t, now) {
    const on = a.pane === this.idx.focused?.pane;
    const pic = programIcon(a.program, t);
    return h_flex().id(`space-agent-${a.address}`).h(26).px(6).gap(8).items_center().rounded(7).text_size(12.5).cursor_pointer()
      .when(on, (el) => el.bg(t.raised))
      .hover((s) => s.bg(t.hover))
      .on_click(() => { track("mh-spaces.sidebar.agent", "click"); run("agent.focus", { terminal: a.address }); })
      .when(Boolean(pic), (el) => el.child(pic))
      .child(div().flex_1().min_w(0).truncate().text_color(a.status === "idle" && !on ? t.muted : t.foreground).child(this.agentName(a) || a.address))
      .child(div().flex_none().text_size(11).text_color(t.dim).child(age(a.since, now)))
      .child(statusOf(a, t));
  }

  // A space's card header, one line: where it runs (in its folder's color), its name, links. With one agent the
  // header is that agent's row (the hover card names the space); with more, agentRow() draws them under it.
  // The whole card takes a dragged space and a press's release, not just its header row (row()): agent and
  // running rows under it are part of the same target.
  dropZone(el, r) {
    const { w } = r;
    return el
      .on_mouse_move((_e, cx) => {
        let changed = false;
        if (this.moving && this.overMove !== null) {
          this.overMove = null;
          changed = true;
        }
        if (this.pressed !== null) {
          const source = spaces().find(s => s.id === this.pressed);
          const same = Boolean(source) && (source.machine ?? null) === (w.machine ?? null);
          const over = same ? w.id : null;
          const overFolder = same || !this.filed || r.ssh ? null : (r.folder ?? "other");
          if (this.over !== over || this.overFolder !== overFolder) {
            this.over = over;
            this.overFolder = overFolder;
            changed = true;
          }
        }
        if (changed) cx.notify();
      })
      .on_mouse_up("left", (_e, cx) => {
        const { pressed: from, over, overFolder } = this;
        this.endDrag();
        if (from !== null && over === w.id && from !== w.id) {
          if (this.files(from, r)) this.dropSpace(from, r.folder ?? "");
        } else if (from === w.id) {
          track("mh-spaces.sidebar.row", "click");
          run("space.select", { id: w.id });
        }
        // Another row sorted in under a pointer that did not move: still a click on the pressed one.
        else if (from !== null && over === from) run("space.select", { id: from });
        else if (from !== null && overFolder !== null) this.dropSpace(from, overFolder === "other" ? "" : overFolder);
        cx.notify();
      });
  }

  row(r, t, now) {
    const { w } = r;
    const colors = shared("space.colors") ?? {};
    const fill = fillOf(colors[w.id] ?? "ansi6", t, darkOf(t));
    const mine = this.agentsOf.get(w.id) ?? [];
    const one = mine.length === 1 ? mine[0] : null;
    const term = mine.length ? null : this.termOf.get(w.id);
    // What a space with no agent runs ("mise run dev"): its title until someone names the space, then on the right.
    // Screen-share mode shows the program only: its arguments can name folders and repos.
    const running = term?.program && !term.program.shell && !r.ssh ? ((!this.hide && commandOf(this.fg.get(term.terminal)?.argv)) || term.program.name) : null;
    // At the prompt, a space called as its folder would repeat the header over it: the shell's name then ("fish").
    const idle = term?.program?.shell && !w.named && w.name === r.folderName ? term.program.name : null;
    const label = mine.length > 1 ? alias(w.name, this.hide) : running && !w.named ? running : (idle ?? this.label(w));
    // An SSH space runs ssh through a wrapper (env): no program icon or name, its section's header says it.
    const pic = one ? programIcon(one.program, t)
      : term && !r.ssh && (programIcon(term.program, t) ?? svg("mods/workspace-chrome/terminal.svg").size(12).flex_none().text_color(t.dim));
    r.ports = this.ports.get(w.id) ?? [];
    // The card (card.js) says the rest: folder, branch, links, agents. Not while a row is dragged.
    // A Popup with our own open state (cardHover), not a HoverCard: that one keeps open over its whole wrapper,
    // which covered the rows under this one. Ours stays open only over the row and the card itself.
    // The popup hangs from a 1 px point at the row's top right corner, not from the row: whatever a surface
    // covers besides the card then lies outside the list (hung from the row, moving down a row was slow).
    const open = this.card === w.id && this.pressed === null;
    const closing = this.cardOver.has(`row:${w.id}`) && this.pressed === null;
    return v_flex()
      .relative()
      .id(`space-${w.id}`)
      .on_hover((over, cx) => { if (over) loadPrompts(this, w, cx); this.cardHover(w.id, over, cx); })
      .px(6)
      .h(30)
      .flex_none()
      .justify_center()
      .rounded(7)
      .text_size(12.5)
      // When one of its agent rows has the focus, that row is lit instead: two lit blocks would merge.
      .when(w.active && !(mine.length > 1 && mine.some((a) => a.pane === this.idx.focused?.pane)), (el) => el.bg(t.raised))
      .hover((s) => s.bg(t.hover))
      .when(this.pressed === w.id && this.over !== w.id, (el) => el.opacity(0.5))
      .when(this.pressed !== w.id && this.over === w.id && this.files(this.pressed, r), (el) => el.border_1().border_color(t.accent))
      .on_mouse_down("left", () => {
        this.card = null; // a press or a drag is not a rest: the card goes, and comes back after the next rest
        this.pressed = w.id;
        this.over = w.id;
        this.overFolder = null;
      })
      .on_mouse_down("right", () => this.menu(w))
      .child(
        h_flex()
          .gap(8)
          .items_center()
          .when(pref("icon") !== "hidden", (el) => el.child(h_flex().size(18).flex_none().rounded(5).bg(fill).items_center().justify_center().text_size(10.5).font_bold().text_color(ink(fill)).child([...label][0]?.toUpperCase() ?? "?")))
          // An SSH space's connection: a green dot that breathes while it is live, a still red ring when mh-ssh's
          // control master does not answer (refreshPorts()).
          // No dot for a host not asked about yet (a new space, up to 10 s).
          .when(Boolean(this.sshUp?.has(r.ssh)), (el) => {
            const up = this.sshUp.get(r.ssh);
            return el.child(div().id(`space-ssh-${w.id}`).size(7).mx(2).flex_none().rounded(4).tooltip(up ? "Connected" : "Not connected")
              .when(up, (dot) => dot.bg(t.ansi2).loop("opacity", { from: 0.4, to: 1, period: 1800 })).when(!up, (dot) => dot.border(1.5).border_color(t.ansi1)));
          })
          // Only on another machine's space, and on a card of its own (no folders): a row in a folder's card has enough icons.
          .when(Boolean(w.machine) || (!r.boxed && mine.length > 0), (el) => el.child(svg(`mods/workspace-chrome/${w.machine ? "server" : "monitor"}.svg`).size(12).flex_none().text_color(r.line ?? t.dim)))
          .when(Boolean(pic), (el) => el.child(pic))
          .child(div().id(`space-name-${w.id}`).flex_shrink(1).min_w(48).truncate().text_color(r.calm ? t.muted : t.foreground).child(label))
          // Unread: an agent finished while you were elsewhere, or the menu's Mark unread.
          .when(this.unreadIds.has(w.id), (el) => el.child(div().id(`space-unread-${w.id}`).size(6).flex_none().rounded(3).bg(BLUE[darkOf(t) ? 1 : 0])))
          .child(div().flex_1())
          .when(this.links?.get(w.id)?.length > 0, (el) => el.child(kinds(this.links.get(w.id), this.items, this.unreadShown, t, `gh-${w.id}`, () => openLinks(w.id))))
          .when(Boolean(one), (el) => el.child(div().flex_none().text_size(11).text_color(t.dim).child(age(one.since, now))).when(!closing, (el) => el.child(statusOf(one, t))))
          // No agent row: the space's own status (a shell that finished or waits).
          .when(!mine.length, (el) => el
            .when(Boolean(running) && w.named, (el) => el.child(div().flex_none().max_w(110).truncate().text_size(11).text_color(t.dim).child(running)))
            .child(mark(w.status, t, 12) ?? div()))
          // Under the pointer: an x that closes the space, as the menu's Close does (Herdr asks first). It takes the status mark's place.
          .when(closing, (el) => el.child(div().id(`space-close-${w.id}`).size(16).flex_none().flex().items_center().justify_center().rounded(4).cursor_pointer()
            .text_color(t.muted).hover((st) => st.bg(t.selected).text_color(t.foreground)).tooltip("Close space")
            .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
            .on_click((_e, cx) => { cx.stop_propagation(); track("mh-spaces.sidebar.close", "click"); run("space.close", { id: w.id }); })
            .child(svg("mods/workspace-chrome/x.svg").size(11)))),
      )
      .child(Popup.new(`space-card-${w.id}`, div().size(1)).absolute().top(0).right(0).anchor("top_left")
        // Beside the sidebar, level with the row, touching it so the pointer can cross onto it.
        .when(open, (el) => el.content(div().absolute().left(0).top(-7)
          .child(spaceCard(this, r, this.rowGit(r), t).id(`space-card-body-${w.id}`).on_hover((over, cx) => this.cardHover(w.id, over, cx, "card"))))));
  }

  // The hover card's open state. Over a row: its card after 400 ms, or at once if one is showing (a wait there reads as lag).
  // Off every row and the card: closed after 250 ms, the time to cross from one to the other.
  // What the pointer is over is kept as a set: going from one row to the next, "entered" and "left" come in either order.
  cardHover(id, over, cx, part = "row") {
    const on = this.cardOver, key = `${part}:${id}`;
    // The timers notify through the context their task is given, not the handler's, which has returned by then.
    const show = (to, cx) => { if (this.card !== to) { this.card = to; cx.notify(); } };
    // A row redraws at once when the pointer comes or goes: its close x (row()).
    if (part === "row" && over !== on.has(key)) cx.notify();
    if (!over) {
      on.delete(key);
      if (!on.size) cx.spawn(async (cx) => { await cx.sleep(250); if (!on.size) show(null, cx); });
      return;
    }
    // The pointer is over one space at a time: drop any other (a row that went away never says "left").
    for (const k of on) if (!k.endsWith(`:${id}`)) on.delete(k);
    on.add(key);
    if (this.card) return show(id, cx);
    cx.spawn(async (cx) => { await cx.sleep(400); if (on.has(key)) show(id, cx); });
  }


  // A small line that folds what is under it: "+3 more" under a session's own lines.
  foldLine(id, text, open, t, toggle) {
    return h_flex().id(`fold-${id}`).h(22).flex_none().px(6).gap(6).items_center().rounded(6).cursor_pointer()
      .text_size(11).text_color(t.dim)
      .hover((s) => s.bg(t.hover).text_color(t.foreground))
      .on_click(toggle)
      .child(text)
      .child(chevron(!open, null, t));
  }

  // What the space's agents have running: subagents and background shells, each with its agent (owner).
  runningOf(w) {
    return (this.agentsOf.get(w.id) ?? []).flatMap((a) => (this.running.get(a.address) ?? []).map((it) => ({ ...it, owner: a.address })));
  }

  // The same, with each Claude Code workflow run as one item holding its agents (flows.js).
  // A run's agents in the order its journal started them (the hook's list is in file order).
  runsOf(w) {
    return grouped(this.runningOf(w)).map((g) => {
      const at = this.flows.get(g.file)?.journal.agents.map((a) => a.id);
      if (g.kind !== "workflow" || !at) return g;
      const place = (it) => { const i = at.indexOf(agentIdOf(it.file)); return i < 0 ? at.length : i; };
      return { ...g, agents: [...g.agents].sort((a, b) => place(a) - place(b)) };
    });
  }

  // A workflow run in words: "Judge 2/3 · 1 running" (the phase from its journal and script) for the hover card and
  // tooltip; "Judge 2/3 · 1 agent" on its row's second line in the sidebar.
  flowWords(g, short = false) {
    const { flow, phase, at, of } = this.flowState(g);
    const live = flow ? flow.journal.agents.filter((a) => a.state === "running").length : g.agents.length;
    const count = !live ? (short ? "next phase…" : "between phases") : short ? plural(live, "agent") : `${live} running`;
    return [phase && (at ? `${phase} ${at}/${of}` : phase), count].filter(Boolean).join(" · ");
  }

  // The run's phases as a line of marks: done ●, now ◉, to come ○ ("Design ● Judge ◉ Compose ○").
  flowSteps(g) {
    const { phases, at } = this.flowState(g);
    return phases.map((p, i) => `${p} ${i + 1 < at ? "●" : i + 1 === at ? "◉" : "○"}`).join("  ");
  }

  // A run's journal and script as refreshSubs last read them, and where it is (progressOf).
  flowState(g) {
    const flow = this.flows.get(g.file);
    const phases = flow?.phases ?? [];
    return { flow, phases, ...progressOf(flow?.journal, phases) };
  }

  // One line per subagent (↳) and background shell ($) of the space's agents, under its row.
  // Three at most, then "+N more": a busy session must not push the list off the screen.
  // A workflow run is two lines (its name; its phase and how many agents run, with the fold arrow), its agents
  // folded under it. Returns [row, height, tick] for treeRow().
  runningRows(r, t) {
    const { w } = r;
    const items = this.runsOf(w);
    const more = items.length > 4;
    const open = more && this.runOpen?.has(w.id);
    const line = !more ? [] : [this.foldLine(`running-${w.id}`, open ? "fewer" : `+${items.length - 3} more`, open, t, (_e, cx) => {
      track("mh-spaces.sidebar.running-fold", "click");
      this.runOpen ??= new Set();
      open ? this.runOpen.delete(w.id) : this.runOpen.add(w.id);
      cx.notify();
    })];
    // A monitor's time to its timeout ("12m"), none for a persistent one.
    const left = (it) => {
      if (typeof it.until !== "number") return "";
      const m = Math.max(1, Math.ceil((it.until - Date.now()) / 60000));
      return m < 60 ? `${m}m` : `${Math.floor(m / 60)}h${m % 60 ? `${m % 60}m` : ""}`;
    };
    const icon = (it) => div().flex_none().opacity(0.6).child(programIcon((this.agentsOf.get(w.id) ?? []).find((a) => a.address === it.owner)?.program, t) ?? div().size(12));
    const base = (id) => h_flex().id(id).px(6).h(22).flex_none().gap(6).items_center().rounded(6).text_size(11.5).hover((s) => s.bg(t.hover));
    const agentLine = (it, id, indent) => {
      const sub = this.subs.get(it.file);
      const branch = alias(namedBranch(sub?.branch), this.hide);
      const phase = sub?.phase ?? it.phase;
      return base(id)
        .when(indent, (el) => el.pl(24))
        .tooltip(it.kind === "shell" ? `Background shell: ${it.detail}`
          : it.kind === "monitor" ? `Monitor${left(it) ? ` (${left(it)} left)` : ""}: ${it.detail}\nClick: its events, live.`
          : `${it.run ? `Workflow agent${phase ? ` (${phase})` : ""}` : `Subagent (${it.detail})`}${sub?.worktree ? `, in its own worktree${branch ? ` on ${branch}` : ""}` : ""}`)
        .on_click((_e, cx) => this.follow(w, it, cx))
        // A shell: the terminal mark; a monitor: a clock; a subagent: its agent's program icon, faded.
        .child(it.kind === "shell" ? svg("mods/workspace-chrome/terminal.svg").size(12).flex_none().text_color(t.dim)
          : it.kind === "monitor" ? svg("mods/workspace-chrome/clock.svg").size(12).flex_none().text_color(t.dim) : icon(it))
        .child(div().flex_1().min_w(0).truncate().text_color(t.muted).child(sub?.name ?? it.name))
        .when(it.kind === "monitor" && Boolean(left(it)), (el) => el.child(div().flex_none().text_size(10.5).text_color(t.dim).child(left(it))))
        .when(Boolean(branch), (el) => el.child(h_flex().flex_none().max_w(130).gap(3).items_center().text_size(10.5).text_color(t.dim)
          .child(svg("mods/workspace-chrome/git-branch.svg").size(10).flex_none()).child(div().min_w(0).truncate().child(branch))))
        .child(spinner(12).text_color(t.working));
    };
    const flowLines = (g, i) => {
      const key = `${w.id}:${g.run}`;
      const unfolded = this.flowOpen?.has(key);
      const words = this.flowWords(g, true);
      const steps = this.flowSteps(g);
      return [[v_flex().id(`space-running-${w.id}-${i}`).px(6).h(38).flex_none().justify_center().rounded(6).text_size(11.5)
        .hover((s) => s.bg(t.hover))
        .tooltip([`Workflow ${g.name}: ${this.flowWords(g)}`, g.detail, steps, g.agents.length ? `Click: its progress. The arrow: its ${plural(g.agents.length, "agent")}.` : "Click: its progress."].filter(Boolean).join("\n"))
        .on_click((_e, cx) => this.follow(w, g, cx))
        .child(h_flex().h(18).gap(6).items_center()
          .child(svg("mods/workspace-chrome/layers.svg").size(12).flex_none().text_color(t.working))
          .child(div().flex_1().min_w(0).truncate().text_color(t.muted).child(g.name))
          .child(spinner(12).text_color(t.working)))
        .child(h_flex().h(16).pl(18).gap(6).items_center()
          .child(div().flex_1().min_w(0).truncate().text_size(10.5).text_color(t.dim).child(words))
          .when(g.agents.length > 0, (el) => el.child(div().id(`space-flow-fold-${w.id}-${i}`).flex_none().rounded(4).cursor_pointer()
            .hover((s) => s.bg(t.hover).text_color(t.foreground))
            .on_click((_e, cx) => {
              cx.stop_propagation();
              track("mh-spaces.sidebar.workflow-fold", "click");
              this.flowOpen ??= new Set();
              unfolded ? this.flowOpen.delete(key) : this.flowOpen.add(key);
              cx.notify();
            })
            .child(chevron(!unfolded, null, t))))), 38, 11],
        ...(unfolded ? g.agents.map((it, j) => [agentLine(it, `space-running-${w.id}-${i}-${j}`, true), 22]) : [])];
    };
    return [...(more && !open ? items.slice(0, 3) : items).flatMap((it, i) => (it.kind === "workflow" ? flowLines(it, i) : [[agentLine(it, `space-running-${w.id}-${i}`, false), 22]])), ...line.map((el) => [el, 22])];
  }

  // One peek per file: a second click shows it again. The file path is local to its machine.
  follow(w, it, cx) {
    track(`mh-spaces.sidebar.follow-${it.kind}`, "click");
    run("space.select", { id: w.id });
    if (!it.file || w.machine) return;
    this.followers ??= new Map();
    const open = this.followers.get(it.file);
    if (open && terminals().some((x) => x.address === open && x.state === "live")) return run("terminal.peek", { terminal: open });
    cx.spawn(async (cx) => {
      const r = await hc(["run", "--json", "--bg", "--rm", "--no-parent", "--", "bash", `${appHome()}/mods/mh-spaces/follow.sh`, it.file, it.owner]);
      let address = null;
      try {
        address = r.code === 0 ? JSON.parse(r.stdout).address : null;
      } catch {}
      if (!address) return notify({ title: `Couldn't show ${it.name}`, body: (r.stderr || r.stdout || "hc run failed").trim() });
      this.followers.set(it.file, address);
      for (let waited = 0; waited < 3000 && !terminals().some((x) => x.address === address); waited += 25) await new Promise((done) => cx.timer.after(25, done));
      run("terminal.peek", { terminal: address });
    });
  }

  compact({ w, n }, t) {
    // No spinner in 44 px: the number itself is in the status colour. A working one breathes, a blocked one blinks.
    const tint = w.status && w.status !== "idle" ? t[w.status] : null;
    return railCell(h_flex()
      .id(`space-${w.id}`)
      .tooltip(w.machine ? `${alias(w.name, this.hide)} · ${w.machine}` : alias(w.name, this.hide))
      .w(RAIL_CELL)
      .h(26)
      .rounded(6)
      .justify_center()
      .items_center()
      .when(w.active, (el) => el.bg(t.selected))
      .when(!w.active, (el) => el.hover((s) => s.bg(t.hover)))
      .on_click(() => { track("mh-spaces.sidebar.rail-row", "click"); run("space.select", { id: w.id }); })
      .child(div().text_color(tint ?? (w.active ? t.foreground : t.muted)).when(Boolean(tint), (el) => el.font_bold())
        .when(w.status === "working", (el) => el.loop("opacity", { from: 0.5, to: 1, period: 1400 }))
        .when(w.status === "blocked", (el) => el.loop("opacity", { from: 0.3, to: 1, period: 700 }))
        // Not by colour alone: a blocked one also carries a "!".
        .child(w.status === "blocked" ? `${n}!` : String(n))));
  }

  render() {
    if (props()?.link) return linkRender(this);
    if (props()?.folder) return folderRender(this);
    if (props()?.board) return boardRender(this);
    if (props()?.preview) return previewRender(this);
    if (props()?.status) return statusRender(this);
    if (props()?.create) return createRender(this);
    if (props()?.workflows) return workflowsRender(this);
    if (props()?.bar) return barRender(this);
    if (props()?.pr) return prRender(this);
    const t = theme();
    const collapsed = narrow();
    const palette = ["ansi6", "ansi3", "ansi4", "ansi5", "ansi2", "ansi1"];
    const sp = spaces();
    const ids = new Set(sp.map(p => p.id));
    const kept = Object.fromEntries(Object.entries(shared("space.colors") ?? {}).filter(([id]) => ids.has(id)));
    let changed = Object.keys(kept).length !== Object.keys(shared("space.colors") ?? {}).length;
    for (const p of sp) {
      if (kept[p.id] || p.name === "~") continue;
      const uses = c => Object.values(kept).filter(v => v === c).length;
      kept[p.id] = palette.reduce((best, c) => uses(c) < uses(best) ? c : best);
      changed = true;
    }
    if (changed) setShared("space.colors", kept);
    const ps = panes();
    const ts = terminals();
    // The spaces mh-ssh opened and their hosts (it labels its ssh terminal): read here only.
    // This computer's terminals only: another machine's label holds an id of that machine, which can be a local space's too.
    this.sshHost = new Map(ts.filter((k) => k.labels?.["mh.ssh"] && !k.address.includes("/")).map((k) => [k.labels["herdr.space"], k.labels["mh.ssh"]]));
    this.reindex(sp, ps);
    this.publish(sp, ps);
    this.publishFolders();
    // grouped() also gathers what the cards read (titles, recaps), so it runs in both modes.
    const byFolder = this.grouped(t, collapsed, ts);
    const byAgent = !collapsed && agentsMode();
    syncOrder(byAgent || shared("layout") === "mh-deck", this.agents);
    const list = byAgent ? agentRows(this, t) : byFolder;
    // Bring the active space into view when it, or its place in the list, changes; a row already in view stays put.
    const active = sp.find((p) => p.active)?.id;
    if (active !== this.revealed || this.activeAt !== this.revealedAt) {
      this.revealed = active;
      this.revealedAt = this.activeAt;
      if (this.activeAt >= 0 && !byAgent) this.scroll.scroll_to_item(this.activeAt);
    }
    return v_flex().size_full().min_h(0).bg(t.chrome).text_size(13)
      // The mouse's side buttons: mh-tabs keeps the history (nav.js).
      .on_mouse_down("back", () => run("mh-tabs.back-mouse"))
      .on_mouse_down("forward", () => run("mh-tabs.forward-mouse"))
      .child(h_flex().h(31).pl(16).pr(10).items_center().justify_between().text_size(11.5).text_color(t.dim)
        .when(collapsed, el => el.pl(0).pr(0).justify_center())
        .when(!collapsed, el => el.pl(9).child(modeSwitch(t)))
        .child(button(div(), t, false).id("space-new").size(24).flex_none().flex().items_center().justify_center().text_color(t.muted).hover(s => s.text_color(t.foreground))
          .tooltip("New space · right-click: on another machine, or a folder")
          .on_click(() => { track("mh-spaces.sidebar.new", "click"); run("space.new"); })
          .on_mouse_down("right", () => openOverlay({ mod: "mh-menu", kind: "popup", width: 240, height: 300, props: { tab: "new" } }))
          .child(svg("mods/workspace-chrome/plus.svg").size(14))))
      .children([inboxSection(this, t, collapsed)].filter(Boolean))
      .child(v_flex().flex_1().min_h(0).px(collapsed ? 0 : 8).pb(14).overflow_y_scrollbar().mode("always").track_scroll(this.scroll)
        // A block above growing, or the window resizing, shrinks this list and can push the active space out.
        .on_size_change((_size, cx) => { if (this.activeAt >= 0 && !byAgent) { this.scroll.scroll_to_item(this.activeAt); cx.notify(); } })
        .on_mouse_up("left", (_e, cx) => { this.endDrag(); cx.notify(); })
        .children(list))
      // The SSH card, outside the list's scroll as WATCHING is; more than six spaces scroll inside it.
      .children([!byAgent && this.pinned && this.pinned.id("ssh-section").mx(8).mt(6).mb(8).max_h(8 + 26 + 30 * 6).overflow_y_scroll()
        .on_mouse_up("left", (_e, cx) => { this.endDrag(); cx.notify(); }), watchSection(this, t, collapsed)].filter(Boolean));
  }
}
