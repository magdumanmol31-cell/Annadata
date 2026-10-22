import math
from typing import Any


def calculate_net_return(
    *,
    yield_tonnes_per_hectare: float | None,
    expected_price_inr_per_quintal: float | None,
    area_hectares: float | None,
    cultivation_cost_inr_per_hectare: float | None,
    transport_cost_inr_per_hectare: float | None,
) -> dict[str, Any]:
    inputs = (
        yield_tonnes_per_hectare,
        expected_price_inr_per_quintal,
        area_hectares,
        cultivation_cost_inr_per_hectare,
        transport_cost_inr_per_hectare,
    )
    if any(value is None for value in inputs):
        return {
            "available": False,
            "net_return_inr": None,
            "message": (
                "Net return requires yield, a future harvest-period price, "
                "farm area, cultivation costs, and transport costs."
            ),
        }
    if not all(math.isfinite(value) for value in inputs if value is not None):
        raise ValueError("Profitability inputs must be finite numbers.")
    if any(value < 0 for value in inputs if value is not None):
        raise ValueError("Profitability inputs cannot be negative.")

    yield_value, price, area, cultivation_cost, transport_cost = inputs
    assert yield_value is not None
    assert price is not None
    assert area is not None
    assert cultivation_cost is not None
    assert transport_cost is not None
    gross_revenue = yield_value * 10 * price * area
    total_cost = (cultivation_cost + transport_cost) * area
    return {
        "available": True,
        "gross_revenue_inr": round(gross_revenue, 2),
        "total_cost_inr": round(total_cost, 2),
        "net_return_inr": round(gross_revenue - total_cost, 2),
        "unit_assumptions": {
            "yield": "tonnes per hectare",
            "price": "INR per quintal",
            "area": "hectares",
            "costs": "INR per hectare",
            "conversion": "1 tonne = 10 quintals",
        },
    }
