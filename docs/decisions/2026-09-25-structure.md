# Decision Record 2026-09-25: Structure

## Status timeline

2026-09-25: Proposed by JC

2026-09-25: Accepted by JC

2026-09-26: Amended by JC: `/docs/decisions/` holds any decision records, not only architectural ones.

2026-09-30: Amended by Claude, at JC's request: each project lives in `/projects/<slug>/`, with its own `specs/`, `docs/decisions/`, and, once it has code, `AGENTS.md`; see [Projects in ageone](2026-09-30-projects-in-ageone.md).

2026-12-16: Amended by Claude after a prompt audit: the `/specs/` and `/docs/decisions/` lines under Decision now say what the 2026-09-30 amendment decided.

## Objective Context

### Simple, lovable, complete must haves

#### Functional

Simple, readable, and easily understandable (by people and agents) folder and file structure.

#### Non-functional

### Nice to haves

#### Functional

One battle-tested, reliable, common tool for them all.

#### Non-functional

Easily refactorable for performance, while still adhering to specs.

### Avoid out of scope runaway rabbit hole risks

#### Functional

Complicated monorepo structures across multiple languages unless really needed.

#### Non-functional

## Decision

`/specs/PRIORITIES.md`: Prioritization of the specifications in the monorepo.
`/specs/`: Specification files for repo-wide work; a project's specs live in `/projects/<slug>/specs/`.
`/projects/<slug>/`: each project in the monorepo, with its code, specs, decision records, and (once it has code) `AGENTS.md` ([Projects in ageone](2026-09-30-projects-in-ageone.md)).
`/skills/`: shared agent skills.
`/docs/decisions/`: Repo-wide decision records (ADRs), especially architectural ones; a project's live in `/projects/<slug>/docs/decisions/`.

### High-level C4(context/container/component/code) diagram

### Choices and Tradeoffs/Risks

### Dependencies

Project needs and best practices.

### Interfaces

## Key Results and retrospective feedback
