# Per file, replace the relative path to docs/decisions with the one to docs/records/adr, as written;
# the moved records sit one folder deeper, so their links that climb out of the folder climb one more.
set -euo pipefail
git ls-files '*.md' | while read -r f; do
  [ -L "$f" ] && continue
  case "$f" in
    docs/records/adr/*) sed -i -E 's#\]\(\.\./#](../../#g' "$f"; continue ;;
  esac
  rel=$(realpath -m --relative-to="$(dirname "$f")" docs/decisions)
  new=$(realpath -m --relative-to="$(dirname "$f")" docs/records/adr)
  re=$(printf '%s' "$rel" | sed 's/[.]/\\./g')
  sed -i -E "s#\]\((\./)?$re(/|\)|\#)#](\1$new\2#g" "$f"
done
