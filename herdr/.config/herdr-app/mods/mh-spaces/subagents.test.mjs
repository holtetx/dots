import test from "node:test";
import assert from "node:assert/strict";
import { metaOf, metaPath, namedBranch } from "./subagents.js";

test("metaPath: beside the transcript", () => {
  assert.equal(metaPath("/p/subagents/agent-a1.jsonl"), "/p/subagents/agent-a1.meta.json");
  assert.equal(metaPath("/p/subagents/workflows/wf_1/agent-a1.jsonl"), "/p/subagents/workflows/wf_1/agent-a1.meta.json");
  assert.equal(metaPath("/tmp/out.log"), null);
  assert.equal(metaPath(undefined), null);
});

test("metaOf: the description and the worktree", () => {
  assert.deepEqual(metaOf('{"description":"Implement #305\\n favicon","worktreePath":"/r/.claude/worktrees/agent-a1"}'), { name: "Implement #305 favicon", worktree: "/r/.claude/worktrees/agent-a1", phase: null });
  assert.deepEqual(metaOf('{"agentType":"Explore"}'), { name: null, worktree: null, phase: null });
  assert.deepEqual(metaOf('{"agentType":"workflow-subagent","description":"designer A","workflowPhase":"Design"}'), { name: "designer A", worktree: null, phase: "Design" });
  assert.equal(metaOf("not json"), null);
  assert.equal(metaOf(""), null);
});

test("namedBranch: not Claude Code's placeholder, not nothing", () => {
  assert.equal(namedBranch("feat/305-favicon"), "feat/305-favicon");
  assert.equal(namedBranch("worktree-agent-a1"), null);
  assert.equal(namedBranch(null), null);
});
