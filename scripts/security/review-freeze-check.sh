#!/usr/bin/env bash
# List changes to the frozen, security-relevant paths since the review baseline.
#
#   scripts/security/review-freeze-check.sh <baseline-commit> [<to-commit>]
#
# Exit 0 and "no change" when the frozen paths are identical; exit 1 with the
# commits and files otherwise. Run it before telling the reviewer the baseline
# still stands, and after any emergency fix.
set -euo pipefail
base="${1:?usage: review-freeze-check.sh <baseline-commit> [<to-commit>]}"
to="${2:-HEAD}"
root="$(git rev-parse --show-toplevel)"
paths=()
while IFS= read -r line; do
  line="${line%%#*}"; line="$(echo "$line" | xargs)"
  [ -n "$line" ] && paths+=("$line")
done < "$root/scripts/security/review-freeze.paths"
cd "$root"
if git diff --quiet "$base" "$to" -- "${paths[@]}"; then
  echo "no change to the frozen paths between $(git rev-parse --short "$base") and $(git rev-parse --short "$to")"
  exit 0
fi
echo "CHANGED since the review baseline $(git rev-parse --short "$base"):"
git log --format='  %h %ad %s' --date=short "$base..$to" -- "${paths[@]}"
echo "files:"
git diff --stat "$base" "$to" -- "${paths[@]}" | sed 's/^/  /'
exit 1
