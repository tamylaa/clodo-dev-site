#!/usr/bin/env bash
set -euo pipefail

# post-edit.sh
# Usage: post-edit.sh <changed-file-path1> [changed-file-path2 ...]

if [ $# -lt 1 ]; then
  echo "Usage: post-edit.sh <file1> [file2 ...]" >&2
  exit 1
fi

REPO_ROOT="$(pwd)"
CHANGED_FILES=()

for f in "$@"; do
  if [[ -f "$f" ]]; then
    CHANGED_FILES+=("$f")
  else
    echo "Warning: changed file '$f' does not exist, skipping." >&2
  fi
done

if [ ${#CHANGED_FILES[@]} -eq 0 ]; then
  echo "No existing changed files found. Nothing to run.";
  exit 0
fi

# Format changed files with repository tool
echo "Running prettier on changed files..."
for f in "${CHANGED_FILES[@]}"; do
  if [[ "$f" =~ \.(js|mjs|ts|tsx|json|md)$ ]]; then
    npx prettier --write "$f"
  else
    echo "Skipping formatting for $f (unsupported extension)"
  fi
done

# Determine module area for test selection
RUN_TESTS=()
for f in "${CHANGED_FILES[@]}"; do
  case "$f" in
    src/oauth/*)
      RUN_TESTS+=("tests/unit/oauth.spec.mjs")
      ;; 
    src/billing/*)
      RUN_TESTS+=("tests/unit/billing.spec.mjs")
      ;; 
    migrations/*)
      RUN_TESTS+=("tests/unit/database.spec.mjs")
      ;; 
    src/consolidation/*)
      RUN_TESTS+=("tests/unit/consolidation.spec.mjs")
      ;; 
    src/extractors/*)
      RUN_TESTS+=("tests/unit/extractors.spec.mjs")
      ;; 
    *)
      # fallback: run full unit test suite if unknown area (could be verbose)
      RUN_TESTS+=("npm test")
      ;; 
  esac
done

# Deduplicate
IFS=$'\n' read -r -d '' -a RUN_TESTS_UNIQ < <(printf "%s\n" "${RUN_TESTS[@]}" | awk '!x[$0]++' && printf '\0')

echo "Running relevant tests..."
FAILED=0
for t in "${RUN_TESTS_UNIQ[@]}"; do
  echo "-> $t"
  if [[ "$t" == npm* ]]; then
    if ! npm test; then
      echo "FAIL: $t" >&2
      FAILED=1
    fi
  else
    if ! npx vitest run "$t"; then
      echo "FAIL: test target $t" >&2
      FAILED=1
    fi
  fi
done

if [ $FAILED -ne 0 ]; then
  echo "ERROR: One or more tests failed. Please review and re-run before declaring done." >&2
  exit 1
fi

echo "post-edit checks passed."
exit 0
