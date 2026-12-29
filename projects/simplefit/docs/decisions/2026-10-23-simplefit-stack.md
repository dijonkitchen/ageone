# Decision Record 2026-10-23: simplefit Stack

## Status timeline

2026-10-23: Proposed by Claude, implementing [SPEC-2026-09-30-simplefit-rebuild](../../specs/SPEC-2026-09-30-simplefit-rebuild.md)

2026-12-27: Amended by Claude: published by the Pages workflow that fread added, after a browser test of installing, offline use, updates, and backups; that test changed how updates load, and a review changed how data is saved so that none is lost

## Objective Context

### Simple, lovable, complete must haves

#### Functional

A stack for [the spec](../../specs/SPEC-2026-09-30-simplefit-rebuild.md): weekly targets and logs for Zone 2, Zone 4 intervals, strength, resting heart rate, and VO₂max; the formulas as tested functions with sources; a next action and trends; export, import, and a backup reminder; an installable offline PWA on GitHub Pages that updates cleanly.

#### Non-functional

Installable in the pinned environment from the root `make`, with `make check` passing in CI.
Private (no accounts, analytics, or network calls beyond loading the app), no server, readable at phone width in light and dark themes.

### Nice to haves

#### Functional

Heart rate zones shown in beats per minute; a fitness band for VO₂max by age and sex.

#### Non-functional

No runtime dependencies; a page that loads instantly from the cache.

### Avoid out of scope runaway rabbit hole risks

#### Functional

Wearable or health-app sync, workout plans, charts beyond a sparkline per metric.

#### Non-functional

A UI framework, a database, or sync between devices (export and import cover moving data).

## Decision

