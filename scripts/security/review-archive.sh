#!/usr/bin/env bash
# Build the external security reviewer's source archive from one commit.
#
#   scripts/security/review-archive.sh <commit> [output-dir]
#
# - `git archive` of exactly <commit>: tracked files only, so no .env, no
#   node_modules, no local keystore or untracked file can get in;
# - minus the paths in review-archive.exclude (same folder), each listed in
#   EXCLUDED.txt inside the archive;
# - plus REVIEW-BASELINE.txt (the commit and the counts) and MANIFEST.txt
#   (every included file with its git blob id).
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
mkdir -p "$out"

# Pass 1: which files the exclusion list keeps.
git -C "$root" ls-tree -r --name-only "$sha" | LC_ALL=C sort > "$work/all.txt"
git -C "$root" archive --format=tar "$sha" -- . "${excludes[@]}" | tar -tf - | grep -v '/$' | LC_ALL=C sort > "$work/kept.txt"
LC_ALL=C comm -23 "$work/all.txt" "$work/kept.txt" > "$work/EXCLUDED.txt"
if [ -n "$(LC_ALL=C comm -13 "$work/all.txt" "$work/kept.txt")" ]; then
  echo "refusing: the archive holds a file that is not in the commit" >&2; exit 1
fi
# Every included file with its git blob id, so two copies can be compared
# file by file (`git hash-object <file>` gives the same id).
git -C "$root" ls-tree -r "$sha" | awk -F'\t' 'NR==FNR{k[$0]=1;next} ($2 in k){split($1,a," "); print a[3]"  "$2}' "$work/kept.txt" - > "$work/MANIFEST.txt"

cat > "$work/REVIEW-BASELINE.txt" <<TXT
Mantua external security review: source archive

Commit:          $sha
Commit date:     $(git -C "$root" show -s --format=%cI "$sha")
Files in commit: $(wc -l < "$work/all.txt" | xargs)
Files included:  $(wc -l < "$work/kept.txt" | xargs) (listed with their git blob ids in MANIFEST.txt)
Files excluded:  $(wc -l < "$work/EXCLUDED.txt" | xargs) (listed in EXCLUDED.txt; reasons in
                 scripts/security/review-archive.exclude)

Start with docs/ops/readiness/security-review-package.md.

This archive holds tracked source only. It contains no private key, keystore,
password, API credential or production data, and none is needed for the
review. Built by scripts/security/review-archive.sh; anyone holding the
repository can rebuild it from the commit above and compare the tar hash.
TXT

# Pass 2: the archive. The three generated files are added by git itself
# (--add-file, git 2.28+), with the commit's time and fixed permissions, so
# the tar depends only on the commit and git, not on this machine's tar.
tar="$out/$name.tar"
(
  cd "$work"
  git -C "$root" archive --format=tar --prefix="$name/" \
    --add-file="$work/EXCLUDED.txt" --add-file="$work/MANIFEST.txt" --add-file="$work/REVIEW-BASELINE.txt" \
    "$sha" -- . "${excludes[@]}" > "$tar"
)
tar_hash="$(sha256 "$tar" | cut -d' ' -f1)"
gzip -n -9 -f "$tar"
gz_hash="$(sha256 "$tar.gz" | cut -d' ' -f1)"
printf '%s  %s\n' "$gz_hash" "$name.tar.gz" > "$out/$name.tar.gz.sha256"

echo "commit        $sha"
echo "archive       $out/$name.tar.gz ($(du -h "$tar.gz" | cut -f1 | xargs))"
echo "included      $(wc -l < "$work/kept.txt" | xargs) files; excluded $(wc -l < "$work/EXCLUDED.txt" | xargs)"
echo "sha256 tar.gz $gz_hash"
echo "sha256 tar    $tar_hash"
