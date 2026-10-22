import asyncio
from typing import Any

import fitz
from fastapi.testclient import TestClient

import app.main as main

client = TestClient(main.app)


def setup_module() -> None:
    main.app.dependency_overrides[main.require_authenticated_user] = (
        lambda: {"id": "test-user", "access_token": "test-token"}
    )


def teardown_module() -> None:
    main.app.dependency_overrides.clear()


def install_outlook_fakes(monkeypatch) -> None:
    async def fake_forecast(*_args):
        return {
            "location": "Pune",
            "days": [],
            "rainy_days": 0,
            "total_rainfall": 0,
            "average_high": 30,
            "average_low": 20,
            "source": "Open-Meteo",
        }

    async def fake_market(*_args):
        return {
            "available": False,
            "message": "No market records.",
            "source": "data.gov.in Agmarknet",
            "crops": [],
        }

    monkeypatch.setattr(main, "weather_outlook", fake_forecast)
    monkeypatch.setattr(main, "market_outlook", fake_market)


def install_regional_shortlist_fake(monkeypatch) -> None:
    monkeypatch.setattr(
        main,
        "regional_crop_shortlist",
        lambda *_args, **_kwargs: [{
            "crop": "rice",
            "crop_name": "Rice",
            "value_tonnes_per_hectare": 3.1,
            "observed_years": ["2020-2021", "2021-2022", "2022-2023"],
            "years_reported": 3,
            "latest_year": "2022-2023",
            "source": "DES/APY district crop-production dataset",
            "method": "median of annual district yields",
            "limitation": "Historical district median, not a farm prediction.",
        }],
    )


def test_farm_lookup_uses_authenticated_user_and_farm_filters(monkeypatch) -> None:
    captured: dict[str, Any] = {}

    class FakeResponse:
        status_code = 200

        def json(self) -> list[dict[str, str]]:
            return [{"id": "farm-1", "farm_name": "Farm 1"}]

    class FakeClient:
        def __init__(self, **_kwargs: Any) -> None:
            pass

        async def __aenter__(self) -> "FakeClient":
            return self

        async def __aexit__(self, *_args: Any) -> None:
            return None

        async def get(
            self,
            url: str,
            *,
            params: dict[str, str],
            headers: dict[str, str],
        ) -> FakeResponse:
            captured.update(url=url, params=params, headers=headers)
            return FakeResponse()

    monkeypatch.setenv("SUPABASE_URL", "https://example.supabase.co")
    monkeypatch.setenv("SUPABASE_ANON_KEY", "test-anon-key")
    monkeypatch.setattr(main.httpx, "AsyncClient", FakeClient)

    farm = asyncio.run(
        main.fetch_farmer_farm(
            "farm-1",
            {"id": "user-1", "access_token": "user-access-token"},
        )
    )

    assert farm["id"] == "farm-1"
    assert captured["url"] == "https://example.supabase.co/rest/v1/farms"
    assert captured["params"]["id"] == "eq.farm-1"
    assert captured["params"]["user_id"] == "eq.user-1"
    assert captured["headers"]["Authorization"] == "Bearer user-access-token"
    assert captured["headers"]["apikey"] == "test-anon-key"


def test_recommendation_returns_ranked_crops(monkeypatch) -> None:
    install_outlook_fakes(monkeypatch)
    install_regional_shortlist_fake(monkeypatch)

    async def fake_farm_profile(*_args):
        return {
            "id": "farm-1",
            "farm_name": "Farm 1",
            "village": "Pune",
            "district": "Pune",
            "state": "Maharashtra",
            "farm_acres": 2.5,
            "soil_type": "Black soil",
            "water_sources": ["Borewell"],
            "irrigation_method": "Drip",
            "crops": "Cotton",
        }

    async def fake_seasonal_weather(*_args):
        return {
            "location": "Pune",
            "years": 10,
            "temperature": 20.87974371,
            "humidity": 82.00274423,
            "rainfall": 202.9355362,
        }

    monkeypatch.setattr(main, "fetch_farmer_farm", fake_farm_profile)
    monkeypatch.setattr(main, "seasonal_weather", fake_seasonal_weather)
    response = client.post(
        "/recommend",
        json={
            "farm_id": "00000000-0000-0000-0000-000000000001",
            "season": "Kharif",
            "nitrogen": 90,
            "phosphorus": 42,
            "potassium": 43,
            "ph": 6.502985292000001,
        },
    )

    assert response.status_code == 200
    body = response.json()
    assert len(body["recommendations"]) == 1
    assert body["recommendations"][0]["crop"] == "Rice"
    assert body["recommendations"][0]["suitability_score"] is None
    assert body["recommendations"][0]["model_probability"] is None
    assert body["recommendations"][0]["model_probability_calibration"] == (
        "not_used_regional_yield_history"
    )
    assert body["recommendations"][0]["yield_estimate"]["value_tonnes_per_hectare"] == 3.1
    assert "weather_risk" in body["recommendations"][0]
    assert "yield_estimate" in body["recommendations"][0]
    assert body["recommendations"][0]["price_forecast"]["available"] is False
    assert body["recommendations"][0]["profitability"]["available"] is False
    assert body["ranking_basis"] == "regional_historical_yield"
    assert "do not affect" in body["model_warning"]
    assert body["market_forecast"]["available"] is False
    assert body["climate"]["years"] == 10
    assert body["farm"]["soil_type"] == "Black soil"
    assert body["farm"]["water_sources"] == ["Borewell"]
    assert body["district_history"]["years"][-1] == "2022-2023"
    assert any(crop["crop"] == "Rice" for crop in body["district_history"]["crops"])
    assert body["recommendations"][0]["also_reported_locally"] is True
    assert body["forecast"]["available"] is True
    assert body["market_outlook"]["available"] is False
    assert "guarantees" in body["notice"]


