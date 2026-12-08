import { test } from "node:test";
import assert from "node:assert/strict";
import { MAX, can, empty, go, visit } from "./nav.js";

const e = (space, tab = "t") => ({ space, tab });
const all = () => true;
// A move lands: the app shows the entry.
const land = (h, entry) => visit(h, entry, 0);

test("A, B, C: back twice shows A, forward shows B", () => {
  const h = empty();
  for (const s of ["A", "B", "C"]) visit(h, e(s), 0);
  land(h, go(h, -1, all, 0));
  const a = go(h, -1, all, 0);
  assert.equal(a.space, "A");
  land(h, a);
  assert.equal(go(h, 1, all, 0).space, "B");
});

test("a back or forward move does not push", () => {
  const h = empty();
  for (const s of ["A", "B", "C"]) visit(h, e(s), 0);
  land(h, go(h, -1, all, 0));
  assert.equal(h.list.length, 3);
  assert.equal(can(h, 1, all), true);
});

test("what shows between the space and the tab command is not a visit", () => {
  const h = empty();
  visit(h, e("A", "a1"), 0);
  visit(h, e("A", "a2"), 0);
  visit(h, e("B", "b1"), 0);
  const back = go(h, -1, all, 0);
  assert.deepEqual(back, e("A", "a2"));
  visit(h, e("A", "a1"), 10); // the space shows its own tab first
  visit(h, e("A", "a2"), 20);
  assert.equal(h.list.length, 3);
  assert.equal(go(h, 1, all, 30).space, "B");
});

test("a move that never lands stops holding visits back", () => {
  const h = empty();
  visit(h, e("A"), 0);
  visit(h, e("B"), 0);
  go(h, -1, all, 0);
  visit(h, e("C"), 5000);
  assert.deepEqual(h.list.map((x) => x.space), ["A", "C"]);
});

test("a new place drops what was forward", () => {
  const h = empty();
  for (const s of ["A", "B", "C"]) visit(h, e(s), 0);
  land(h, go(h, -1, all, 0));
  visit(h, e("D"), 0);
  assert.deepEqual(h.list.map((x) => x.space), ["A", "B", "D"]);
  assert.equal(can(h, 1, all), false);
});

test("closing B then going back skips it", () => {
  const h = empty();
  for (const s of ["A", "B", "C"]) visit(h, e(s), 0);
  const alive = (x) => x.space !== "B";
  assert.equal(go(h, -1, alive, 0).space, "A");
  assert.deepEqual(h.list.map((x) => x.space), ["A", "C"]);
  assert.equal(can(h, -1, alive), false);
});

test("nowhere to go: null, and the same place twice is one entry", () => {
  const h = empty();
  assert.equal(go(h, -1, all), null);
  visit(h, e("A"), 0);
  visit(h, e("A"), 0);
  assert.equal(h.list.length, 1);
  assert.equal(can(h, -1, all), false);
  // A, B, A with B gone: both sides of the gap are the same place.
  visit(h, e("B"), 0);
  visit(h, e("A"), 0);
  assert.equal(can(h, -1, (x) => x.space !== "B"), false);
});

test("keeps the last 50", () => {
  const h = empty();
  for (let i = 0; i < 70; i++) visit(h, e(`s${i}`), 0);
  assert.equal(h.list.length, MAX);
  assert.equal(h.list.at(-1).space, "s69");
  assert.equal(h.at, MAX - 1);
});
