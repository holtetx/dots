import { test } from "node:test";
import assert from "node:assert/strict";
import { busy, startPass } from "./pass.js";

const cx = { spawn: (f) => f(cx) };
const quiet = console.log;

test("a pass that throws clears its flag", async () => {
  const view = {};
  console.log = () => {};
  startPass(view, "busy", cx, "t", async () => { throw new Error("x"); });
  await new Promise((r) => setTimeout(r));
  console.log = quiet;
  assert.equal(view.busy, 0);
  assert.equal(busy(view, "busy"), false);
});

test("a stranded pass is replaced after 2 min and does not clear the new one", async () => {
  const view = {};
  let release, wasCurrent;
  startPass(view, "busy", cx, "t", (cx, current) => new Promise((r) => (release = () => r(wasCurrent = current()))));
  assert.equal(busy(view, "busy"), true);
  assert.equal(busy(view, "busy", Date.now() + 120001), false);
  const now = Date.now, later = now() + 120001;
  Date.now = () => later;
  assert.equal(busy(view, "busy"), false);
  startPass(view, "busy", cx, "t", () => new Promise(() => {}));
  Date.now = now;
  const second = view.busy;
  release();
  await new Promise((r) => setTimeout(r));
  assert.equal(wasCurrent, false);
  assert.equal(view.busy, second);
});