def test_recommendation_uses_regional_shortlist_with_values_outside_old_model_range(
    monkeypatch,
) -> None:
    install_outlook_fakes(monkeypatch)
    install_regional_shortlist_fake(monkeypatch)

    async def fake_farm_profile(*_args):
        return {
            "id": "farm-1",
            "farm_name": "Farm 1",
            "village": "Pune",
            "district": "Pune",
            "state": "Maharashtra",
            "farm_acres": 2.5,
            "soil_type": "Black soil",
            "water_sources": ["Borewell"],
            "irrigation_method": None,
            "crops": None,
        }

    async def fake_seasonal_weather(*_args):
        return {
            "location": "Pune",
            "years": 10,
            "temperature": 25,
            "humidity": 60,
            "rainfall": 500,
        }

    monkeypatch.setattr(main, "fetch_farmer_farm", fake_farm_profile)
    monkeypatch.setattr(main, "seasonal_weather", fake_seasonal_weather)
    response = client.post(
        "/recommend",
        json={
            "farm_id": "00000000-0000-0000-0000-000000000001",
            "season": "Kharif",
            "nitrogen": 210,
            "phosphorus": 14,
            "potassium": 340,
            "ph": 6.5,
        },
    )

    assert response.status_code == 200
    body = response.json()
    assert body["recommendations"][0]["crop"] == "Rice"
    assert body["ranking_basis"] == "regional_historical_yield"
    assert body["recommendations"][0]["model_probability"] is None
    assert "do not affect" in body["model_warning"]
    assert body["district_history"]["crops"]


def test_recommendation_accepts_missing_soil_values(monkeypatch) -> None:
    install_outlook_fakes(monkeypatch)
    install_regional_shortlist_fake(monkeypatch)

    async def fake_farm_profile(*_args):
        return {
            "id": "farm-1",
            "farm_name": "Farm 1",
            "village": "Pune",
            "district": "Pune",
            "state": "Maharashtra",
            "farm_acres": 2.5,
            "soil_type": "Black soil",
            "water_sources": ["Borewell"],
            "irrigation_method": "Drip",
            "crops": None,
        }

    async def fake_seasonal_weather(*_args):
        return None

    monkeypatch.setattr(main, "fetch_farmer_farm", fake_farm_profile)
    monkeypatch.setattr(main, "seasonal_weather", fake_seasonal_weather)
    response = client.post(
        "/recommend",
        json={
            "farm_id": "00000000-0000-0000-0000-000000000001",
            "season": "Kharif",
        },
    )

    assert response.status_code == 200
    assert response.json()["ranking_basis"] == "regional_historical_yield"
    assert response.json()["recommendations"][0]["crop"] == "Rice"


def test_report_endpoint_requires_a_valid_file_type() -> None:
    response = client.post(
        "/extract-soil-report",
        files={"report": ("report.txt", b"Nitrogen: 90", "text/plain")},
    )

    assert response.status_code == 415


def test_report_endpoint_extracts_text_from_a_pdf() -> None:
    document = fitz.open()
    page = document.new_page()
    page.insert_text((72, 72), "Nitrogen: 90\nPhosphorus: 42\nPotassium: 43\nSoil pH: 6.5")

    response = client.post(
        "/extract-soil-report",
        files={"report": ("report.pdf", document.tobytes(), "application/pdf")},
    )

    assert response.status_code == 200
    assert response.json()["values"] == {
        "nitrogen": 90,
        "phosphorus": 42,
        "potassium": 43,
        "ph": 6.5,
    }
    assert response.json()["missing"] == []


