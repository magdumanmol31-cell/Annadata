import os
from http import HTTPStatus
from typing import Any, Literal
from uuid import UUID

import fitz
import httpx
from fastapi import Depends, FastAPI, File, Header, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from PIL import UnidentifiedImageError
from pydantic import BaseModel, Field
from starlette import status

from app.crop_history import get_district_crop_history
from app.market import MarketLookupError, market_outlook
from app.market_forecasting import forecast_harvest_prices
from app.soil_report import parse_soil_values, read_report_text
from app.weather import WeatherLookupError, seasonal_weather, weather_outlook
from app.weather_risk import WATER_DEMAND, assess_weather_risk, has_reported_water_access
from app.yield_prediction import regional_crop_shortlist

MAX_REPORT_BYTES = 10 * 1024 * 1024
ALLOWED_REPORT_TYPES = {"application/pdf", "image/jpeg", "image/png"}

app = FastAPI(title="Annadata Crop Recommendation API", version="1.0.0")
allowed_origins = [
    origin.strip()
    for origin in os.getenv("CROP_ALLOWED_ORIGINS", "http://localhost:5173").split(",")
    if origin.strip()
]
app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
    allow_credentials=True,
    allow_methods=["GET", "POST"],
    allow_headers=["Authorization", "Content-Type"],
)


class RecommendationRequest(BaseModel):
    farm_id: UUID
    season: Literal["Kharif", "Rabi", "Zaid"]
    nitrogen: float | None = Field(default=None, ge=0, le=1000, allow_inf_nan=False)
    phosphorus: float | None = Field(default=None, ge=0, le=1000, allow_inf_nan=False)
    potassium: float | None = Field(default=None, ge=0, le=1000, allow_inf_nan=False)
    ph: float | None = Field(default=None, ge=0, le=14, allow_inf_nan=False)


async def require_authenticated_user(
    authorization: str | None = Header(default=None),
) -> dict[str, Any]:
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Sign in to use crop recommendations.",
        )

    supabase_url = os.getenv("SUPABASE_URL")
    supabase_anon_key = os.getenv("SUPABASE_ANON_KEY")
    if not supabase_url or not supabase_anon_key:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Crop recommendation authentication is not configured.",
        )

    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            response = await client.get(
                f"{supabase_url.rstrip('/')}/auth/v1/user",
                headers={
                    "apikey": supabase_anon_key,
                    "Authorization": authorization,
                },
            )
    except httpx.HTTPError as error:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Could not verify your session. Please try again.",
        ) from error

    if response.status_code == status.HTTP_401_UNAUTHORIZED:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Your session has expired. Sign in again to continue.",
        )
    if response.status_code != status.HTTP_200_OK:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Could not verify your session. Please try again.",
        )
    user = response.json()
    return {**user, "access_token": authorization.removeprefix("Bearer ").strip()}


async def fetch_farmer_farm(
    farm_id: str,
    user: dict[str, Any],
) -> dict[str, Any]:
    supabase_url = os.getenv("SUPABASE_URL")
    supabase_anon_key = os.getenv("SUPABASE_ANON_KEY")
    if not supabase_url or not supabase_anon_key:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Farm profile lookup is not configured.",
        )

    try:
        async with httpx.AsyncClient(timeout=15.0) as client:
            response = await client.get(
                f"{supabase_url.rstrip('/')}/rest/v1/farms",
                params={
                    "id": f"eq.{farm_id}",
                    "user_id": f"eq.{user['id']}",
                    "select": (
                        "id,farm_name,pincode,state,district,taluka,village,"
                        "farm_acres,soil_type,water_sources,crops,"
                        "irrigation_method,soil_report_path"
                    ),
                    "limit": "1",
                },
                headers={
                    "apikey": supabase_anon_key,
                    "Authorization": f"Bearer {user['access_token']}",
                },
            )
    except httpx.HTTPError as error:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Could not load this farm profile. Please try again.",
        ) from error

    if response.status_code in (status.HTTP_401_UNAUTHORIZED, status.HTTP_403_FORBIDDEN):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Supabase did not allow access to this farm profile.",
        )
    if response.status_code != status.HTTP_200_OK:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Could not load this farm profile from Supabase.",
        )

    farms = response.json()
    if not isinstance(farms, list) or not farms:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="This farm was not found in your account.",
        )
    return farms[0]


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


