// What Claude Code itself records about a subagent, beside its transcript (agent-<id>.meta.json):
// its own description and, when it works in a worktree, where. No Herdr imports: tested in subagents.test.mjs.
// The hook's list (claude.running) can pair the wrong description with an agent when several of
// one type start together: it only learns the description from the tool call before the start.

// A running entry's transcript -> its meta file.
export const metaPath = (file) => (typeof file === "string" && file.endsWith(".jsonl") ? `${file.slice(0, -6)}.meta.json` : null);

// The meta file's text -> { name, worktree, phase } (any may be null; phase: a workflow agent's), or null when it is not JSON (yet).
export function metaOf(text) {
  try {
    const m = JSON.parse(text);
    const s = (v) => (typeof v === "string" && v.trim() ? v.trim().replace(/\s+/g, " ") : null);
    return { name: s(m?.description), worktree: s(m?.worktreePath), phase: s(m?.workflowPhase) };
  } catch {
    return null; // half written: the caller reads it again
  }
}

// A subagent's branch once it has named it: Claude Code's own name for a worktree it made says nothing.
export const namedBranch = (branch) => (branch && !branch.startsWith("worktree-agent-") ? branch : null);
