#!/usr/bin/env bash
# Build the external security reviewer's source archive from one commit.
#
#   scripts/security/review-archive.sh <commit> [output-dir]
#
# - `git archive` of exactly <commit>: tracked files only, so no .env, no
#   node_modules, no local keystore or untracked file can get in;
# - minus the paths in review-archive.exclude (same folder), each listed in
#   EXCLUDED.txt inside the archive;
# - plus REVIEW-BASELINE.txt: the commit, the counts and how to verify.
#
# Prints the SHA-256 of the .tar.gz and of the tar inside it. The inner tar
# depends only on the commit and the exclusion list, so a second build
# anywhere must give the same tar hash.
set -euo pipefail

commit_arg="${1:?usage: review-archive.sh <commit> [output-dir]}"
root="$(git rev-parse --show-toplevel)"
out="${2:-$root/review-archive}"
here="$root/scripts/security"
sha="$(git -C "$root" rev-parse --verify "${commit_arg}^{commit}")"
short="${sha:0:8}"
name="mantua-review-$short"
commit_time="$(git -C "$root" show -s --format=%ct "$sha")"

sha256() { if command -v sha256sum >/dev/null; then sha256sum "$@"; else shasum -a 256 "$@"; fi; }

# The exclusion list is read from the commit itself, so the archive is a
# function of the commit alone.
excludes=()
while IFS= read -r line; do
  line="${line%%#*}"; line="$(echo "$line" | xargs)"
  [ -n "$line" ] && excludes+=(":(exclude)$line")
done < <(git -C "$root" show "$sha:scripts/security/review-archive.exclude")

work="$(mktemp -d)"; trap 'rm -rf "$work"' EXIT
mkdir -p "$out" "$work/extra/$name"

tar="$out/$name.tar"
git -C "$root" archive --format=tar --prefix="$name/" "$sha" -- . "${excludes[@]}" > "$tar"

git -C "$root" ls-tree -r --name-only "$sha" | LC_ALL=C sort > "$work/all.txt"
tar -tf "$tar" | grep -v '/$' | sed "s#^$name/##" | LC_ALL=C sort > "$work/kept.txt"
LC_ALL=C comm -23 "$work/all.txt" "$work/kept.txt" > "$work/extra/$name/EXCLUDED.txt"
if [ -n "$(LC_ALL=C comm -13 "$work/all.txt" "$work/kept.txt")" ]; then
  echo "refusing: the archive holds a file that is not in the commit" >&2; exit 1
fi

cat > "$work/extra/$name/REVIEW-BASELINE.txt" <<TXT
Mantua external security review: source archive

Commit:          $sha
Commit date:     $(git -C "$root" show -s --format=%cI "$sha")
Files in commit: $(wc -l < "$work/all.txt" | xargs)
Files included:  $(wc -l < "$work/kept.txt" | xargs)
Files excluded:  $(wc -l < "$work/extra/$name/EXCLUDED.txt" | xargs) (listed in EXCLUDED.txt; reasons in
                 scripts/security/review-archive.exclude)

Start with docs/ops/readiness/security-review-package.md.

This archive holds tracked source only. It contains no private key, keystore,
password, API credential or production data, and none is needed for the
review. Built by scripts/security/review-archive.sh; anyone holding the
repository can rebuild it from the commit above and compare the tar hash.
TXT

# Append the two generated files with fixed metadata so the tar stays
# reproducible.
touch -t "$(date -r "$commit_time" +%Y%m%d%H%M.%S 2>/dev/null || date -d "@$commit_time" +%Y%m%d%H%M.%S)" \
  "$work/extra/$name/EXCLUDED.txt" "$work/extra/$name/REVIEW-BASELINE.txt"
if tar --version 2>/dev/null | grep -q GNU; then
  tar --owner=0 --group=0 --numeric-owner --mode=0644 --format=ustar -C "$work/extra" -rf "$tar" \
    "$name/EXCLUDED.txt" "$name/REVIEW-BASELINE.txt"
else
  tar --uid 0 --gid 0 --uname root --gname root --format ustar -C "$work/extra" -rf "$tar" \
    "$name/EXCLUDED.txt" "$name/REVIEW-BASELINE.txt"
fi
tar_hash="$(sha256 "$tar" | cut -d' ' -f1)"
gzip -n -9 -f "$tar"
gz_hash="$(sha256 "$tar.gz" | cut -d' ' -f1)"
printf '%s  %s\n' "$gz_hash" "$name.tar.gz" > "$out/$name.tar.gz.sha256"

echo "commit        $sha"
echo "archive       $out/$name.tar.gz ($(du -h "$tar.gz" | cut -f1 | xargs))"
echo "included      $(wc -l < "$work/kept.txt" | xargs) files; excluded $(wc -l < "$work/extra/$name/EXCLUDED.txt" | xargs)"
echo "sha256 tar.gz $gz_hash"
echo "sha256 tar    $tar_hash"
