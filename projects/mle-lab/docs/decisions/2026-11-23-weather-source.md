# Decision Record 2026-11-23: Weather Source for the Demand Forecast

## Status timeline

2026-11-23: Proposed by Claude, at JC's request
2026-12-06: Accepted by JC, after the replays on real data ([#95](https://github.com/dijonkitchen/ageone/pull/95))

## Objective Context

### Simple, lovable, complete must haves

#### Functional

Weather forecasts for Texas, for every day since 2022, exactly as they were published before each of our forecasts is made, so a replay of history stays honest ([spec](../../specs/SPEC-2026-11-23-mle-lab-weather.md)).
Observed weather for the same places, to measure how much the forecast's own error costs.

#### Non-functional

No API key, no account, and terms that allow committing small fixtures, like EIA-930.
Small and fast enough to fetch in a few minutes and to work from cloud sessions and CI.

### Nice to haves

#### Functional

Hourly values and a long archive, so other regions or more years are one setting away.

#### Non-functional

### Avoid out of scope runaway rabbit hole risks

#### Functional

Gridded model output and the tooling to slice it, for five points.
Weather that was not yet published at the forecast's cutoff, which would make the replay look better than any real forecast could be.

#### Non-functional

## Decision

Use the National Weather Service's **GFS MOS (MAV) point forecasts** for airport stations, from the Iowa Environmental Mesonet (IEM) MOS archive, and **hourly ASOS observations** from IEM's ASOS archive for the observed-weather ceiling.

- Download: `https://mesonet.agron.iastate.edu/cgi-bin/request/mos.py?station=KDFW&model=GFS&sts=...&ets=...&format=csv` and `.../cgi-bin/request/asos.py?station=DFW&data=tmpf&data=dwpf&...&report_type=3`, no key.
- Terms: IEM's [disclaimer](https://mesonet.agron.iastate.edu/disclaimer.php) says its materials "are in the public domain and may be used freely by anyone for any lawful purpose", with attribution appreciated; MOS and ASOS are NWS products.
- Content, checked on 2026-11-23: four runs a day (00, 06, 12, and 18 UTC), each with temperature and dew point every 3 hours out to 60 hours and every 6 hours to 72; the archive held every run for `KDFW`, `KIAH`, `KAUS`, `KSAT`, and `KMAF` from 2021-12-25 to 2026-11-23 except the 00 UTC runs of 2025-07-18, 2025-09-24, and 2026-09-20; a station's five years of all four runs is about 15 MB of CSV.
- Timing: MDL's [technical procedures bulletin](https://www.weather.gov/media/mdl/mdltpb05-03.pdf) puts GFS MOS guidance at about 04:15 UTC for the 00 UTC run, so that run is public before the end of D-2 in Texas, the lab's cutoff for a forecast of D.
- The product is current: [SCN 26-88](https://www.weather.gov/media/notification/pdf_2026/scn26-88_LAMP_GFSMOS_KDJT.pdf) changed a station identifier in the MAV bulletins in October 2026.

### High-level C4(context/container/component/code) diagram

```
IEM MOS archive (GFS MAV, 00/18 UTC runs) --> weather_forecasts --+
IEM ASOS archive (hourly METARs) ---------> weather_observed ----+--> features per target hour
EIA-930 balance files ---------------------> demand -------------+    (--weather forecast|none|observed)
```

### Choices and Tradeoffs/Risks

- **GFS MOS over the National Blend of Models (NBM) text forecasts**: the NWS points users toward NBM and GFS MOS as NAM MOS retires ([PNS 25-73](https://www.weather.gov/media/notification/pdf_2025/pns25-73_Proposed_Termination_NAM_MOS.pdf)), and NBM is usually the better forecast, but IEM's NBM text archive (`NBS`) for `KDFW` starts between 2026-04-15 and 2026-05-01, too short to train and replay on.
  Risk: GFS MOS could be retired too; the loader takes a model name, so NBM is one setting away once it has a year of history.
- **Not Open-Meteo's Previous Runs API**, which serves forecasts made 1 to 7 days before each hour, from January 2024 for most models and March 2021 for GFS temperature ([docs](https://open-meteo.com/en/docs/previous-runs-api)): its free tier is for non-commercial use only, under 600 calls a minute, 5,000 an hour, and 10,000 a day per IP address, with data under CC BY 4.0 ([terms](https://open-meteo.com/en/terms)).
  From this cloud session on 2026-11-23, only one of the first six calls succeeded; the rest were reset or refused with HTTP 429 ("Daily API request limit exceeded"), because cloud sessions share addresses, so fetches from cloud sessions and CI would fail unpredictably.
  It would suit a laptop and offers gridded models at any coordinates; MOS gives station forecasts already corrected for local bias.
- **Not Open-Meteo's Historical Forecast API**: it stitches together the first hours of each run, so it tracks what actually happened and would leak the future into a day-ahead forecast ([docs](https://open-meteo.com/en/docs/historical-forecast-api)).
- **Not gridded GFS or NBM (GRIB2 on cloud object storage)**: public domain and honest, but gigabytes a day to read five points, and it needs GRIB tooling.
- **The 00 UTC run of D-1, not later ones**: the 06 UTC run comes out around the morning of D-1, when ERCOT publishes; keeping to runs out before the end of D-2 matches the demand cutoff and leaves no doubt. The 18 UTC run of D-2 covers the rare missing 00 UTC run.
- **Five airports, raw values**: one per large weather zone (two in South Central), and the trees learn how much each matters; weighting by zone demand or degree days can come later if raw values fall short.
- **Observed weather only as a ceiling**: it is what a perfect forecast would give, so the gap between the observed and forecast replays is the cost of forecast error; it registers under its own model name and is never served.
- **Polite fetching**: IEM answered "Too many requests from your IP address, slow down" to five parallel downloads, so fetches go one at a time with a pause.

### Dependencies

No new Python packages: DuckDB reads the CSVs and does the interpolation in SQL.

### Interfaces

DuckDB tables `weather_forecasts` and `weather_observed`; `--weather forecast|none|observed` on `mle bootstrap`, `step`, `replay`, and `summary`, and `mle compare` for all three; registered models `grid-demand`, `grid-demand-no-weather`, and `grid-demand-observed-weather`.

## Key Results and retrospective feedback

2026-11-23, scratch replays of the full loop before any code, on the 1,024 days from 2024-01-30 to 2026-11-21: today's model 5.83% MAPE (bias -1.68%), plus forecast weather 4.78% (bias -4.20%), plus forecast weather with a target relative to D-2's mean 3.96% (bias +0.61%), naive 8.05%, ERCOT 2.08%.
The relative version beat today's model in 129 of 147 weeks, by 1.87 points (95% weekly block bootstrap interval 1.57 to 2.21).
Without the gate (retrained every 28 days), observed weather beat forecast weather by only 0.13 points (interval -0.02 to 0.29), so the forecast's own error costs little.

2026-11-29, the committed code on files fetched that day (`mle fetch` took 2 minutes 48 seconds for the 50 weather files, and the quality checks passed), one `mle replay` from 2024-01-01 per feature set, then `mle compare` on the 1,037 days from 2024-01-23 to 2026-11-28 that all three forecast:

| Forecast | MAPE | Bias |
|---|---|---|
| Forecast weather (`grid-demand`, served) | 3.98% | +0.68% |
| No weather | 5.80% | +0.53% |
| Observed weather (ceiling, never served) | 3.72% | +0.54% |
| Seasonal naive | 8.19% | +0.72% |
| ERCOT's published forecast | 2.08% | +0.64% |

- Forecast weather beat no weather in 138 of 149 weeks, by 1.84 points (95% weekly block bootstrap interval 1.51 to 2.23), so it stays the default.
  It was worse in one month, September 2026 (3.54% against 2.95%).
- Observed weather beat forecast weather by 0.27 points (interval 0.16 to 0.37, 101 of 149 weeks): with the gate, the weather forecast's own error is measurable, larger than the 0.13 points the scratch test without the gate found, but still a seventh of the 1.90 points left to ERCOT.
- The no-weather set needed three rejected bootstraps before its first champion on 2024-01-22, and retrained 75 times (35 promotions) against 59 (32) for forecast weather and 60 (31) for observed weather.
