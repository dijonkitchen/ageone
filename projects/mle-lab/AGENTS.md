# mle-lab

A small ML system on real grid data for learning ML engineering: day-ahead hourly demand forecasts for ERCOT from EIA-930 and NWS weather forecasts, DuckDB features, MLflow tracking, registry, and serving, and a daily feedback loop with an eval gate.
The root [`AGENTS.md`](../../AGENTS.md) applies here too; this file adds only what is specific to this project.

## Read first

- [Spec](specs/SPEC-2026-10-16-mle-lab.md): what to build and the definition of done.
- [Stack decision](docs/decisions/2026-10-16-mle-lab-stack.md): EIA-930, DuckDB, MLflow, and scikit-learn, and the MLflow quirks found on the way.
- [Weather spec](specs/SPEC-2026-11-23-mle-lab-weather.md) and [weather source decision](docs/decisions/2026-11-23-weather-source.md): GFS MOS forecasts from the Iowa Environmental Mesonet, the relative target, and the three feature sets.
- [README](README.md): how to run it, results, and things to try.

## Commands

Run from this folder, inside the root `make shell` environment.

- `make check`: lint, format check, typecheck, and tests; CI runs it whenever this folder changes. Tests need no network: they use real ERCOT hours and Texas weather committed in `tests/data/`.
- `make fix`: apply lint and format fixes.
- `uv run mle fetch` then `uv run mle replay`: the loop on real data since 2024; needs network to eia.gov and mesonet.agron.iastate.edu.
- `uv run mle replay --weather none` (or `observed`) then `uv run mle compare`: the feature sets side by side.

## Rules

- Never commit `data/`, `mlflow.db`, or `mlruns/`; they are large and rebuilt by `mle`. EIA and Iowa Environmental Mesonet data are public domain, so small fixtures may be committed under `tests/data/`.
- Pick registry models by alias (`champion`, `challenger`), never by stage or a hard-coded version.
- A forecast for day D uses only demand through the end of D-2, and anything that trains, evaluates, or monitors on a morning uses only labels known by then (`features.labeled`); tests check both.
- Weather for D comes only from the GFS MOS run at 00 UTC on D-1, or 18 UTC on D-2 when that one is missing; observed weather (`obs_` columns) enters only the `observed` feature set, which is a ceiling and is never served.
- Demand inputs stay level-free (ratios to D-2's mean) and the model learns demand / `prev_mean`, so forecasts scale with load growth; a test checks it.
- Fetch from the Iowa Environmental Mesonet one request at a time; it refuses parallel requests from one address.
- Commit the lockfile (`uv.lock`) with any dependency change.
