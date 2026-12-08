// In mh-spaces, not a mod of its own, to reuse badge(): a mod can't import from another mod's folder.

import { div, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { agents, exec, focused, nextCommand, run, setShared, shared, theme, window as appWindow } from "herdr";
import { WORDS, darkOf } from "./pixel.js";
import { BLUE } from "./jira.js";
import { alias } from "./alias.js";
import { FINAL, badge, isPr, prsOf, spacePr } from "./github.js";
import { track } from "./stats.js";

// shortcut: polls the shown repo every 5 s instead of watching its files; switch to watchFolder if it lags.
const EVERY = 5000;

// As the Changes panel's reads: no index lock, refresh or fsmonitor cookie, which the sidebar's .git watch would see.
const READ = ["--no-optional-locks", "-c", "core.fsmonitor=false", "-c", "diff.autoRefreshIndex=false"];
const git = (args, g) => exec("git", [...READ, ...args], { cwd: g.top, on: g.machine, timeout: 5000 });
const lines = (r) => (r.code === 0 ? r.stdout.split("\n").filter(Boolean) : null);
const stat = (rows, untracked = 0) => {
  const sum = (i) => rows.reduce((n, line) => n + (Number(line.split("\t")[i]) || 0), 0);
  return { files: rows.length + untracked, added: sum(0), deleted: sum(1), untracked };
};
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

// The bar follows the focused terminal, not the space: a space can hold tabs in other
// worktrees (claude --worktree, a cd). The sidebar copy looks up each terminal's place and its
// git (shared("git.places")); with a mod pane focused, or no terminal place, the space's git.
// A place not looked at yet keeps what the bar showed in that space, else the space's git.
function shownGit(view, f) {
  const at = shared("git.places");
  const key = f?.terminal && at?.terms?.[f.terminal];
  const space = shared("git.spaces")?.[f?.space];
  if (!key) return space;
  if (key in (at.places ?? {})) {
    view.last = { space: f.space, g: at.places[key] };
    return at.places[key];
  }
  return view.last?.space === f.space ? view.last.g : space;
}

// The branch's PR says what it was made from, so a stacked branch compares with its parent.
// The sidebar's lookup by branch, else a PR on that branch linked by hand or by a transcript.
function prBase(g, f) {
  const gh = shared("github") ?? {};
  const linked = prsHere(f, gh).map((u) => gh.items?.[u]).find((it) => it?.branch === g.branch && it.base && it.repo?.toLowerCase() === g.gh?.toLowerCase());
  const base = g.base ?? linked?.base;
  return base ? `origin/${base}` : null;
}

export function barInit(view, cx) {
  view.diff = {};
  view.diffAt = {};
  view.diffBusy = new Set();
  cx.timer.every(1000, (cx) => tick(view, cx));
  // focusable (mod.json) is for the PR panel: alt-j onto the bar goes straight back.
  cx.spawn(async () => {
    for (;;) if ((await nextCommand()) === "focus") run("pane.go", { direction: "up" });
  });
}

function tick(view, cx) {
  if (!appWindow()?.active) return;
  const f = focused();
  const g = shownGit(view, f);
  if (!g) return;
  const key = JSON.stringify([g.machine, g.top]);
  if (view.diffBusy.has(key) || Date.now() - (view.diffAt[key] ?? 0) < EVERY) return;
  const pr = prBase(g, f);
  view.diffBusy.add(key);
  view.diffAt[key] = Date.now();
  cx.spawn(async (cx) => {
    try {
      const [numstat, others, head] = await Promise.all([
        git(["diff", "HEAD", "--numstat"], g),
        git(["ls-files", "--others", "--exclude-standard"], g),
        git(["rev-parse", "--abbrev-ref", "origin/HEAD"], g),
      ]);
      // A repo with no commit yet has no HEAD to diff against: only untracked files.
      const changed = lines(numstat) ?? [], untracked = lines(others);
      // Without a PR, or with its base not fetched here, compare with the default branch.
      let base = null, branch = null;
      for (const b of [pr, lines(head)?.[0]].filter(Boolean)) {
        branch = lines(await git(["diff", "--numstat", `${b}...HEAD`], g));
        if (branch) {
          base = b;
          break;
        }
      }
      if (untracked) view.diff[key] = { base, branch: branch && stat(branch), local: stat(changed, untracked.length) };
      else delete view.diff[key];
    } catch {
      delete view.diff[key];
    }
    view.diffBusy.delete(key);
    cx.notify();
  });
}

function team(t) {
  const all = agents();
  if (!all.length) return null;
  const next = (status) => {
    const list = agents().filter((a) => a.status === status);
    if (!list.length) return;
    const at = list.findIndex((a) => a.address === focused()?.terminal);
    run("agent.focus", { terminal: list[(at + 1) % list.length].address });
  };
  const unread = (shared("mh.unread") ?? []).filter((e) => e.space !== focused()?.space).length;
  return h_flex().flex_none().gap(14).items_center()
    .when(unread > 0, (el) => el.child(h_flex().id("team-unread").gap(5).items_center().cursor_pointer().text_color(t.muted).hover((s) => s.text_color(t.foreground))
      .tooltip("Go to the one that has waited longest (⌃A N)")
      .on_click(() => { track("mh-spaces.bar.unread", "click"); run("mh-tabs.unread-next"); })
      .child(div().size(6).flex_none().rounded(3).bg(BLUE[darkOf(t) ? 1 : 0]))
      .child(`${unread} unread`)))
    .child(div().text_color(t.dim).child(`${all.length} on the team`))
    .children(Object.entries(WORDS).map(([status, word]) => [status, word, all.filter((a) => a.status === status).length]).filter(([, , n]) => n).map(([status, word, n]) =>
      h_flex().id(`team-${status}`).gap(5).items_center().cursor_pointer().text_color(status === "idle" ? t.dim : t.muted).hover((s) => s.text_color(t.foreground))
        .tooltip("Go to the next one")
        .on_click(() => { track(`mh-spaces.bar.team-${status}`, "click"); next(status); })
        .child(div().size(6).flex_none().rounded(3).bg(t[status]))
        .child(`${n} ${word}`)));
}

// For mh-tabs' PR button: the panel's answer when newer than the sidebar's poll. Badges show no CI after a merge either.
function publishCi(id, gh) {
  const url = spacePr(id, gh), it = gh.items?.[url], fresh = shared("pr.fresh");
  const ci = !url || FINAL.has(it?.state) ? null : fresh?.url === url && fresh.at > (it?.at ?? 0) ? fresh.state : it?.ci ?? null;
  const state = ci === "skipped" ? "passed" : ci;
  if ((shared("pr.ci") ?? null) !== state) setShared("pr.ci", state);
}

// The focused terminal's PRs: its branch's, then those its Claude opened or was linked to.
// Else the space's. One title only: many PRs would push each other off the bar.
function prsHere(f, gh) {
  const place = f?.terminal && shared("git.places")?.terms?.[f.terminal];
  const hidden = new Set(shared("github.hidden")?.[f?.space] ?? []);
  const own = [gh.places?.[place], ...(gh.shown?.direct?.[f?.terminal] ?? [])].filter((u) => u && isPr(u, gh) && !hidden.has(u));
  return [...new Set(own.length ? own : prsOf(f?.space, gh))];
}

const MORE_AT = 4;
function prList(prs, gh, t) {
  const items = gh.items ?? {};
  const [first, ...rest] = prs;
  const shown = rest.slice(0, MORE_AT - 1), hidden = rest.slice(MORE_AT - 1);
  const name = (u) => { const it = items[u]; return it ? `#${it.number} ${it.title}` : u; };
  return h_flex().min_w(0).flex_shrink(1).gap(8).items_center()
    .child(h_flex().min_w(0).flex_shrink(1).gap(6).items_center()
      .child(badge(first, items, gh.unread, t, "bar-pr-0"))
      .child(div().min_w(0).max_w(280).truncate().child(items[first]?.title ?? "")))
    .children(shown.map((u, i) => div().flex_none().child(badge(u, items, gh.unread, t, `bar-pr-${i + 1}`))))
    .when(hidden.length > 0, (el) => el.child(div().id("bar-pr-more").flex_none().text_color(t.dim)
      .tooltip(hidden.map(name).join("\n"))
      .child(`+${hidden.length}`)));
}

export function barRender(view) {
  const t = theme();
  const f = focused();
  const gh = shared("github") ?? {}; // once per draw: see unreadOf in github.js
  publishCi(f?.space, gh);
  const g = shownGit(view, f);
  const bar = h_flex().size_full().px(12).gap(16).items_center().overflow_hidden().bg(t.chrome).text_size(11.8).text_color(t.muted);
  const crew = team(t);
  if (!g) return bar.child(div().flex_1()).when(Boolean(crew), (el) => el.child(crew));
  const d = view.diff[JSON.stringify([g.machine, g.top])];
  const hide = Boolean(shared("mh.hide"));
  // A PR's title names the work: not shown while names are hidden.
  const prs = hide ? [] : prsHere(f, gh);
  const icon = (path) => svg(path).size(13).flex_none().text_color(t.dim);
  return bar
    .child(h_flex().id("bar-branch").flex_none().max_w(300).gap(6).items_center()
      .tooltip(alias(g.branch, hide) + (g.linked ? " (worktree)" : ""))
      .child(icon("mods/workspace-chrome/git-branch.svg"))
      .child(div().min_w(0).truncate().text_color(t.foreground).child(alias(g.branch, hide)))
      .when(g.linked, (el) => el.child(div().flex_none().text_color(t.dim).child("worktree")))
      .when(g.ahead > 0, (el) => el.child(div().flex_none().text_color(t.ansi2).child(`↑${g.ahead}`)))
      .when(g.behind > 0, (el) => el.child(div().flex_none().text_color(t.ansi1).child(`↓${g.behind}`))))
    .when(Boolean(d), (el) => {
      const b = d.branch, l = d.local;
      const counts = (s) => [
        div().text_color(t.ansi2).child(`+${s.added}`),
        div().text_color(t.ansi1).child(`-${s.deleted}`),
      ];
      return el
        .when(Boolean(b?.files), (el) => el.child(h_flex().id("bar-branch-diff").flex_none().gap(6).items_center()
          .tooltip(`This branch compared with ${alias(d.base, hide)}`)
          .child(icon("mods/mh-spaces/file-diff.svg"))
          .child(plural(b.files, "file"))
          .children(counts(b))))
        .when(l.files > 0, (el) => el.child(h_flex().id("bar-local").flex_none().gap(6).items_center()
          .tooltip(`Not committed: ${plural(l.files, "file")} +${l.added} -${l.deleted}${l.untracked ? `, ${l.untracked} untracked` : ""}`)
          .child(svg("mods/workspace-chrome/square-pen.svg").size(13).flex_none().text_color(t.ansi3))
          .child(div().text_color(t.ansi3).child(`${l.files} uncommitted`))))
        .when(Boolean(d.base) && !b.files && !l.files, (el) => el.child(h_flex().flex_none().gap(6).items_center()
          .child(icon("mods/mh-spaces/file-diff.svg"))
          .child("no changes")));
    })
    .child(div().flex_1())
    .when(prs.length > 0, (el) => el.child(prList(prs, gh, t)))
    .when(Boolean(crew), (el) => el.child(div().w(1).h(14).flex_none().bg(t.border)).child(crew));
}
