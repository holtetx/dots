import { test } from "node:test";
import assert from "node:assert/strict";
import { parseLsof, parsePs, portsByTerminal } from "./ports.js";

test("parseLsof: ports per pid, IPv4 and IPv6", () => {
  const m = parseLsof("p410\nn*:5173\nn[::1]:5173\np77\nn127.0.0.1:8123\nn*:9000\n");
  assert.deepEqual([...m.get(410)], [5173]);
  assert.deepEqual([...m.get(77)], [8123, 9000]);
  assert.equal(parseLsof("p9\nn*:61153\n").size, 0); // handed out by the system: not a server someone started
});

test("parsePs", () => {
  assert.equal(parsePs("  410   400\n400 1\n").get(410), 400);
});

test("portsByTerminal: only processes under a terminal, by the nearest one", () => {
  const listening = parseLsof("p410\nn*:5173\np900\nn*:7000\np500\nn*:8123\np501\nn*:3000\n");
  const parents = parsePs("410 400\n400 300\n300 1\n900 1\n500 450\n450 1\n501 450\n");
  const by = portsByTerminal(listening, parents, [{ address: "t1", pid: 300 }, { address: "t2", pid: 450 }, { address: "t3", pid: null }]);
  assert.deepEqual(by.get("t1"), [5173]);
  assert.deepEqual(by.get("t2"), [3000, 8123]);
  assert.equal(by.size, 2);
});

test("portsByTerminal: a parent loop ends", () => {
  const by = portsByTerminal(parseLsof("p5\nn*:1\n"), parsePs("5 6\n6 5\n"), [{ address: "t1", pid: 9 }]);
  assert.equal(by.size, 0);
});
