#!/usr/bin/env bash
# Claude Code hook: names the session for Herdr's sidebar. UserPromptSubmit keeps the session's
# prompts; at Stop, after the first prompt and then every 5 (or on a slash command), Sonnet names the work (with its issue
# or Jira key) from the latest ones and sets the terminal's mh.description label, which the space row, toasts and cmd-k
# show over Claude's own title (set once, from the first prompt). It sees the current name and keeps it while the task
# is the same: the owner found the titles changed too often (2026-12-12). herdr-activity.sh clears it at SessionEnd.
# HERDR_TITLE_FG=1 names in the foreground (for the test).
set -u
umask 077 # the prompts file can hold anything typed, pasted secrets too
[ -n "${HC_TERMINAL_ID:-}" ] || exit 0
PATH="$HOME/.local/bin:$PATH:/usr/bin:/opt/homebrew/bin:/usr/local/bin"

dir="$HOME/.cache/herdr-claude"
state="$dir/$HC_TERMINAL_ID.title"     # "<session> <prompt count at the last name>"
prompts="$dir/$HC_TERMINAL_ID.prompts" # one JSON string per prompt, this session's
input=$(cat)
{ read -r event; read -r session; IFS= read -r transcript; IFS= read -r cwd; } < <(jq -r '(.hook_event_name // ""), (.session_id // ""), (.transcript_path // ""), (.cwd // "")' <<<"$input" 2>/dev/null) || exit 0
[ -n "$session" ] || exit 0
mkdir -p "$dir"
was="" last=0
[ -f "$state" ] && read -r was last <"$state"

case "$event" in
UserPromptSubmit)
  [ "$was" = "$session" ] || { echo "$session 0" >"$state"; : >"$prompts"; }
  # Task notices and subagent messages arrive as prompts too (<task-notification>, <agent-message>...): skip those
  # wrappers, not every prompt that starts with "<", such as a pasted <LoginForm>.
  jq -c '.prompt // "" | gsub("\n"; " ") | .[0:400] | select(length > 0 and (test("^<(task-notification|agent-message|system-reminder|bash-|command-|local-command-)") | not))' <<<"$input" >>"$prompts"
  exit 0
  ;;
Stop) ;;
*) exit 0 ;;
esac

[ "$was" = "$session" ] || exit 0
n=$(wc -l <"$prompts" | tr -d ' ')
# Every 5 prompts, or sooner on a slash command, which usually starts a new task (/triage, then /implement).
new=$(tail -n +$((last + 1)) "$prompts")
[ "$n" -gt "$last" ] && { [ "$last" -eq 0 ] || [ $((n - last)) -ge 5 ] || grep -q '^"/' <<<"$new"; } || exit 0
echo "$session $n" >"$state"

name_it() {
  local first recent reply where raw title current keep=""
  # The first prompt (usually the task: "implement 277") and the latest 5, apart.
  first=$(jq -rs '.[0] // ""' "$prompts")
  recent=$(jq -rs '.[1:][-5:] | if length > 0 then "Latest prompts, oldest first:\n" + (map("- " + .) | join("\n")) else "" end' "$prompts")
  # The latest reply: read the transcript from the end and stop at the first assistant text.
  reply=$(tail -r "$transcript" 2>/dev/null | jq -r 'select(.type == "assistant") | [.message.content[]? | select(.type == "text") | .text] | join(" ") | select(length > 0) | gsub("\n"; " ") | .[0:600]' 2>/dev/null | head -1)
  # The branch only when this session's own tool calls name it (it made or switched to it): sessions share a
  # checkout, and a grill session on main once took #392 from another session's feat/392-no-autofill (2026-12-12).
  local repo branch
  repo=$(git -C "$cwd" rev-parse --show-toplevel 2>/dev/null | sed 's|.*/||')
  branch=$(git -C "$cwd" symbolic-ref --short HEAD 2>/dev/null)
  jq -r 'select(.type == "assistant") | .message.content[]? | select(.type == "tool_use") | .input | tostring' "$transcript" 2>/dev/null |
    grep -qF -- "$branch" || branch=""
  where="${repo:-unknown}${branch:+ $branch}"
  # The name it has now (this hook's, or a skill's): kept unless the task changed.
  current=$(hc get "$HC_TERMINAL_ID" --json 2>/dev/null | jq -r '.labels["mh.description"] // "" | gsub("\n"; " ")' 2>/dev/null)
  [ -n "$current" ] && keep="
The session is called: $current
Keep that name, word for word, while it still says what is being worked on, even if you would word it differently.
Answer a new name only when the person has moved on to a different task (another feature, bug, issue or question).
More of the same work (another version, one more page, a fix to what was made, a constraint to add) is the same task."

  # --safe-mode: no MCP servers, hooks, plugins or CLAUDE.md, and --tools "": no built-in tools, so
  # nothing in a prompt can make this call do anything but answer. It runs on the same account as
  # the session, so no text goes anywhere the session did not already send it.
  # A failed call (no login, no network) prints its error on stdout: keep the old name then.
  # No apostrophes in the prompt: bash 3.2 misreads them in a heredoc inside $(...).
  # Sonnet, not Haiku: Haiku named a side question in the prompt as the task about 1 time in 3.
  raw=$(env -u HC_TERMINAL_ID claude -p --safe-mode --model sonnet --no-session-persistence --tools "" 2>/dev/null <<EOF
Name this coding session for a sidebar: 2 to 5 words saying what is being worked on now.
Name the task the person asked for, not an example, side question or issue they mention along the way.
The prompts say what the task is. The reply is background: use it only when the prompts say too little (yes, do it).
Name the subject (the feature, bug or question), not the tool, skill, command or file used to work on it.
The latest prompts matter most: name where the session is now, not where it started.
If the latest prompts only wrap up (yes, merge it, stop, clean up), name the work they wrap up.
Leave out the repo name: the sidebar shows it.
When the work is about one issue or PR, start with its key: #277 on GitHub, or the Jira key, such as AB-123.
Take the key from the prompts, or from the branch when the prompts are about that work. Never guess one, and leave it out
when the work spans several or the latest prompts have moved on from the issue the first prompt named.
Sentence case, no quotes, no trailing period. Answer with the name only.
$keep

Repo and branch: $where
First prompt of the session: $first
$recent

Latest reply from Claude (start): $reply
EOF
) || return 0
  title=$(sed -E -n '1{s/^[[:space:]"'\''`*]+//; s/^#+[[:space:]]+//; s/[[:space:]"'\''`*.]+$//; p;}' <<<"$raw")
  [ -n "$title" ] && [ "$(wc -w <<<"$title")" -le 8 ] && [ "$title" != "$current" ] || return 0
  hc label "$HC_TERMINAL_ID" "mh.description=${title:0:60}" >/dev/null 2>&1
}

if [ -n "${HERDR_TITLE_FG:-}" ]; then name_it; else name_it </dev/null >/dev/null 2>&1 & disown; fi
exit 0
