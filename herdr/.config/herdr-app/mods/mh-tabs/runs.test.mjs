import { test } from "node:test";
import assert from "node:assert/strict";
import { runsFor } from "./runs.js";

const cfg = {
  "~/dev/site": [{ name: "dev", argv: ["npm", "run", "dev"] }, { name: "test", argv: "npm test -- --watch" }, { name: "broken" }],
  "~/dev/site/api": [{ name: "api", argv: ["go", "run", "."] }],
  "/srv": "nope",
};

test("runsFor: the deepest folder that holds the place; ~ is this Mac's home", () => {
  assert.deepEqual(runsFor(cfg, "/u/me/dev/site/web", "/u/me").map((c) => c.name), ["dev", "test"]);
  assert.deepEqual(runsFor(cfg, "/u/me/dev/site/api/x", "/u/me").map((c) => c.name), ["api"]);
  assert.deepEqual(runsFor(cfg, "/u/me/dev/sites", "/u/me"), []);
  assert.deepEqual(runsFor(cfg, "/srv/x", "/u/me"), []);
  assert.deepEqual(runsFor(null, "/x", "/u/me"), []);
  assert.deepEqual(runsFor(cfg, null, "/u/me"), []);
});

test("runsFor: a string is run by the shell", () => {
  assert.deepEqual(runsFor(cfg, "/u/me/dev/site", "/u/me")[1].argv, ["sh", "-lc", "npm test -- --watch"]);
});
