from app.decision_engine import decide_recommendations
from app.market_forecasting import forecast_harvest_prices
from app.profitability import calculate_net_return
from app.weather_risk import assess_weather_risk
from app import yield_prediction


def test_decision_engine_enforces_hard_constraints_and_returns_explanations() -> None:
    result = decide_recommendations(
        candidates=[
            {"crop": "rice", "model_probability": 0.99},
            {"crop": "chickpea", "model_probability": 0.72},
            {"crop": "watermelon", "model_probability": 0.98},
        ],
        season="Rabi",
        state="Maharashtra",
        district="Pune",
        reported_crops=["Gram"],
        soil_type="Black soil",
        water_sources=[],
        irrigation_method=None,
        weather_risks={},
        market_forecast={
            "available": True,
            "crops": [
                {
                    "crop": "rice",
                    "available": True,
                    "price_inr_per_quintal": 100000,
                },
                {
                    "crop": "chickpea",
                    "available": True,
                    "price_inr_per_quintal": 1,
                },
                {
                    "crop": "watermelon",
                    "available": True,
                    "price_inr_per_quintal": 100000,
                },
            ],
        },
        yield_estimates={"chickpea": {"available": False}},
        area_acres=2,
    )

    assert [item["crop"] for item in result["recommendations"]] == ["chickpea"]
    assert result["recommendations"][0]["model_probability"] == 0.72
    assert result["recommendations"][0]["score"] == 72
    assert result["recommendations"][0]["model_probability"] != 1
    assert result["recommendations"][0]["soil_compatibility"]["status"] == "not_evaluated"
    assert result["recommendations"][0]["price_forecast"]["available"] is True
    assert result["recommendations"][0]["profitability"]["available"] is False
    assert result["provisional"] is True
    assert {item["crop"] for item in result["excluded"]} == {"rice", "watermelon"}


def test_weather_risk_is_reported_without_changing_model_rank() -> None:
    result = decide_recommendations(
        candidates=[
            {"crop": "maize", "model_probability": 0.6},
            {"crop": "cotton", "model_probability": 0.4},
        ],
        season="Kharif",
        state="Maharashtra",
        district="Pune",
        reported_crops=["Maize", "Cotton"],
        soil_type="Black soil",
        water_sources=["Borewell"],
        irrigation_method=None,
        weather_risks={
            "maize": {"available": True, "risk_score": 100, "level": "high"},
            "cotton": {"available": True, "risk_score": 0, "level": "low"},
        },
        market_forecast={"available": False, "crops": []},
        yield_estimates={},
        area_acres=2,
    )

    recommendations = result["recommendations"]
    assert [item["crop"] for item in recommendations] == ["maize", "cotton"]
    assert [item["score"] for item in recommendations] == [60, 40]
    assert recommendations[0]["weather_risk"]["level"] == "high"
    assert recommendations[0]["scoring"]["used_factors"] == ["model_probability"]


def test_weather_risk_is_a_crop_specific_rule_assessment() -> None:
    result = assess_weather_risk(
        "rice",
        {
            "source": "Open-Meteo",
            "days": [
                {
                    "date": f"2026-06-{day:02}",
                    "temperature_max": 40,
                    "rainfall": 0,
                }
                for day in range(1, 8)
            ],
        },
    )

    assert result["available"] is True
    assert result["level"] == "high"
    assert result["longest_forecast_dry_spell_days"] == 7
    assert "full-season forecast" in result["message"]

    current_result = assess_weather_risk(
        "rice",
        {"source": "Open-Meteo", "current": {"temperature_c": 40}, "days": []},
    )
    assert current_result["available"] is True
    assert current_result["current_heat_threshold_exceeded"] is True
    assert current_result["level"] == "moderate"


def test_weather_risk_uses_only_dates_within_selected_season() -> None:
    result = assess_weather_risk(
        "rice",
        {
            "source": "Open-Meteo",
            "current": {
                "observed_at": "2026-10-20T12:00",
                "temperature_c": 45,
            },
            "days": [
                {
                    "date": "2026-10-21",
                    "temperature_max": 45,
                    "rainfall": 0,
                },
                {
                    "date": "2026-11-01",
                    "temperature_max": 25,
                    "rainfall": 0,
                },
            ],
        },
        season="Rabi",
    )

    assert result["available"] is True
    assert result["forecast_days"] == 1
    assert result["forecast_start"] == "2026-11-01"
    assert result["current_temperature_c"] is None
    assert result["heat_days_above_crop_threshold"] == 0


