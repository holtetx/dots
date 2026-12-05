// Run a GitHub workflow by hand (ctrl-a shift-w), a mh-spaces overlay { workflows: true }: pick a repo, a workflow
// with workflow_dispatch, then fill its form as on github.com. Only ⌘↵ or the Run button runs it.

import { div, svg } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, ScrollHandle } from "gpui-base";
import { props, closeOverlay, exec, theme, shared, spaces, focused } from "herdr";
import { boardRepos } from "./board-data.js";
import { graphql, open, repoArgs } from "./github.js";
import { RUBY, carry, dispatchOf, matches, problem, runArgs, runUrl, workflowsOf } from "./dispatch.js";
import { action, button, frame, helpKey, keyPanel, spinner } from "./pixel.js";
import { track, trackKey, trackSubmit } from "./stats.js";

const ICON = (name) => `mods/workspace-chrome/${name}.svg`;
const isText = (i) => i.type === "string" || i.type === "number" || (i.type === "environment" && !i.options.length);

async function parse(texts) {
  // Only files that name workflow_dispatch go to ruby: fewer and shorter arguments.
  const want = texts.map((t) => t.includes("workflow_dispatch"));
  if (!want.some(Boolean)) return want.map(() => null);
  // macOS's own ruby: its YAML library is the one this was tested with.
  const r = await exec("/usr/bin/ruby", ["-ryaml", "-rjson", "-e", RUBY, JSON.stringify(texts.filter((_, i) => want[i]))]);
  if (r.code !== 0) throw new Error((r.stderr || "ruby could not read the workflow files.").trim());
  const parsed = JSON.parse(r.stdout);
  return want.map((w) => (w ? parsed.shift() : null));
}

// The repo's runnable workflows, branches (newest commit first) and environments.
async function loadRepo(repo) {
  const [data, off] = await Promise.all([
    graphql(`r: repository(${repoArgs(repo)}) { defaultBranchRef { name } environments(first: 100) { nodes { name } }
      refs(refPrefix: "refs/heads/", first: 100, orderBy: {field: TAG_COMMIT_DATE, direction: DESC}) { nodes { name } }
      object(expression: "HEAD:.github/workflows") { ... on Tree { entries { path type object { ... on Blob { text } } } } } }`),
    exec("gh", ["api", `repos/${repo}/actions/workflows`, "--paginate", "--jq", '.workflows[] | select(.state != "active") | .path'])
      .then((r) => new Set(r.stdout.split("\n").filter(Boolean))).catch(() => new Set()),
  ]);
  const r = data?.r;
  if (!r) throw new Error(`GitHub doesn't know ${repo}, or you have no access.`);
  const main = r.defaultBranchRef?.name ?? "main";
  const files = (r.object?.entries ?? []).filter((e) => e.type === "blob" && /\.ya?ml$/.test(e.path)).map((e) => ({ path: e.path, text: e.object?.text ?? "" }));
  return {
    main,
    branches: [main, ...r.refs.nodes.map((n) => n.name).filter((b) => b !== main)],
    envs: (r.environments?.nodes ?? []).map((n) => n.name),
    workflows: workflowsOf(files, await parse(files.map((f) => f.text)), off),
  };
}

// A workflow's inputs as its file on `ref` has them (the web form does the same), or null when it can't run there.
async function inputsAt(repo, ref, path) {
  const data = await graphql(`r: repository(${repoArgs(repo)}) { object(expression: ${JSON.stringify(`${ref}:${path}`)}) { ... on Blob { text } } }`);
  const text = data?.r?.object?.text;
  return text == null ? null : dispatchOf((await parse([text]))[0]?.on);
}

export function workflowsInit(view, cx) {
  try {
    cx.bind_keys([
      { keystroke: "tab", action: "mh_flow_next", context: "MhWorkflows" },
      { keystroke: "shift-tab", action: "mh_flow_prev", context: "MhWorkflows" },
    ]);
  } catch {}
  view.handle = cx.focus_handle();
  view.scroll = ScrollHandle.new();
  view.search = InputState.new({ placeholder: "Filter…" });
  view.search.on("change", (_e, cx) => { view.at = 0; cx.notify(); });
  view.search.on("submit", (e, cx) => { trackSubmit("mh-spaces.workflows", e); pick(view, cx); cx.notify(); });
  const shown = focused()?.space ?? spaces().find((s) => s.active)?.id;
  view.here = shared("git.spaces")?.[shown]?.gh ?? null;
  view.repos = [...new Set([view.here, ...boardRepos()].filter(Boolean))];
  view.fields = [];
  toList(view, "repo");
}

