// Run: node mods/mh-spaces/title.test.mjs
import assert from "node:assert";
import { commandOf, recapOf, telling } from "./title.js";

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

assert.equal(commandOf(["/opt/homebrew/opt/mise/bin/mise", "run", "dev"]), "mise run dev");
assert.equal(commandOf(["node", "/x/node_modules/.bin/vite", "--port", "3"]), "node vite");
assert.equal(commandOf(["npm", "run", "test:watch", "--", "src/a.test.ts"]), "npm run test:watch");
assert.equal(commandOf(["psql", "postgres://app:s3cret@db/prod"]), "psql");
assert.equal(commandOf(["curl", "-H", "Authorization: Bearer abc", "https://x"]), "curl");
assert.equal(commandOf(["env", "TOKEN=abc", "deploy"]), "env");
assert.equal(commandOf(["a", "b", "c", "d", "e"]), "a b c d");
assert.equal(commandOf([]), null);
assert.equal(commandOf(undefined), null);
assert.equal(commandOf(["/opt/homebrew/bin/fish", "-lic", "command $argv[2..]", "sleep", "90"]), null);
assert.equal(commandOf(["bash", "deploy.sh"]), "bash deploy.sh");
