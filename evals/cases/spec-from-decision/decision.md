# Decision Record 2026-05-04: Nightly Evals

## Status timeline

2026-05-04: Proposed by eval-agent, at JC's request

2026-05-05: Accepted by JC

2026-05-08: Amended by JC: the nightly evals spec takes priority 1 instead of 2, since the eval report's trend view waits on it.

## Objective Context

### Simple, lovable, complete must haves

#### Functional

See every night whether the default prompts and harness still pass the evals, without anyone starting a run.

#### Non-functional

Costs under $1 a night.

## Decision

A scheduled CI workflow runs every eval case once a night on the `cheap` role and commits the results, so trends show up in the eval report.
A night whose pass rate drops opens an issue that links the failing cases.
It is built from a new spec at priority 2, so it lands before the static site starts publishing trends.

### Dependencies

The runner from [SPEC-2026-05-01-eval-runner](../../specs/SPEC-2026-05-01-eval-runner.md); nothing else.

### Choices and Tradeoffs/Risks

- Nightly over on every merge: one run a day bounds the cost.
