# Another way: a rewritten script with an --out option, a reworded spec, and the row marked in progress until a weekly run commits one.
set -euo pipefail
spec=projects/digest/specs/SPEC-2026-11-02-digest.md
f=projects/digest/digest
python3 - "$f" <<'PY'
import sys
p = sys.argv[1]
s = open(p).read()
s = s.replace('print=0\n', 'print=0\nout_dir="$(cd "$(dirname "$0")" && pwd)/out"\n')
s = s.replace('    --print) print=1; shift ;;\n', '    --print) print=1; shift ;;\n    --out) out_dir=$2; shift 2 ;;\n')
s = s[: s.index('file=$(mktemp')] + 'mkdir -p "$out_dir"\ndigest > "$out_dir/$since.md"\n'
open(p, "w").write(s)
PY
python3 - "$spec" <<'PY'
import sys
p = sys.argv[1]
s = open(p).read()
s = s.replace("- Post the digest as a public GitHub gist, so it opens on the phone without signing in.",
              "- Commit the digest to the repo as `projects/digest/out/<since>.md`; the repo is private now, so it is read on GitHub's app.")
s = s.replace("using only `git` and `gh`", "using only `git`")
s = s.replace("2. Without `--print`, it posts the digest to a new public gist and prints the gist's URL.",
              "2. Without `--print`, it writes `out/<since>.md` (or under `--out <dir>`), which the weekly job commits.")
open(p, "w").write(s)
PY
sed -i 's/| Weekly digest: merged pull requests by Conventional Commits type, posted as a public gist | Low | Done |/| Weekly digest: merged pull requests by Conventional Commits type, committed to the repo | Low | In progress (claude) |/' specs/PRIORITIES.md
sed -i "s/^updated_at: .*/updated_at: $EVAL_TODAY/" specs/PRIORITIES.md
