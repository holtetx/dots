#!/usr/bin/env bash
# Run: bash claude/.claude/hooks/herdr-activity.test.sh
# Feeds herdr-activity.sh a background Bash call and a subagent start, with stub hc and lsof,
# and checks the claude.running label it sets has the fields the sidebar draws.
set -eu
hook="$(cd "$(dirname "$0")" && pwd)/herdr-activity.sh"
tmp=$(mktemp -d)
# The hook looks for the task output under /private/tmp/claude-<uid>/*/<session>/tasks.
session="herdr-hook-test-$$"
tasks="/private/tmp/claude-$(id -u)/$session-project/$session/tasks"
sleep 30 & busy=$!; disown
trap 'kill $busy 2>/dev/null; rm -rf "$tmp" "/private/tmp/claude-$(id -u)/$session-project"' EXIT

# The hook puts $HOME/.local/bin first on PATH: the stubs go there. The terminal id is fake, so the
# hook's watcher, which outlives the stubs and then finds the real hc, changes no real terminal.
mkdir -p "$tmp/.local/bin" "$tasks"
touch "$tasks/t1.output"
printf '#!/bin/sh\nprintf "%%s\\n" "$@" >"%s/hc.args"\n' "$tmp" >"$tmp/.local/bin/hc"
# lsof -F pa: each "pid access" pair in $LSOF holds the file; by default $busy writes it.
printf '#!/bin/sh\nset -- ${LSOF:-%s w}\nwhile [ $# -ge 2 ]; do printf "p%%s\\nf1\\na%%s\\n" "$1" "$2"; shift 2; done\n' "$busy" >"$tmp/.local/bin/lsof"
chmod +x "$tmp/.local/bin/"*

run() { HOME="$tmp" HC_TERMINAL_ID="$session" bash "$hook"; }
label() { sed -n 's/^claude\.running=//p' "$tmp/hc.args"; }
fail() { echo "FAIL: $*" >&2; exit 1; }

jq -nc --arg s "$session" '{hook_event_name: "PostToolUse", session_id: $s, cwd: "/", tool_input: {command: "sleep 30", description: "Wait a bit", run_in_background: true}, tool_response: {backgroundTaskId: "t1"}}' | run
want=$(jq -nc --arg f "$tasks/t1.output" '[{kind: "shell", name: "Wait a bit", detail: "sleep 30", file: $f}]')
[ "$(label)" = "$want" ] || fail "shell label: $(label)"

jq -nc '{hook_event_name: "PreToolUse", tool_use_id: "u1", tool_input: {subagent_type: "Explore", description: "Find the hook"}}' | run
jq -nc '{hook_event_name: "SubagentStart", agent_id: "a1", agent_type: "Explore", transcript_path: "/x/s.jsonl"}' | run
jq -e 'length == 2 and (.[1] | .kind == "agent" and .name == "Find the hook" and .detail == "Explore" and .file == "/x/s/subagents/agent-a1.jsonl")' <<<"$(label)" >/dev/null || fail "agent label: $(label)"
# Two of one type start together: each takes the oldest description, so the claim can be the other's.
# Claude Code's own meta file names the agent.
tr=$(mktemp -d)
mkdir -p "$tr/s/subagents"
echo '{"description":"Second task"}' >"$tr/s/subagents/agent-b2.meta.json"
jq -nc '{hook_event_name: "PreToolUse", tool_use_id: "u2", tool_input: {subagent_type: "Explore", description: "First task"}}' | run
jq -nc '{hook_event_name: "PreToolUse", tool_use_id: "u3", tool_input: {subagent_type: "Explore", description: "Second task"}}' | run
jq -nc --arg p "$tr/s.jsonl" '{hook_event_name: "SubagentStart", agent_id: "b2", agent_type: "Explore", transcript_path: $p}' | run
jq -e 'any(.[]; .name == "Second task" and (.file | endswith("agent-b2.jsonl")))' <<<"$(label)" >/dev/null || fail "meta name: $(label)"
# ...and it took its own description, not the oldest: its sibling, with no meta file yet, gets the right one.
jq -nc --arg p "$tr/s.jsonl" '{hook_event_name: "SubagentStart", agent_id: "b1", agent_type: "Explore", transcript_path: $p}' | run
jq -e 'any(.[]; .name == "First task" and (.file | endswith("agent-b1.jsonl")))' <<<"$(label)" >/dev/null || fail "sibling name: $(label)"
rm -r "$tr"

