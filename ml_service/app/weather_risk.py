import math
from typing import Any

from app.weather import SEASON_MONTHS


WATER_DEMAND = {
    "rice": "high",
    "banana": "high",
    "coconut": "high",
    "papaya": "high",
    "coffee": "high",
    "cotton": "medium",
    "jute": "medium",
    "maize": "medium",
    "grapes": "medium",
    "orange": "medium",
    "mango": "medium",
    "pomegranate": "medium",
    "apple": "medium",
    "blackgram": "low",
    "chickpea": "low",
    "kidneybeans": "low",
    "lentil": "low",
    "mothbeans": "low",
    "mungbean": "low",
    "pigeonpeas": "low",
    "muskmelon": "low",
    "watermelon": "low",
    "sugarcane": "high",
    "rice": "high",
    "banana": "high",
    "turmeric": "high",
    "onion": "medium",
    "wheat": "medium",
    "soyabean": "medium",
    "groundnut": "medium",
    "maize": "medium",
    "jowar": "low",
    "ragi": "low",
    "bajra": "low",
    "gram": "low",
    "urad": "low",
    "moong": "low",
    "sunflower": "low",
    "sesamum": "low",
    "niger seed": "low",
}

MAX_TEMPERATURE_C = {
    "apple": 30,
    "banana": 38,
    "blackgram": 38,
    "chickpea": 32,
    "coconut": 38,
    "coffee": 32,
    "cotton": 40,
    "grapes": 38,
    "jute": 38,
    "kidneybeans": 30,
    "lentil": 30,
    "maize": 38,
    "mango": 40,
    "mothbeans": 42,
    "mungbean": 38,
    "muskmelon": 40,
    "orange": 38,
    "papaya": 38,
    "pigeonpeas": 38,
    "pomegranate": 40,
    "rice": 38,
    "watermelon": 40,
}


def assess_weather_risk(
    crop: str,
    forecast: dict[str, Any] | None,
    season: str | None = None,
) -> dict[str, Any]:
    normalized_crop = crop.strip().casefold()
    if not forecast:
        return {
            "available": False,
            "level": "unknown",
            "risk_score": None,
            "message": "No current conditions or forecast are available for this crop.",
            "source": "Open-Meteo",
        }

    days = forecast.get("days", [])
    if not isinstance(days, list):
        raise ValueError("Weather forecast days must be a list.")

    current = forecast.get("current")
    if current is not None and not isinstance(current, dict):
        raise ValueError("Current weather conditions must be an object.")
    if season is not None:
        if season not in SEASON_MONTHS:
            raise ValueError(f"Unsupported season for weather assessment: {season}")
        days = [
            day
            for day in days
            if isinstance(day, dict)
            and _date_is_in_season(day.get("date"), season)
        ]
        observed_at = current.get("observed_at") if isinstance(current, dict) else None
        if not _date_is_in_season(observed_at, season):
            current = None
    hottest_days = []
    longest_dry_spell = 0
    current_dry_spell = 0
    for day in days:
        if not isinstance(day, dict):
            continue
        high = day.get("temperature_max")
        rainfall = day.get("rainfall")
        if isinstance(high, (int, float)) and math.isfinite(high):
            hottest_days.append(float(high))
        if isinstance(rainfall, (int, float)) and math.isfinite(rainfall):
            current_dry_spell = current_dry_spell + 1 if rainfall < 1.0 else 0
            longest_dry_spell = max(longest_dry_spell, current_dry_spell)
        else:
            current_dry_spell = 0

    if not hottest_days and longest_dry_spell == 0:
        current_temperature = (
            current.get("temperature_c") if isinstance(current, dict) else None
        )
        if not isinstance(current_temperature, (int, float)) or not math.isfinite(
            current_temperature
        ):
            return {
                "available": False,
                "level": "unknown",
                "risk_score": None,
                "message": "Weather response has no usable current or forecast values.",
                "source": forecast.get("source", "Open-Meteo"),
            }

    threshold = MAX_TEMPERATURE_C.get(normalized_crop)
    heat_days = (
        sum(temperature > threshold for temperature in hottest_days)
        if threshold is not None
        else 0
    )
    demand = WATER_DEMAND.get(normalized_crop, "medium")
    dry_spell_threshold = 5 if demand == "high" else 7
    heat_score = (
        min(60.0, 60.0 * heat_days / len(hottest_days))
        if hottest_days
        else 0.0
    )
    current_temperature = (
        current.get("temperature_c") if isinstance(current, dict) else None
    )
    current_heat_risk = (
        isinstance(current_temperature, (int, float))
        and math.isfinite(current_temperature)
        and threshold is not None
        and current_temperature > threshold
    )
    if current_heat_risk:
        heat_score = max(heat_score, 30.0)
    dry_score = (
        min(40.0, 40.0 * longest_dry_spell / dry_spell_threshold)
        if longest_dry_spell >= dry_spell_threshold
        else 0.0
    )
    score = round(min(100.0, heat_score + dry_score), 1)
    level = "high" if score >= 60 else "moderate" if score >= 25 else "low"
    return {
        "available": True,
        "level": level,
        "risk_score": score,
        "heat_days_above_crop_threshold": heat_days,
        "crop_temperature_threshold_c": threshold,
        "current_temperature_c": current_temperature,
        "current_heat_threshold_exceeded": current_heat_risk,
        "longest_forecast_dry_spell_days": longest_dry_spell,
        "dry_spell_threshold_days": dry_spell_threshold,
        "forecast_start": days[0].get("date") if days else None,
        "forecast_end": days[-1].get("date") if days else None,
        "forecast_days": len(days),
        "forecast_fetched_at": forecast.get("fetched_at"),
        "forecast_horizon_note": (
            "Forecast only covers the returned dates. Longer growing periods use "
            "historical seasonal climate context, not a weather forecast."
        ),
        "message": (
            "Rule-based assessment of the current observation and available "
            "forecast dates within the selected season; it is not a full-season forecast."
        ),
        "source": forecast.get("source", "Open-Meteo"),
    }


def _date_is_in_season(value: Any, season: str) -> bool:
    if not isinstance(value, str):
        return False
    try:
        month = int(value[5:7])
    except (ValueError, IndexError):
        return False
    return month in SEASON_MONTHS[season]


def has_reported_water_access(
    water_sources: list[str] | None,
    irrigation_method: str | None,
) -> bool:
    sources = [
        value.strip().casefold()
        for value in (water_sources or [])
        if isinstance(value, str)
        and value.strip()
        and value.strip().casefold() not in {"none", "unknown", "not provided", "no"}
    ]
    method = (irrigation_method or "").strip().casefold()
    return bool(
        sources
        or method not in {"", "none", "unknown", "not provided", "no"}
    )
