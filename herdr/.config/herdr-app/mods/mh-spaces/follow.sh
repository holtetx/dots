#!/usr/bin/env bash
# Shows a subagent's transcript ($1, .jsonl) or a background shell's output ($1) live, until its entry leaves terminal $2's claude.running label. Esc closes it.
# A Claude Code workflow run ($1, its journal.jsonl): its phases and agents, redrawn every 2 s; 1-9 follows an agent.
PATH="$PATH:/opt/homebrew/bin:/usr/local/bin"
file=$1 owner=$2

# Waits up to $1 s for a key; true for Esc (one or two ESC bytes), false for an arrow key's ESC [ A.
# Whole seconds only: macOS bash 3.2 has no fractional read -t.
esc() {
  local k rest
  read -rsn1 -t "$1" k || return 1
  [ "$k" = $'\e' ] || return 1
  read -rsn1 -t 1 rest || return 0
  [ "$rest" = $'\e' ] && return 0
  read -rsn5 -t 1 _
  return 1
}
# Whether $file (or workflow run $rid) is still listed in the owner's claude.running label.
running() { hc get "$owner" --json 2>/dev/null | jq -e --arg f "$file" --arg r "${rid:-}" '.labels["claude.running"] // "[]" | fromjson | any(.file == $f or ($r != "" and .run == $r))' >/dev/null 2>&1; }

