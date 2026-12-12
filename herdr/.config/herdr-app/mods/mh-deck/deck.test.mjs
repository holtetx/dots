import { test } from "node:test";
import assert from "node:assert/strict";
import { age, columns, folderOf, order, prOf, withFlows } from "./deck.js";

const a = (address, status, since, seq = 0) => ({ address, status, since, seq });

test("columns: one per status, in the order needs you, working, done, idle", () => {
  const cols = columns([a("t1", "idle", 1), a("t2", "blocked", 2), a("t3", "working", 3), a("t4", "done", 4)]);
  assert.deepEqual(cols.map((c) => c.label), ["NEEDS YOU", "WORKING", "DONE", "IDLE"]);
  assert.deepEqual(order(cols), ["t2", "t3", "t4", "t1"]);
});

test("columns: the one that waited longest is first; working ones newest first", () => {
  const cols = columns([a("b-new", "blocked", 200), a("b-old", "blocked", 100), a("w-old", "working", 100), a("w-new", "working", 200)]);
  assert.deepEqual(order(cols), ["b-old", "b-new", "w-new", "w-old"]);
});

test("columns: an unknown since goes last", () => {
  assert.deepEqual(order(columns([a("x", "idle", null), a("y", "idle", 5)])), ["y", "x"]);
});

test("age", () => {
  const now = 1e9;
  assert.equal(age(null, now), "");
  assert.equal(age(now - 30e3, now), "now");
  assert.equal(age(now - 5 * 60e3, now), "5m");
  assert.equal(age(now - 3 * 3600e3, now), "3h");
  assert.equal(age(now - 50 * 3600e3, now), "2d");
});

test("folderOf: a pin wins, then the deepest path; \"\" pins to Other", () => {
  const sf = {
    folders: [
      { id: "f1", name: "dev", color: "sky", paths: { "": { paths: ["/u/dev"] } } },
      { id: "f2", name: "dots", color: "red", paths: { "": { paths: ["/u/dev/dots"] }, vps: { paths: ["/home/x/dots"] } } },
    ],
    pins: { s3: "f1", s4: "" },
  };
  assert.equal(folderOf(sf, { id: "s1", machine: null }, ["/u/dev/dots/herdr"]).id, "f2");
  assert.equal(folderOf(sf, { id: "s2", machine: null }, ["/u/dev/other", null]).id, "f1");
  assert.equal(folderOf(sf, { id: "s3", machine: null }, ["/u/dev/dots"]).id, "f1");
  assert.equal(folderOf(sf, { id: "s4", machine: null }, ["/u/dev/dots"]), null);
  assert.equal(folderOf(sf, { id: "vps/s5", machine: "vps" }, ["/home/x/dots/a"]).id, "f2");
  assert.equal(folderOf(sf, { id: "s6", machine: null }, ["/u/devs"]), null);
  assert.equal(folderOf(null, { id: "s7", machine: null }, ["/u"]), null);
});

test("prOf: an open PR before a merged one; issues are not PRs", () => {
  const items = { a: { kind: "pr", state: "merged", number: 1 }, b: { kind: "pr", state: "open", number: 2 }, c: { kind: "issue", state: "issue-open", number: 3 } };
  assert.equal(prOf(["a", "c", "b"], items).number, 2);
  assert.equal(prOf(["a", "c"], items).number, 1);
  assert.equal(prOf(["c"], items), null);
  assert.equal(prOf(undefined, items), null);
});

test("withFlows: an idle agent whose workflow runs is working", () => {
  const terms = [
    { address: "t1", labels: { "claude.running": '[{"kind":"workflow","run":"wf_1"}]' } },
    { address: "t2", labels: { "claude.running": '[{"kind":"shell","name":"dev"}]' } },
    { address: "t3", labels: { "claude.running": "not json" } },
  ];
  const out = withFlows([a("t1", "idle"), a("t2", "idle"), a("t3", "idle"), a("t4", "blocked")], terms);
  assert.deepEqual(out.map((x) => x.status), ["working", "idle", "idle", "blocked"]);
  // A blocked or done agent keeps its status: it waits on you, workflow or not.
  assert.equal(withFlows([a("t1", "blocked")], terms)[0].status, "blocked");
});
