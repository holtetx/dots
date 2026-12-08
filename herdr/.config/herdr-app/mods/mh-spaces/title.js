// What a space's row is called when nobody named it: its lead agent's own title.

// Drops what an agent puts before its title: a status glyph or spinner and the separator
// after it ("✦  Working", "⠋ - Thinking"), and Codex's blinking "[ ! ] " / "[ . ] " mark.
// Stops at an opening bracket or quote, so a title that starts with one ("[web] login") keeps it,
// and at an emoji ("🔴 login", "❤️ deploy"), except for known status marks.
const clean = (s) => (s ?? "").replace(/^(?:\[ [!.] \] |[✋⏳]️?(?=\s)|(?!(?:\p{Emoji}️|[#*]⃣))[^\p{L}\p{N}\p{Ps}\p{Pi}\p{Emoji_Presentation}])+/u, "").trim();

// The agent's title when it says more than the program, a path or user@host.
export function telling(a) {
  const live = clean(a?.title);
  // clean() would strip a path's leading ~ or /: test the title with only its status glyph gone.
  // No spaces, so a slash command ("/review-all with x") is a title, not a path.
  const path = /^(?:[~/]|[A-Za-z]:\\)\S*$/.test((a?.title ?? "").replace(/^[^\p{L}\p{N}~/]+/u, ""));
  return live && live !== a?.address && live !== a?.program?.name && !path && !live.includes("@") && live.toLowerCase() !== a?.program?.key ? live : null;
}

// Whose move it is, in one line: what the agent itself reports it waits on ("answer: Run the
// migration on prd? (Yes · No)", "trust this folder") or did ("PR #19 open; merge is yours").
// Claude Code sends this with its status, so it costs no model call. While it works the
// report is its current step, which says nothing about the last turn: null then.
export function recapOf(report, status) {
  const msg = (report?.msg ?? "").replace(/\s+/g, " ").trim();
  if (!msg || status === "working" || report?.state === "working") return null;
  if (report?.kind === "question") return msg.replace(/^answer:\s*/i, "asks: ");
  if (report?.kind === "permission") return `needs: ${msg}`;
  return msg;
}
