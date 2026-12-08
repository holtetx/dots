// Screen-share mode (shared("mh.hide"), ctrl-a h): fake names for folders, repos and branches
// wherever the mh-* mods draw them. Each mh-* mod that draws names has an identical copy of this
// file (mods can't import each other). No Herdr imports: alias.test.mjs runs it with node; the
// caller passes `on` (Boolean(shared("mh.hide"))). It can not hide what a terminal prints.

const A = ["amber", "brisk", "calm", "dusty", "eager", "fuzzy", "gentle", "hazy", "ivory", "jolly", "keen", "lucky", "mellow", "nimble", "olive", "plain", "quiet", "rusty", "sunny", "tidy"];
const B = ["otter", "maple", "harbor", "falcon", "meadow", "lantern", "pebble", "comet", "willow", "badger", "canyon", "ember", "glacier", "heron", "island", "juniper", "kettle", "lagoon", "marble", "nectar"];

// The same name always gets the same fake one, so rows stay recognisable during a share.
function hash(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

export function alias(name, on) {
  if (!on || !name) return name;
  const h = hash(String(name));
  return `${A[h % A.length]}-${B[Math.floor(h / A.length) % B.length]}`;
}

// A path: only its last part shows, faked ("~/dev/repos/secret" -> "~/quiet-heron").
export function aliasPath(path, on) {
  if (!on || !path || path === "~" || path === "/") return path;
  return `~/${alias(path.replace(/\/+$/, "").split("/").pop(), true)}`;
}
