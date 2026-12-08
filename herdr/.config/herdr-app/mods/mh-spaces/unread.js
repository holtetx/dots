// Unread: spaces whose agent finished while you were elsewhere (Herdr's "done"), or that
// were marked by hand with the label mh.unread (the space menu, or `hc label <t> mh.unread=1`).
// No Herdr imports: unread.test.mjs runs this with node.

export const LABEL = "mh.unread";

// A terminal's space as the app names it: its herdr.space label, with its machine in front.
export function spaceOfTerminal(t) {
  const bare = t.labels?.["herdr.space"];
  if (!bare) return null;
  const at = t.address.indexOf("/");
  return at === -1 ? bare : `${t.address.slice(0, at)}/${bare}`;
}

// The menu writes the time; a mark set by hand ("1") has none.
const markedAt = (t) => { const n = Number(t.labels?.[LABEL]); return n > 1e9 ? n : 0; };

// One entry per unread space, the one that has waited longest first:
// [{ space, at, terminal, by: "done" | "mark" }]. terminal: the agent to go to, when there is one.
export function unreadOf(agents, terminals) {
  const by = new Map();
  const add = (e) => { const was = by.get(e.space); if (!was || e.at < was.at) by.set(e.space, e); };
  for (const a of agents) if (a.status === "done") add({ space: a.space, at: a.since ?? 0, terminal: a.address, by: "done" });
  for (const t of terminals) {
    const space = t.state === "live" && t.labels?.[LABEL] ? spaceOfTerminal(t) : null;
    if (space) add({ space, at: markedAt(t), terminal: agents.find((a) => a.address === t.address)?.address ?? null, by: "mark" });
  }
  return [...by.values()].sort((a, b) => a.at - b.at);
}

// The marks to remove when `space` is shown.
export const marksIn = (terminals, space) => terminals.filter((t) => t.labels?.[LABEL] && spaceOfTerminal(t) === space).map((t) => t.address);

// The next unread space after the shown one, the oldest first, going round.
export function nextUnread(list, shown) {
  const rest = list.filter((e) => e.space !== shown);
  return rest[0] ?? null;
}

// The inbox (NEEDS YOU): agents that wait on the person: blocked ones, and the agent of each
// unread space. Not the one in the focused pane: it is being looked at. Longest wait first.
export function needsYou(agents, unread, focusedPane) {
  const byAddress = new Map(agents.map((a) => [a.address, a]));
  const out = new Map();
  for (const a of agents) if (a.status === "blocked") out.set(a.address, a);
  for (const e of unread) {
    const a = byAddress.get(e.terminal) ?? agents.find((x) => x.space === e.space);
    if (a) out.set(a.address, a);
  }
  return [...out.values()].filter((a) => a.pane !== focusedPane).sort((a, b) => (a.since ?? Infinity) - (b.since ?? Infinity));
}
