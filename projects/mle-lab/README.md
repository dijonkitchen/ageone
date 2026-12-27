# mle-lab

A small, complete ML system on real grid data, built to learn ML engineering by iterating on it.
Each morning it forecasts every hour of tomorrow's electricity demand on the Texas grid (ERCOT) from past demand, the calendar, and the National Weather Service's forecast for five Texas airports, learns from the actuals that arrive the next day, and retrains behind an eval gate.
Two bars show how good a forecast is: the seasonal naive forecast (same hour last week), which a model must beat to ship, and ERCOT's own published forecast, which is the professional bar.
See the [spec](specs/SPEC-2026-10-16-mle-lab.md), the [stack decision](docs/decisions/2026-10-16-mle-lab-stack.md), the [weather spec](specs/SPEC-2026-11-23-mle-lab-weather.md), and the [weather source decision](docs/decisions/2026-11-23-weather-source.md).
Data: U.S. Energy Information Administration, Hourly Electric Grid Monitor (EIA-930).
Weather: National Weather Service GFS MOS and ASOS observations, via the Iowa Environmental Mesonet, Iowa State University.

## Run it

From this folder, inside the root `make shell` environment:

```sh
uv run mle fetch        # download EIA-930 balance files and Texas weather since 2022 (no key) and build features
uv run mle replay       # run the daily loop every morning since 2024, then summarize error and bias by month
uv run mlflow ui        # browse training runs, metrics, and model versions at http://127.0.0.1:5000
uv run mle step         # tomorrow's forecast, monitoring, and a retrain if one is due
uv run mle serve        # serve the champion over HTTP on port 5001
uv run mle replay --weather none      # the same loop without weather
uv run mle replay --weather observed  # with the weather that actually happened: a ceiling no forecast can reach
uv run mle compare      # the replayed feature sets side by side, with weeks won and an interval on the gap
```

The first fetch takes about three minutes for the weather: 50 files, one request at a time, because the weather archive refuses parallel requests.
Later fetches download only the current EIA half-year and this year's weather.

Ask the served model for one hour's forecast in megawatts (5 p.m. on Wednesday 2026-07-15, from that day's real features; demand was 65,961 MW).
Demand inputs are ratios to D-2's mean (`prev_mean`), weather is in °F at each airport, and the model multiplies its answer by `prev_mean`:

```sh
curl -s localhost:5001/invocations -H 'Content-Type: application/json' -d '{"dataframe_records": [{"hour": 17,
  "dow": 3, "doy": 196, "holiday": 0, "lag_2d_ratio": 1.143, "lag_7d_ratio": 1.294, "prev_min_ratio": 0.858,
  "prev_max_ratio": 1.146, "temp_dfw": 88.0, "dew_dfw": 64.0, "high_dfw": 88.7, "low_dfw": 73.3, "temp_iah": 78.5,
  "dew_iah": 68.5, "high_iah": 79.0, "low_iah": 72.2, "temp_aus": 78.0, "dew_aus": 70.5, "high_aus": 80.0,
  "low_aus": 68.0, "temp_sat": 77.0, "dew_sat": 67.0, "high_sat": 79.0, "low_sat": 71.2, "temp_maf": 79.5,
  "dew_maf": 62.0, "high_maf": 80.7, "low_maf": 68.2, "prev_mean": 63965.2}]}'
```

Query the loop's history, for example every morning the champion fell behind naive:

```sh
uv run python -c "import duckdb; print(duckdb.connect('data/warehouse.duckdb', read_only=True).sql(
  'SELECT feature_set, as_of, model_version, round(100 * model_mape, 2) AS model, round(100 * naive_mape, 2) AS naive, round(100 * model_bias, 2) AS bias, retrained, promoted FROM monitoring WHERE alert LIKE \'%behind%\' ORDER BY ALL'))"
```

## The stages

| Stage | Command | Module | What it teaches |
|---|---|---|---|
| Data | `fetch` | `data.py` | Pulling real public sources, incrementally, atomically, and politely. |
| Features | `build` | `features.py` | Time zones, daylight saving, and lags in DuckDB SQL; weather forecasts as they were published, interpolated with ASOF joins; a cutoff that keeps the future out; checks that stop bad data. |
| Model | `bootstrap` | `model.py` | Training only on what was known, a target that follows load growth, tracking in MLflow, registering versions per feature set, and a gate against a baseline. |
| Serving | `serve` | `serve.py` | The champion over HTTP with `mlflow models serve`. |
| Loop | `step`, `replay`, `compare` | `loop.py` | Daily forecasts, monitoring error and bias as actuals arrive, retraining when the model falls behind or goes stale, and comparing feature sets with an honest interval. |

## Results

Replays from 2024-01-01 of each feature set on the files fetched on 2026-11-29 (`mle replay --weather <set>`, under three minutes each on a 4-CPU machine), compared by `mle compare` on the 1,037 days from 2024-01-23 to 2026-11-28 that all of them forecast:

| Forecast | MAPE | Bias |
|---|---|---|
| Model with forecast weather (the default) | 3.98% | +0.68% |
| Model without weather | 5.80% | +0.53% |
| Model with observed weather (ceiling) | 3.72% | +0.54% |
| Seasonal naive (same hour last week) | 8.19% | +0.72% |
| ERCOT's published forecast | 2.08% | +0.64% |

Forecast weather closed half of the gap to ERCOT: it beat no weather in 138 of 149 weeks, by 1.84 points (95% weekly block bootstrap interval 1.51 to 2.23).
It lost in only one month, September 2026 (3.54% against 2.95%).
Perfect weather would gain only 0.27 points more (interval 0.16 to 0.37), so what's left of the gap is mostly not the weather forecast's error.
With weather, the first bootstrap shipped on 2024-01-01; without it, naive beat three bootstraps over the holidays and January's cold snap, and the first champion shipped on 2024-01-22.
The weather loop retrained 59 times and promoted 32.

Weather alone, with the model learning megawatts as before, ran 4–5% low by 2026 (in a scratch replay on 2026-11-23): the trees learned weather-to-megawatts from years when demand was lower, and ERCOT's demand grows several percent a year.
Learning demand as a ratio to D-2's mean, from inputs that carry no level, fixed that, which is why bias sits next to MAPE in the summary and monitoring.

Before weather (2026-10-23, megawatt target): model 5.90%, naive 8.12%, ERCOT 2.11% over 2024-01-01 to 2026-10-22.

## Things to try

Each is a small change whose effect shows in the next `mle replay`:

- Add or drop airports in `STATIONS` in `config.py` (Corpus Christi, `KCRP`, covers the South weather zone) and see what each is worth.
- Switch the weather to the National Blend of Models text forecasts (`NBS` in the same archive) once it has a year of history, and see whether a better forecast closes the last 0.27 points.
- Start from 2019 instead of 2022 (`FIRST_YEAR`) to give the trees more cold snaps and heat waves.
- Change `REGION` and `TIMEZONE` in `config.py` to PJM, MISO, or NYISO, whose forecasts are also strong, or to CISO to see a published forecast worse than naive, with airports in that region in `STATIONS` (or `--weather none`).
- Change `MONITOR_DAYS`, `RETRAIN_DAYS`, or `COOLDOWN_DAYS` in `loop.py` and watch retrains and quality trade off.
- Retrain every day instead of on alerts, and see whether the extra versions buy anything.
