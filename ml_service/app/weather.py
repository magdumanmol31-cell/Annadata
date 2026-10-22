from datetime import date, datetime, timezone
from statistics import mean
from typing import Any, Literal

import httpx

Season = Literal["Kharif", "Rabi", "Zaid"]
SEASON_MONTHS: dict[Season, tuple[int, ...]] = {
    "Kharif": (6, 7, 8, 9, 10),
    "Rabi": (11, 12, 1, 2, 3),
    "Zaid": (4, 5),
}
SEASON_END_DATES: dict[Season, tuple[int, int]] = {
    "Kharif": (10, 31),
    "Rabi": (3, 31),
    "Zaid": (5, 31),
}


class WeatherLookupError(Exception):
    pass


def _season_year(day: date, season: Season) -> int | None:
    if season == "Kharif":
        return day.year if 6 <= day.month <= 10 else None
    if season == "Zaid":
        return day.year if day.month in (4, 5) else None
    if day.month in (11, 12):
        return day.year + 1
    return day.year if day.month in (1, 2, 3) else None


def _latest_complete_season_year(today: date, season: Season) -> int:
    if season == "Kharif":
        return today.year if today.month > 10 else today.year - 1
    if season == "Zaid":
        return today.year if today.month > 5 else today.year - 1
    return today.year if today.month > 3 else today.year - 1


async def seasonal_weather(
    village: str,
    district: str,
    state: str,
    season: Season,
    today: date | None = None,
) -> dict[str, Any]:
    today = today or date.today()
    search_terms = list(dict.fromkeys(
        term for term in (
            f"{village} {district} {state}".strip(),
            f"{district} {state}".strip(),
            district.strip(),
        ) if term
    ))
    timeout = httpx.Timeout(20.0)

    try:
        async with httpx.AsyncClient(timeout=timeout) as client:
            location = await _find_location(
                client,
                search_terms,
                village,
                district,
                state,
            )
            latest_season_year = _latest_complete_season_year(today, season)
            daily = await _fetch_archive(
                client,
                location,
                latest_season_year,
                season,
            )
    except httpx.HTTPError as error:
        raise WeatherLookupError(
            "The historical weather service is unavailable. Please try again."
        ) from error

    groups: dict[int, list[tuple[float | None, float | None, float | None]]] = {}
    times = daily.get("time", [])
    temperatures = daily.get("temperature_2m_mean", [])
    humidities = daily.get("relative_humidity_2m_mean", [])
    rainfall = daily.get("precipitation_sum", [])
    for index, day_text in enumerate(times):
        season_year = _season_year(date.fromisoformat(day_text), season)
        if season_year is None:
            continue
        groups.setdefault(season_year, []).append((
            _number_at(temperatures, index),
            _number_at(humidities, index),
            _number_at(rainfall, index),
        ))

    complete_seasons = []
    for year, rows in sorted(groups.items()):
        if year > latest_season_year:
            continue
        temps = [row[0] for row in rows if row[0] is not None]
        humidity_values = [row[1] for row in rows if row[1] is not None]
        rain_values = [row[2] for row in rows if row[2] is not None]
        if temps and humidity_values and rain_values:
            complete_seasons.append({
                "year": year,
                "temperature": mean(temps),
                "humidity": mean(humidity_values),
                "rainfall": sum(rain_values) / len(SEASON_MONTHS[season]),
            })

    if len(complete_seasons) < 5:
        raise WeatherLookupError(
            "Not enough historical weather data was found for this location and season."
        )

    selected_seasons = complete_seasons[-10:]
    return {
        "location": location["name"],
        "years": len(selected_seasons),
        "temperature": mean(row["temperature"] for row in selected_seasons),
        "humidity": mean(row["humidity"] for row in selected_seasons),
        "rainfall": mean(row["rainfall"] for row in selected_seasons),
    }