def test_report_endpoint_extracts_table_values_from_a_pdf() -> None:
    document = fitz.open()
    page = document.new_page()
    page.insert_text(
        (72, 72),
        "Available N (kg/ha) P (kg/ha) K (kg/ha) Soil pH\n90 42 43 6.5",
    )

    response = client.post(
        "/extract-soil-report",
        files={"report": ("soil-table.pdf", document.tobytes(), "application/pdf")},
    )

    assert response.status_code == 200
    assert response.json()["values"] == {
        "nitrogen": 90,
        "phosphorus": 42,
        "potassium": 43,
        "ph": 6.5,
    }
    assert response.json()["missing"] == []


def test_report_endpoint_explains_when_scanned_pdf_ocr_is_not_available(
    monkeypatch,
) -> None:
    document = fitz.open()
    document.new_page()

    def ocr_unavailable(*_args) -> str:
        raise RuntimeError(
            "This appears to be a scanned report. Install Tesseract OCR."
        )

    monkeypatch.setattr(main, "read_report_text", ocr_unavailable)

    response = client.post(
        "/extract-soil-report",
        files={"report": ("scanned.pdf", document.tobytes(), "application/pdf")},
    )

    assert response.status_code == 503
    assert "Install Tesseract OCR" in response.json()["detail"]


def test_recommendation_requires_an_authenticated_user() -> None:
    main.app.dependency_overrides.pop(main.require_authenticated_user)
    try:
        response = client.post(
            "/recommend",
            json={
                "farm_id": "00000000-0000-0000-0000-000000000001",
                "season": "Kharif",
                "nitrogen": 90,
                "phosphorus": 42,
                "potassium": 43,
                "ph": 6.5,
            },
        )
    finally:
        main.app.dependency_overrides[main.require_authenticated_user] = (
            lambda: {"id": "test-user", "access_token": "test-token"}
        )

    assert response.status_code == 401


def test_recommendation_keeps_local_history_when_weather_is_unavailable(
    monkeypatch,
) -> None:
    install_outlook_fakes(monkeypatch)
    install_regional_shortlist_fake(monkeypatch)

    async def fake_farm_profile(*_args):
        return {
            "id": "farm-1",
            "farm_name": "Farm 1",
            "village": "Pune",
            "district": "Pune",
            "state": "Maharashtra",
            "farm_acres": 2.5,
            "soil_type": "Black soil",
            "water_sources": ["Borewell"],
            "irrigation_method": None,
            "crops": None,
        }

    async def unavailable_weather(*_args):
        raise main.WeatherLookupError("Weather unavailable.")

    monkeypatch.setattr(main, "fetch_farmer_farm", fake_farm_profile)
    monkeypatch.setattr(main, "seasonal_weather", unavailable_weather)
    response = client.post(
        "/recommend",
        json={
            "farm_id": "00000000-0000-0000-0000-000000000001",
            "season": "Kharif",
            "nitrogen": 90,
            "phosphorus": 42,
            "potassium": 43,
            "ph": 6.5,
        },
    )

    assert response.status_code == 200
    assert response.json()["recommendations"]
    assert response.json()["climate"] is None
    assert "Historical seasonal climate context is unavailable." in (
        response.json()["decision"]["provisional_reasons"]
    )
    assert response.json()["district_history"]["crops"]
    assert response.json()["forecast"]["available"] is True


def test_outlook_provider_errors_do_not_discard_recommendations(monkeypatch) -> None:
    async def fake_farm_profile(*_args):
        return {
            "id": "farm-1",
            "farm_name": "Farm 1",
            "village": "Pune",
            "district": "Pune",
            "state": "Maharashtra",
            "farm_acres": 2.5,
            "soil_type": "Black soil",
            "water_sources": ["Borewell"],
            "irrigation_method": "Drip",
            "crops": "Cotton",
        }

    async def fake_seasonal_weather(*_args):
        return {
            "location": "Pune",
            "years": 10,
            "temperature": 20.87974371,
            "humidity": 82.00274423,
            "rainfall": 202.9355362,
        }

    async def failed_forecast(*_args):
        raise main.WeatherLookupError("Forecast unavailable.")

    async def failed_market(*_args):
        raise main.MarketLookupError("Market unavailable.")

    monkeypatch.setattr(main, "fetch_farmer_farm", fake_farm_profile)
    monkeypatch.setattr(main, "seasonal_weather", fake_seasonal_weather)
    monkeypatch.setattr(main, "weather_outlook", failed_forecast)
    monkeypatch.setattr(main, "market_outlook", failed_market)
    response = client.post(
        "/recommend",
        json={
            "farm_id": "00000000-0000-0000-0000-000000000001",
            "season": "Kharif",
            "nitrogen": 90,
            "phosphorus": 42,
            "potassium": 43,
            "ph": 6.502985292000001,
        },
    )

    assert response.status_code == 200
    body = response.json()
    assert body["recommendations"]
    assert body["forecast"]["available"] is False
    assert body["forecast"]["message"] == "Forecast unavailable."
    assert body["market_outlook"]["available"] is False
    assert body["market_outlook"]["message"] == "Market unavailable."
