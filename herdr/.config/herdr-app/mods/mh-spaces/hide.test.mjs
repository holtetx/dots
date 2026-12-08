// The choke point for name hiding (shared("mh.hide"), alias.js): a line in the chrome that draws a
// folder, repo, space or branch name must pass it through alias() or aliasPath(), or say why not
// with a trailing "// shown: <reason>". A new place that forgets fails here, not on a screen share.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const mods = new URL("..", import.meta.url).pathname;
// The chrome that is on screen during a share. Dialogs (board, tasks, cmd-k, links) are not hidden: see AGENTS.local.md.
const FILES = ["mh-spaces/main.js", "mh-spaces/bar.js", "mh-spaces/card.js", "mh-spaces/inbox.js", "mh-spaces/pr.js", "mh-deck/main.js", "mh-pane/main.js", "mh-toast/main.js", "mh-quick/main.js"];
// Something drawn: text handed to an element or a tooltip.
const DRAWS = /\.(child|children|tooltip)\(/;
// A name: a branch, a base branch, a folder, a path, or a space's or folder's name. `.top(` and friends are layout calls.
const NAME = /\.(branch|base|folder|cwd|repo)\b(?!\()|\b[wfs]\.name\b|\.top\b(?!\()/;
// Hidden, excused, or drawn only while names are not hidden.
const SAFE = /alias(Path)?\(|\/\/ shown: |!(this\.|view\.)?hide\b/;
// Strings, comments and "is there one?" tests are not drawn.
const bare = (line) => line.replace(/Boolean\([^()]*\)/g, "").replace(/\/\/ (?!shown: ).*$/, "").replace(/"(?:[^"\\]|\\.)*"/g, '""').replace(/`(?:[^`\\$]|\\.|\$(?!\{))*`/g, "``");

export function leaks(text) {
  return text.split("\n").map((line, i) => [i + 1, line]).filter(([, line]) => {
    const code = bare(line);
    return DRAWS.test(code) && NAME.test(code) && !SAFE.test(line);
  });
}

test("leaks: a drawn name without alias() is found, a hidden or excused one is not", () => {
  assert.equal(leaks("el.child(g.branch)").length, 1);
  assert.equal(leaks("el.tooltip(`on ${w.name}`)").length, 1);
  assert.equal(leaks("el.child(alias(g.branch, hide))").length, 0);
  assert.equal(leaks("el.child(g.branch) // shown: the dialog is not hidden").length, 0);
  assert.equal(leaks('el.id("bar-branch").child(div().top(2))').length, 0);
  assert.equal(leaks("const b = g.branch;").length, 0);
  assert.equal(leaks("el.when(Boolean(g?.branch), (el) => el.child(icon))").length, 0);
  assert.equal(leaks("el.when(!this.hide, (el) => el.tooltip(b.branch))").length, 0);
});

for (const file of FILES) test(`no unhidden name is drawn in ${file}`, () => {
  const found = leaks(readFileSync(mods + file, "utf8"));
  assert.deepEqual(found.map(([n, line]) => `${file}:${n}: ${line.trim().slice(0, 120)}`), []);
});