@app.post(
    "/extract-soil-report",
    dependencies=[Depends(require_authenticated_user)],
)
async def extract_soil_report(
    report: UploadFile = File(...),
) -> dict[str, Any]:
    if report.content_type not in ALLOWED_REPORT_TYPES:
        raise HTTPException(
            status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
            detail="Choose a PDF, JPG, or PNG soil report.",
        )

    content = await report.read(MAX_REPORT_BYTES + 1)
    if len(content) > MAX_REPORT_BYTES:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail="The soil report must be 10 MB or smaller.",
        )

    try:
        text = read_report_text(content, report.content_type or "")
    except (ValueError, OSError, UnidentifiedImageError, fitz.FileDataError) as error:
        raise HTTPException(
            status_code=HTTPStatus.UNPROCESSABLE_ENTITY,
            detail="Could not read this soil report. Enter the soil values manually.",
        ) from error
    except RuntimeError as error:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=str(error),
        ) from error

    values = parse_soil_values(text)
    return {
        "values": {
            "nitrogen": values.nitrogen,
            "phosphorus": values.phosphorus,
            "potassium": values.potassium,
            "ph": values.ph,
        },
        "missing": values.missing,
    }


@app.post("/recommend")
async def recommend(
    request: RecommendationRequest,
    user: dict[str, Any] = Depends(require_authenticated_user),
) -> dict[str, Any]:
    farm = await fetch_farmer_farm(request.farm_id, user)
    district_history = get_district_crop_history(
        farm["state"],
        farm["district"],
        request.season,
    )
    district_history.pop("reported_crops")

    try:
        climate = await seasonal_weather(
            farm["village"],
            farm["district"],
            farm["state"],
            request.season,
        )
    except WeatherLookupError as error:
        climate = None
        climate_warning = str(error)
    else:
        climate_warning = None

    try:
        forecast = {
            "available": True,
            **await weather_outlook(
                farm["village"],
                farm["district"],
                farm["state"],
            ),
        }
    except WeatherLookupError as error:
        forecast = {
            "available": False,
            "message": str(error),
            "source": "Open-Meteo",
            "days": [],
        }

    regional_candidates = regional_crop_shortlist(
        farm["state"],
        farm["district"],
        request.season,
        limit=30,
    )
    has_water = has_reported_water_access(
        farm.get("water_sources"),
        farm.get("irrigation_method"),
    )
    excluded: list[dict[str, str]] = []
    eligible_candidates: list[dict[str, Any]] = []
    for item in regional_candidates:
        demand = WATER_DEMAND.get(item["crop"], "unknown")
        if demand == "high" and not has_water:
            excluded.append({
                "crop": item["crop_name"],
                "reason": "High water demand and no water source or irrigation is recorded.",
            })
            continue
        eligible_candidates.append({**item, "water_demand": demand})
    candidates = eligible_candidates[:3]

    try:
        market_context = await market_outlook(
            farm["state"],
            farm["district"],
            [item["crop_name"] for item in candidates],
        )
    except MarketLookupError as error:
        market_context = {
            "available": False,
            "message": str(error),
            "source": "data.gov.in Agmarknet",
            "crops": [],
        }

    market_forecast = forecast_harvest_prices(
        [item["crop_name"] for item in candidates],
        observed_market_context=market_context,
    )
    weather_risks = {
        item["crop_name"]: assess_weather_risk(
            item["crop_name"],
            forecast if forecast["available"] else None,
            season=request.season,
        )
        for item in candidates
    }
    price_forecasts = {
        item["crop"].strip().casefold(): item
        for item in market_forecast.get("crops", [])
        if isinstance(item, dict) and isinstance(item.get("crop"), str)
    }
    recommendations: list[dict[str, Any]] = []
    for item in candidates:
        crop_name = item["crop_name"]
        weather_risk = weather_risks[crop_name]
        price_forecast = price_forecasts.get(crop_name.casefold(), {
            "available": False,
            "message": market_forecast.get("message"),
            "source": market_forecast.get("source"),
        })
        recommendations.append({
            "crop": crop_name,
            "score": None,
            "suitability_score": None,
            "model_probability": None,
            "model_probability_percent": None,
            "model_probability_calibration": "not_used_regional_yield_history",
            "also_reported_locally": True,
            "soil_compatibility": {
                "status": "not_evaluated",
                "soil_type": farm.get("soil_type"),
                "reason": (
                    "The regional production dataset has no farm-level soil "
                    "measurements or soil-texture suitability labels."
                ),
            },
            "water_compatibility": {
                "status": (
                    "source_recorded_quantity_unverified"
                    if has_water
                    else "source_not_recorded"
                ),
                "demand_category": item["water_demand"],
                "recorded_water_source_or_irrigation": has_water,
                "seasonal_water_quantity_verified": False,
            },
            "weather_risk": weather_risk,
            "yield_estimate": {
                "available": True,
                "value_tonnes_per_hectare": item["value_tonnes_per_hectare"],
                "method": item["method"],
                "observed_years": item["observed_years"],
                "limitation": item["limitation"],
                "source": item["source"],
            },
            "price_forecast": price_forecast,
            "profitability": {
                "available": False,
                "net_return_inr": None,
                "message": (
                    "No validated farm-specific price, cost, and yield estimate "
                    "is available."
                ),
            },
            "explanations": [
                (
                    f"Reported in {item['years_reported']} of the latest five "
                    f"available {request.season} district crop-years; median "
                    f"reported yield {item['value_tonnes_per_hectare']:g} "
                    "tonnes/hectare."
                ),
                (
                    f"Latest matching observation: {item['latest_year']}. "
                    "District history does not establish this farm's expected yield."
                ),
                weather_risk["message"],
            ],
            "assumptions": [
                "Ranked by recent historical district median yield, not predicted farm yield.",
                "District data does not include this farm's soil, irrigation quantity, or costs.",
            ],
            "data_sources": [
                item["source"],
                weather_risk.get("source", "Open-Meteo"),
            ],
            "regional_suitability": {
                "supported": True,
                "basis": "at least three positive district yield records in recent crop-years",
                "state": farm["state"],
                "district": farm["district"],
                "season": request.season,
                "observed_years": item["observed_years"],
            },
            "scoring": {
                "method": "ranked by median observed yield in recent district crop-years",
                "used_factors": ["historical_district_yield"],
            },
        })
    model_warning = (
        "N/P/K and pH do not affect this regional shortlist; ranking uses recent "
        "district crop-yield records for the selected season. Soil values are "
        "saved only when you record a crop trial."
    )
    provisional_reasons = [
        "Recommendations are based on district history, not farm-level trials.",
        "Soil texture and seasonal water quantity are not assessed.",
        "Historical district yield is not a prediction for this farm.",
    ]
    if climate_warning:
        provisional_reasons.append(
            "Historical seasonal climate context is unavailable."
        )
    if not forecast["available"]:
        provisional_reasons.append("Short-range weather assessment is unavailable.")
    if not market_forecast["available"]:
        provisional_reasons.append("Harvest-period market prices are unavailable.")
    if not candidates:
        provisional_reasons.append(
            "No crop has enough recent district yield observations to rank."
        )
    decision = {
        "provisional": True,
        "provisional_reasons": provisional_reasons,
        "message": (
            "Regional historical shortlist only; confirm field suitability with "
            "a local agriculture expert."
        ),
        "excluded": excluded,
    }

    return {
        "recommendations": recommendations,
        "climate": climate,
        "forecast": forecast,
        "market_outlook": market_context,
        "market_forecast": market_forecast,
        "decision": decision,
        "ranking_basis": "regional_historical_yield",
        "season": request.season,
        "model_warning": model_warning,
        "farm": {
            "farm_name": farm["farm_name"],
            "state": farm["state"],
            "district": farm["district"],
            "village": farm["village"],
            "farm_acres": farm["farm_acres"],
            "soil_type": farm["soil_type"],
            "water_sources": farm["water_sources"],
            "irrigation_method": farm["irrigation_method"],
            "crops": farm["crops"],
        },
        "district_history": district_history,
        "notice": (
            "These are regional historical crop suggestions, not farm-specific "
            "yield predictions or guarantees. Rankings use the median of recent "
            "district yields. The available records do not include this farm's "
            "soil test, seasonal water quantity, input costs, or crop outcomes. "
            "Confirm crop choice with a local agricultural expert."
        ),
    }