# A workflow run: the journal names its agents and phases, the script (…/<session>/workflows/scripts/*-<run>.js) its
# name, description and phase order, each agent's transcript its start time and last tool call.
if [ "${file##*/}" = journal.jsonl ]; then
  rdir=${file%/journal.jsonl} rid=${rdir##*/}
  session=${rdir%/subagents/workflows/*}
  # The run's entry names its script: a re-run (Workflow {scriptPath}) keeps the first run's file and name.
  script=$(hc get "$owner" --json 2>/dev/null | jq -r --arg f "$file" '.labels["claude.running"] // "[]" | fromjson | map(select(.file == $f)) | first.script // empty' 2>/dev/null)
  [ -f "$script" ] || script=$(ls "$session"/workflows/scripts/*-"$rid".js 2>/dev/null | head -1)
  meta() { [ -n "$script" ] && grep -m1 -oE "^[[:space:]]*$1:[[:space:]]*['\"\`].*['\"\`]" "$script" | sed -E "s/^[^:]*:[[:space:]]*['\"\`]//; s/['\"\`],?[[:space:]]*\$//"; }
  # The phases array, its brackets counted as phasesOf in flows.js does, then its titles.
  phases=$([ -n "$script" ] && awk '!on { i = match($0, /phases[[:space:]]*:[[:space:]]*\[/); if (!i) next; on = 1; $0 = substr($0, i) }
    { for (k = 1; k <= length($0); k++) { c = substr($0, k, 1); if (c == "[") d++; else if (c == "]" && --d == 0) { print substr($0, 1, k); exit } } print }' "$script" |
    grep -oE "title:[[:space:]]*['\"\`][^'\"\`]*" | sed -E "s/title:[[:space:]]*['\"\`]//")
  name=$(meta name) desc=$(meta description)
  ago() { local s=$1; [ "$s" -lt 60 ] && echo "${s}s" && return; [ "$s" -lt 3600 ] && echo "$((s / 60))m$((s % 60))s" && return; echo "$((s / 3600))h$((s % 3600 / 60))m"; }
  draw() {
    local cols now ids=() i=0 cur="" line
    cols=$(tput cols 2>/dev/null || echo 100) now=$(date +%s)
    printf '\033[H\033[1m⧉ %s\033[0m\033[K\n' "${name:-$rid}"
    [ -n "$desc" ] && printf '\033[2m%s\033[0m\033[K\n' "${desc:0:$cols}"
    # One pass (journalOf in flows.js): the phase the newest agent is in, then each agent in start order as
    # id, label, phase, state (the type of its last line). jq objects keep insertion order.
    agents=$(jq -Rrn 'reduce (inputs | fromjson? | select(.agentId)) as $e ({}; .[$e.agentId] |= ((. // {id: $e.agentId, label: $e.agentId, phase: ""})
      | if $e.label then .label = $e.label else . end | if $e.phase then .phase = $e.phase else . end | .state = $e.type))
      | [.[]] | (last.phase // ""), (.[] | [.id, .label, .phase, .state] | @tsv)' "$file" 2>/dev/null)
    cur=$(head -1 <<<"$agents")
    if [ -n "$phases" ]; then
      line="" past=1
      while IFS= read -r p; do
        if [ "$p" = "$cur" ]; then line="$line\033[33m$p ◉\033[0m  "; past=0
        elif [ $past = 1 ] && [ -n "$cur" ]; then line="$line\033[32m$p ●\033[0m  "
        else line="$line\033[2m$p ○\033[0m  "; fi
      done <<<"$phases"
      printf "\n$line\033[K\n"
    fi
    printf '\033[K\n'
    local last_phase=""
    while IFS=$'\t' read -r id label phase state; do
      [ -n "$id" ] || continue
      i=$((i + 1)); ids+=("$id")
      [ "$phase" != "$last_phase" ] && printf '\033[1m%s\033[0m\033[K\n' "$(tr '[:lower:]' '[:upper:]' <<<"${phase:-AGENTS}")" && last_phase=$phase
      t="$rdir/agent-$id.jsonl"
      # Ended only on END's types (flows.js): ✓ for a success, ✗ for the rest; any other line, still running.
      case "$state" in result | completed | complete | finished | done) end=ok ;; failed | error | errored | cancelled | canceled | stopped | killed | aborted) end=bad ;; *) end="" ;; esac
      if [ -z "$end" ]; then
        start=$(head -1 "$t" 2>/dev/null | jq -r '.timestamp // empty' 2>/dev/null)
        since=""; [ -n "$start" ] && since=$(date -j -u -f "%Y-%m-%dT%H:%M:%S" "${start%%.*}" +%s 2>/dev/null)
        mark=$'\033[34m◌\033[0m' took=$([ -n "$since" ] && ago $((now - since)))
        what=$(tail -c 40000 "$t" 2>/dev/null | jq -Rr 'fromjson? | select(.type == "assistant") | .message.content[]? | select(.type == "tool_use") | .name + " " + ((.input.description // .input.command // .input.file_path // .input.pattern // "") | tostring | gsub("\\s+"; " "))' 2>/dev/null | tail -1)
      else
        mark=$([ $end = ok ] && echo $'\033[32m✓\033[0m' || echo $'\033[31m✗\033[0m')
        took=$state what=""
      fi
      n=$([ $i -le 9 ] && echo $i || echo " ")
      row=$(printf '  %s %s %-24s %8s  ' "$n" "$mark" "${label:0:24}" "$took")
      printf '%s\033[2m%s\033[0m\033[K\n' "$row" "${what:0:$((cols - 44 > 0 ? cols - 44 : 0))}"
    done < <(tail -n +2 <<<"$agents")
    [ $i = 0 ] && printf '\033[2m  no agents yet\033[0m\033[K\n'
    printf '\033[K\n\033[2m%s\033[0m\033[K\033[J' "$1"
    shown=("${ids[@]}")
  }
  printf '\033[?25l'
  trap 'printf "\033[?25h"' EXIT
  printf '\033[2J'
  while :; do
    alive=1; running || alive=0
    draw "$([ $alive = 1 ] && echo '1-9 follow an agent · esc close' || echo '[finished] 1-9 follow an agent · any other key closes')"
    k=""
    # A timeout redraws (a finished run's peek stays 10 min for 1-9); a key is handled below.
    # bash 3.2's read gives 1 on a timeout as on a closed input: no terminal means closed.
    if ! read -rsn1 -t 2 k; then
      [ -t 0 ] || exit 0
      [ $alive = 0 ] && idle=$((${idle:-0} + 1)) && [ $idle -ge 300 ] && exit 0
      continue
    fi
    case "$k" in
    [1-9])
      id=${shown[$((k - 1))]:-}
      [ -n "$id" ] && { printf '\033[2J\033[H\033[?25h'; bash "$0" "$rdir/agent-$id.jsonl" "$owner"; printf '\033[?25l\033[2J'; }
      ;;
    $'\e')
      # Esc alone closes; an arrow key's ESC [ A is read and ignored.
      read -rsn1 -t 1 rest || exit 0
      [ "$rest" = $'\e' ] && exit 0
      read -rsn5 -t 1 _
      ;;
    *) [ $alive = 0 ] && exit 0 ;;
    esac
  done
fi

# A fifo, so the tail's pid is known and it can be stopped (macOS tail has no --pid).
fifo=$(mktemp -u "${TMPDIR:-/tmp}/herdr-follow.XXXXXX") && mkfifo "$fifo" || exit 1
trap 'rm -f "$fifo"; kill "$tailer" 2>/dev/null' EXIT
trap 'exit 1' HUP INT TERM
tail -n +1 -F "$file" 2>/dev/null >"$fifo" &
tailer=$!
case "$file" in
*.jsonl)
  jq -Rr --unbuffered '
    def dim: "\u001b[2m" + . + "\u001b[0m";
    def short($n): gsub("\\s+"; " ") | if length > $n then .[0:$n] + "…" else . end;
    fromjson? |
    if .type == "assistant" then
      .message.content[]? |
      if .type == "text" then "\n" + .text + "\n"
      elif .type == "tool_use" then "\u001b[36m●\u001b[0m " + .name + " " + ((.input.description // .input.command // .input.pattern // .input.file_path // .input.url // .input | tostring) | short(160) | dim)
      else empty end
    elif .type == "user" then
      .message.content |
      if type == "string" then
        if startswith("<") or startswith("[SYSTEM") then empty else "\u001b[1m> " + . + "\u001b[0m\n" end
      else
        .[]? | select(.type == "tool_result") | "  ⎿ " + ((.content | if type == "array" then map(.text // "") | join(" ") else tostring end) | short(160)) | dim
      end
    else empty end' <"$fifo" &
  ;;
*) cat <"$fifo" & ;;
esac
viewer=$!

esc 1 && exit 0
while running; do esc 2 && exit 0; done
sleep 1
kill "$tailer" 2>/dev/null
wait "$tailer" 2>/dev/null
wait "$viewer"
printf '\n\033[2m[finished] Press any key to close.\033[0m\n'
read -rsn1 -t 600 _
