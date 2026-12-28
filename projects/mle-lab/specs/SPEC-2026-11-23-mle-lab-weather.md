# SPEC-2026-11-23-mle-lab-weather: Weather Forecasts as Features

The lab's model forecasts tomorrow's ERCOT demand from the calendar and past demand only, and lands at 5.90% MAPE against 8.12% for the seasonal naive forecast and 2.11% for ERCOT's own forecast ([lab spec](SPEC-2026-10-16-mle-lab.md)).
Texas demand follows heat and cold, and ERCOT forecasts with the weather, so weather is the obvious next feature.
This spec adds the weather forecast that was public when each of our forecasts is made: the National Weather Service's GFS MOS point forecasts for five Texas airports, as archived by the Iowa Environmental Mesonet ([data source decision](../docs/decisions/2026-11-23-weather-source.md)).
It also has the model predict demand relative to recent demand, because weather alone made it forecast too low as Texas demand grows.
And it replays the loop once with the weather that actually happened, which no real forecast could know, to show how much of what's left is the weather forecast's own error.

## Scratch results

Scratch replays of the full loop (gate and retraining as today) on EIA-930 files fetched on 2026-11-23, compared on the 1,024 days from 2024-01-30 to 2026-11-21 that every replay forecast, with no code committed:

| Forecast | MAPE | Bias |
|---|---|---|
| Today's model (calendar and past demand) | 5.83% | -1.68% |
| Plus forecast weather | 4.78% | -4.20% |
| Plus forecast weather, predicting demand relative to recent demand | 3.96% | +0.61% |
| Seasonal naive | 8.05% | +0.54% |
| ERCOT's published forecast | 2.08% | +0.63% |

Bias is the mean percentage error; negative means forecasting too low.

- Weather plus the relative target closed half of the gap to ERCOT: it beat today's model in 129 of 147 weeks, by 1.87 points (95% weekly block bootstrap interval 1.57 to 2.21).
- Weather alone also beat today's model (91 of 147 weeks, 1.05 points, interval 0.67 to 1.43), but it ran 3.6% low in 2024, 4.4% in 2025, and 4.7% in 2026, and was worse than today's model from July to September 2026.
  The trees learned weather-to-megawatts from years when demand was lower, and ERCOT's demand grows several percent a year (August averaged 66.6 GW in 2024 and 73.1 GW in 2026), beyond anything in training.
  Predicting demand as a ratio to D-2's mean, from inputs that carry no level, fixed the bias and beat weather alone in 108 of 147 weeks (0.83 points, interval 0.56 to 1.12).
