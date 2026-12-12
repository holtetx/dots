#!/usr/bin/env bash
# Claude Code hook: keeps Herdr's claude.running label (format: AGENTS.local.md in herdr-app) and clears the claude.* labels and herdr-title.sh's name at SessionEnd.
# Entries: subagents (agent-<id>), background shells (shell-<task>), monitors (mon-<task>) and workflow runs (flow-<runId>), one file each in $run.
set -u
[ -n "${HC_TERMINAL_ID:-}" ] || exit 0
PATH="$HOME/.local/bin:$PATH:/usr/bin:/opt/homebrew/bin:/usr/local/bin"

dir="$HOME/.cache/herdr-claude"
run="$dir/$HC_TERMINAL_ID.running"

safe() { case "$1" in "" | */* | .*) return 1 ;; esac; }
# The claude process this hook runs under: the first ancestor named claude (empty if none).
claude_pid() {
  local p=$PPID
  while [ "${p:-1}" -gt 1 ] && [ "$(ps -o comm= -p "$p" 2>/dev/null | sed 's|.*/||')" != claude ]; do p=$(ps -o ppid= -p "$p" | tr -d ' '); done
  [ "${p:-1}" -gt 1 ] && echo "$p"
}

relabel() {
  # Parallel tool calls run hooks together: the lock stops an older list from overwriting a newer one.
  for _ in $(seq 50); do mkdir "$run.lock" 2>/dev/null && break; sleep 0.1; done
  local list
  list=$(ls -tr "$run"/flow-* "$run"/agent-* "$run"/shell-* "$run"/mon-* 2>/dev/null | xargs cat 2>/dev/null | jq -sc 'if length > 0 then . else empty end')
  hc label "$HC_TERMINAL_ID" "claude.running=$list" >/dev/null 2>&1
  rmdir "$run.lock" 2>/dev/null
}

