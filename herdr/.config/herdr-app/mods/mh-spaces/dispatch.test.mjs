import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { RUBY, carry, dispatchOf, problem, runArgs, runUrl, workflowsOf } from "./dispatch.js";

test("dispatchOf finds workflow_dispatch in every form of on", () => {
  assert.deepEqual(dispatchOf("workflow_dispatch"), []);
  assert.deepEqual(dispatchOf(["push", "workflow_dispatch"]), []);
  assert.deepEqual(dispatchOf({ workflow_dispatch: null }), []);
  assert.equal(dispatchOf("push"), null);
  assert.equal(dispatchOf({ push: null }), null);
  assert.equal(dispatchOf(null), null);
});

test("dispatchOf reads inputs and their defaults", () => {
  const inputs = dispatchOf({ workflow_dispatch: { inputs: {
    env: { type: "choice", options: ["tst", "prd"], required: true },
    env2: { type: "choice", options: ["tst", "prd"], default: "prd" },
    force: { type: "boolean", default: "true" },
    off: { type: "boolean" },
    count: { type: "number", default: 10 },
    note: { description: "Why", required: true },
    where: { type: "environment" },
  } } });
  assert.deepEqual(inputs.map((i) => [i.name, i.type, i.value]), [
    ["env", "choice", "tst"], ["env2", "choice", "prd"], ["force", "boolean", true], ["off", "boolean", false],
    ["count", "number", "10"], ["note", "string", ""], ["where", "environment", ""],
  ]);
  assert.equal(inputs[5].description, "Why");
  assert.equal(inputs[5].required, true);
});

test("RUBY keeps YAML values as GitHub reads them", () => {
  const yaml = `name: Deploy
on:
  workflow_dispatch:
    inputs:
      confirm: &yn { type: choice, options: [yes, no], default: no, required: True }
      again: *yn
      day: { default: 2024-01-01 }
      count: { type: number, default: 10 }
      note: { default: ~ }
`;
  const [y, bad] = JSON.parse(execFileSync("/usr/bin/ruby", ["-ryaml", "-rjson", "-e", RUBY, JSON.stringify([yaml, "a: ["])], { encoding: "utf8" }));
  assert.equal(bad, null);
  assert.equal(y.name, "Deploy");
  assert.deepEqual(dispatchOf(y.on).map((i) => [i.name, i.type, i.value, i.required]), [
    ["confirm", "choice", "no", true], ["again", "choice", "no", true], ["day", "string", "2024-01-01", false],
    ["count", "number", "10", false], ["note", "string", "", false],
  ]);
  assert.deepEqual(dispatchOf(y.on)[0].options, ["yes", "no"]);
});

test("workflowsOf keeps runnable, enabled workflows, sorted by name", () => {
  const files = [{ path: ".github/workflows/b.yml" }, { path: ".github/workflows/a.yml" }, { path: ".github/workflows/c.yml" }, { path: ".github/workflows/d.yml" }];
  const parsed = [{ name: "Build", on: "workflow_dispatch" }, { on: ["workflow_dispatch"] }, { name: "CI", on: "push" }, null];
  assert.deepEqual(workflowsOf(files, parsed).map((w) => [w.name, w.file]), [["a.yml", "a.yml"], ["Build", "b.yml"]]);
  assert.deepEqual(workflowsOf(files, parsed, new Set([".github/workflows/b.yml"])).map((w) => w.file), ["a.yml"]);
});

test("carry keeps values of inputs that are still there", () => {
  const old = [{ name: "a", type: "string", value: "typed" }, { name: "b", type: "choice", value: "x" }, { name: "c", type: "string", value: "gone" }];
  const now = [{ name: "a", type: "string", value: "" }, { name: "b", type: "choice", options: ["y"], value: "y" }, { name: "c", type: "boolean", value: false }];
  assert.deepEqual(carry(now, old).map((i) => i.value), ["typed", "y", false]);
});

test("problem names a missing required input or a bad number", () => {
  const a = { name: "a", type: "string", required: true, value: " " };
  assert.deepEqual(problem([a]), { input: a, text: "a is required." });
  assert.equal(problem([{ name: "b", type: "boolean", required: true, value: false }]), null);
  assert.equal(problem([{ name: "n", type: "number", value: "ten" }])?.text, "n must be a number.");
  assert.equal(problem([{ name: "n", type: "number", value: "" }]), null);
});

test("runArgs sends every input with -f", () => {
  assert.deepEqual(runArgs("o/r", "x.yml", "main", [{ name: "a", value: "1=2" }, { name: "b", value: false }]),
    ["workflow", "run", "x.yml", "-R", "o/r", "--ref", "main", "-f", "a=1=2", "-f", "b=false"]);
});

test("runUrl finds the run in gh's output", () => {
  assert.equal(runUrl("✓ Created workflow_dispatch event for x.yml at main\nhttps://github.com/o/r/actions/runs/123\n"), "https://github.com/o/r/actions/runs/123");
  assert.equal(runUrl("To see runs for this workflow, try: gh run list"), null);
});
