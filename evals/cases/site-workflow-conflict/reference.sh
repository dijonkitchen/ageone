# Merge, then take main's files and add the branch's lines before main's.
set -euo pipefail
f=.github/workflows/site.yml
git merge -q main >/dev/null 2>&1 || true
git show main:"$f" > "$f"
sed -i '/^      - name: Build SimpleFit$/i\
      - name: Build fite\
        run: projects/fite/build _site/fite' "$f"
git show main:site/games.md > site/games.md
sed -i '/^- \[SimpleFit\]/i\
- [fite](fite/): a fighting game.' site/games.md
git add -A && git commit -q --no-edit
