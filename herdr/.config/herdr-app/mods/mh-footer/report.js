// No Herdr imports, so node can test it (report.test.mjs).

// Claude's `/context` report: the totals line and its "Estimated usage by category" table.
export function parseContext(md) {
  const num = (v) => {
    const m = String(v).trim().toLowerCase().match(/^([\d.]+)\s*([km]?)$/);
    return m ? Number(m[1]) * (m[2] === "m" ? 1e6 : m[2] === "k" ? 1e3 : 1) : 0;
  };
  const total = md.match(/\*\*Tokens:\*\*\s*([\d.]+[km]?)\s*\/\s*([\d.]+[km]?)/i);
  const rows = [];
  let table = false;
  for (const line of (md.split("### Estimated usage by category")[1] ?? "").split("\n")) {
    if (!line.startsWith("|")) {
      if (table) break;
      continue;
    }
    table = true;
    const [name, count, pct] = line.split("|").slice(1, -1).map((c) => c.trim());
    if (name === "Category" || /^-+$/.test(name)) continue;
    rows.push({ name, tokens: num(count), pct: parseFloat(pct) || 0 });
  }
  return { used: total ? num(total[1]) : null, size: total ? num(total[2]) : null, rows };
}

// Pace of a limit window: `elapsed` is the share of the window that has passed (0..1) and
// `heading` the use at its reset if it goes on as it has, on a straight line (a percentage,
// not capped: 140 is 40% over). null without a reset time, or too early to say (under 5%).
export function pace(used, resetsAt, seconds, now) {
  if (!resetsAt || resetsAt <= now) return null;
  const elapsed = Math.min(1, Math.max(0, 1 - (resetsAt - now) / seconds));
  return { elapsed, heading: elapsed < 0.05 ? null : Math.round(used / elapsed) };
}