# A run's entry and its agents' entries.
drop_run() { rm -f "$run/flow-$1"; grep -l "\"run\":\"$1\"" "$run"/agent-* 2>/dev/null | xargs rm -f; }
# A task's output file, named from the session's tasks folder (the file itself may not be there yet).
task_out() { local d; d=$(ls -d /private/tmp/claude-"$(id -u)"/*/"$2"/tasks 2>/dev/null | head -1) && [ -n "$d" ] && echo "$d/$1.output"; }

if [ "${1:-}" = --watch-flow ]; then
  # Detached: every 3 s, drop the agents the journal says finished (SubagentStop is the main way out; this is the
  # backstop; their end types are flows.js's END), and at the run's end its entry and its agents. The journal writes
  # no line for the run's own end; Claude Code writes the run's result into its task output file ($5, empty until
  # then) when it finishes (seen 2026-12-11). Also ends with the session ($run is removed at SessionEnd), at TaskStop
  # (PostToolUse below removes the entry), or after 45 min with no write in the run's folder: a run stopped in
  # /workflows or a killed Claude Code writes nothing more and fires no SubagentStop (seen 2026-12-11).
  run=$2 rid=$3 journal=$4 result=${5:-} task=${6:-} session=${7:-} seen="" n=0
  while [ -f "$run/flow-$rid" ]; do
    changed=""
    # The session's tasks folder may come after the hook ran.
    [ -z "$result" ] && [ -n "$task" ] && result=$(task_out "$task" "$session")
    now=$(stat -f %m:%z "$journal" 2>/dev/null)
    if [ "$now" != "$seen" ]; then
      seen=$now
      for a in $(jq -r 'select(.agentId != null and (.type | test("^(result|completed|complete|finished|done|failed|error|errored|cancelled|canceled|stopped|killed|aborted)$"))) | .agentId' "$journal" 2>/dev/null); do
        safe "$a" && [ -f "$run/agent-$a" ] && rm -f "$run/agent-$a" && changed=1
      done
    fi
    n=$((n + 1))
    if { [ -n "$result" ] && [ -s "$result" ]; } ||
      { [ $((n % 20)) = 0 ] && [ -z "$(find "${journal%/*}" -maxdepth 1 -mmin -45 -print 2>/dev/null | head -1)" ]; }; then
      drop_run "$rid"
      changed=1
    fi
    [ -n "$changed" ] && relabel
    sleep 3
  done
  drop_run "$rid"
  relabel
  exit 0
fi

if [ "${1:-}" = --watch-entry ]; then
  # Detached: removes the entry $2 when all of the pids $4 have exited (none given: not watched) or at $3 (epoch
  # seconds, 0: none), and is gone with it.
  entry=$2 until=$3 pids=${4:-}
  while [ -f "$entry" ]; do
    if [ -n "$pids" ]; then alive=""; for p in $pids; do kill -0 "$p" 2>/dev/null && alive=1 && break; done; [ -n "$alive" ] || break; fi
    [ "$until" -gt 0 ] && [ "$(date +%s)" -ge "$until" ] && break
    sleep 2
  done
  rm -f "$entry"
  relabel
  exit 0
fi

input=$(cat)
{ read -r event; read -r tool; } < <(jq -r '(.hook_event_name // ""), (.tool_name // "")' <<<"$input" 2>/dev/null)
[ -n "${event:-}" ] || exit 0
case "$event" in
PreToolUse)
  # SubagentStart has no description: keep it for the next start of this type.
  { read -r id; read -r type; IFS= read -r desc; } < <(jq -r '(.tool_use_id // ""), (.tool_input.subagent_type // "general-purpose"), (.tool_input.description // "" | gsub("\n"; " "))' <<<"$input")
  safe "$id" && safe "$type" || exit 0
  mkdir -p "$run/pending"
  printf '%s' "$desc" >"$run/pending/$type--$id"
  ;;
SubagentStart)
  { read -r id; read -r type; IFS= read -r transcript; } < <(jq -r '(.agent_id // ""), (.agent_type // "agent"), (.transcript_path // "")' <<<"$input")
  safe "$id" || exit 0
  base=${transcript%.jsonl}
  if [ "$type" = workflow-subagent ]; then
    # A workflow's agent: its transcript is in its run's folder, and the workflow, not a tool call, names it.
    # The run: the one whose journal or folder has this agent, else the newest one listed here, else the newest
    # folder (its journal may lag its start).
    dir=$(grep -l "\"agentId\":\"$id\"" "$base"/subagents/workflows/*/journal.jsonl 2>/dev/null | head -1)
    dir=${dir%/journal.jsonl}
    [ -n "$dir" ] || dir=$(ls -d "$base"/subagents/workflows/*/agent-"$id".jsonl 2>/dev/null | head -1)
    dir=${dir%/agent-*}
    if [ -z "$dir" ]; then
      for f in $(ls -t "$run"/flow-* 2>/dev/null); do
        j=$(jq -r '.file // ""' "$f" 2>/dev/null)
        case "$j" in "$base"/subagents/workflows/*/journal.jsonl) dir=${j%/journal.jsonl} && break ;; esac
      done
    fi
    [ -n "$dir" ] || dir=$(ls -td "$base"/subagents/workflows/wf_* 2>/dev/null | head -1)
    [ -n "$dir" ] || exit 0
    { IFS= read -r name; IFS= read -r phase; } < <(
      { jq -c 'select(.type == "started")' "$dir/journal.jsonl" 2>/dev/null; jq -c '{agentId: "'"$id"'", label: .description, phase: .workflowPhase}' "$dir/agent-$id.meta.json" 2>/dev/null; } |
        jq -rs --arg id "$id" '[.[] | select(.agentId == $id)] | last // {} | (.label // "" | gsub("\n"; " ")), (.phase // "")')
    mkdir -p "$run"
    jq -nc --arg n "${name:-workflow agent}" --arg p "$phase" --arg r "${dir##*/}" --arg f "$dir/agent-$id.jsonl" \
      '{kind: "agent", name: $n, detail: "workflow", file: $f, run: $r} + (if $p == "" then {} else {phase: $p} end)' >"$run/agent-$id"
    relabel
    exit 0
  fi
  mkdir -p "$run/pending"
  find "$run/pending" -type f -mmin +1 -delete 2>/dev/null
  # Claude Code's own record of this agent names it. Read it if it is there; never wait for it: this hook is
  # on the agent's start path, and the sidebar reads the same file itself a moment later.
  own=$(jq -r '.description // "" | gsub("\n"; " ")' "$base/subagents/agent-$id.meta.json" 2>/dev/null)
  # Claim a description of this type: the one that says the same when the record named the agent (so a
  # sibling is not left with ours), else the oldest. mv is atomic, so starts that run together each get their own.
  name=""
  for pass in own oldest; do
    for p in $(ls -tr "$run/pending"); do
      case "$p" in "$type"--*) ;; *) continue ;; esac
      [ "$pass" = own ] && { [ -n "$own" ] && [ "$(cat "$run/pending/$p" 2>/dev/null)" = "$own" ] || continue; }
      mv "$run/pending/$p" "$run/claim-$id" 2>/dev/null && name=$(cat "$run/claim-$id") && rm -f "$run/claim-$id" && break 2
    done
  done
  [ -n "$own" ] && name=$own
  jq -nc --arg n "${name:-$type}" --arg t "$type" --arg f "$base/subagents/agent-$id.jsonl" '{kind: "agent", name: $n, detail: $t, file: $f}' >"$run/agent-$id"
  relabel
  ;;
