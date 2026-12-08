// Colours every mh-* mod draws the same way. Each mod that needs them has an identical copy of this file
// (mods can't import each other; colors.test.mjs in mh-spaces fails when a copy differs). No imports: tested there.

// What a stored colour name looks like on an avatar: one strong colour per hue (markOf() darkens it on a light theme).
export const MARK = { ansi6: "#6fc7bd", ansi3: "#8fa3f0", ansi4: "#7aa7e8", ansi5: "#b394f0", ansi2: "#8fcf94", ansi1: "#e49ac8", yellow: "#e6c98a", peach: "#eaa37f", red: "#e3889a", sky: "#7cc4e0", sand: "#c9b28f", slate: "#9aa5c4" };
// The folder colours are pastels for the dark theme: on a light one, the same hue darker.
export const markOf = (name, dark) => {
  const c = MARK[name];
  if (!c || dark) return c;
  return "#" + [1, 3, 5].map((i) => Math.round(parseInt(c.slice(i, i + 2), 16) * 0.66).toString(16).padStart(2, "0")).join("");
};
// A stored colour (a hex, a MARK name or a theme key) as what to paint with.
export const fillOf = (color, t, dark) => (color.startsWith("#") ? color : (markOf(color, dark) ?? t[color]));

// Catppuccin [Latte, Mocha]: a hard-coded colour needs a light and a dark value.
export const RED = ["#d20f39", "#f38ba8"], GREEN = ["#40a02b", "#a6e3a1"], BLUE = ["#1e66f5", "#89b4fa"], YELLOW = ["#df8e1d", "#f9e2af"];
export const PURPLE = ["#8839ef", "#cba6f7"], GRAY = ["#7c7f93", "#9399b2"], LAVENDER = ["#7287fd", "#b4befe"];
export const pick = (pair, dark) => pair[dark ? 1 : 0];
