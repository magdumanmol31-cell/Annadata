from typing import Any


def forecast_harvest_prices(
    crops: list[str],
    *,
    observed_market_context: dict[str, Any] | None = None,
) -> dict[str, Any]:
    del observed_market_context
    return {
        "available": False,
        "method": None,
        "forecast_horizon": None,
        "forecast_as_of": None,
        "data_timestamp": None,
        "uncertainty": None,
        "crops": [],
        "requested_crops": crops,
        "message": (
            "No validated historical mandi time series is available for "
            "chronological training and evaluation. Recent observed prices, "
            "when present, are context only and are not treated as forecasts."
        ),
        "source": "data.gov.in Agmarknet historical time-series pipeline",
    }
