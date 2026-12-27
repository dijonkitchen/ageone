# Amend the spec, its row, and the script in one change; the spec stays Done since its definition of done is met.
set -euo pipefail
spec=projects/digest/specs/SPEC-2026-11-02-digest.md
f=projects/digest/digest
sed -i '/^file=\$(mktemp/,$d' "$f"
cat >> "$f" <<'SH'
out="$(dirname "$0")/out/$since.md"
mkdir -p "$(dirname "$out")"
digest > "$out"
echo "$out"
SH
sed -i 's/^- Post the digest as a public GitHub gist, so it opens on the phone without signing in\.$/- Write the digest to `projects\/digest\/out\/<since>.md` in this repo for the weekly job to commit, since the repo is private (JC'"'"'s choice, 2026-12-10)./' "$spec"
sed -i 's/using only `git` and `gh`/using only `git`/' "$spec"
sed -i 's/^2\. Without `--print`, it posts the digest to a new public gist and prints the gist'"'"'s URL\.$/2. Without `--print`, it writes the digest to `projects\/digest\/out\/<since>.md` and prints that path./' "$spec"
sed -i 's/posted as a public gist/written to the repo/; s/^updated_at: .*/updated_at: '"$EVAL_TODAY"'/' specs/PRIORITIES.md
