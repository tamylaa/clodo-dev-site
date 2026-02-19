#!/usr/bin/env bash
# Switch between main and product branches
# Usage: ./scripts/switch-branch.sh main|product

set -e

BRANCH="${1:?Usage: $0 main|product}"

if [[ "$BRANCH" != "main" && "$BRANCH" != "product" ]]; then
    echo "Error: branch must be 'main' or 'product'"
    exit 1
fi

CURRENT=$(git rev-parse --abbrev-ref HEAD)
if [[ "$CURRENT" == "$BRANCH" ]]; then
    echo "Already on branch '$BRANCH'"
    exit 0
fi

# Check for uncommitted changes
if [[ -n $(git status --porcelain) ]]; then
    echo "Uncommitted changes detected on '$CURRENT':"
    git status --short
    echo ""
    read -rp "Stash changes before switching? (y/n/c=commit): " choice
    case "$choice" in
        y|Y)
            STASH_MSG="auto-stash from $CURRENT at $(date '+%Y-%m-%d %H:%M')"
            git stash push -m "$STASH_MSG" --include-untracked
            echo "Changes stashed: $STASH_MSG"
            ;;
        c|C)
            read -rp "Commit message: " msg
            msg="${msg:-WIP on $CURRENT}"
            git add -A
            git commit -m "$msg"
            echo "Changes committed."
            ;;
        *)
            echo "Aborted. Commit or stash your changes first."
            exit 1
            ;;
    esac
fi

git checkout "$BRANCH"
echo ""
echo "Switched to '$BRANCH'"
echo "Latest commit:"
git log --oneline -1

# Check for stashed changes from this branch
STASHES=$(git stash list | grep "auto-stash from $BRANCH" || true)
if [[ -n "$STASHES" ]]; then
    echo ""
    echo "You have stashed changes from this branch:"
    echo "$STASHES"
    read -rp "Pop most recent stash? (y/n): " pop
    if [[ "$pop" == "y" || "$pop" == "Y" ]]; then
        git stash pop
        echo "Stash applied."
    fi
fi
