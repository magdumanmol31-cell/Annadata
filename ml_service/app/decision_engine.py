import math
from typing import Any

from app.profitability import calculate_net_return
from app.weather_risk import WATER_DEMAND, has_reported_water_access
from app.yield_prediction import CROP_ALIASES

CROP_SEASONS = {
    "apple": ("Kharif", "Rabi", "Zaid"),
    "banana": ("Kharif", "Rabi", "Zaid"),
    "blackgram": ("Kharif",),
    "chickpea": ("Rabi",),
    "coconut": ("Kharif", "Rabi", "Zaid"),
    "coffee": ("Kharif", "Rabi", "Zaid"),
    "cotton": ("Kharif",),
    "grapes": ("Kharif", "Rabi", "Zaid"),
    "jute": ("Kharif",),
    "kidneybeans": ("Rabi",),
    "lentil": ("Rabi",),
    "maize": ("Kharif", "Rabi", "Zaid"),
    "mango": ("Kharif", "Rabi", "Zaid"),
    "mothbeans": ("Kharif",),
    "muskmelon": ("Zaid",),
    "mungbean": ("Kharif", "Zaid"),
    "orange": ("Kharif", "Rabi", "Zaid"),
    "papaya": ("Kharif", "Rabi", "Zaid"),
    "pigeonpeas": ("Kharif",),
    "pomegranate": ("Kharif", "Rabi", "Zaid"),
    "rice": ("Kharif",),
    "watermelon": ("Kharif", "Zaid"),
}


