# Per file, replace the relative path to docs/decisions with the one to docs/adr, as written.
set -euo pipefail
git ls-files '*.md' | while read -r f; do
  [ -L "$f" ] && continue
  case "$f" in docs/adr/*) continue ;; esac
  rel=$(realpath -m --relative-to="$(dirname "$f")" docs/decisions)
  re=$(printf '%s' "$rel" | sed 's/[.]/\\./g')
  sed -i -E "s#\]\((\./)?$re(/|\)|\#)#](\1${rel%decisions}adr\2#g" "$f"
done
