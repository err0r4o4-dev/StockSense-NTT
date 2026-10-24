from datetime import date
from typing import Annotated

from pydantic import BaseModel, ConfigDict, Field, StrictInt, model_validator


MAX_REQUEST_BYTES = 1_000_000

class SeriesPoint(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)

    date: str
    quantity_milli: Annotated[StrictInt, Field(ge=0, le=1_000_000_000_000)]

    @model_validator(mode="after")
    def has_iso_date(self) -> "SeriesPoint":
        try:
            parsed_date = date.fromisoformat(self.date)
        except ValueError as error:
            raise ValueError("date must use YYYY-MM-DD") from error
        if parsed_date.isoformat() != self.date:
            raise ValueError("date must use YYYY-MM-DD")
        return self


class ForecastRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)

    series: list[SeriesPoint] = Field(min_length=1, max_length=3_660)
    horizon_days: Annotated[StrictInt, Field(ge=1, le=90)]

    @model_validator(mode="after")
    def normalize_and_validate_series(self) -> "ForecastRequest":
        ordered = sorted(self.series, key=lambda point: point.date)
        dates = [date.fromisoformat(point.date) for point in ordered]
        if (date.max - dates[-1]).days < self.horizon_days:
            raise ValueError("forecast horizon must fit within the supported calendar")
        for previous, current in zip(dates, dates[1:]):
            if current <= previous:
                raise ValueError("series dates must be unique")
            if (current - previous).days != 1:
                raise ValueError("series dates must be contiguous daily observations")
        self.series = ordered
        return self


class ForecastPoint(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)

    date: str
    quantity_milli: Annotated[StrictInt, Field(ge=0)]


class Metrics(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)

    mae: float | None
    wape: float | None


class ForecastResponse(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)

    model: str
    model_version: str
    metrics: Metrics
    points: list[ForecastPoint]
    training_rows: Annotated[StrictInt, Field(ge=1)]
    generated_at: str
    limitations: list[str]
