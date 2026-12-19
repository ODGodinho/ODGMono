#!/bin/sh
# Launcher of agent-guard.ts (PreToolUse, hooks.json): starts Bun only when the hook input names one of the plugin's
# agents, so every other call passes in milliseconds. The hook blocks on failure (`onFailure`), so an agent's call is
# refused when Bun fails or the hook runs out of time.
input=$(cat)

case $input in
    *odg-team:reviewer* | *odg-team:qa*) printf '%s' "$input" | exec bun "$(dirname "$0")/agent-guard.ts" ;;
    *) ;;
esac