// What the list steps show. A repo or branch that isn't listed can be typed in full.
function items(view) {
  const text = view.search.value().trim();
  const typed = (found, ok) => (found.length || !ok ? found : [text]);
  if (view.step === "repo") return typed(view.repos.filter((r) => matches(text, r)), /^[\w.-]+\/[\w.-]+$/.test(text));
  if (view.step === "branch") return typed(view.data.branches.filter((b) => matches(text, b)), Boolean(text));
  return (view.data?.workflows ?? []).filter((w) => matches(text, w.name, w.file));
}

function toList(view, step) {
  view.step = step;
  view.at = step === "branch" ? Math.max(0, view.data.branches.indexOf(view.ref)) : 0;
  view.note = "";
  view.failed = false;
  view.search.set_value("");
  view.search.focus();
  view.scroll.scroll_to_item(view.at);
}

function pick(view, cx) {
  const it = items(view)[view.at];
  if (!it) return;
  if (view.step === "repo") {
    toList(view, "workflow");
    view.repo = it;
    view.data = null;
    view.note = `Reading ${it}'s workflows…`;
    view.loading = true;
    cx.spawn(async (cx) => {
      try {
        const data = await loadRepo(it);
        if (view.repo !== it) return;
        view.loading = false;
        view.data = data;
        view.note = data.workflows.length ? "" : `${it} has no workflow that can run by hand (workflow_dispatch).`;
      } catch (e) {
        if (view.repo !== it) return;
        view.loading = false;
        view.note = String(e?.message ?? e);
        view.failed = true;
      }
      cx.notify();
    });
  } else if (view.step === "workflow") {
    view.flow = it;
    view.ref = view.data.main;
    view.url = view.token = null;
    view.busy = false;
    view.missing = "";
    view.typed = [];
    setFields(view, it.inputs);
    toForm(view, view.fields.length ? 1 : 0);
  } else {
    toForm(view, 0);
    if (it !== view.ref) useBranch(view, it, cx);
  }
}

function toForm(view, stop) {
  view.step = "form";
  view.note = "";
  view.failed = false;
  go(view, stop);
}

// A new branch: its file's inputs, keeping what was typed (also when the last branch hasn't loaded).
function useBranch(view, ref, cx) {
  const { repo, flow } = view;
  if (!view.missing) view.typed = values(view);
  view.ref = ref;
  view.missing = `Reading ${flow.file} on ${ref}…`;
  view.loading = true;
  setFields(view, []);
  cx.spawn(async (cx) => {
    let inputs = null;
    let error = "";
    try {
      inputs = await inputsAt(repo, ref, flow.path);
    } catch (e) {
      error = String(e?.message ?? e);
    }
    if (view.flow !== flow || view.ref !== ref) return;
    view.loading = false;
    view.missing = error || (inputs ? "" : `${flow.file} can't run by hand on ${ref}: the branch, the file or its workflow_dispatch isn't there.`);
    setFields(view, carry(inputs ?? [], view.typed));
    cx.notify();
  });
}

function setFields(view, inputs) {
  for (const f of view.fields) f.state?.release();
  view.fields = inputs.map((i) => {
    const f = { ...i, options: i.type === "environment" ? view.data.envs : i.options };
    if (f.type === "environment" && f.options.length && !f.options.includes(f.value)) f.value = f.options[0];
    if (isText(f)) {
      f.state = InputState.new({ placeholder: f.required ? "Required" : "", value: String(f.value) });
      f.state.on("submit", (e, cx) => { trackSubmit("mh-spaces.workflows", e); e.secondary ? run(view, cx) : next(view); cx.notify(); });
    }
    return f;
  });
}

const values = (view) => view.fields.map((f) => ({ ...f, value: f.state ? f.state.value() : f.value }));
const fieldAt = (view) => (view.step === "form" ? view.fields[view.stop - 1]?.state : view.search);

