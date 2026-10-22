import asyncio
from datetime import date, timedelta

from app import market


def test_market_outlook_explains_missing_api_key(monkeypatch) -> None:
    monkeypatch.delenv("DATA_GOV_IN_API_KEY", raising=False)

    result = asyncio.run(
        market.market_outlook("Maharashtra", "Pune", ["rice"])
    )

    assert result["available"] is False
    assert "API key" in result["message"]
    assert result["crops"] == []


def test_market_outlook_compares_recent_and_previous_observed_prices(
    monkeypatch,
) -> None:
    monkeypatch.setenv("DATA_GOV_IN_API_KEY", "test-key")

    class FakeResponse:
        def raise_for_status(self) -> None:
            return None

        def json(self):
            records = [
                {
                    "Commodity": "Paddy",
                    "Arrival_Date": (date(2026, 3, 7) + timedelta(days=offset)).strftime(
                        "%d/%m/%Y"
                    ),
                    "Modal_Price": "1000" if offset < 7 else "1200",
                    "Market": "Market A",
                }
                for offset in range(14)
            ]
            records.append({
                "Commodity": "Onion",
                "Arrival_Date": "20/03/2026",
                "Modal_Price": "800",
                "Market": "Market A",
            })
            return {
                "records": records
            }

    class FakeClient:
        def __init__(self, **_kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *_args):
            return None

        async def get(self, _url, *, params):
            assert params["filters[State]"] == "Maharashtra"
            assert params["filters[District]"] == "Pune"
            return FakeResponse()

    monkeypatch.setattr(market.httpx, "AsyncClient", FakeClient)
    result = asyncio.run(
        market.market_outlook(
            "Maharashtra",
            "Pune",
            ["rice"],
            today=date(2026, 3, 20),
        )
    )

    assert result["available"] is True
    assert result["crops"][0]["latest_district_average_price"] == 1200
    assert result["crops"][0]["previous_average_price"] == 1000
    assert result["crops"][0]["change_percent"] == 20
    assert result["crops"][0]["unit"] == "INR per quintal"
