#!/usr/bin/env bash
set -euo pipefail

# pre-edit.sh
# Usage: pre-edit.sh <target-file-path>

TARGET_FILE="$1"
REPO_ROOT="$(pwd)"

PROTECTED_DIRS=("src/oauth" "src/billing" "migrations")

for d in "${PROTECTED_DIRS[@]}"; do
  if [[ "$TARGET_FILE" == ${d}/* || "$TARGET_FILE" == ${d} ]]; then
    echo "ERROR: target file '$TARGET_FILE' is in protected directory '$d'." >&2
    echo "Please get explicit human review before editing." >&2
    exit 1
  fi
done

TARGET_DIR="$(dirname "$TARGET_FILE")"
LOCAL_CLAUDE="$REPO_ROOT/$TARGET_DIR/CLAUDE.md"
if [[ -f "$LOCAL_CLAUDE" ]]; then
  echo "Local CLAUDE.md found in target directory: $LOCAL_CLAUDE"
else
  echo "No local CLAUDE.md found in $TARGET_DIR."
fi

# quick lint check on the target file if it's one of the source types we support.
EXT="${TARGET_FILE##*.}"
if [[ "$EXT" =~ ^(js|mjs|ts|tsx|json|md)$ ]]; then
  echo "Running quick lint for $TARGET_FILE ..."
  if ! npm run lint --silent -- "$TARGET_FILE"; then
    echo "WARNING: lint failed on $TARGET_FILE. It may still be editable, but review first." >&2
    # non-fatal; allow edit to proceed if this is just a style warning
  fi
else
  echo "Skipping quick lint for extension '$EXT'."
fi

exit 0
