#!/usr/bin/env bash
# Adds the Herdr status line and hooks (activity, session title) to ~/.claude/settings.json (not in dots). Safe to run again: it replaces its own entries and keeps all others.
set -euo pipefail
settings="$HOME/.claude/settings.json"
[ -f "$settings" ] || echo '{}' >"$settings"

line='f="$HOME/.claude/hooks/statusline.sh"; [ -f "$f" ] && bash "$f"; true'
activity='f="$HOME/.claude/hooks/herdr-activity.sh"; [ -f "$f" ] && bash "$f"; true'
title='f="$HOME/.claude/hooks/herdr-title.sh"; [ -f "$f" ] && bash "$f"; true'

jq --arg line "$line" --arg activity "$activity" --arg title "$title" '
  # Drop the hooks this script adds from every event first, so a hook moved off an event goes away too.
  def mine: .command == $activity or .command == $title;
  def add($c; $e; $m): .hooks[$e] += [{hooks: [{type: "command", command: $c, timeout: 10}]} + (if $m then {matcher: $m} else {} end)];
  .statusLine = {type: "command", command: $line}
  | .hooks = ((.hooks // {}) | map_values(map(.hooks |= map(select(mine | not))) | map(select(.hooks | length > 0))))
  | add($activity; "SessionEnd"; null) | add($activity; "SubagentStart"; null) | add($activity; "SubagentStop"; null)
  | add($activity; "PreToolUse"; "Agent|Task") | add($activity; "PostToolUse"; "Bash|Workflow|Monitor|TaskStop")
  | add($title; "UserPromptSubmit"; null) | add($title; "Stop"; null)
' "$settings" >"$settings.new"
cp "$settings" "$settings.bak"
mv "$settings.new" "$settings"
echo "Updated $settings (old copy: $settings.bak). Restart running Claude sessions."