- A simpler test without the gate (retrained every 28 days, 2024-01-01 to 2026-11-22: today's features 5.99%, forecast weather 4.41%, observed weather 4.28%) put the cost of the weather forecast's own error at 0.13 points (interval -0.02 to 0.29), so what's left of the gap to ERCOT is mostly not the weather forecast.

## Functional requirements

- **Stations**: Dallas-Fort Worth (`KDFW`), Houston Intercontinental (`KIAH`), Austin (`KAUS`), San Antonio (`KSAT`), and Midland (`KMAF`), one setting in `config.py`.
  They sit in ERCOT's North Central, Coast, South Central, and Far West weather zones, which used 83% of ERCOT's demand in July to December 2025 (27.5%, 25.7%, 16.1%, and 13.3%, from EIA-930's subregion file).
- **Data**: `mle fetch` also downloads, for each station and year since `FIRST_YEAR`, the GFS MOS (MAV) forecasts from the Iowa Environmental Mesonet's MOS archive, and the hourly routine METAR temperature and dew point from its ASOS archive.
  Past years are downloaded once and the current year every time, one request at a time with a pause between them, because the archive refuses parallel requests from one address.
  `mle build` loads them into DuckDB tables `weather_forecasts` (station, run time, valid time, temperature, dew point) and `weather_observed` (station, hour ending, temperature, dew point).
- **Cutoff**: features for day D use the 00 UTC run of D-1 (6 p.m. CST or 7 p.m. CDT on D-2), whose guidance is out at about 04:15 UTC, before the end of D-2, the same cutoff as demand.
  If a station has no 00 UTC run that day (3 of 1,795 days from 2021-12-25 to 2026-11-23), use its 18 UTC run of D-2; never a later run.
  D's hours are 30 to 54 hours after that run, inside the MAV's 3-hourly steps (out to 60 hours).
- **Weather features**: for each station and target hour, the forecast temperature and dew point at the hour's midpoint, interpolated linearly between the run's 3-hourly values, and the station's forecast high and low over D's 24 hours (20 new features).
  A missing value stays missing; the gradient boosted model handles it.
- **Relative target**: the model learns demand divided by D-2's mean demand, from inputs that carry no level: the calendar fields, demand two and seven days before and D-2's minimum and maximum each divided by D-2's mean, and the weather.
  The registered model still takes the feature columns, including D-2's mean, and returns megawatts, so the gate, the loop, and serving work as today.
- **Feature sets**: `mle build` makes the columns for all of them, and `mle bootstrap`, `step`, `replay`, and `summary` take `--weather forecast` (the default), `none` (no weather), or `observed` (the same weather features from the observed weather of D itself).
  Each feature set registers under its own MLflow model name (`grid-demand`, `grid-demand-no-weather`, `grid-demand-observed-weather`) so their versions, aliases, and gates never mix, and `mle serve` serves only `grid-demand`.
  `observed` uses information from after the cutoff and exists only as a ceiling for comparison.
- **Model and gate**: unchanged apart from the inputs and target; each run logs its feature set as a parameter.
- **Bias**: the monthly summary and the daily monitoring table add the mean percentage error next to MAPE, for the model, naive, and ERCOT, because a model can look steady on MAPE while it falls behind load growth.
- **Quality checks**: also fail when over 1% of target days have no weather forecast for a station, or a temperature or dew point is outside -30 to 130 °F.
- **Comparison**: a new `mle compare` prints the overall and monthly MAPE and bias of the last replay of each feature set on the days they all forecast, next to naive and ERCOT, and how many weeks each feature set beat the others.
- **Serving**: the README's `curl` example includes the weather features.

## Non-functional requirements

- Honest: a weather value for day D comes only from a run at or before 00 UTC on D-1, and observed weather never enters the `forecast` or `none` feature sets; tests check both.
- Offline tests: the committed fixtures add the five stations' forecasts (00 and 18 UTC runs, 24 to 60 hours ahead) and observations for the existing fixture's January 2024 to April 2025, about 0.6 MB gzipped; NWS data is public domain and the Iowa Environmental Mesonet places its archive in the public domain.
- Fast: fetching the weather takes about three minutes the first time (two files per station-year, with a 2-second pause between requests) and later fetches only the current year's ten files; each replay stays within a few minutes on a laptop.
- Credit: the README cites "Weather: National Weather Service GFS MOS and ASOS observations, via the Iowa Environmental Mesonet, Iowa State University".

## Out of scope

- Gridded forecasts (GFS or NBM GRIB2), which take gigabytes a day for five points.
- The National Blend of Models text forecasts, which the NWS recommends over MOS but whose archive here starts in late April 2026; switching is one source change once a year of it exists.
- Population-weighted temperatures, degree days, solar, wind, or humidity indices beyond dew point; the trees can learn the shape from raw values first.
- Intraday updates, other regions' weather, and more years of history, each its own next step.

## Definition of done

1. The [data source decision](../docs/decisions/2026-11-23-weather-source.md) is accepted.
2. `make check` passes in `projects/mle-lab/` and in its CI job.
3. Tests on committed data show: forecasts load and interpolate exactly on known values; every weather feature for D comes from the 00 UTC run of D-1, or the 18 UTC run of D-2 when that is missing; observed weather appears only in the `observed` feature set; the quality checks catch missing and implausible weather; scaling every demand value by 10% scales a trained model's forecasts by 10%, to within 0.1% on average; each feature set trains, registers under its own name, and the champion answers over HTTP in megawatts with the weather features.
4. A replay from 2024 on downloaded data with each of the three feature sets is reported in the README and the decision record, with MAPE and bias next to naive and ERCOT, how many weeks forecast weather beat no weather, and a weekly block bootstrap interval on the difference.
5. If forecast weather does not beat no weather on that replay, `--weather none` stays the default and the README says why.