def test_weather_risk_is_unavailable_when_forecast_misses_selected_season() -> None:
    result = assess_weather_risk(
        "rice",
        {
            "source": "Open-Meteo",
            "current": {
                "observed_at": "2026-10-20T12:00",
                "temperature_c": 45,
            },
            "days": [
                {
                    "date": "2026-10-21",
                    "temperature_max": 45,
                    "rainfall": 0,
                },
            ],
        },
        season="Zaid",
    )

    assert result["available"] is False
    assert result["level"] == "unknown"
    assert result["risk_score"] is None


def test_market_observations_are_not_promoted_to_a_price_forecast() -> None:
    result = forecast_harvest_prices(
        ["rice"],
        observed_market_context={
            "available": True,
            "crops": [{"crop": "rice", "latest_district_average_price": 2500}],
        },
    )

    assert result["available"] is False
    assert result["crops"] == []
    assert result["forecast_horizon"] is None
    assert result["data_timestamp"] is None
    assert result["uncertainty"] is None
    assert "not treated as forecasts" in result["message"]


def test_profitability_requires_complete_inputs_and_uses_explicit_units() -> None:
    unavailable = calculate_net_return(
        yield_tonnes_per_hectare=2,
        expected_price_inr_per_quintal=None,
        area_hectares=1,
        cultivation_cost_inr_per_hectare=1000,
        transport_cost_inr_per_hectare=200,
    )
    assert unavailable["available"] is False

    result = calculate_net_return(
        yield_tonnes_per_hectare=2,
        expected_price_inr_per_quintal=3000,
        area_hectares=1,
        cultivation_cost_inr_per_hectare=1000,
        transport_cost_inr_per_hectare=200,
    )
    assert result["gross_revenue_inr"] == 60000
    assert result["total_cost_inr"] == 1200
    assert result["net_return_inr"] == 58800


def test_regional_yield_requires_three_years_and_labels_estimate(monkeypatch) -> None:
    monkeypatch.setattr(
        yield_prediction,
        "_yield_index",
        lambda: {
            ("maharashtra", "pune", "kharif", "rice"): {
                "2019-2020": [2.0],
                "2020-2021": [3.0],
                "2021-2022": [4.0],
            }
        },
    )

    result = yield_prediction.regional_yield_estimate(
        "rice", "Maharashtra", "Pune", "Kharif"
    )

    assert result["available"] is True
    assert result["value_tonnes_per_hectare"] == 3
    assert result["observed_years"] == ["2019-2020", "2020-2021", "2021-2022"]
    assert "not a farm-specific prediction" in result["limitation"]


def test_regional_shortlist_uses_recent_years_and_prefers_newer_ties(monkeypatch) -> None:
    monkeypatch.setattr(
        yield_prediction,
        "_yield_index",
        lambda: {
            ("maharashtra", "pune", "kharif", "rice"): {
                "2018-2019": [999.0],
                "2019-2020": [4.0],
                "2020-2021": [4.0],
                "2021-2022": [4.0],
            },
            ("maharashtra", "pune", "kharif", "maize"): {
                "2021-2022": [4.0],
                "2022-2023": [4.0],
                "2023-2024": [4.0],
            },
            ("maharashtra", "pune", "kharif", "sunflower"): {
                "2021-2022": [3.0],
                "2022-2023": [3.0],
                "2023-2024": [3.0],
            },
            ("maharashtra", "pune", "kharif", "other pulses"): {
                "2019-2020": [50.0],
                "2020-2021": [50.0],
                "2021-2022": [50.0],
                "2022-2023": [50.0],
                "2023-2024": [50.0],
            },
            ("maharashtra", "pune", "kharif", "sesame"): {
                "2022-2023": [100.0],
                "2023-2024": [100.0],
            },
        },
    )

    shortlist = yield_prediction.regional_crop_shortlist(
        "Maharashtra", "Pune", "Kharif"
    )

    assert [item["crop"] for item in shortlist] == ["maize", "rice", "sunflower"]
    assert shortlist[0]["latest_year"] == "2023-2024"
    assert shortlist[1]["observed_years"] == [
        "2019-2020",
        "2020-2021",
        "2021-2022",
    ]
    assert shortlist[1]["value_tonnes_per_hectare"] == 4
