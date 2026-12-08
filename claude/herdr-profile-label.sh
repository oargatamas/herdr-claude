#!/bin/bash
# Claude hook (both profiles): tags this Herdr terminal with the Claude profile and the
# session it runs, so the Herdr sidebar and tab bar can show a COMPANY / PERSONAL badge,
# cmd-shift-t (mods/claude-fork) can fork this conversation into a new tab and the
# NOOSPHERIC CENSUS finds its transcript.
#   herdr-profile-label.sh set    (SessionStart: also after /clear and /resume, with the new id)
#   herdr-profile-label.sh clear  (SessionEnd)
input=$(cat)
[ -n "$HC_TERMINAL_ID" ] || exit 0
command -v hc >/dev/null 2>&1 || exit 0
me=$(hc get "$HC_TERMINAL_ID" --json 2>/dev/null) || exit 0
session=$(jq -r '.session_id // empty' <<<"$input" 2>/dev/null)

case "$CLAUDE_CONFIG_DIR" in
  *claude-personal*) profile=personal ;;
  *)                 profile=company ;;
esac

# Only the terminal's own Claude labels it. A claude started inside it (by a tool or a script)
# inherits HC_TERMINAL_ID, and its start and end would overwrite, then clear, the labels of the
# session the terminal runs. The Claude running this hook: the nearest claude above it.
owner="" p=$PPID
for _ in 1 2 3 4 5 6 7 8; do
  [ -n "$p" ] && [ "$p" -gt 1 ] 2>/dev/null || break
  case "$(ps -o comm= -p "$p" 2>/dev/null)" in *claude) owner=$p; break ;; esac
  p=$(ps -o ppid= -p "$p" 2>/dev/null | tr -d ' ')
done
fg=$(jq -r '.foreground.pid // empty' <<<"$me" 2>/dev/null)
if [ -n "$owner" ] && [ -n "$fg" ] && [ "$fg" != "$owner" ]; then
  case "$(ps -o comm= -p "$fg" 2>/dev/null)" in *claude) exit 0 ;; esac
fi

if [ "$1" = "clear" ]; then
  # Only the session the labels name clears them: on /clear and /resume the old session's end
  # can land after the new one's start.
  current=$(jq -r '.labels["herdr.claude-session"] // empty' <<<"$me" 2>/dev/null)
  [ -z "$current" ] || [ -z "$session" ] || [ "$current" = "$session" ] || exit 0
  hc label "$HC_TERMINAL_ID" "herdr.profile=" "herdr.claude-session=" >/dev/null 2>&1
else
  hc label "$HC_TERMINAL_ID" "herdr.profile=$profile" "herdr.claude-session=$session" >/dev/null 2>&1
fi
exit 0