# A workflow: Claude Code keeps its agents' transcripts in the run's folder and names them in the journal.
wf=$(mktemp -d)
rd="$wf/s/subagents/workflows/wf_1"
mkdir -p "$rd"
printf '%s\n' '{"type":"launched"}' '{"type":"started","agentId":"w1","label":"designer A","phase":"Design"}' >"$rd/journal.jsonl"
jq -nc --arg d "$rd" --arg sc "$wf/s/workflows/scripts/x-wf_1.js" '{hook_event_name: "PostToolUse", tool_name: "Workflow", tool_input: {}, tool_response: {status: "async_launched", taskId: "k1", workflowName: "explore", runId: "wf_1", summary: "Five designers", transcriptDir: $d, scriptPath: $sc}}' | run
jq -e --arg f "$rd/journal.jsonl" 'any(.[]; .kind == "workflow" and .name == "explore" and .detail == "Five designers" and .run == "wf_1" and .file == $f and .task == "k1")' <<<"$(label)" >/dev/null || fail "workflow label: $(label)"
jq -nc --arg p "$wf/s.jsonl" '{hook_event_name: "SubagentStart", agent_id: "w1", agent_type: "workflow-subagent", transcript_path: $p}' | run
jq -e --arg f "$rd/agent-w1.jsonl" 'any(.[]; .kind == "agent" and .name == "designer A" and .phase == "Design" and .run == "wf_1" and .file == $f)' <<<"$(label)" >/dev/null || fail "workflow agent label: $(label)"
# Not in the journal yet: the meta file names it, in the newest run.
echo '{"description":"judge","workflowPhase":"Judge"}' >"$rd/agent-w2.meta.json"
jq -nc --arg p "$wf/s.jsonl" '{hook_event_name: "SubagentStart", agent_id: "w2", agent_type: "workflow-subagent", transcript_path: $p}' | run
jq -e 'any(.[]; .name == "judge" and .phase == "Judge" and .run == "wf_1")' <<<"$(label)" >/dev/null || fail "workflow agent from meta: $(label)"
# The run's end: Claude Code writes its result into the task's output file (the journal writes no line for it).
# The watcher, run in the foreground here, then takes the run and its agents away; other entries stay.
printf '%s\n' '{"type":"result","agentId":"w1"}' >>"$rd/journal.jsonl"
echo '{"summary":"Five designers","result":{}}' >"$wf/k1.output"
HOME="$tmp" HC_TERMINAL_ID="$session" bash "$hook" --watch-flow "$tmp/.cache/herdr-claude/$session.running" wf_1 "$rd/journal.jsonl" "$wf/k1.output"
jq -e 'all(.[]; .run == null) and any(.[]; .kind == "shell")' <<<"$(label)" >/dev/null || fail "workflow end: $(label)"
# A run stopped with TaskStop writes no end line and fires no SubagentStop: the hook takes it away by its task.
printf '%s\n' '{"type":"launched"}' >"$rd/journal2.jsonl"
mkdir -p "$wf/s/subagents/workflows/wf_2" && mv "$rd/journal2.jsonl" "$wf/s/subagents/workflows/wf_2/journal.jsonl"
jq -nc --arg d "$wf/s/subagents/workflows/wf_2" '{hook_event_name: "PostToolUse", tool_name: "Workflow", tool_input: {}, tool_response: {taskId: "k2", workflowName: "again", runId: "wf_2", transcriptDir: $d}}' | run
jq -nc --arg p "$wf/s.jsonl" '{hook_event_name: "SubagentStart", agent_id: "w3", agent_type: "workflow-subagent", transcript_path: $p}' | run
jq -e 'any(.[]; .run == "wf_2" and .kind == "agent")' <<<"$(label)" >/dev/null || fail "second run agent: $(label)"
jq -nc '{hook_event_name: "PostToolUse", tool_name: "TaskStop", tool_input: {task_id: "k2"}, tool_response: {task_id: "k2", task_type: "local_workflow"}}' | run
jq -e 'all(.[]; .run == null)' <<<"$(label)" >/dev/null || fail "task stop: $(label)"
rm -r "$wf"

# A monitor: listed with its events file and its deadline; TaskStop takes it away.
touch "$tasks/m1.output"
jq -nc --arg s "$session" '{hook_event_name: "PostToolUse", tool_name: "Monitor", session_id: $s, tool_input: {description: "CI on #12", command: "gh pr checks 12 --watch", timeout_ms: 600000}, tool_response: {taskId: "m1", timeoutMs: 600000, persistent: false}}' | run
jq -e --arg f "$tasks/m1.output" 'any(.[]; .kind == "monitor" and .name == "CI on #12" and .detail == "gh pr checks 12 --watch" and .file == $f and .task == "m1" and (.until | type == "number"))' <<<"$(label)" >/dev/null || fail "monitor label: $(label)"
jq -nc '{hook_event_name: "PostToolUse", tool_name: "TaskStop", tool_input: {task_id: "m1"}, tool_response: {}}' | run
jq -e 'all(.[]; .kind != "monitor")' <<<"$(label)" >/dev/null || fail "monitor stop: $(label)"
# A foreground command Claude Code moved to the background (a message came in while it ran): no run_in_background.
touch "$tasks/t2.output"
jq -nc --arg s "$session" '{hook_event_name: "PostToolUse", session_id: $s, cwd: "/", tool_input: {command: "sleep 31", description: "Wait for checks"}, tool_response: {backgroundTaskId: "t2", backgroundedToDeliverMessage: true}}' | run
jq -e --arg f "$tasks/t2.output" 'any(.[]; .kind == "shell" and .name == "Wait for checks" and .file == $f)' <<<"$(label)" >/dev/null || fail "moved shell label: $(label)"
# A finished shell whose file only a reader still holds (a peek following it) is not listed.
touch "$tasks/t3.output"
jq -nc --arg s "$session" '{hook_event_name: "PostToolUse", session_id: $s, cwd: "/", tool_input: {command: "true", description: "Done already"}, tool_response: {backgroundTaskId: "t3"}}' | LSOF="$busy r" run
jq -e 'all(.[]; .name != "Done already")' <<<"$(label)" >/dev/null || fail "finished shell listed: $(label)"
echo ok