async def weather_outlook(
    village: str,
    district: str,
    state: str,
) -> dict[str, Any]:
    search_terms = list(dict.fromkeys(
        term for term in (
            f"{village} {district} {state}".strip(),
            f"{district} {state}".strip(),
            district.strip(),
        ) if term
    ))
    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(20.0)) as client:
            location = await _find_location(
                client,
                search_terms,
                village,
                district,
                state,
            )
            response = await client.get(
                "https://api.open-meteo.com/v1/forecast",
                params={
                    "latitude": location["latitude"],
                    "longitude": location["longitude"],
                    "current": (
                        "temperature_2m,apparent_temperature,relative_humidity_2m,"
                        "precipitation,weather_code,wind_speed_10m"
                    ),
                    "daily": "temperature_2m_max,temperature_2m_min,precipitation_sum",
                    "forecast_days": 16,
                    "timezone": "auto",
                },
            )
            response.raise_for_status()
    except httpx.HTTPError as error:
        raise WeatherLookupError(
            "The short-range weather forecast is unavailable."
        ) from error

    try:
        forecast_payload = response.json()
    except ValueError as error:
        raise WeatherLookupError(
            "The weather service returned invalid forecast data."
        ) from error
    daily = (
        forecast_payload.get("daily")
        if isinstance(forecast_payload, dict)
        else None
    )
    current = (
        forecast_payload.get("current")
        if isinstance(forecast_payload, dict)
        else None
    )
    if not isinstance(daily, dict):
        raise WeatherLookupError(
            "The weather service returned incomplete forecast data."
        )

    dates = daily.get("time", [])
    highs = daily.get("temperature_2m_max", [])
    lows = daily.get("temperature_2m_min", [])
    rainfall = daily.get("precipitation_sum", [])
    forecast = []
    for index, day in enumerate(dates):
        high = _number_at(highs, index)
        low = _number_at(lows, index)
        rain = _number_at(rainfall, index)
        if high is None or low is None or rain is None:
            continue
        forecast.append({
            "date": day,
            "temperature_max": high,
            "temperature_min": low,
            "rainfall": rain,
        })
    if not forecast:
        raise WeatherLookupError(
            "The weather service returned no complete forecast days."
        )

    return {
        "location": location["name"],
        "current": (
            {
                "observed_at": current.get("time"),
                "temperature_c": _number_at([current.get("temperature_2m")], 0),
                "apparent_temperature_c": _number_at(
                    [current.get("apparent_temperature")], 0
                ),
                "humidity_percent": _number_at(
                    [current.get("relative_humidity_2m")], 0
                ),
                "rainfall_mm": _number_at([current.get("precipitation")], 0),
                "wind_speed_kmh": _number_at([current.get("wind_speed_10m")], 0),
            }
            if isinstance(current, dict)
            else None
        ),
        "days": forecast,
        "forecast_days": len(forecast),
        "fetched_at": datetime.now(timezone.utc).isoformat(),
        "rainy_days": sum(day["rainfall"] >= 1.0 for day in forecast),
        "total_rainfall": sum(day["rainfall"] for day in forecast),
        "average_high": mean(day["temperature_max"] for day in forecast),
        "average_low": mean(day["temperature_min"] for day in forecast),
        "source": "Open-Meteo",
    }


async def _find_location(
    client: httpx.AsyncClient,
    search_terms: list[str],
    village: str,
    district: str,
    state: str,
) -> dict[str, Any]:
    for search_term in search_terms:
        response = await client.get(
            "https://geocoding-api.open-meteo.com/v1/search",
            params={
                "name": search_term,
                "count": 10,
                "language": "en",
                "format": "json",
                "countryCode": "IN",
            },
        )
        response.raise_for_status()
        results = response.json().get("results", [])
        if results:
            def location_score(result: dict[str, Any]) -> int:
                name = str(result.get("name") or "").strip().casefold()
                admin1 = str(result.get("admin1") or "").strip().casefold()
                admin2 = str(result.get("admin2") or "").strip().casefold()
                normalized_village = village.strip().casefold()
                normalized_district = district.strip().casefold()
                normalized_state = state.strip().casefold()
                return (
                    (4 if name == normalized_village else 0)
                    + (2 if name == normalized_district or admin2 == normalized_district else 0)
                    + (1 if admin1 == normalized_state else 0)
                )

            best_location = max(results, key=location_score)
            if location_score(best_location) > 0:
                return best_location
    raise WeatherLookupError(
        "Could not find the farm location for historical weather. Check the village and district."
    )


async def _fetch_archive(
    client: httpx.AsyncClient,
    location: dict[str, Any],
    latest_season_year: int,
    season: Season,
) -> dict[str, Any]:
    start_year = latest_season_year - 10
    end_month, end_day = SEASON_END_DATES[season]
    response = await client.get(
        "https://archive-api.open-meteo.com/v1/archive",
        params={
            "latitude": location["latitude"],
            "longitude": location["longitude"],
            "start_date": f"{start_year}-01-01",
            "end_date": f"{latest_season_year}-{end_month:02d}-{end_day:02d}",
            "daily": (
                "temperature_2m_mean,relative_humidity_2m_mean,"
                "precipitation_sum"
            ),
            "timezone": "auto",
        },
    )
    response.raise_for_status()
    daily = response.json().get("daily")
    if not isinstance(daily, dict) or not daily.get("time"):
        raise WeatherLookupError(
            "The historical weather service returned incomplete data."
        )
    return daily


def _number_at(values: Any, index: int) -> float | None:
    if not isinstance(values, list) or index >= len(values):
        return None
    value = values[index]
    if isinstance(value, (int, float)):
        return float(value)
    return None
