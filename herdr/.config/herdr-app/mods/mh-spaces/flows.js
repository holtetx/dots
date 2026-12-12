// Claude Code workflows (the Workflow tool) in claude.running: a run's entry ({kind: "workflow", run, file: its
// journal.jsonl, script}) and its agents ({kind: "agent", run, phase}), from hooks/herdr-activity.sh.
// Not GitHub's workflows (workflows.js). No Herdr imports: tested in flows.test.mjs.

// Journal lines that end an agent (with agentId) or the run (without). Keep in step with flow_ended in the hook.
const END = /^(result|completed|complete|finished|done|failed|error|errored|cancelled|canceled|stopped|killed|aborted)$/;

// The script's `export const meta = {...}` -> its phases' titles, in order. The literal is JS, not JSON:
// read the titles out of the phases array rather than evaluate it.
export function phasesOf(script) {
  if (typeof script !== "string") return [];
  const at = script.search(/\bphases\s*:\s*\[/);
  if (at < 0) return [];
  let depth = 0;
  let end = -1;
  for (let i = script.indexOf("[", at); i < script.length; i++) {
    if (script[i] === "[") depth++;
    else if (script[i] === "]" && --depth === 0) { end = i; break; }
  }
  if (end < 0) return [];
  return [...script.slice(at, end).matchAll(/\btitle\s*:\s*(['"`])((?:\\.|(?!\1).)*)\1/g)].map((m) => m[2].replace(/\\(.)/g, "$1"));
}

// journal.jsonl -> { agents: [{ id, label, phase, state: "running" | <end type> }] in start order, ended: <end type> | null }.
// A half-written last line is skipped: it is read again on the next pass.
export function journalOf(text) {
  const agents = new Map();
  let ended = null;
  for (const line of (text ?? "").split("\n")) {
    let e;
    try {
      e = JSON.parse(line);
    } catch {
      continue;
    }
    if (!e || typeof e.type !== "string") continue;
    if (e.agentId) {
      const a = agents.get(e.agentId) ?? { id: e.agentId, label: null, phase: null, state: "running" };
      if (e.label) a.label = e.label;
      if (e.phase) a.phase = e.phase;
      if (END.test(e.type)) a.state = e.type;
      agents.set(e.agentId, a);
    } else if (END.test(e.type)) ended = e.type;
  }
  return { agents: [...agents.values()], ended };
}

// Where the run is: the phase its newest agent is in, and that phase's place among the script's (1-based, 0: not listed).
export function progressOf(journal, phases) {
  const started = journal?.agents ?? [];
  const phase = started.length ? started[started.length - 1].phase : null;
  const at = phase ? phases.indexOf(phase) + 1 : 0;
  return { phase, at, of: phases.length };
}

// The run's agent id, from an entry's transcript (…/agent-<id>.jsonl).
export const agentIdOf = (file) => (typeof file === "string" ? (file.match(/\/agent-([^/]+)\.jsonl$/)?.[1] ?? null) : null);

// claude.running items -> the same items with each run's agents gathered under it:
// [{ kind: "workflow", run, name, …, agents: [...] }, ...others]. A run with agents but no entry of its own (the hook
// missed the Workflow call) gets one named after the run. Runs keep their first item's place.
export function grouped(items) {
  const out = [];
  const runs = new Map();
  for (const it of items ?? []) {
    if (!it?.run || (it.kind !== "workflow" && it.kind !== "agent")) {
      out.push(it);
      continue;
    }
    let g = runs.get(it.run);
    if (!g) {
      g = { kind: "workflow", run: it.run, name: it.run, detail: "", file: null, agents: [], owner: it.owner };
      runs.set(it.run, g);
      out.push(g);
    }
    if (it.kind === "workflow") Object.assign(g, { ...it, agents: g.agents });
    else {
      g.agents.push(it);
      // Without the run's own entry, its journal is beside its agents' transcripts.
      if (!g.file && typeof it.file === "string") g.file = it.file.replace(/\/[^/]+$/, "/journal.jsonl");
    }
  }
  return out;
}
