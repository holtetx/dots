// Links a GitHub PR or issue URL, or a Jira issue URL, to the agent in this terminal (herdr-core doc `mh-links`, see mods/mh-spaces/docs.js). Outside Herdr it does nothing.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { homedir } from "node:os";

// Only a GitHub PR or issue, or a Jira issue: the sidebar opens links with `open`, so nothing else may get in.
const url = process.argv[2]?.match(/^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/(?:pull|issues)\/\d+(?=[/?#]|$)/)?.[0]
  ?? jiraUrl(process.argv[2]);
// A Jira URL that names an issue (/browse/KEY, ?selectedIssue=KEY, /issues/KEY) as https://<site>/browse/KEY.
// Only on the Mac with mh-jira in Herdr's mh-state.json (the work Mac).
function jiraUrl(text) {
  let state = {};
  try {
    state = JSON.parse(readFileSync(`${process.env.HERDR_APP_HOME || `${homedir()}/.config/herdr-app`}/mh-state.json`, "utf8"));
  } catch {}
  if (!state["mh-jira"]) return null;
  const m = String(text ?? "").trim().match(/^https:\/\/([a-z0-9-]+\.atlassian\.net)[^\s]*?(?:\/browse\/|[?&]selectedIssue=|\/issues\/)([A-Z][A-Z0-9_]*-\d+)(?=$|[/?&#])/);
  return m ? `https://${m[1]}/browse/${m[2]}` : null;
}
if (!url) {
  console.error("usage: node herdr-link.mjs https://github.com/<owner>/<repo>/(pull|issues)/<number> | https://<site>.atlassian.net/browse/<KEY-1> (Jira: only with mh-jira in Herdr's mh-state.json)");
  process.exit(2);
}
const terminal = process.env.HC_TERMINAL_ID;
if (!terminal) {
  console.log("Not in a Herdr terminal: nothing linked.");
  process.exit(0);
}
const labels = JSON.parse(execFileSync("hc", ["get", terminal, "--json"], { encoding: "utf8" })).labels ?? {};
if (!labels["herdr.space"]) {
  console.log(`${terminal} isn't in a Herdr space: nothing linked.`);
  process.exit(0);
}

let seq = 0;
function call(method, params) {
  const id = ++seq;
  const out = execFileSync("hc", ["connect"], { input: `${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`, encoding: "utf8" });
  const reply = out.split("\n").map((line) => { try { return JSON.parse(line); } catch { return null; } }).find((m) => m?.id === id);
  if (!reply) throw new Error("hc connect gave no answer");
  if (reply.error) throw new Error(reply.error.message ?? JSON.stringify(reply.error));
  return reply.result;
}

// doc.set only writes over the version read; another screen may write in between.
for (let tries = 1; ; tries++) {
  const { value, version } = call("doc.get", { name: "mh-links" });
  // The first documents were only spaces' entries, at the top.
  const { spaces = {}, agents = {}, ...old } = value ?? {};
  const doc = { spaces: { ...old, ...spaces }, agents };
  const links = doc.agents[terminal]?.links ?? [];
  if (links.includes(url)) {
    console.log(`Already linked to this agent (${labels.where ?? terminal}).`);
    break;
  }
  doc.agents[terminal] = { links: [...links, url] };
  try {
    call("doc.set", { name: "mh-links", value: doc, version });
    console.log(`Linked ${url} to this agent (${labels.where ?? terminal}).`);
    break;
  } catch (e) {
    if (tries === 3) throw e;
  }
}
