import { test } from "node:test";
import assert from "node:assert/strict";
import { alias, aliasPath } from "./alias.js";

test("alias: off leaves names alone; on gives the same fake name every time", () => {
  assert.equal(alias("secret-repo", false), "secret-repo");
  const a = alias("secret-repo", true);
  assert.notEqual(a, "secret-repo");
  assert.match(a, /^[a-z]+-[a-z]+$/);
  assert.equal(alias("secret-repo", true), a);
  assert.notEqual(alias("other-repo", true), a);
  assert.equal(alias(null, true), null);
  assert.equal(alias("", true), "");
});

test("aliasPath: only a fake last part shows", () => {
  assert.equal(aliasPath("~/dev/repos/secret", false), "~/dev/repos/secret");
  assert.equal(aliasPath("~/dev/repos/secret", true), `~/${alias("secret", true)}`);
  assert.equal(aliasPath("/Users/me/dev/secret/", true), `~/${alias("secret", true)}`);
  assert.equal(aliasPath("~", true), "~");
});
