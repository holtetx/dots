import { test } from "node:test";
import assert from "node:assert/strict";
import { MAX, closedOf, push, reopen, tabsOf } from "./closed.js";

const spaces = [
  { id: "s1", machine: null, folder: "/u/dots", tabs: [{ id: "a", named: false, name: "1" }, { id: "b", named: true, name: "logs" }] },
  { id: "vps/s2", machine: "vps", folder: "/home", tabs: [{ id: "vps/c", named: false, name: "1" }] },
];
const panes = [
  { tab: "a", terminal: "t1", cwd: "/u/dots" },
  { tab: "a", terminal: "t2", cwd: "/u/dots/x" },
  { tab: "b", terminal: "t3", cwd: "/var/log" },
  { tab: "b", terminal: null, mod: "files" },
];
const terminals = [{ address: "t2", labels: { "claude.session": "abc", "claude.cwd": "/u/dots/wt" } }, { address: "t1", labels: {} }, { address: "t3" }];

test("tabsOf: the Claude session and its folder; a shell tab's folder; local spaces only", () => {
  const tabs = tabsOf(spaces, panes, terminals);
  assert.deepEqual(tabs.a, { space: "s1", name: null, folder: "/u/dots/wt", session: "abc" });
  assert.deepEqual(tabs.b, { space: "s1", name: "logs", folder: "/var/log", session: null });
  assert.equal("vps/c" in tabs, false);
});

test("closedOf: what is gone; many at once is not a close", () => {
  const before = tabsOf(spaces, panes, terminals);
  assert.deepEqual(closedOf(before, { b: before.b }), [before.a]);
  assert.deepEqual(closedOf(before, before), []);
  const many = Object.fromEntries(["p", "q", "r", "s"].map((id) => [id, { space: "s", folder: "/" }]));
  assert.deepEqual(closedOf(many, {}), []);
});

test("push: newest last, at most 20, none without a folder", () => {
  let list = [];
  for (let i = 0; i < 25; i++) list = push(list, [{ space: "s", folder: `/f${i}` }], i);
  assert.equal(list.length, MAX);
  assert.equal(list.at(-1).folder, "/f24");
  assert.equal(push([], [{ space: "s", folder: null }], 1).length, 0);
});

test("reopen: the same conversation in the same space; a new space when it is gone", () => {
  const rec = { space: "s1", name: null, folder: "/u/dots", session: "abc" };
  assert.deepEqual(reopen(rec, ["s1"]), { command: "tab.new", args: { folder: "/u/dots", argv: ["claude", "--resume", "abc"], space: "s1", name: "Claude" } });
  assert.deepEqual(reopen(rec, []), { command: "space.new", args: { folder: "/u/dots", argv: ["claude", "--resume", "abc"], machine: "" } });
  assert.deepEqual(reopen({ space: "s1", name: "logs", folder: "/var/log", session: null }, ["s1"]), { command: "tab.new", args: { folder: "/var/log", space: "s1", name: "logs" } });
  assert.deepEqual(reopen({ space: "s1", name: null, folder: "/x", session: null }, ["s1"]), { command: "tab.new", args: { folder: "/x", space: "s1" } });
});