SubagentStop)
  id=$(jq -r '.agent_id // ""' <<<"$input")
  safe "$id" || exit 0
  rm -f "$run/agent-$id"
  relabel
  ;;
PostToolUse)
  if [ "$tool" = TaskStop ]; then
    # A stopped workflow run ends without a journal line or SubagentStop: take it and its agents away here.
    tid=$(jq -r '.tool_input.task_id // .tool_input.shell_id // .tool_response.task_id // ""' <<<"$input")
    safe "$tid" || exit 0
    rm -f "$run/mon-$tid"
    for f in $(grep -l "\"task\":\"$tid\"" "$run"/flow-* 2>/dev/null); do drop_run "${f##*/flow-}"; done
    relabel
    exit 0
  fi
  if [ "$tool" = Monitor ]; then
    # A monitor: a shell Claude Code starts as its own child, its events in the task's output file. Listed until that
    # shell exits, its timeout passes or TaskStop (above). A WebSocket monitor has no shell: until its timeout.
    { read -r task; read -r session; read -r ms; read -r keep; } < <(jq -r '(.tool_response.taskId // ""), (.session_id // ""), (.tool_response.timeoutMs // .tool_input.timeout_ms // 300000), (.tool_response.persistent // false)' <<<"$input")
    safe "$task" && safe "$session" || exit 0
    # The output file comes with the first event.
    out=$(task_out "$task" "$session")
    # Its shell: a child of our claude, running `bash -c … eval '<command>'`; found by the command's first line
    # up to its first quote (eval quotes the rest). ponytail: a text match, not a pid Claude Code gives us.
    me=$(claude_pid)
    needle=$(jq -r '.tool_input.command // "" | split("\n")[0] | split("\u0027")[0] | .[0:80]' <<<"$input")
    pids=""
    if [ "${me:-1}" -gt 1 ] && [ ${#needle} -ge 8 ]; then
      pids=$(ps -axww -o pid=,ppid=,command= | awk -v me="$me" -v n="$needle" '$2 == me && index($0, n) { print $1 }' | tr '\n' ' ')
    fi
    until=$([ "$keep" = true ] && echo 0 || echo $(( $(date +%s) + ms / 1000 )))
    # A persistent one whose shell was not found would never be seen to end: give it 6 h (SessionEnd clears it sooner).
    [ -z "$pids" ] && [ "$until" = 0 ] && until=$(( $(date +%s) + 6 * 3600 ))
    mkdir -p "$run"
    jq -c --arg f "$out" --arg t "$task" --argjson u "$until" '{kind: "monitor", name: (.tool_input.description // "monitor" | .[0:200]), detail: (.tool_input.command // .tool_input.ws.url // "" | .[0:500]), file: $f, task: $t} + (if $u > 0 then {until: ($u * 1000)} else {} end)' <<<"$input" >"$run/mon-$task"
    relabel
    nohup bash "${BASH_SOURCE[0]}" --watch-entry "$run/mon-$task" "$until" "$pids" </dev/null >/dev/null 2>&1 &
    exit 0
  fi
  if [ "$tool" = Workflow ]; then
    # A workflow run in the background: listed until it ends (--watch-flow).
    { read -r rid; read -r dir; read -r task; read -r status; read -r session; } < <(jq -r '(.tool_response | if type == "object" then (.runId // ""), (.transcriptDir // ""), (.taskId // ""), (.status // "") else "", "", "", "" end), (.session_id // "")' <<<"$input")
    safe "$rid" && [ -d "$dir" ] || exit 0
    # Only a run that goes on in the background; one that answered in the call has ended.
    case "$status" in "" | async_launched) ;; *) exit 0 ;; esac
    result=""
    if safe "$task" && safe "$session"; then result=$(task_out "$task" "$session"); else task="" session=""; fi
    mkdir -p "$run"
    jq -c --arg f "$dir/journal.jsonl" '.tool_response | {kind: "workflow", name: (.workflowName // .runId), detail: (.summary // "" | .[0:300]), file: $f, run: .runId, script: (.scriptPath // ""), task: (.taskId // "")}' <<<"$input" >"$run/flow-$rid"
    relabel
    nohup bash "${BASH_SOURCE[0]}" --watch-flow "$run" "$rid" "$dir/journal.jsonl" "$result" "$task" "$session" </dev/null >/dev/null 2>&1 &
    exit 0
  fi
  # A background shell: started there (run_in_background), or moved there while it ran (ctrl-b, or Claude Code
  # backgrounding it so a message sent mid-run can reach the agent). Either way the result has a backgroundTaskId.
  { read -r task; read -r session; } < <(jq -r '(.tool_response.backgroundTaskId? // ""), (.session_id // "")' <<<"$input")
  safe "$task" && safe "$session" || exit 0
  # The shell and its command hold the task's output file open for writing while they run. Not readers (a peek
  # following it) and not claude itself, which may write the output of a shell it moved to the background: either
  # would keep a finished shell listed.
  out=$(task_out "$task" "$session")
  me=$(claude_pid)
  pids=$([ -f "$out" ] && lsof -F pa "$out" 2>/dev/null | awk -v me="$me" '/^p/ { p = substr($0, 2) } /^a[wu]/ && p != me { print p }' | sort -u | tr '\n' ' ')
  [ -n "$pids" ] || exit 0
  # `cmd > log` leaves the task output empty: follow the last stdout redirect's file instead.
  # ponytail: regex, not a shell parser; quoted paths or `tee` aren't followed.
  { read -r cmd; read -r cwd; } < <(jq -r '(.tool_input.command // "" | gsub("\n"; " ")), (.cwd // "")' <<<"$input")
  log=$(grep -oE '(^|[^0-9])&?>>? *[^ &|;<>]+' <<<"$cmd" | tail -1 | sed -E 's/^[^>]*>+ *//')
  case "$log" in "~/"*) log="$HOME/${log#\~/}" ;; /*) ;; ?*) log="$cwd/$log" ;; esac
  [ -n "$log" ] && [ -f "$log" ] && out=$log
  mkdir -p "$run"
  jq -c --arg f "$out" '{kind: "shell", name: (.tool_input.description // .tool_input.command | .[0:200]), detail: (.tool_input.command | .[0:500]), file: $f}' <<<"$input" >"$run/shell-$task"
  relabel
  nohup bash "${BASH_SOURCE[0]}" --watch-entry "$run/shell-$task" 0 "$pids" </dev/null >/dev/null 2>&1 &
  ;;
Relabel)
  relabel
  ;;
SessionEnd)
  hc label "$HC_TERMINAL_ID" claude.context= claude.context_size= claude.session= claude.cwd= claude.running= mh.description= >/dev/null 2>&1
  rm -rf "$dir/$HC_TERMINAL_ID.context" "$dir/$HC_TERMINAL_ID.title" "$dir/$HC_TERMINAL_ID.prompts" "$run" "$run.lock"
  ;;
esac
exit 0
