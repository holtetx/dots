// The deck's data: which column each agent is in, their order, and what a card says.
// No Herdr imports: deck.test.mjs runs this with node.

export const COLUMNS = [["blocked", "NEEDS YOU"], ["working", "WORKING"], ["done", "DONE"], ["idle", "IDLE"]];

// Waiting ones (blocked, done) oldest first: the one that has waited longest is on top.
// Working and idle ones newest first. An unknown `since` goes last.
export function columns(agents) {
  return COLUMNS.map(([status, label]) => {
    const waiting = status === "blocked" || status === "done";
    const cards = agents.filter((a) => a.status === status).sort((a, b) => {
      if (a.since == null || b.since == null) return (a.since == null) - (b.since == null) || b.seq - a.seq;
      return (waiting ? a.since - b.since : b.since - a.since) || b.seq - a.seq;
    });
    return { status, label, cards };
  });
}

// A claude.running label (hooks/herdr-activity.sh) -> its list; [] when unset or not a list.
export const parsedRunning = (text) => {
  try {
    const list = JSON.parse(text || "[]");
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
};

// An idle agent whose Claude Code workflow still runs (a `run` in its claude.running label) is working: it waits on
// its run, not on you. Apply it where a mod reads agents(), so every view agrees. terms: terminals().
export function withFlows(agents, terms) {
  const flowing = new Set((terms ?? []).filter((k) => k.labels?.["claude.running"]?.includes('"run"') &&
    parsedRunning(k.labels["claude.running"]).some((it) => it?.run)).map((k) => k.address));
  return agents.map((a) => (a.status === "idle" && flowing.has(a.address) ? { ...a, status: "working" } : a));
}

// For setAgentOrder(): the columns left to right, each top to bottom.
export const order = (cols) => cols.flatMap((c) => c.cards.map((a) => a.address));

export function age(since, now) {
  if (since == null) return "";
  const m = Math.floor(Math.max(0, now - since) / 60000);
  if (m < 1) return "now";
  if (m < 60) return `${m}m`;
  if (m < 60 * 24) return `${Math.floor(m / 60)}h`;
  return `${Math.floor(m / (60 * 24))}d`;
}

const under = (path, dir) => path === dir || path.startsWith(dir === "/" ? "/" : `${dir}/`);

// The sidebar folder a space is in, from shared("space-folders"): where it was put by
// hand, else the deepest folder path that holds one of `places`. null: Other.
export function folderOf(sf, space, places) {
  const folders = sf?.folders ?? [];
  const pin = sf?.pins?.[space.id];
  if (pin === "") return null;
  const pinned = pin && folders.find((f) => f.id === pin);
  if (pinned) return pinned;
  let best = null, depth = -1;
  for (const f of folders) {
    for (const path of f.paths?.[space.machine ?? ""]?.paths ?? []) {
      if (path.length > depth && places.some((p) => p && under(p, path))) {
        best = f;
        depth = path.length;
      }
    }
  }
  return best;
}

// The PR a card shows: the agent's first link that is a PR, an open one before a merged or closed one.
const OVER = new Set(["merged", "closed"]);
export function prOf(urls, items) {
  const prs = (urls ?? []).map((u) => items?.[u]).filter((it) => it?.kind === "pr");
  return prs.find((it) => !OVER.has(it.state)) ?? prs[0] ?? null;
}
