// Back and forward through the spaces and tabs that were shown, like a browser's history.
// No Herdr imports: nav.test.mjs runs this with node.

export const MAX = 50;
// A back or forward move is two commands (space, then tab): what shows in between is not a visit.
const SETTLE = 1000;

export const empty = () => ({ list: [], at: -1, pending: null });
const same = (a, b) => Boolean(a && b) && a.space === b.space && a.tab === b.tab;

// What is shown now. A new place drops everything forward of the current one.
export function visit(h, entry, now = Date.now()) {
  if (!entry?.space) return h;
  if (h.pending) {
    const arrived = same(entry, h.pending.entry);
    if (arrived || now > h.pending.until) h.pending = null;
    else return h;
    if (arrived) return h;
  }
  if (same(h.list[h.at], entry)) return h;
  h.list = [...h.list.slice(0, h.at + 1), entry].slice(-MAX);
  h.at = h.list.length - 1;
  return h;
}

// The nearest entry `by` (-1 back, 1 forward) from the current one that is still there
// (`alive`) and is another place than the current one. null: nowhere to go.
function target(h, by, alive) {
  const here = h.list[h.at];
  for (let i = h.at + by; i >= 0 && i < h.list.length; i += by) if (alive(h.list[i]) && !same(h.list[i], here)) return i;
  return -1;
}

export const can = (h, by, alive) => target(h, by, alive) !== -1;

// Moves and returns the entry to show, or null. Entries whose space or tab is gone are dropped.
export function go(h, by, alive, now = Date.now()) {
  const i = target(h, by, alive);
  if (i === -1) return null;
  const entry = h.list[i];
  h.list = h.list.filter((e, j) => j === i || j === h.at || alive(e));
  h.at = h.list.indexOf(entry);
  h.pending = { entry, until: now + SETTLE };
  return entry;
}
