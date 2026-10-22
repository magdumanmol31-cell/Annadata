import asyncio
from datetime import date

from app import weather
from app.weather import SEASON_END_DATES, _latest_complete_season_year, _season_year


def test_rabi_season_year_crosses_calendar_year() -> None:
    assert _season_year(date(2025, 11, 1), "Rabi") == 2026
    assert _season_year(date(2026, 2, 1), "Rabi") == 2026
    assert _season_year(date(2026, 6, 1), "Rabi") is None
    assert _latest_complete_season_year(date(2026, 10, 19), "Rabi") == 2026
    assert _latest_complete_season_year(date(2026, 10, 19), "Kharif") == 2025
    assert SEASON_END_DATES == {
        "Kharif": (10, 31),
        "Rabi": (3, 31),
        "Zaid": (5, 31),
    }


def test_seasonal_weather_averages_last_ten_complete_kharif_seasons(monkeypatch) -> None:
    dates = []
    temperatures = []
    humidities = []
    rainfall = []
    for year in range(2015, 2026):
        for month in range(6, 11):
            dates.append(f"{year}-{month:02d}-15")
            temperatures.append(float(year - 2000))
            humidities.append(60.0)
            rainfall.append(10.0)

    async def fake_find_location(*_args):
        return {"name": "Pune"}

    async def fake_fetch_archive(*_args):
        return {
            "time": dates,
            "temperature_2m_mean": temperatures,
            "relative_humidity_2m_mean": humidities,
            "precipitation_sum": rainfall,
        }

    monkeypatch.setattr(weather, "_find_location", fake_find_location)
    monkeypatch.setattr(weather, "_fetch_archive", fake_fetch_archive)
    result = asyncio.run(
        weather.seasonal_weather(
            "Pune",
            "Pune",
            "Maharashtra",
            "Kharif",
            today=date(2026, 10, 19),
        )
    )

    assert result["years"] == 10
    assert result["temperature"] == 20.5
    assert result["humidity"] == 60
    assert result["rainfall"] == 10


def test_weather_outlook_summarizes_forecast_days(monkeypatch) -> None:
    async def fake_find_location(*_args):
        return {"name": "Pune", "latitude": 18.5, "longitude": 73.8}

    class FakeResponse:
        def raise_for_status(self) -> None:
            return None

        def json(self):
            return {
                "current": {
                    "time": "2026-10-20T12:00",
                    "temperature_2m": 28,
                    "apparent_temperature": 30,
                    "relative_humidity_2m": 60,
                    "precipitation": 0,
                    "wind_speed_10m": 10,
                },
                "daily": {
                    "time": ["2026-10-20", "2026-10-21"],
                    "temperature_2m_max": [30, 31],
                    "temperature_2m_min": [20, 21],
                    "precipitation_sum": [0, 2],
                }
            }

    class FakeClient:
        def __init__(self, **_kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *_args):
            return None

        async def get(self, *_args, **_kwargs):
            return FakeResponse()

    monkeypatch.setattr(weather, "_find_location", fake_find_location)
    monkeypatch.setattr(weather.httpx, "AsyncClient", FakeClient)

    result = asyncio.run(weather.weather_outlook("Pune", "Pune", "Maharashtra"))

    assert result["location"] == "Pune"
    assert result["current"]["temperature_c"] == 28
    assert result["current"]["humidity_percent"] == 60
    assert result["fetched_at"]
    assert result["rainy_days"] == 1
    assert result["total_rainfall"] == 2
    assert result["average_high"] == 30.5
    assert result["average_low"] == 20.5
    assert len(result["days"]) == 2