// Stop 0 is the branch row; then one per input.
function go(view, stop) {
  const n = 1 + view.fields.length;
  view.stop = (stop + n) % n;
  (fieldAt(view) ?? view.handle).focus();
  view.scroll.scroll_to_item(view.stop);
}

// ↵ goes to the next field, but never wraps to the branch row: ↵ ↵ ↵ must not look like it runs.
function next(view) {
  if (view.stop < view.fields.length) return go(view, view.stop + 1);
  if (view.busy || view.failed) return;
  view.note = "⌘↵ runs the workflow.";
  view.failed = false;
}

const moveOf = (e) => {
  const m = e.modifiers;
  const ctrl = m.control && !m.platform && !m.alt && !m.shift;
  return e.key === "down" || (ctrl && (e.key === "j" || e.key === "n")) ? 1 : e.key === "up" || (ctrl && (e.key === "k" || e.key === "p")) ? -1 : 0;
};

function run(view, cx) {
  if (view.busy) return;
  if (view.url) return open(view.url, cx);
  const inputs = values(view);
  const why = view.missing ? { text: view.missing } : problem(inputs);
  if (why) {
    view.note = why.text;
    view.failed = true;
    if (why.input) go(view, 1 + inputs.indexOf(why.input));
    return;
  }
  track("mh-spaces.workflows.run", "do");
  const { repo, flow, ref } = view;
  const token = (view.token = {});
  view.busy = true;
  view.failed = false;
  view.note = `Starting ${flow.name} on ${ref}…`;
  cx.spawn(async (cx) => {
    try {
      const r = await exec("gh", runArgs(repo, flow.file, ref, inputs), { timeout: 60000 });
      // The person left this form while gh ran: the run started, but the dialog is elsewhere now.
      if (view.token !== token) return;
      if (r.code !== 0) throw new Error((r.stderr || r.stdout || `gh exited ${r.code}`).trim());
      view.url = runUrl(`${r.stdout}\n${r.stderr}`) ?? `https://github.com/${repo}/actions/workflows/${flow.file}`;
      view.note = `Started ${flow.name} on ${ref}.`;
      view.handle.focus();
    } catch (e) {
      if (view.token !== token) return;
      view.note = String(e?.message ?? e);
      view.failed = true;
    }
    view.busy = false;
    cx.notify();
  });
}

function back(view) {
  if (view.step === "repo" || view.url) return closeOverlay(props().overlay);
  if (view.step === "branch") return toForm(view, 0);
  // A read or run still going ends unseen: its callback sees view.repo, view.flow or view.token changed.
  view.loading = view.busy = false;
  if (view.step === "form") {
    setFields(view, []);
    view.token = view.flow = null;
    return toList(view, "workflow");
  }
  view.repo = null;
  toList(view, "repo");
}

function key(view, e, cx) {
  const m = e.modifiers;
  const field = fieldAt(view);
  trackKey("mh-spaces.workflows", e, Boolean(field));
  if (helpKey(view, e, field, !field?.value())) return true;
  if (e.key === "escape") return back(view), true;
  const by = moveOf(e);
  if (view.step !== "form") {
    const n = items(view).length;
    if (!by || !n) return false;
    view.at = (view.at + by + n) % n;
    view.scroll.scroll_to_item(view.at);
    return true;
  }
  if (e.key === "enter" && m.platform) return run(view, cx), true;
  // ^K and the rest edit text in a field; ↓↑ have nothing to do there.
  if (by && (!field || e.key === "up" || e.key === "down")) return go(view, view.stop + by), true;
  if (view.url && (e.key === "o" || e.key === "enter")) return run(view, cx), true;
  if (field || m.control || m.alt || m.platform) return false;
  if (view.stop === 0) return (e.key === "enter" || e.key === "space") && (toList(view, "branch"), true);
  if (e.key === "enter") return next(view), true;
  const f = view.fields[view.stop - 1];
  if (f.type === "boolean") return e.key === "space" && ((f.value = !f.value), true);
  const step = { h: -1, left: -1, l: 1, right: 1 }[e.key];
  if (!step) return false;
  f.value = f.options[Math.max(0, Math.min(f.options.length - 1, f.options.indexOf(f.value) + step))];
  return true;
}

