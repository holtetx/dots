import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { fillOf, markOf, pick, RED } from "./colors.js";

const mods = new URL("..", import.meta.url).pathname;

test("every mod's colors.js is the same file", () => {
  const own = readFileSync(`${mods}mh-spaces/colors.js`, "utf8");
  const copies = readdirSync(mods).filter((m) => existsSync(`${mods}${m}/colors.js`));
  assert.ok(copies.length > 1);
  for (const m of copies) assert.equal(readFileSync(`${mods}${m}/colors.js`, "utf8"), own, m);
});

test("markOf: the pastel on dark, darker on light, nothing for an unknown name", () => {
  assert.equal(markOf("ansi6", true), "#6fc7bd");
  assert.equal(markOf("ansi6", false), "#49837d");
  assert.equal(markOf("nope", true), undefined);
});

test("fillOf: a hex as it is, a name through markOf, else the theme's key", () => {
  assert.equal(fillOf("#123456", {}, true), "#123456");
  assert.equal(fillOf("ansi6", {}, true), "#6fc7bd");
  assert.equal(fillOf("accent", { accent: "#abcdef" }, true), "#abcdef");
});

test("pick: [light, dark]", () => {
  assert.equal(pick(RED, false), RED[0]);
  assert.equal(pick(RED, true), RED[1]);
});
