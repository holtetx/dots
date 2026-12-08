// Run: node mods/mh-spaces/title.test.mjs
import assert from "node:assert";
import { recapOf, telling } from "./title.js";

const A = (title) => ({ title, address: "t1", program: { name: "Claude Code", key: "claude" } });

assert.equal(telling(A("✳ /review-all with entur-kompass")), "review-all with entur-kompass");
assert.equal(telling(A("Jira board task status")), "Jira board task status");
assert.equal(telling(A("~/d/e/a/automat-app")), null);
assert.equal(telling(A("/Users/me/dots")), null);
assert.equal(telling(A("C:\\Users\\me")), null);
assert.equal(telling(A("me@host")), null);

// recapOf: the agent's own report, once it no longer works.
assert.equal(recapOf({ msg: "answer: Run the migration on prd? (Yes · No)", kind: "question", state: "blocked" }, "blocked"), "asks: Run the migration on prd? (Yes · No)");
assert.equal(recapOf({ msg: "trust this folder", kind: "permission", state: "blocked" }, "blocked"), "needs: trust this folder");
assert.equal(recapOf({ msg: "PR #19 open;\n merge is yours", state: "done" }, "idle"), "PR #19 open; merge is yours");
assert.equal(recapOf({ msg: "Running the tests", state: "working" }, "working"), null);
assert.equal(recapOf({ msg: "", state: "done" }, "done"), null);
assert.equal(recapOf(undefined, "idle"), null);