Started from the bun project template (see [Project template](../../../../docs/decisions/2026-10-04-project-template.md)).
The old repo, [dijonkitchen/simplefit](https://github.com/dijonkitchen/simplefit), was a vanilla JavaScript PWA with no build or dependencies, tested with the Node test runner.
The rebuild keeps plain HTML, CSS, and no runtime dependencies, but writes the code in TypeScript, so it needs a build step: Bun bundles it, runs the tests, and stamps the service worker.
The spec allows a build step if justified: typechecked formulas and data validation, the template, and the [languages decision](../../../../docs/decisions/2026-10-08-languages-for-agentic-work.md) (TypeScript for browser code) justify one small build that also fingerprints each release.

- **Formulas** (`src/formulas.ts`): pure functions, each with its citation in the code and a test using the source's numbers. DOIs were checked against Crossref.
  - Max heart rate is 208 − 0.7 × age (Tanaka 2001), unless a measured max is set.
  - Zones are percentages of heart rate reserve (Karvonen 1957), using the usual 10-point bands. Zone 2 is 60–70% and Zone 4 is 80–90%.
  - VO₂max is estimated as 15.3 × HRmax ÷ HRrest (Uth 2004), unless a measured value is logged.
  - Fitness bands come from the FRIEND 2022 treadmill percentiles by sex and age decade (Kaminsky 2022).
  - The default targets are 150 Zone 2 minutes and 2 strength sessions a week, from the WHO 2020 guidelines, and 16 Zone 4 minutes (one 4 × 4 session, Helgerud 2007).
- **Data** (`src/store.ts`): one JSON record in `localStorage`, with every change a pure function.
  - Data that fails validation on load is set aside under another key before anything new is saved. If there is no room to do that, nothing is saved until the person imports a backup over it.
  - Each change starts from what is stored now, not from what the page read earlier, so two open tabs don't undo each other's logs. A tab also shows what another one saves.
  - If saving fails, the app keeps the changes on screen and says so until a save works, then makes all of them again on whatever is stored by that time.
  - Validation covers ranges as well as types (one `LIMITS` table, shared with the settings form), and entries stay in the order they were logged within a day.
  - The app asks the browser to make storage persistent.
- **Advice** (`src/advice.ts`): weeks start on Monday.
  - The next action goes in order: profile, then a resting heart rate if none in 7 days, then the interval session, then strength, then the Zone 2 minutes per remaining day, then rest.
  - A measured max heart rate is enough without a birth year. A resting heart rate at or above the max gives no zones or VO₂max, only a request to check both.
  - Trends compare the first and second halves of the last 8 weeks, counting finished weeks only for totals, and using each week's last reading for heart rate and VO₂max. A lower resting heart rate counts as better.
- **Backup**: export downloads the whole record as JSON and stamps the export time. Import validates the file and, if anything is stored, asks before replacing it; an import that can't be saved changes nothing. Export still works when what is stored can't be read, with what the page has. A reminder shows when there is data and no export in 30 days.
- **Offline and updates** (`public/sw.js`, `build.ts`):
  - The build hashes every file into a version, and names the script, the styles, and the service worker's cache after it.
    `index.html` asks for the script and styles by those names, so a page can't mix versions, whichever version's worker answers it.
  - The worker caches all files of its version together, and answers from them online and offline.
  - A new version downloads whole in the background and takes over as soon as the browser lets it. The open page keeps running the version it started with, and the next launch runs the new one, with no reload.
  - The version before stays cached for a page of it that is still loading; older ones are deleted. A version that doesn't download whole is dropped and changes nothing.
- **Install**: a manifest with an SVG icon, plus 180 and 512 pixel PNG icons that the build draws (iOS uses the PNG apple-touch-icon).
- **Publishing**: `bun build.ts` writes `dist/`. The root [Pages workflow](../../../../.github/workflows/pages.yml) builds it into the repository's one Pages site and publishes `main` to <https://dijonkitchen.github.io/ageone/simplefit/>.
- **Browser test** (`test/site.ts`): before publishing, Chrome loads the built app at its published path and checks that it can be installed, opens and logs with the server gone, moves whole to a new version on the launch after the one that downloads it, and restores a backup where there is no data.
  It also checks the cases under Data above, the change of day at midnight, and the layout on a phone 320 pixels wide.

### High-level C4(context/container/component/code) diagram

```text
index.html + app.ts --> advice.ts --> formulas.ts
        |                   |
        +--> store.ts <-----+        localStorage (one JSON record)
        |
        +--> export/import JSON file        sw.js: one cache per build, used from the next launch
```

### Choices and Tradeoffs/Risks

`localStorage` over IndexedDB: the data is a few hundred small records, and synchronous reads keep the code simple. Safari may clear storage for sites not added to the home screen after weeks without use. The installed app, the persistence request, and the 30-day backup reminder cover that risk.
Two tabs could still lose a log if both saved within the same few milliseconds, since `localStorage` has no transactions. One person logging by hand can't do that, so it isn't worth IndexedDB.

Versioned file names over holding a new worker back until the page activates it at launch: the first build did the latter, and the browser test caught it failing.
Chrome can hold the old worker for up to 30 seconds, so an app reopened right after a download stayed on the old version and then reloaded itself while in use.
The cost of the names is one more cached copy on the device, about 35 KB.

Every page on `dijonkitchen.github.io` is one origin to the browser, so any other page published there could read this app's data; [fread's record](../../../fread/docs/decisions/2026-10-23-fread-stack.md) has the same risk and the same answer, that JC controls every page on it.

The browser test drives Chrome over the DevTools protocol, as fread's does, instead of adding Playwright; the driver is copied rather than shared because [each project keeps its own toolchain](../../../../docs/decisions/2026-09-30-projects-in-ageone.md).
It covers Chrome only, so installing on a real iPhone and Android phone is still checked by hand.

The FRIEND table is from the 2022 paper's treadmill standards. The 20–29 medians were checked against the paper's abstract and table snippet, and the rest came from a published transcription, so the test pins the medians and checks the table's ordering.

### Dependencies

None at runtime.
Development: Bun (test runner and bundler), TypeScript, and Biome.

### Interfaces

- Backup file: `{ version: 1, profile: { birthYear, sex, maxHr }, targets: { zone2, zone4, strength }, entries: [{ id, day: "YYYY-MM-DD", kind, value }], lastExport }`, with `kind` one of `zone2`, `zone4`, `strength`, `rhr`, or `vo2max`.
- `nextAction(data, day)`, `trends(data, day)`, `week(data, day)`, `heart(data, day)`, `vo2max(data, day)`, `backupDue(data, now)`.

## Key Results and retrospective feedback
