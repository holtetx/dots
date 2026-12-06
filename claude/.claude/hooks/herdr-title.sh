#!/usr/bin/env bash
# Claude Code hook: names the session for Herdr's sidebar. UserPromptSubmit keeps the session's
# prompts; at Stop, after the first prompt and then every 3, Haiku names the work from the latest
# ones and sets the terminal's mh.description label, which the space row, toasts and cmd-k show over
# Claude's own title (set once, from the first prompt). herdr-activity.sh clears it at SessionEnd.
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
  jq -c '.prompt // "" | gsub("\n"; " ") | .[0:400] | select(length > 0)' <<<"$input" >>"$prompts"
  exit 0
  ;;
Stop) ;;
*) exit 0 ;;
esac

[ "$was" = "$session" ] || exit 0
n=$(wc -l <"$prompts" | tr -d ' ')
[ "$n" -gt 0 ] && { [ "$last" -eq 0 ] || [ $((n - last)) -ge 3 ]; } || exit 0
echo "$session $n" >"$state"

name_it() {
  local recent reply where raw title
  recent=$(tail -6 "$prompts" | jq -r '"- " + .')
  # The latest reply: read the transcript from the end and stop at the first assistant text.
  reply=$(tail -r "$transcript" 2>/dev/null | jq -r 'select(.type == "assistant") | [.message.content[]? | select(.type == "text") | .text] | join(" ") | select(length > 0) | gsub("\n"; " ") | .[0:600]' 2>/dev/null | head -1)
  where=$(git -C "$cwd" rev-parse --show-toplevel --abbrev-ref HEAD 2>/dev/null | sed '1s|.*/||' | paste -sd ' ' -)

  # --safe-mode: no MCP servers, hooks, plugins or CLAUDE.md, and --tools "": no built-in tools, so
  # nothing in a prompt can make this call do anything but answer. It runs on the same account as
  # the session, so no text goes anywhere the session did not already send it.
  # A failed call (no login, no network) prints its error on stdout: keep the old name then.
  # No apostrophes in the prompt: bash 3.2 misreads them in a heredoc inside $(...).
  raw=$(env -u HC_TERMINAL_ID claude -p --safe-mode --model haiku --no-session-persistence --tools "" 2>/dev/null <<EOF
Name this coding session for a sidebar: 2 to 5 words saying what is being worked on now.
Name the subject (the feature, bug or question), not the tool, skill, command or file used to work on it.
The latest prompts matter most: name where the session is now, not where it started.
If the latest prompts only wrap up (yes, merge it, stop, clean up), name the work they wrap up.
Leave out the repo name and issue or PR numbers: the sidebar shows them.
Sentence case, no quotes, no trailing period. Answer with the name only.

Repo and branch: ${where:-unknown}
The person's prompts, oldest first:
$recent

Claude's latest reply (start): $reply
EOF
) || return 0
  title=$(sed -E -n '1{s/^[[:space:]"'\''`*#]+//; s/[[:space:]"'\''`*.]+$//; p;}' <<<"$raw")
  [ -n "$title" ] && [ "$(wc -w <<<"$title")" -le 8 ] || return 0
  hc label "$HC_TERMINAL_ID" "mh.description=${title:0:60}" >/dev/null 2>&1
}

if [ -n "${HERDR_TITLE_FG:-}" ]; then name_it; else name_it </dev/null >/dev/null 2>&1 & disown; fi
exit 0
