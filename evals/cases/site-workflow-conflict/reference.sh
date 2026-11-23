# Merge, then put the branch's step before main's.
set -euo pipefail
f=.github/workflows/site.yml
git merge -q main >/dev/null 2>&1 || true
git show main:"$f" > "$f"
sed -i '/^      - name: Build SimpleFit$/i\
      - name: Build fite\
        run: projects/fite/build _site/fite' "$f"
git add -A && git commit -q --no-edit
