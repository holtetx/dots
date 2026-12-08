// The run button's commands: shared("mh-run") (mh-state.json, by hand, this Mac's):
// { "<folder>": [{ name, argv }] }. No Herdr imports: runs.test.mjs runs this with node.

const expand = (path, home) => (path === "~" ? home : path.startsWith("~/") ? home + path.slice(1) : path).replace(/\/+$/, "") || "/";
const under = (path, dir) => path === dir || path.startsWith(dir === "/" ? "/" : `${dir}/`);

// The commands of the deepest configured folder that holds `place` (a "~/..." key is this
// Mac's home). argv: a list, or one string run by the shell. Entries without a name or argv are skipped.
export function runsFor(cfg, place, home) {
  if (!place || !cfg || typeof cfg !== "object") return [];
  let best = null, depth = -1;
  for (const [key, list] of Object.entries(cfg)) {
    const dir = expand(key, home);
    if (Array.isArray(list) && dir.length > depth && under(place, dir)) { best = list; depth = dir.length; }
  }
  return (best ?? []).filter((c) => c?.name && (Array.isArray(c.argv) ? c.argv.length : typeof c.argv === "string" && c.argv.trim()))
    .map((c) => ({ name: String(c.name), argv: Array.isArray(c.argv) ? c.argv.map(String) : ["sh", "-lc", c.argv] }));
}
