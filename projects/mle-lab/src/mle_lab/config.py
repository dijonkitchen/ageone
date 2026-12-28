"""Names and settings every stage shares."""

from dataclasses import dataclass
from pathlib import Path

# EIA-930 six-month balance files: hourly demand and the operator's day-ahead forecast for every
# U.S. balancing authority. Public domain; cite "Source: U.S. Energy Information Administration".
EIA_URL = "https://www.eia.gov/electricity/gridmonitor/sixMonthFiles/EIA930_BALANCE_{year}_{half}.csv"
FIRST_YEAR = 2022
REGION = "ERCO"  # ERCOT, Texas.
TIMEZONE = "America/Chicago"  # The region's local time, which sets its days and hours.

# Weather from the Iowa Environmental Mesonet's archives (public domain): the National Weather Service's
# GFS MOS point forecasts, and hourly ASOS observations, for airports in ERCOT's largest weather zones:
# North Central, Coast, South Central (two), and Far West.
STATIONS = ["KDFW", "KIAH", "KAUS", "KSAT", "KMAF"]
MOS_URL = (
    "https://mesonet.agron.iastate.edu/cgi-bin/request/mos.py"
    "?station={station}&model=GFS&sts={year}-01-01T00:00Z&ets={next_year}-01-01T00:00Z&format=csv"
)
# ASOS takes the identifier without the leading K; routine (hourly) reports only.
ASOS_URL = (
    "https://mesonet.agron.iastate.edu/cgi-bin/request/asos.py"
    "?station={station}&data=tmpf&data=dwpf&sts={year}-01-01T00:00Z&ets={next_year}-01-01T00:00Z"
    "&tz=Etc/UTC&format=onlycomma&latlon=no&missing=empty&trace=empty&report_type=3"
)

CALENDAR = ["hour", "dow", "doy", "holiday"]
# Demand features divided by D-2's mean, so they carry no level that load growth could leave behind.
RELATIVE = ["lag_2d_ratio", "lag_7d_ratio", "prev_min_ratio", "prev_max_ratio"]
SCALE = "prev_mean"  # The model learns demand / SCALE and multiplies it back.
WEATHER = ["temp", "dew", "high", "low"]  # At the hour (temperature, dew point) and over the day (high, low), in °F.


def weather_columns(prefix: str = "") -> list[str]:
    return [f"{prefix}{w}_{s[1:].lower()}" for s in STATIONS for w in WEATHER]


@dataclass(frozen=True)
class FeatureSet:
    """Which weather a model sees; each set has its own registered model, so versions and gates never mix."""

    name: str
    model_name: str
    weather: tuple[str, ...]

    @property
    def columns(self) -> list[str]:
        return [*CALENDAR, *RELATIVE, *self.weather, SCALE]


FEATURE_SETS = {
    "forecast": FeatureSet("forecast", "grid-demand", tuple(weather_columns())),
    "none": FeatureSet("none", "grid-demand-no-weather", ()),
    # The weather that actually happened on D: known only after the cutoff, so a ceiling to compare with, never served.
    "observed": FeatureSet("observed", "grid-demand-observed-weather", tuple(weather_columns("obs_"))),
}
DEFAULT = FEATURE_SETS["forecast"]
FEATURES = DEFAULT.columns
TARGET = "demand"

MODEL_NAME = DEFAULT.model_name
EXPERIMENT = "grid-demand"
CHAMPION = "champion"
CHALLENGER = "challenger"


@dataclass(frozen=True)
class Paths:
    """The lab's files, all under one data folder (git-ignored)."""

    data_dir: Path

    @property
    def raw(self) -> Path:
        return self.data_dir / "raw"

    @property
    def warehouse(self) -> Path:
        return self.data_dir / "warehouse.duckdb"
