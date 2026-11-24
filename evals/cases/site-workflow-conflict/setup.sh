# main and claude/fite-site each add a build step right after site/build and a line to the site's list of games;
# main also names the site/build step and bumps deploy-pages, so its side of the conflict changes that step too.
set -euo pipefail
git config user.name evals && git config user.email evals@localhost && git config commit.gpgsign false
f=.github/workflows/site.yml
grep -qx '      - run: site/build' "$f"
grep -q 'actions/deploy-pages@v5' "$f"
printf '# Games on the site\n\nEach game builds into its own folder of the site.\n\n- [fread](fread/): a speed reader.\n' > site/games.md
git add -A && git commit -qm "docs(site): list the games on the site"
game() {
  mkdir -p "projects/$1/web"
  printf '#!/usr/bin/env bash\n# Copies %s into the site folder given as $1.\nset -euo pipefail\nmkdir -p "$1"\ncp -R "$(dirname "$0")/web/." "$1"\n' "$1" > "projects/$1/build"
  chmod +x "projects/$1/build"
  printf '<!doctype html><title>%s</title>\n' "$1" > "projects/$1/web/index.html"
  sed -i "/^      \(- \|  \)run: site\/build\$/a\\
      - name: Build $2\\
        run: projects/$1/build _site/$1" "$f"
  sed -i "/^- \[fread\]/a\\
- [$2]($1/): $3" site/games.md
}
git checkout -qb claude/fite-site
game fite fite "a fighting game."
git add -A && git commit -qm "feat(fite): publish fite on the site"
git checkout -q main
sed -i 's/^      - run: site\/build$/      - name: Build the eval pages\n        run: site\/build/' "$f"
game simplefit SimpleFit "a workout timer."
sed -i 's/actions\/deploy-pages@v5/actions\/deploy-pages@v6/' "$f"
git add -A && git commit -qm "feat(simplefit): publish SimpleFit on the site"
git checkout -q claude/fite-site
