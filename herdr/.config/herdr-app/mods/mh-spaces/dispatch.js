// Workflows that can run by hand (workflow_dispatch) and their inputs. No Herdr imports, so node can test it (dispatch.test.mjs).

// ARGV[0]: a JSON list of workflow file texts; out: [{ name, on }] or null per file. Every value stays text: Ruby's
// YAML 1.1 would make yes/no/on/off booleans and refuse dates, where GitHub (YAML 1.2) keeps them as written.
export const RUBY = `
def v(n, a)
  r = case n
    when Psych::Nodes::Scalar then n.plain && n.value =~ /\\A(null|Null|NULL|~|)\\z/ ? nil : n.value
    when Psych::Nodes::Sequence then n.children.map { |c| v(c, a) }
    when Psych::Nodes::Mapping then Hash[n.children.each_slice(2).map { |k, x| [v(k, a).to_s, v(x, a)] }]
    when Psych::Nodes::Alias then a[n.anchor]
  end
  a[n.anchor] = r if n.anchor
  r
end
puts JSON.generate(JSON.parse(ARGV[0]).map { |t| d = (Psych.parse(t) rescue nil); y = d && v(d.root, {}); y.is_a?(Hash) ? { "name" => y["name"], "on" => y["on"] } : nil })`;

const yes = (x) => String(x).toLowerCase() === "true";

// The inputs of a workflow's `on`, or null when it can't run by hand.
export function dispatchOf(on) {
  if (on === "workflow_dispatch") return [];
  if (Array.isArray(on)) return on.includes("workflow_dispatch") ? [] : null;
  if (!on || typeof on !== "object" || !("workflow_dispatch" in on)) return null;
  const inputs = on.workflow_dispatch?.inputs;
  if (!inputs || typeof inputs !== "object") return [];
  return Object.entries(inputs).map(([name, i]) => {
    const type = ["boolean", "choice", "number", "environment"].includes(i?.type) ? i.type : "string";
    const options = Array.isArray(i?.options) ? i.options.map(String) : [];
    const given = i?.default;
    const value = type === "boolean" ? yes(given)
      : type === "choice" ? (given != null && options.includes(String(given)) ? String(given) : options[0] ?? "")
      : given == null ? "" : String(given);
    return { name, description: i?.description ? String(i.description) : "", required: yes(i?.required), type, options, value };
  });
}

// files: [{ path, text }]; parsed: RUBY's output for those texts; off: paths GitHub has disabled.
export function workflowsOf(files, parsed, off = new Set()) {
  return files
    .map((f, i) => ({ ...f, y: parsed[i] }))
    .filter((f) => f.y && !off.has(f.path))
    .map((f) => {
      const file = f.path.split("/").pop();
      return { path: f.path, file, name: f.y.name ? String(f.y.name) : file, inputs: dispatchOf(f.y.on) };
    })
    .filter((w) => w.inputs)
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));
}

// Keeps what was typed for an input that is still there with the same type (the form after a branch change).
export const carry = (inputs, old) => inputs.map((i) => {
  const o = old.find((x) => x.name === i.name && x.type === i.type);
  return o && (i.type !== "choice" || i.options.includes(o.value)) ? { ...i, value: o.value } : i;
});

// What stops a run, as the web form says it: { input, text }, or null.
export function problem(inputs) {
  const empty = inputs.find((i) => i.required && i.type !== "boolean" && String(i.value).trim() === "");
  if (empty) return { input: empty, text: `${empty.name} is required.` };
  const nan = inputs.find((i) => i.type === "number" && String(i.value).trim() !== "" && !Number.isFinite(Number(i.value)));
  return nan ? { input: nan, text: `${nan.name} must be a number.` } : null;
}

// Every input is sent, as the web form sends them; -f never reads @file.
export const runArgs = (repo, file, ref, inputs) =>
  ["workflow", "run", file, "-R", repo, "--ref", ref, ...inputs.flatMap((i) => ["-f", `${i.name}=${i.value}`])];

export const runUrl = (text) => (text ?? "").match(/https:\/\/github\.com\/\S+\/actions\/runs\/\d+/)?.[0] ?? null;

// Every word must match.
export const matches = (text, ...fields) => {
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  const hay = fields.join(" ").toLowerCase();
  return words.every((w) => hay.includes(w));
};
