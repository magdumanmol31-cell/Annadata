import os
import re
from datetime import date, datetime, timedelta
from statistics import mean
from typing import Any

import httpx

DATA_GOV_RESOURCE = (
    "https://api.data.gov.in/resource/"
    "9ef84268-d588-465a-a308-a864a43d0070"
)
PRICE_WINDOW_DAYS = 30
MARKET_CROP_ALIASES = {
    "apple": ("apple",),
    "banana": ("banana",),
    "blackgram": ("black gram", "blackgram", "urad"),
    "chickpea": ("bengal gram", "chickpea", "gram", "chana"),
    "coconut": ("coconut",),
    "coffee": ("coffee",),
    "cotton": ("cotton",),
    "grapes": ("grape",),
    "jute": ("jute",),
    "kidneybeans": ("kidney bean", "rajma"),
    "lentil": ("lentil", "masur"),
    "maize": ("corn", "maize"),
    "mango": ("mango",),
    "mothbeans": ("matki", "moth bean"),
    "muskmelon": ("muskmelon",),
    "orange": ("mandarin", "orange"),
    "papaya": ("papaya",),
    "pigeonpeas": ("arhar", "pigeon pea", "red gram", "tur"),
    "pomegranate": ("pomegranate",),
    "rice": ("paddy", "rice"),
    "watermelon": ("watermelon",),
}


class MarketLookupError(Exception):
    pass


async def market_outlook(
    state: str,
    district: str,
    crops: list[str],
    today: date | None = None,
) -> dict[str, Any]:
    api_key = os.getenv("DATA_GOV_IN_API_KEY", "").strip()
    if not api_key:
        return {
            "available": False,
            "message": (
                "Mandi price trends are not configured. Add a data.gov.in API "
                "key to the API service to enable this context."
            ),
            "source": "data.gov.in Agmarknet",
            "crops": [],
        }

    today = today or date.today()
    start_date = today - timedelta(days=PRICE_WINDOW_DAYS)
    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(20.0)) as client:
            response = await client.get(
                DATA_GOV_RESOURCE,
                params={
                    "api-key": api_key,
                    "format": "json",
                    "limit": 1000,
                    "filters[State]": state,
                    "filters[District]": district,
                    "sort[Arrival_Date]": "desc",
                },
            )
            response.raise_for_status()
    except httpx.HTTPError as error:
        raise MarketLookupError(
            "The mandi price service is unavailable. Try again later."
        ) from error

    try:
        payload = response.json()
    except ValueError as error:
        raise MarketLookupError(
            "The mandi price service returned invalid data."
        ) from error
    records = payload.get("records") if isinstance(payload, dict) else None
    if not isinstance(records, list):
        raise MarketLookupError(
            "The mandi price service returned an unexpected response."
        )

    summaries = []
    for crop in crops:
        aliases = tuple(
            _normalize(alias)
            for alias in MARKET_CROP_ALIASES.get(_normalize(crop), (_normalize(crop),))
        )
        observations: dict[date, list[tuple[float, str]]] = {}
        for record in records:
            if not isinstance(record, dict):
                continue
            values = {_normalize(key): value for key, value in record.items()}
            commodity = _normalize(str(values.get("commodity", "")))
            if not any(alias in commodity for alias in aliases):
                continue
            arrival = _parse_arrival_date(values.get("arrivaldate"))
            price = _parse_price(values.get("modalprice"))
            if arrival is None or price is None or not start_date <= arrival <= today:
                continue
            market_name = str(values.get("market") or "").strip()
            observations.setdefault(arrival, []).append((price, market_name))

        dated_prices = [
            (day, mean(row[0] for row in rows))
            for day, rows in sorted(observations.items())
        ]
        if not dated_prices:
            continue

        recent = dated_prices[-7:]
        previous = dated_prices[-14:-7]
        latest_day, latest_price = recent[-1]
        previous_price = mean(row[1] for row in previous) if previous else None
        change_percent = (
            round((mean(row[1] for row in recent) / previous_price - 1) * 100, 1)
            if previous_price
            else None
        )
        summaries.append({
            "crop": crop,
            "latest_date": latest_day.isoformat(),
            "latest_district_average_price": round(latest_price, 2),
            "recent_average_price": round(mean(row[1] for row in recent), 2),
            "previous_average_price": (
                round(previous_price, 2) if previous_price is not None else None
            ),
            "change_percent": change_percent,
            "markets": sorted({
                row[1] for rows in observations.values()
                for row in rows if row[1]
            }),
            "observed_days": len(dated_prices),
            "unit": "INR per quintal",
        })

    return {
        "available": bool(summaries),
        "message": (
            None if summaries else
            "No recent mandi prices matched the suggested crops in this district."
        ),
        "source": "data.gov.in Agmarknet",
        "window_days": PRICE_WINDOW_DAYS,
        "crops": summaries,
    }


def _normalize(value: str) -> str:
    return re.sub(r"[^a-z0-9]+", "", value.casefold())


def _parse_arrival_date(value: Any) -> date | None:
    if not isinstance(value, str):
        return None
    try:
        return date.fromisoformat(value[:10])
    except ValueError:
        for date_format in ("%d/%m/%Y", "%d-%m-%Y"):
            try:
                return datetime.strptime(value, date_format).date()
            except ValueError:
                continue
    return None


def _parse_price(value: Any) -> float | None:
    try:
        price = float(str(value).replace(",", "").strip())
    except (TypeError, ValueError):
        return None
    return price if price > 0 else None
