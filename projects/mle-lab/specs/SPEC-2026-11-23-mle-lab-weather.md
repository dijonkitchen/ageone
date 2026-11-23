# SPEC-2026-11-23-mle-lab-weather: Weather Forecasts as Features

The lab's model forecasts tomorrow's ERCOT demand from the calendar and past demand only, and lands at 5.90% MAPE against 8.12% for the seasonal naive forecast and 2.11% for ERCOT's own forecast ([lab spec](SPEC-2026-10-16-mle-lab.md)).
Texas demand follows heat and cold, and ERCOT forecasts with the weather, so weather is the obvious next feature.
This spec adds the weather forecast that was public when each of our forecasts is made: the National Weather Service's GFS MOS point forecasts for five Texas airports, as archived by the Iowa Environmental Mesonet ([data source decision](../docs/decisions/2026-11-23-weather-source.md)).
It also replays the loop once with the weather that actually happened, which no real forecast could know, to show how much of what's left is the weather forecast's own error.

A scratch test on 2026-11-23 (no code committed) retrained every 28 days from 2024-01-01 to 2026-11-22, without the gate, on the same features plus these:

| Features | MAPE |
|---|---|
| Calendar and past demand (today's model) | 5.99% |
| Plus forecast temperature at five airports | 4.52% |
| Plus forecast dew point and daily high and low | 4.41% |
| Same, with observed weather instead (ceiling, can't ship) | 4.28% |
| Seasonal naive | 8.28% |
| ERCOT's published forecast | 2.12% |

Forecast weather closed about 40% of the gap to ERCOT, and forecast-weather days beat no-weather days on 650 of 1,053 days.
Perfect weather would close only 0.13 points more, so after this the gap is mostly not the weather forecast; the README's other ideas (a target relative to recent demand, more history) are the next things to try.

## Functional requirements

- **Stations**: Dallas-Fort Worth (`KDFW`), Houston Intercontinental (`KIAH`), Austin (`KAUS`), San Antonio (`KSAT`), and Midland (`KMAF`), one setting in `config.py`.
  They sit in ERCOT's North Central, Coast, South Central, and Far West weather zones, which used 83% of ERCOT's demand in July to December 2025 (27.5%, 25.7%, 16.1%, and 13.3%, from EIA-930's subregion file).
- **Data**: `mle fetch` also downloads, for each station and year since `FIRST_YEAR`, the GFS MOS (MAV) forecasts from the Iowa Environmental Mesonet's MOS archive, and the hourly routine METAR temperature and dew point from its ASOS archive.
  Past years are downloaded once and the current year every time, one request at a time with a pause between them, because the archive refuses parallel requests from one address.
  `mle build` loads them into DuckDB tables `weather_forecasts` (station, run time, valid time, temperature, dew point) and `weather_observed` (station, hour ending, temperature, dew point).
- **Cutoff**: features for day D use the 00 UTC run of D-1 (6 p.m. CST or 7 p.m. CDT on D-2), whose guidance is out at about 04:15 UTC, before the end of D-2, the same cutoff as demand.
  If a station has no 00 UTC run that day (3 of 1,795 days from 2021-12-25 to 2026-11-23), use its 18 UTC run of D-2; never a later run.
  D's hours are 30 to 54 hours after that run, inside the MAV's 3-hourly steps (out to 60 hours).
- **Features**: for each station and target hour, the forecast temperature and dew point at the hour's midpoint, interpolated linearly between the run's 3-hourly values, and the station's forecast high and low over D's 24 hours (20 new features).
  A missing value stays missing; the gradient boosted model handles it.
- **Feature sets**: `mle build` and `mle replay` take `--weather forecast` (the default), `none` (today's features), or `observed` (the same features from the observed weather of D itself).
  Each feature set registers under its own MLflow model name (`grid-demand`, `grid-demand-no-weather`, `grid-demand-observed-weather`) so their versions, aliases, and gates never mix, and `mle serve` serves only `grid-demand`.
  `observed` uses information from after the cutoff and exists only as a ceiling for comparison.
- **Model and gate**: unchanged apart from the feature list; each run logs its feature set as a parameter.
- **Quality checks**: also fail when over 1% of target days have no weather forecast for a station, or a temperature or dew point is outside -30 to 130 °F.
- **Replay summary**: `mle replay` prints MAPE by month as today; a new `mle compare` prints the overall and monthly MAPE of the last replay of each feature set side by side with naive and ERCOT, and how many weeks each feature set beat the others.
- **Serving**: the README's `curl` example includes the weather features.

## Non-functional requirements

- Honest: a weather value for day D comes only from a run at or before 00 UTC on D-1, and observed weather never enters the `forecast` or `none` feature sets; tests check both.
- Offline tests: the committed fixtures add the five stations' forecasts (00 and 18 UTC runs, 24 to 60 hours ahead) and observations for the existing fixture's January 2024 to April 2025, about 0.6 MB gzipped; NWS data is public domain and the Iowa Environmental Mesonet places its archive in the public domain.
- Fast: fetching the weather adds about a minute (two files per station-year, about 2 seconds each), and each replay stays within a few minutes on a laptop.
- Credit: the README cites "Weather: National Weather Service GFS MOS and ASOS observations, via the Iowa Environmental Mesonet, Iowa State University".

## Out of scope

- Gridded forecasts (GFS or NBM GRIB2), which take gigabytes a day for five points.
- The National Blend of Models text forecasts, which the NWS recommends over MOS but whose archive here starts in late April 2026; switching is one source change once a year of it exists.
- Population-weighted temperatures, degree days, solar, wind, or humidity indices beyond dew point; the trees can learn the shape from raw values first.
- Intraday updates, other regions' weather, and the README's other ideas, each its own next step.

## Definition of done

1. The [data source decision](../docs/decisions/2026-11-23-weather-source.md) is accepted.
2. `make check` passes in `projects/mle-lab/` and in its CI job.
3. Tests on committed data show: forecasts load and interpolate exactly on known values; every weather feature for D comes from the 00 UTC run of D-1, or the 18 UTC run of D-2 when that is missing; observed weather appears only in the `observed` feature set; the quality checks catch missing and implausible weather; each feature set trains, registers under its own name, and the champion answers over HTTP with the weather features.
4. A replay from 2024 on downloaded data with each of the three feature sets is reported in the README and the decision record, next to naive and ERCOT, with how many weeks forecast weather beat no weather and a weekly block bootstrap interval on the difference.
5. If forecast weather does not beat no weather on that replay, `--weather none` stays the default and the README says why.