def decide_recommendations(
    *,
    candidates: list[dict[str, Any]],
    season: str,
    state: str,
    district: str,
    reported_crops: list[str],
    soil_type: str | None,
    water_sources: list[str] | None,
    irrigation_method: str | None,
    weather_risks: dict[str, dict[str, Any]],
    market_forecast: dict[str, Any],
    yield_estimates: dict[str, dict[str, Any]],
    area_acres: float | None,
) -> dict[str, Any]:
    if season not in {"Kharif", "Rabi", "Zaid"}:
        raise ValueError(f"Unsupported growing season: {season}")
    if (
        not isinstance(state, str)
        or not state.strip()
        or not isinstance(district, str)
        or not district.strip()
    ):
        return {
            "recommendations": [],
            "provisional": True,
            "message": "State and district are required for regional suitability checks.",
            "excluded": [],
        }
    if not isinstance(reported_crops, list) or any(
        not isinstance(crop, str) for crop in reported_crops
    ):
        raise ValueError("Regional crop history must be a list of crop names.")
    if water_sources is not None and (
        not isinstance(water_sources, list)
        or any(not isinstance(source, str) for source in water_sources)
    ):
        raise ValueError("Water sources must be a list of strings.")
    if irrigation_method is not None and not isinstance(irrigation_method, str):
        raise ValueError("Irrigation method must be a string.")
    if area_acres is not None and (
        isinstance(area_acres, bool)
        or not isinstance(area_acres, (int, float))
        or not math.isfinite(area_acres)
        or area_acres < 0
    ):
        raise ValueError("Farm area must be a finite non-negative number.")
    if not isinstance(market_forecast, dict) or not isinstance(
        market_forecast.get("available"), bool
    ):
        raise ValueError("Market forecast output must include an availability status.")
    if not isinstance(market_forecast.get("crops"), list):
        raise ValueError("Market forecast crops must be a list.")
    if not isinstance(weather_risks, dict):
        raise ValueError("Weather-risk output must be a crop-to-assessment mapping.")
    if not isinstance(yield_estimates, dict):
        raise ValueError("Yield estimates must be a crop-to-estimate mapping.")
    for crop, risk in weather_risks.items():
        if not isinstance(crop, str) or not isinstance(risk, dict) or not isinstance(
            risk.get("available"), bool
        ):
            raise ValueError("Weather-risk output contains an invalid crop assessment.")
        if risk["available"] and (
            not isinstance(risk.get("risk_score"), (int, float))
            or isinstance(risk.get("risk_score"), bool)
            or not math.isfinite(risk["risk_score"])
            or not 0 <= risk["risk_score"] <= 100
        ):
            raise ValueError(f"Weather-risk score for {crop} must be between 0 and 100.")

    has_water = has_reported_water_access(water_sources, irrigation_method)
    supported_region_crops = _canonical_crops(reported_crops)
    provisional_reasons: set[str] = {
        "Soil texture compatibility cannot be assessed from the available training data."
    }
    forecast_prices: dict[str, dict[str, Any]] = {}
    for item in market_forecast["crops"]:
        if not isinstance(item, dict) or not isinstance(item.get("crop"), str):
            raise ValueError("Market forecast contains an invalid crop entry.")
        forecast_crop = item["crop"].strip().casefold()
        if not forecast_crop or forecast_crop in forecast_prices:
            raise ValueError("Market forecast crop names must be unique and non-empty.")
        if item.get("available") is True:
            if not market_forecast["available"]:
                raise ValueError("Unavailable market forecasting cannot include a forecast.")
            price = item.get("price_inr_per_quintal")
            if (
                not isinstance(price, (int, float))
                or isinstance(price, bool)
                or not math.isfinite(price)
                or price <= 0
            ):
                raise ValueError("Available price forecasts require a positive finite price.")
        forecast_prices[forecast_crop] = item
    if not has_water:
        provisional_reasons.add(
            "Water access is not recorded; rainfed availability must be confirmed."
        )
    provisional_reasons.add(
        "Stored water sources and irrigation methods do not quantify seasonal water availability."
    )
    if not weather_risks or any(
        not risk.get("available") for risk in weather_risks.values()
    ):
        provisional_reasons.add("Current crop-specific weather risk is unavailable.")
    if not market_forecast.get("available"):
        provisional_reasons.add("Harvest-period market prices are unavailable.")

    ranked: list[dict[str, Any]] = []
    excluded: list[dict[str, str]] = []
    seen_crops: set[str] = set()
    for candidate in candidates:
        if not isinstance(candidate, dict) or not isinstance(candidate.get("crop"), str):
            raise ValueError("Classifier candidates must include a crop name.")
        crop = candidate["crop"].strip().casefold()
        probability = candidate.get("model_probability")
        if (
            not crop
            or crop in seen_crops
            or not isinstance(probability, (int, float))
            or isinstance(probability, bool)
            or not math.isfinite(probability)
            or not 0 <= probability <= 1
        ):
            raise ValueError(
                "Classifier candidates contain an invalid crop or probability."
            )
        seen_crops.add(crop)

        allowed_seasons = CROP_SEASONS.get(crop)
        if allowed_seasons is None:
            excluded.append({"crop": crop, "reason": "No season rule is configured."})
            continue
        if season not in allowed_seasons:
            excluded.append({
                "crop": crop,
                "reason": f"{crop} is not eligible for the {season} growing season.",
            })
            continue
        if crop not in supported_region_crops:
            excluded.append({
                "crop": crop,
                "reason": (
                    "No matching positive-production record supports this crop "
                    f"in {district}, {state}, for {season}."
                ),
            })
            continue
        demand = WATER_DEMAND.get(crop, "medium")
        if demand == "high" and not has_water:
            excluded.append({
                "crop": crop,
                "reason": (
                    "This high-water-demand crop requires a recorded water source "
                    "or irrigation method."
                ),
            })
            continue

        weather_risk = weather_risks.get(crop, {
            "available": False,
            "level": "unknown",
            "risk_score": None,
            "message": "No crop-specific weather-risk assessment was provided.",
            "source": "Open-Meteo",
        })
        if not isinstance(weather_risk, dict) or not isinstance(
            weather_risk.get("available"), bool
        ):
            raise ValueError(f"Weather-risk output for {crop} is invalid.")
        if weather_risk["available"] and (
            not isinstance(weather_risk.get("risk_score"), (int, float))
            or isinstance(weather_risk.get("risk_score"), bool)
            or not math.isfinite(weather_risk["risk_score"])
            or not 0 <= weather_risk["risk_score"] <= 100
        ):
            raise ValueError(f"Weather-risk score for {crop} must be between 0 and 100.")
        if not weather_risk["available"]:
            provisional_reasons.add(
                f"Weather risk for {crop} could not be assessed from usable forecast data."
            )
        # Forecast coverage is too short to justify blending its rule-based risk
        # into a season-long crop ranking.
        final_score = float(probability) * 100

        yield_result = yield_estimates.get(crop, {"available": False})
        if not isinstance(yield_result, dict) or not isinstance(
            yield_result.get("available"), bool
        ):
            raise ValueError(f"Yield estimate for {crop} is invalid.")
        if yield_result["available"] and (
            not isinstance(yield_result.get("value_tonnes_per_hectare"), (int, float))
            or isinstance(yield_result.get("value_tonnes_per_hectare"), bool)
            or not math.isfinite(yield_result["value_tonnes_per_hectare"])
            or yield_result["value_tonnes_per_hectare"] <= 0
        ):
            raise ValueError(f"Yield estimate for {crop} must be a positive finite value.")
        if not yield_result.get("available"):
            provisional_reasons.add(
                f"No reliable regional yield estimate is available for {crop}."
            )
        price_forecast = forecast_prices.get(crop, {
            "available": False,
            "message": market_forecast.get("message"),
            "source": market_forecast.get("source"),
        })
        profitability = calculate_net_return(
            yield_tonnes_per_hectare=(
                yield_result.get("value_tonnes_per_hectare")
                if yield_result.get("available")
                else None
            ),
            expected_price_inr_per_quintal=(
                price_forecast.get("price_inr_per_quintal")
                if price_forecast.get("available")
                else None
            ),
            area_hectares=area_acres * 0.404686 if area_acres is not None else None,
            cultivation_cost_inr_per_hectare=None,
            transport_cost_inr_per_hectare=None,
        )
        explanations = [
            f"District production history supports {crop} for {season}.",
            f"Random Forest raw class probability: {float(probability) * 100:.1f}% "
            "(uncalibrated estimate).",
        ]
        if weather_risk["available"]:
            explanations.append(
                f"Near-term weather risk is {weather_risk['level']} "
                f"({weather_risk['risk_score']}/100)."
            )
        else:
            explanations.append(weather_risk["message"])
        if yield_result.get("available"):
            explanations.append(
                "Yield is a district-level historical estimate, not a farm prediction."
            )
        if not price_forecast.get("available"):
            explanations.append("No future harvest price has been forecast.")
        ranked.append({
            "crop": crop,
            "score": round(final_score, 1),
            "suitability_score": round(final_score, 1),
            "model_probability": float(probability),
            "model_probability_percent": float(probability) * 100,
            "model_probability_calibration": "uncalibrated_random_forest_estimate",
            "soil_compatibility": {
                "status": "not_evaluated",
                "soil_type": soil_type,
                "reason": (
                    "The training dataset has no soil-texture field, and no "
                    "validated crop-by-soil rule table is available."
                ),
            },
            "water_compatibility": {
                "status": (
                    "source_recorded_quantity_unverified"
                    if has_water
                    else "source_not_recorded"
                ),
                "demand_category": demand,
                "recorded_water_source_or_irrigation": has_water,
                "seasonal_water_quantity_verified": False,
            },
            "also_reported_locally": True,
            "regional_suitability": {
                "supported": True,
                "basis": "positive district crop-production record",
                "state": state,
                "district": district,
                "season": season,
            },
            "weather_risk": weather_risk,
            "price_forecast": price_forecast,
            "yield_estimate": yield_result,
            "profitability": profitability,
            "explanations": explanations,
            "assumptions": [
                "Season, district production, and high-water source constraints are hard gates.",
                "Prices and historical observations do not override agronomic constraints.",
                "Random Forest class probabilities are uncalibrated estimates, not guarantees.",
            ],
            "data_sources": _data_sources(weather_risk, yield_result, price_forecast),
            "scoring": {
                "method": (
                    "ranked by uncalibrated Random Forest class probability; "
                    "weather risk is reported separately"
                ),
                "used_factors": ["model_probability"],
            },
        })

    ranked.sort(key=lambda item: item["score"], reverse=True)
    if not ranked:
        provisional_reasons.add(
            "No classifier candidates passed the configured hard agronomic constraints."
        )
    return {
        "recommendations": ranked[:3],
        "provisional": bool(provisional_reasons),
        "provisional_reasons": sorted(provisional_reasons),
        "message": (
            "Recommendations are provisional; review missing data and assumptions."
            if provisional_reasons
            else "All returned crops passed configured season, regional, and water gates."
        ),
        "excluded": excluded,
    }


def _canonical_crops(crops: list[str]) -> set[str]:
    canonical: set[str] = set()
    for crop in crops:
        normalized = _normalize(crop)
        for model_crop, aliases in CROP_ALIASES.items():
            if normalized == _normalize(model_crop) or normalized in {
                _normalize(alias) for alias in aliases
            }:
                canonical.add(model_crop)
                break
    return canonical


def _normalize(value: str) -> str:
    return "".join(character for character in value.casefold() if character.isalnum())


def _data_sources(
    weather_risk: dict[str, Any],
    yield_result: dict[str, Any],
    price_forecast: dict[str, Any],
) -> list[str]:
    sources = ["Crop Recommendation Dataset (Random Forest)"]
    if weather_risk.get("source"):
        sources.append(weather_risk["source"])
    if yield_result.get("source"):
        sources.append(yield_result["source"])
    if price_forecast.get("source"):
        sources.append(price_forecast["source"])
    return sources