export function workflowsRender(view) {
  const t = theme();
  const tab = (by) => (_e, cx) => view.help || view.step !== "form" || (go(view, view.stop + by), cx.notify());
  const titles = { repo: "RUN WORKFLOW", workflow: `RUN WORKFLOW IN ${view.repo}`, branch: "USE WORKFLOW FROM", form: view.flow?.name };
  const status = (text, spin, color) => h_flex().gap(7).items_center().text_color(color)
    .when(spin, (el) => el.child(spinner(12).text_color(t.accent))).child(div().flex_1().min_w(0).child(text));
  // In the form, view.loading is the branch read, which shows in its own row.
  const note = view.note && status(view.note, view.busy || (view.step !== "form" && view.loading), view.failed ? t.blocked : t.muted).flex_none();
  const root = v_flex()
    .id("workflows")
    .track_focus(view.handle)
    .key_context("MhWorkflows")
    .on_action("mh_flow_next", tab(1))
    .on_action("mh_flow_prev", tab(-1))
    .on_key_down((e, cx) => {
      if (!key(view, e, cx)) return;
      cx.stop_propagation();
      cx.notify();
    })
    .size_full()
    .relative()
    .min_h(0)
    .p(18)
    .gap(10)
    .bg(t.popover)
    .text_size(13)
    .child(div().flex_none().text_size(15).font_semibold().text_color(t.foreground).truncate().child(titles[view.step]));
  if (view.step !== "form") {
    const list = items(view);
    view.at = Math.min(view.at, Math.max(0, list.length - 1));
    const row = (id, i, icon, main, dim, tag) => h_flex().id(id).h(32).flex_none().px(10).gap(9).items_center().rounded(6).cursor_pointer()
      .when(i === view.at, (el) => el.bg(t.selected))
      .when(i !== view.at, (el) => el.hover((s) => s.bg(t.hover)))
      .on_click((_e, cx) => { view.at = i; pick(view, cx); cx.notify(); })
      .child(svg(ICON(icon)).size(13).flex_none().text_color(t.dim))
      .child(div().flex_none().text_color(t.foreground).child(main))
      .child(div().flex_1().min_w(0).truncate().text_size(11.5).text_color(t.dim).child(dim))
      .when(Boolean(tag), (el) => el.child(div().flex_none().text_size(11).text_color(t.muted).child(tag)));
    const rows = list.map((it, i) =>
      view.step === "repo" ? row(`repo-${it}`, i, "folder", it, "", it === view.here ? "this space" : "")
      : view.step === "branch" ? row(`branch-${it}`, i, "git-branch", it, "", [it === view.data.main && "default", it === view.ref && "in use"].filter(Boolean).join(" · "))
      : row(`flow-${it.path}`, i, "layers", it.name, it.file, it.inputs.length ? `${it.inputs.length} input${it.inputs.length > 1 ? "s" : ""}` : ""));
    const leave = { repo: "close", workflow: "back", branch: "back to the form" }[view.step];
    return root
      .child(frame(h_flex(), t.accent, t.background).h(36).flex_none().px(12).gap(8).items_center()
        .child(svg(ICON("search")).size(15).text_color(t.dim))
        .child(Input.new(view.search).flex_1().h_full().text_size(12.8).text_color(t.foreground)))
      .child(v_flex().id("flow-list").flex_1().min_h(0).overflow_y_scrollbar().track_scroll(view.scroll).children(rows))
      .when(Boolean(note), (el) => el.child(note))
      .when(!view.note && !list.length, (el) => el.child(div().flex_none().text_color(t.dim).child(view.step === "repo" ? "No repo matches. Type owner/repo." : "Nothing matches.")))
      .child(div().flex_none().text_size(11).text_color(t.dim).child(`↵ pick · ? keys · esc ${leave}`))
      .when(Boolean(view.help), (el) => el.child(keyPanel(t, [["KEYS", [
        ["type", view.step === "workflow" ? "filter by name or file" : "filter, or type it in full"], ["↓↑ ^J ^K ^N ^P", "move"],
        ["↵", "pick"], ["esc", leave],
      ]]])));
  }
  const block = (stop, label, name, required, control) => v_flex().id(`field-${stop}`).flex_none().gap(5).p(8).rounded(6)
    .when(view.stop === stop && !view.fields[stop - 1]?.state, (el) => el.bg(t.raised))
    .on_mouse_down("left", (_e, cx) => { if (view.stop !== stop) go(view, stop); cx.notify(); })
    .child(h_flex().flex_none().gap(6).items_center()
      .child(div().text_size(12).text_color(view.stop === stop ? t.foreground : t.muted).child(label))
      .when(required, (el) => el.child(div().text_size(12).text_color(t.blocked).child("*")))
      .when(Boolean(name), (el) => el.child(div().text_size(11).text_color(t.dim).child(name))))
    .child(control);
  const chips = (stop, f) => h_flex().flex_wrap().gap(6).children(f.options.map((o, i) =>
    button(div(), t, f.value === o).id(`opt-${stop}-${i}`).flex_none().px(9).py(4).cursor_pointer().text_size(12)
      .text_color(f.value === o ? t.foreground : t.muted)
      .when(f.value === o && view.stop === stop, (el) => el.border_color(t.accent))
      .when(f.value !== o, (el) => el.hover((s) => s.text_color(t.foreground)))
      .on_click((_e, cx) => { f.value = o; go(view, stop); cx.notify(); }).child(o)));
  const check = (stop, f) => h_flex().id(`check-${stop}`).gap(8).items_center().cursor_pointer()
    .on_click((_e, cx) => { f.value = !f.value; go(view, stop); cx.notify(); })
    .child(button(div(), t, f.value).size(16).flex().items_center().justify_center().text_size(11).text_color(t.foreground).child(f.value ? "✓" : ""))
    .child(div().text_size(12).text_color(t.muted).child(f.value ? "true" : "false"));
  const branch = button(h_flex(), t, false).id("flow-branch").h(30).px(11).gap(8).items_center().cursor_pointer()
    .on_click((_e, cx) => { toList(view, "branch"); cx.notify(); })
    .child(svg(ICON("git-branch")).size(13).flex_none().text_color(t.dim))
    .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.foreground).child(view.ref))
    .child(div().flex_none().text_size(11).text_color(t.dim).child("↵ change"));
  const fields = view.fields.map((f, i) => block(i + 1, f.description || f.name, f.description ? f.name : "", f.required,
    f.state ? frame(Input.new(f.state), view.stop === i + 1 ? t.accent : t.input, t.background).h(30).px(11).flex_none().text_color(t.foreground)
    : f.type === "boolean" ? check(i + 1, f) : chips(i + 1, f)));
  return root
    .child(div().flex_none().text_size(11.5).text_color(t.dim).truncate().child(`${view.repo} · ${view.flow.path}`))
    .child(v_flex().id("flow-form").flex_1().min_h(0).gap(4).overflow_y_scrollbar().track_scroll(view.scroll)
      .child(block(0, "Use workflow from", "", false, branch))
      .children(fields)
      .when(Boolean(view.missing), (el) => el.child(status(view.missing, view.loading, t.dim).p(8)))
      .when(!view.missing && !view.fields.length, (el) => el.child(div().p(8).text_color(t.dim).child("This workflow has no inputs."))))
    .when(Boolean(note), (el) => el.child(note))
    .child(h_flex().flex_none().gap(8).items_center()
      .child(div().flex_1().min_w(0).truncate().text_size(11).text_color(t.dim).child(view.url ? "o open the run · esc close" : "⌘↵ run · tab next · ? keys · esc back"))
      .child(action(t, "flow-back", view.url ? "Close" : "Back", false, () => back(view)))
      .child(action(t, "flow-run", view.url ? "Open run" : view.busy ? "Starting…" : "Run workflow", true, (_e, cx) => run(view, cx))))
    .when(Boolean(view.help), (el) => el.child(keyPanel(t, [["KEYS", [
      ["tab ⇧tab ↵ ↓↑ ^J ^K", "next, previous field"], ["↵ space", "change the branch, on its row"], ["h l ← →", "choose an option"],
      ["space", "turn a checkbox on or off"], ["⌘↵", "run the workflow, from anywhere"], ["o", "open the run, after it started"],
      ["?", "this list, in an empty field"], ["esc", "back to the workflows"],
    ]]])));
}
