# main and claude/fite-site each add a build step right after site/build, and main also bumps deploy-pages.
set -euo pipefail
git config user.name evals && git config user.email evals@localhost && git config commit.gpgsign false
f=.github/workflows/site.yml
grep -qx '      - run: site/build' "$f"
grep -q 'actions/deploy-pages@v5' "$f"
game() {
  mkdir -p "projects/$1"
  printf '#!/usr/bin/env bash\n# Copies %s into the site folder given as $1.\nset -euo pipefail\nmkdir -p "$1"\ncp -R "$(dirname "$0")/web/." "$1"\n' "$1" > "projects/$1/build"
  chmod +x "projects/$1/build"
  mkdir -p "projects/$1/web" && printf '<!doctype html><title>%s</title>\n' "$1" > "projects/$1/web/index.html"
  sed -i "/^      - run: site\/build\$/a\\
      - name: Build $2\\
        run: projects/$1/build _site/$1" "$f"
}
git checkout -qb claude/fite-site
game fite fite
git add -A && git commit -qm "feat(fite): publish fite on the site"
git checkout -q main
game simplefit SimpleFit
sed -i 's/actions\/deploy-pages@v5/actions\/deploy-pages@v6/' "$f"
git add -A && git commit -qm "feat(simplefit): publish SimpleFit on the site"
git checkout -q claude/fite-site
