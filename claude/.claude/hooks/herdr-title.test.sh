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
# hc: `get` answers with the label set last; `label` records its arguments and keeps the name.
cat >"$tmp/.local/bin/hc" <<EOF
#!/bin/sh
if [ "\$1" = get ]; then jq -nc --arg d "\$(cat "$tmp/current" 2>/dev/null)" '{labels: {"mh.description": \$d}}'; exit 0; fi
printf '%s\n' "\$@" >"$tmp/hc.args"
sed -n 's/^mh\.description=//p' "$tmp/hc.args" >"$tmp/current"
EOF
# claude: answers with the text in $tmp/reply, decorated as a model might.
cat >"$tmp/.local/bin/claude" <<EOF
#!/bin/sh
printf '%s\n' "\$@" >"$tmp/claude.args"
cat >"$tmp/prompt"
echo "  \"**\$(cat "$tmp/reply").**\""
echo 'a second line'
EOF
echo "#277 RSVP deadline banner" >"$tmp/reply"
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
! grep -q "The session is called" "$tmp/prompt" || fail "a current name on the first turn: $(cat "$tmp/prompt")"

run UserPromptSubmit "<task-notification>done</task-notification>"
run UserPromptSubmit "<LoginForm> crashes"
turn "ok"
[ -z "$(label)" ] || fail "renamed before 5 more prompts"
echo "Implement the RSVP banner" >"$tmp/reply"
turn "/implement 277"
[ "$(label)" = "Implement the RSVP banner" ] || fail "no rename on a slash command: '$(label)'"
grep -qx "The session is called: #277 RSVP deadline banner" "$tmp/prompt" || fail "current name not asked about: $(cat "$tmp/prompt")"
grep -q "<LoginForm> crashes" "$tmp/prompt" && ! grep -q "task-notification" "$tmp/prompt" || fail "notices dropped, pasted tags kept: $(cat "$tmp/prompt")"
# The model keeps the name: the label is not written again.
turn "a"; turn "b"; turn "c"; turn "d"
[ -z "$(label)" ] || fail "renamed before 5 more prompts: '$(label)'"
turn "now the banner"
grep -qx "The session is called: Implement the RSVP banner" "$tmp/prompt" || fail "not asked after 5 more prompts"
[ -z "$(label)" ] || fail "label written for the same name: '$(label)'"
echo "Banner copy for the RSVP page" >"$tmp/reply"
turn "/review"
[ "$(label)" = "Banner copy for the RSVP page" ] || fail "no rename when the task moved: '$(label)'"

# A long session: the first prompt and the latest 5, not the ones between.
for p in p5 p6 p7 p8 p9; do turn "$p"; done
grep -qx "First prompt of the session: Read the AGENTS.md" "$tmp/prompt" && ! grep -q "LoginForm" "$tmp/prompt" && grep -qx -- "- p9" "$tmp/prompt" || fail "window: $(cat "$tmp/prompt")"

# A new session in the same terminal starts over: named after its first prompt.
: >"$tmp/current"
turn "something else" s2
[ -n "$(label)" ] && [ "$(wc -l <"$tmp/.cache/herdr-claude/t1.prompts")" -eq 1 ] || fail "new session didn't start over"

# The branch goes to the model only when this session's tool calls name it: sessions share a checkout.
repo="$tmp/weddingsite"
git init -q -b feat/392-no-autofill "$repo"
start() { jq -nc --arg e "$1" --arg p "${2:-}" --arg s "$3" --arg t "$t" --arg c "$repo" '{hook_event_name: $e, prompt: $p, session_id: $s, transcript_path: $t, cwd: $c}' | HOME="$tmp" HC_TERMINAL_ID=t1 HERDR_TITLE_FG=1 bash "$hook"; }
start UserPromptSubmit "/grill #388 and #389" s3; start Stop "" s3
grep -qx "Repo and branch: weddingsite" "$tmp/prompt" || fail "another session's branch shown: $(grep 'Repo and' "$tmp/prompt")"
jq -nc '{type: "assistant", message: {content: [{type: "tool_use", input: {command: "git switch -c feat/392-no-autofill"}}]}}' >>"$t"
start UserPromptSubmit "/implement 392" s4; start Stop "" s4
grep -qx "Repo and branch: weddingsite feat/392-no-autofill" "$tmp/prompt" || fail "own branch left out: $(grep 'Repo and' "$tmp/prompt")"
echo ok
