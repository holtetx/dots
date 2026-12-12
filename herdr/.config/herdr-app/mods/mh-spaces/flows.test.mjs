import test from "node:test";
import assert from "node:assert/strict";
import { agentIdOf, grouped, journalOf, phasesOf, progressOf } from "./flows.js";

const SCRIPT = `export const meta = {
  name: 'wedding-redesign-exploration',
  description: 'Five designers, a judge, three builders',
  phases: [
    { title: 'Design', detail: 'five designers, one Paper file each' },
    { title: "Judge", detail: 'score [the] five' },
    { title: \`Compose\` },
  ],
}
const X = { title: 'not a phase' }`;

test("phasesOf: the meta's phase titles, nothing else", () => {
  assert.deepEqual(phasesOf(SCRIPT), ["Design", "Judge", "Compose"]);
  assert.deepEqual(phasesOf("export const meta = { name: 'x' }"), []);
  assert.deepEqual(phasesOf("phases: [ { title: 'cut"), []);
  assert.deepEqual(phasesOf(null), []);
});

test("journalOf: agents in start order, their end, the run's end", () => {
  const j = journalOf([
    '{"type":"launched"}',
    '{"type":"started","agentId":"a1","label":"designer A","phase":"Design"}',
    '{"type":"started","agentId":"a2","label":"designer B","phase":"Design"}',
    '{"type":"result","agentId":"a1","result":"…"}',
    '{"type":"started","agentId":"a3","lab', // half written
  ].join("\n"));
  assert.deepEqual(j.agents.map((a) => [a.id, a.label, a.phase, a.state]), [["a1", "designer A", "Design", "result"], ["a2", "designer B", "Design", "running"]]);
  assert.equal(j.ended, null);
  assert.equal(journalOf('{"type":"launched"}\n{"type":"failed"}').ended, "failed");
  assert.deepEqual(journalOf(""), { agents: [], ended: null });
});

test("progressOf: the newest agent's phase and its place", () => {
  const j = journalOf('{"type":"started","agentId":"a1","phase":"Design"}\n{"type":"started","agentId":"a9","phase":"Judge"}');
  assert.deepEqual(progressOf(j, ["Design", "Judge", "Compose"]), { phase: "Judge", at: 2, of: 3 });
  assert.deepEqual(progressOf(journalOf(""), ["Design"]), { phase: null, at: 0, of: 1 });
  assert.deepEqual(progressOf(j, []), { phase: "Judge", at: 0, of: 0 });
});

test("agentIdOf", () => {
  assert.equal(agentIdOf("/s/subagents/workflows/wf_1/agent-a7fb.jsonl"), "a7fb");
  assert.equal(agentIdOf("/tmp/out.log"), null);
});

test("grouped: a run's agents under it, other items in place", () => {
  const shell = { kind: "shell", name: "dev" };
  const lone = { kind: "agent", name: "Explore x" };
  const flow = { kind: "workflow", run: "wf_1", name: "explore", file: "/s/wf_1/journal.jsonl" };
  const a = { kind: "agent", run: "wf_1", name: "designer A", file: "/s/wf_1/agent-a.jsonl" };
  const b = { kind: "agent", run: "wf_2", name: "judge", file: "/s/wf_2/agent-b.jsonl" };
  const out = grouped([shell, flow, lone, a, b]);
  assert.deepEqual(out.map((it) => it.kind), ["shell", "workflow", "agent", "workflow"]);
  assert.equal(out[1].name, "explore");
  assert.deepEqual(out[1].agents, [a]);
  // A run seen only through its agents: named after the run, its journal beside them.
  assert.equal(out[3].name, "wf_2");
  assert.equal(out[3].file, "/s/wf_2/journal.jsonl");
  assert.deepEqual(out[3].agents, [b]);
  // The run's own entry after its agents still names the group.
  assert.equal(grouped([a, flow])[0].name, "explore");
  assert.deepEqual(grouped(undefined), []);
});
