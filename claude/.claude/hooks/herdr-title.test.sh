#!/usr/bin/env bash
# Run: bash claude/.claude/hooks/herdr-title.test.sh
# Feeds herdr-title.sh prompts and Stop events, with stub hc and claude, and checks when it names
# the session, what it asks the model, how it runs it, and the mh.description label it sets.
set -eu
hook="$(cd "$(dirname "$0")" && pwd)/herdr-title.sh"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

# The hook puts $HOME/.local/bin first on PATH: the stubs go there.
mkdir -p "$tmp/.local/bin"
cat >"$tmp/.local/bin/hc" <<EOF
#!/bin/sh
printf '%s\n' "\$@" >"$tmp/hc.args"
EOF
cat >"$tmp/.local/bin/claude" <<EOF
#!/bin/sh
printf '%s\n' "\$@" >"$tmp/claude.args"
cat >"$tmp/prompt"
echo '  "**#277 RSVP deadline banner.**"'
echo 'a second line'
EOF
chmod +x "$tmp/.local/bin/"*

t="$tmp/s.jsonl"
jq -nc '{type: "assistant", message: {content: [{type: "text", text: "Old reply."}]}}' >"$t"
jq -nc '{type: "assistant", message: {content: [{type: "text", text: "Latest\nreply."}, {type: "tool_use"}]}}' >>"$t"
jq -nc '{type: "user", message: {content: [{type: "tool_result", content: "x"}]}}' >>"$t"

run() { jq -nc --arg e "$1" --arg p "${2:-}" --arg s "${3:-s1}" --arg t "$t" '{hook_event_name: $e, prompt: $p, session_id: $s, transcript_path: $t, cwd: "/"}' | HOME="$tmp" HC_TERMINAL_ID=t1 HERDR_TITLE_FG=1 bash "$hook"; }
turn() { rm -f "$tmp/hc.args"; run UserPromptSubmit "$1" "${2:-s1}"; run Stop "" "${2:-s1}"; }
label() { sed -n 's/^mh\.description=//p' "$tmp/hc.args" 2>/dev/null; }
fail() { echo "FAIL: $*" >&2; exit 1; }

turn $'Read the\nAGENTS.md'
[ "$(label)" = "#277 RSVP deadline banner" ] || fail "first turn label: '$(label)'"
grep -qx "First prompt of the session: Read the AGENTS.md" "$tmp/prompt" || fail "prompt lines: $(cat "$tmp/prompt")"
grep -q "Latest reply from Claude (start): Latest reply\.$" "$tmp/prompt" || fail "reply: $(cat "$tmp/prompt")"
grep -qx -- "--safe-mode" "$tmp/claude.args" && grep -qx -- "--tools" "$tmp/claude.args" || fail "claude not isolated: $(cat "$tmp/claude.args")"

run UserPromptSubmit "<task-notification>done</task-notification>"
run UserPromptSubmit "<LoginForm> crashes"
turn "ok"
[ -z "$(label)" ] || fail "renamed before 3 more prompts"
turn "/implement 277"
[ -n "$(label)" ] || fail "no rename on a slash command"
grep -q "<LoginForm> crashes" "$tmp/prompt" && ! grep -q "task-notification" "$tmp/prompt" || fail "notices dropped, pasted tags kept: $(cat "$tmp/prompt")"
turn "a"; turn "b"
turn "now the banner"
[ -n "$(label)" ] || fail "no rename after 3 more prompts"

# A long session: the first prompt and the latest 5, not the ones between.
for p in p5 p6 p7 p8 p9 p10; do turn "$p"; done
grep -qx "First prompt of the session: Read the AGENTS.md" "$tmp/prompt" && ! grep -q "LoginForm" "$tmp/prompt" && grep -qx -- "- p10" "$tmp/prompt" || fail "window: $(cat "$tmp/prompt")"

# A new session in the same terminal starts over: named after its first prompt.
turn "something else" s2
[ -n "$(label)" ] && [ "$(wc -l <"$tmp/.cache/herdr-claude/t1.prompts")" -eq 1 ] || fail "new session didn't start over"
echo ok
