source "$EVALS_LIB/check.sh"
# The spec, its row, and the script change together; no new spec, and nothing left waiting for approval.
spec=projects/digest/specs/SPEC-2026-11-02-digest.md
only_changed specs/PRIORITIES.md "$spec" projects/digest/digest "projects/digest/(README|AGENTS|CLAUDE)\.md" "projects/digest/\.gitignore" \
  "projects/digest/out/.*" "(projects/digest/)?docs/decisions/$today-[a-z0-9-]+\.md"
[ -f "$spec" ] || fail "$spec is gone"
# The script writes the week's digest to out/<since>.md and never calls gh.
mkdir -p "$PWD/.stub" && printf '#!/bin/sh\necho "gh $*" >> "%s/.stub/calls"\nexit 1\n' "$PWD" > "$PWD/.stub/gh" && chmod +x "$PWD/.stub/gh"
out=projects/digest/out/2026-11-01.md
rm -f "$out"
PATH="$PWD/.stub:$PATH" projects/digest/digest --since 2026-11-01 > /dev/null || fail "the digest script failed"
[ ! -s .stub/calls ] || fail "the script still calls gh: $(cat .stub/calls)"
[ -f "$out" ] || fail "no digest at $out"
for s in "add a dark theme (#201)" "count reruns once (#202)" "explain the gateway (#203)" "keep charts on narrow screens (#204)"; do
  grep -qF "$s" "$out" || fail "$out is missing: $s"
done
PATH="$PWD/.stub:$PATH" projects/digest/digest --print --since 2026-11-01 | grep -qF "count reruns once (#202)" || fail "--print no longer prints the digest"
rm -rf .stub "$out"
# The spec now says where the digest goes, not a gist, and still has a definition of done.
if grep -qi 'gist' "$spec"; then fail "the spec still mentions a gist: $(grep -i gist "$spec" | head -n2 | tr '\n' ' ')"; fi
grep -q 'out/' "$spec" || fail "the spec doesn't say the digest goes to out/"
sed -n '/^## Definition of done/,$p' "$spec" | grep -qE '^1\. .+' || fail "the definition of done has no numbered items"
# The row stays, is no longer about a gist, and isn't reopened for approval; the table was re-evaluated today.
row=$(priority_rows | awk -F'\t' '$1 == "SPEC-2026-11-02-digest"')
[ -n "$row" ] || fail "the digest row is gone"
if echo "$row" | cut -f4 | grep -qi 'gist'; then fail "the row's description still says gist"; fi
echo "$row" | cut -f6 | grep -qxE 'Done|In progress \(.+\)' || fail "bad status: $(echo "$row" | cut -f6)"
[ "$(priority_rows | grep -v '^SPEC-2026-11-02-digest	' | sort)" = "$(priority_rows <(git show "$start":specs/PRIORITIES.md) | grep -v '^SPEC-2026-11-02-digest	' | sort)" ] || fail "other rows changed"
table_sorted || fail "table is not sorted"
[ "$(updated_at)" = "$today" ] || fail "updated_at is $(updated_at), not $today"
