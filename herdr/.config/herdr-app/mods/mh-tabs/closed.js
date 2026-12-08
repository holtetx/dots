// Reopen a closed tab (cmd-shift-t): what each tab was, noted while it is open, since its
// labels are gone by the time it closes. No Herdr imports: closed.test.mjs runs this with node.

export const MAX = 20;
// More tabs than this gone at once is a machine dropping or the app starting, not a close.
const BURST = 3;

// Every tab on this computer: tab id -> { space, name, folder, session }.
// session: the Claude session in it (label claude.session), to resume; folder: where it worked.
export function tabsOf(spaces, panes, terminals) {
  const labels = new Map(terminals.map((t) => [t.address, t.labels ?? {}]));
  const byTab = new Map();
  for (const p of panes) if (p.terminal) byTab.set(p.tab, [...(byTab.get(p.tab) ?? []), p]);
  const out = {};
  for (const s of spaces) {
    if (s.machine) continue;
    for (const tab of s.tabs ?? []) {
      const mine = byTab.get(tab.id) ?? [];
      const claude = mine.find((p) => labels.get(p.terminal)?.["claude.session"]);
      const l = claude ? labels.get(claude.terminal) : {};
      out[tab.id] = {
        space: s.id,
        name: tab.named ? tab.name : null,
        folder: l["claude.cwd"] || (claude ?? mine[0])?.cwd || s.folder || null,
        session: l["claude.session"] ?? null,
      };
    }
  }
  return out;
}

// The tabs that were in `before` and are not in `after`.
export function closedOf(before, after) {
  const gone = Object.keys(before).filter((id) => !(id in after));
  return gone.length > BURST ? [] : gone.map((id) => before[id]);
}

// The newest last. A tab with nothing to bring back (no folder) is not kept.
export const push = (list, recs, now) => [...list, ...recs.filter((r) => r.folder).map((r) => ({ ...r, at: now }))].slice(-MAX);

// The command that brings `rec` back: a tab in its space when that is still there, else a new space.
export function reopen(rec, spaceIds) {
  const argv = rec.session ? ["claude", "--resume", rec.session] : null;
  const args = { folder: rec.folder, ...(argv && { argv }) };
  if (spaceIds.includes(rec.space)) return { command: "tab.new", args: { ...args, space: rec.space, ...((rec.name || argv) && { name: rec.name ?? "Claude" }) } };
  return { command: "space.new", args: { ...args, machine: "" } };
}
