import { test } from "node:test";
import assert from "node:assert/strict";
import { marksIn, nextUnread, spaceOfTerminal, unreadOf, needsYou } from "./unread.js";

const term = (address, space, labels = {}) => ({ address, state: "live", labels: { "herdr.space": space, ...labels } });

test("spaceOfTerminal: a remote terminal's space has its machine in front", () => {
  assert.equal(spaceOfTerminal(term("t1", "sp1")), "sp1");
  assert.equal(spaceOfTerminal(term("vps/t1", "sp1")), "vps/sp1");
  assert.equal(spaceOfTerminal({ address: "t2", labels: {} }), null);
});

test("unreadOf: done agents and marked terminals, the longest wait first, one per space", () => {
  const agents = [
    { address: "t1", space: "a", status: "done", since: 300 },
    { address: "t2", space: "b", status: "working", since: 100 },
    { address: "t3", space: "c", status: "done", since: 200 },
    { address: "t4", space: "c", status: "done", since: 250 },
  ];
  const terminals = [term("t2", "b", { "mh.unread": "1" }), term("t9", "d", { "mh.unread": "1796764545368" }), { ...term("t8", "e", { "mh.unread": "1" }), state: "exited" }];
  const list = unreadOf(agents, terminals);
  assert.deepEqual(list.map((e) => [e.space, e.by, e.terminal]), [["b", "mark", "t2"], ["c", "done", "t3"], ["a", "done", "t1"], ["d", "mark", null]]);
});

test("unreadOf: idle and blocked agents are not unread", () => {
  assert.deepEqual(unreadOf([{ address: "t1", space: "a", status: "idle" }, { address: "t2", space: "b", status: "blocked" }], []), []);
});

test("marksIn: only the marks of the shown space", () => {
  const ts = [term("t1", "a", { "mh.unread": "1" }), term("t2", "b", { "mh.unread": "1" }), term("t3", "a")];
  assert.deepEqual(marksIn(ts, "a"), ["t1"]);
});

test("nextUnread: skips the shown space", () => {
  const list = [{ space: "a" }, { space: "b" }];
  assert.equal(nextUnread(list, "a").space, "b");
  assert.equal(nextUnread(list, "x").space, "a");
  assert.equal(nextUnread([{ space: "a" }], "a"), null);
});

test("needsYou: blocked agents and unread spaces' agents, longest wait first, not the focused one", () => {
  const agents = [
    { address: "t1", space: "s1", pane: "p1", status: "blocked", since: 300 },
    { address: "t2", space: "s2", pane: "p2", status: "done", since: 100 },
    { address: "t3", space: "s3", pane: "p3", status: "working", since: 50 },
    { address: "t4", space: "s4", pane: "p4", status: "idle", since: 10 },
    { address: "t5", space: "s5", pane: "p5", status: "blocked", since: 5 },
  ];
  const unread = [{ space: "s2", terminal: "t2" }, { space: "s4", terminal: null }, { space: "gone", terminal: null }];
  assert.deepEqual(needsYou(agents, unread, "p5").map((a) => a.address), ["t4", "t2", "t1"]);
  assert.deepEqual(needsYou(agents, [], null).map((a) => a.address), ["t5", "t1"]);
  assert.deepEqual(needsYou([], unread, null), []);
});
