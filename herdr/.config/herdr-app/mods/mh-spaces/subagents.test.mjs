import test from "node:test";
import assert from "node:assert/strict";
import { metaOf, metaPath } from "./subagents.js";

test("metaPath: beside the transcript", () => {
  assert.equal(metaPath("/p/subagents/agent-a1.jsonl"), "/p/subagents/agent-a1.meta.json");
  assert.equal(metaPath("/tmp/out.log"), null);
  assert.equal(metaPath(undefined), null);
});

test("metaOf: the description and the worktree", () => {
  assert.deepEqual(metaOf('{"description":"Implement #305\\n favicon","worktreePath":"/r/.claude/worktrees/agent-a1"}'), { name: "Implement #305 favicon", worktree: "/r/.claude/worktrees/agent-a1" });
  assert.deepEqual(metaOf('{"agentType":"Explore"}'), { name: null, worktree: null });
  assert.deepEqual(metaOf("not json"), { name: null, worktree: null });
});
