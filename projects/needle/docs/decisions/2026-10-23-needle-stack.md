# Decision Record 2026-10-23: Needle Stack

## Status timeline

2026-10-23: Proposed by Claude

2026-11-21: Amended by Claude: models are reached through the active gateway in `harness/models.json`, not OpenRouter only.

2026-12-28: Amended by Claude, at JC's request: Needle asks the browser to keep its notes when the device runs short on space.

2026-12-28: Amended by Claude, from review: mirroring never overwrites a note edited in the chosen folder, a model key is saved for one gateway, and nothing from the web or the model can load something when a note is opened.

2026-12-28: Amended by Claude: the prompt injection library is on `main`, and generated notes were checked in Obsidian.

2026-12-28: Amended by Claude, from a failed CI run: the Ask button stays disabled until the app has opened the vault.

## Objective Context

### Simple, lovable, complete must haves

#### Functional

A stack for [the walking skeleton spec](../../specs/SPEC-2026-09-30-needle-walking-skeleton.md): a pure-browser PWA that keeps Markdown notes in the browser's private file system, with end-to-end tests of each milestone outcome.

#### Non-functional

Installable in the pinned environment from the root `make`, with `make check` passing in CI.
No server, no accounts, no runtime dependencies to ship.

### Nice to haves

#### Functional

Modules that run under plain `bun test`, so most behavior is tested without a browser.

#### Non-functional

### Avoid out of scope runaway rabbit hole risks

#### Functional

A UI framework, a bundler config, or a Workbox build for an app with one page and a 30-line service worker.

#### Non-functional

## Decision

Started from the bun project template (see [Project template](../../../../docs/decisions/2026-10-04-project-template.md)).

The old repo planned TypeScript, Bun, Lit, Workbox, Playwright, and Biome.
Still holding: TypeScript, Bun, Biome, and Playwright.
Changed: no Lit and no Workbox.
The page is one form, one list, and a settings panel, so plain DOM code written with `textContent` is smaller and needs no framework; the hand-written service worker is the same one-file pattern the fread project uses.
- Code is in `src/`, with the browser-only parts (`app.ts`, the OPFS vault) kept thin and everything else testable under `bun test src`.
- `bun build.ts` bundles `src/app.ts` and `public/` into `dist/`, stamping the service worker's cache version.
- End-to-end tests (`e2e/`, `make e2e`) use `playwright-core` against `dist/` in Chromium.
  Bun cannot drive Playwright's pipe transport, so `e2e/serve.ts` starts Chromium itself and connects over CDP.
  `make check` stays browser-free; the Projects workflow runs `make e2e` for needle after installing Chromium.
- Models are chosen by role from `harness/models.json`, imported at build time, so a model change is a config change.
  The request goes to the active gateway's OpenAI-compatible endpoint (Vercel AI Gateway or OpenRouter, per [Model Gateway](../../../../docs/decisions/2026-11-12-model-gateway.md)) with that gateway's zero-data-retention fields.
  The extra `private` role picks the first open-weight model; an open-weight model, whatever its role, is pinned to the gateway's allowlisted hosts.
  The one place that knows how each gateway takes routing is `resolveModel()` in `src/providers.ts`, mirroring `GATEWAY_API` in `harness/config.mjs`; a third gateway needs an entry in both.
- Search results and snippets are untrusted: `src/untrusted.ts` strips control characters, escapes angle brackets, flags instruction-like text, and fences each source in `<untrusted>` tags, following the policy of `skills/prompt-injection-prevention`.
  That skill's library is Python, so it can't run in the browser, and the port here is a small local copy of the policy; replace it with a shared port if one appears.
- A saved note is opened in Obsidian, which loads images and renders HTML, so `src/note.ts` escapes all Markdown in source titles and snippets, and images, embeds, HTML, and footnote definitions in the model's answer.
  The cost: a tag in an answer's code sample shows a backslash in Obsidian.
- A browser may clear a site's storage when the device runs short on space, unless it agreed to keep it, so Needle asks (`navigator.storage.persist()`) with the first question of each visit.
  Firefox asks the user; Chrome and Safari decide by themselves, and favor an installed app.
  Without a yes, the library says that the notes may be cleared and how to keep a copy.
- The vault is the database.
  The search index lives in `.needle/index.json` as a cache, is rebuilt from the notes when missing or damaged, and is serialized with sorted keys so a rebuild is byte-identical.
  A Web Lock lets one tab rebuild it at a time.
- The page shows before the vault is open, so the Ask button is disabled in the HTML and enabled last: a form submitted before then would reload the page and lose the question.
- Mirroring copies one way, from the vault to the folder.
  Needle never changes a saved note, so one that differs in the folder was edited there: it is left alone and counted, and the edit is not brought back.
- The browser holds the model gateway key and settings in `localStorage`, which stays on the device, and each key is used only with the gateway it was entered for; Kagi is reached only through a proxy the user runs, since Kagi's API sends no CORS headers and its key must not ship in a page.

### High-level C4(context/container/component/code) diagram

### Choices and Tradeoffs/Risks

Plain DOM over Lit: less to learn and ship, at the cost of hand-written rendering if the UI grows (M3 and M4 may revisit this).

The gateway key sits in `localStorage` where any script on the origin could read it; the app loads no third-party scripts, and the key is the user's own.

### Dependencies

[SPEC-2026-09-26-vendor-neutral-ai-harness](../../../../specs/SPEC-2026-09-26-vendor-neutral-ai-harness.md) for the model roles config.

### Interfaces

Notes are `research/<id>.md` files in the `research/v1` format: frontmatter (`schema`, `id`, `question`, `created`, `model`, `sources`), a `#` heading with the question, the answer with `[^n]` markers, and one footnote per source.
An id is the time, the question, and eight random characters, so no two saves share a file.

## Key Results and retrospective feedback

2026-12-28, definition of done item 4: Claude opened two notes written by `ask()` in Obsidian 1.16.2 for Linux, in reading view and live preview.
- A real answer from the `default` role over three pasted web results: all six frontmatter fields showed as properties, the three footnotes linked to their sources, and clicking a marker went to its footnote.
- A hostile note, with images, HTML, an iframe, an embed, and a fake footnote in its source and answer: Obsidian requested none of its addresses, which pointed at a local server that did record the images of an unescaped control note.
  Web addresses in such text still show as links, which load only when clicked.
