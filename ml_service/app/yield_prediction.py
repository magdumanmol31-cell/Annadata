import csv
import gzip
from functools import lru_cache
from pathlib import Path
from statistics import mean, median
from typing import Any

from app.crop_history import SEASON_TO_DATASET_SEASON

DATASET_PATH = (
    Path(__file__).resolve().parents[1]
    / "data"
    / "district_season_crop_production.csv.gz"
)
MINIMUM_YIELD_YEARS = 3

CROP_ALIASES = {
    "apple": ("apple",),
    "banana": ("banana",),
    "blackgram": ("black gram", "blackgram", "urad"),
    "chickpea": ("bengal gram", "chickpea", "gram", "chana"),
    "coconut": ("coconut",),
    "coffee": ("coffee",),
    "cotton": ("cotton", "cotton lint", "cotton(lint)"),
    "grapes": ("grape",),
    "jute": ("jute",),
    "kidneybeans": ("kidney bean", "rajma"),
    "lentil": ("lentil", "masur"),
    "maize": ("corn", "maize"),
    "mango": ("mango",),
    "mothbeans": ("matki", "moth bean"),
    "muskmelon": ("muskmelon",),
    "mungbean": ("moong", "moong(green gram)", "mung bean", "mungbean"),
    "orange": ("mandarin", "orange"),
    "papaya": ("papaya",),
    "pigeonpeas": ("arhar", "arhar/tur", "pigeon pea", "red gram", "tur"),
    "pomegranate": ("pomegranate",),
    "rice": ("paddy", "rice"),
    "watermelon": ("watermelon",),
}


@lru_cache(maxsize=1)
def _yield_index() -> dict[tuple[str, str, str, str], dict[str, list[float]]]:
    if not DATASET_PATH.is_file():
        raise FileNotFoundError(f"Regional crop yield dataset not found: {DATASET_PATH}")
    with gzip.open(DATASET_PATH, "rt", encoding="utf-8-sig", newline="") as file:
        reader = csv.DictReader(file)
        required = {
            "year", "state_name", "district_name", "crop_name",
            "season", "yield", "yield_unit",
        }
        if not reader.fieldnames or not required.issubset(reader.fieldnames):
            raise ValueError("Regional crop yield dataset is missing required columns.")
        index: dict[tuple[str, str, str, str], dict[str, list[float]]] = {}
        for row in reader:
            try:
                value = float(row["yield"])
            except (TypeError, ValueError):
                continue
            if (
                value <= 0
                or row["yield_unit"].strip().casefold() != "tonnes/hectare"
            ):
                continue
            crop_key = _canonical_crop(row["crop_name"])
            if crop_key is None:
                crop_key = row["crop_name"].strip().casefold()
            key = (
                row["state_name"].strip().casefold(),
                row["district_name"].strip().casefold(),
                row["season"].strip().casefold(),
                crop_key,
            )
            index.setdefault(key, {}).setdefault(row["year"].strip(), []).append(value)
        return index


def regional_yield_estimate(
    crop: str,
    state: str,
    district: str,
    season: str,
) -> dict[str, Any]:
    if not state.strip() or not district.strip():
        return {
            "available": False,
            "message": "State and district are required for a regional yield estimate.",
            "source": "DES/APY district crop-production dataset",
        }

    required_season = SEASON_TO_DATASET_SEASON[season].casefold()
    crop_key = _canonical_crop(crop) or crop.strip().casefold()
    yields_by_year = _yield_index().get(
        (
            state.strip().casefold(),
            district.strip().casefold(),
            required_season,
            crop_key,
        ),
        {},
    )

    selected_years = sorted(yields_by_year, key=_year_key)[-5:]
    if len(selected_years) < MINIMUM_YIELD_YEARS:
        return {
            "available": False,
            "message": (
                "Fewer than three valid district crop-year yield observations "
                "are available; no yield estimate is reported."
            ),
            "source": "DES/APY district crop-production dataset",
            "observed_years": selected_years,
        }

    yearly_yields = [
        mean(yields_by_year[year])
        for year in selected_years
    ]
    return {
        "available": True,
        "value_tonnes_per_hectare": round(mean(yearly_yields), 3),
        "method": "mean of up to five latest valid district crop-year yields",
        "observed_years": selected_years,
        "source": "DES/APY district crop-production dataset",
        "limitation": (
            "Historical district-level estimate, not a farm-specific prediction "
            "or a trained regression model."
        ),
    }


def regional_crop_shortlist(
    state: str,
    district: str,
    season: str,
    *,
    limit: int = 3,
) -> list[dict[str, Any]]:
    if season not in SEASON_TO_DATASET_SEASON:
        raise ValueError(f"Unsupported growing season: {season}")
    if not state.strip() or not district.strip():
        return []
    if isinstance(limit, bool) or not isinstance(limit, int) or limit < 1:
        raise ValueError("Shortlist limit must be a positive integer.")

    state_key = state.strip().casefold()
    district_key = district.strip().casefold()
    dataset_season = SEASON_TO_DATASET_SEASON[season].casefold()
    index = _yield_index()
    district_years = sorted(
        {
            year
            for (record_state, record_district, record_season, _crop), years in index.items()
            if (
                record_state == state_key
                and record_district == district_key
                and record_season == dataset_season
            )
            for year in years
        },
        key=_year_key,
    )
    selected_years = set(district_years[-5:])
    if not selected_years:
        return []

    shortlist: list[dict[str, Any]] = []
    for (record_state, record_district, record_season, crop), yields_by_year in index.items():
        if (
            record_state != state_key
            or record_district != district_key
            or record_season != dataset_season
        ):
            continue
        observed_years = sorted(
            set(yields_by_year).intersection(selected_years),
            key=_year_key,
        )
        if len(observed_years) < MINIMUM_YIELD_YEARS:
            continue
        yearly_yields = [
            mean(yields_by_year[year])
            for year in observed_years
        ]
        normalized_crop = _canonical_crop(crop) or _normalize(crop)
        if normalized_crop.startswith("other"):
            continue
        shortlist.append({
            "crop": normalized_crop,
            "crop_name": _display_crop_name(normalized_crop),
            "value_tonnes_per_hectare": round(median(yearly_yields), 3),
            "observed_years": observed_years,
            "years_reported": len(observed_years),
            "latest_year": observed_years[-1],
            "source": "DES/APY district crop-production dataset",
            "method": (
                "median of annual district yields within the latest five "
                "available district crop-years"
            ),
            "limitation": (
                "Historical district median, not a farm-specific yield prediction "
                "or proof that the crop suits this field."
            ),
        })

    shortlist.sort(key=lambda item: item["crop_name"].casefold())
    shortlist.sort(
        key=lambda item: (
            item["value_tonnes_per_hectare"],
            item["years_reported"],
            _year_key(item["latest_year"]),
        ),
        reverse=True,
    )
    return shortlist[:limit]


def _normalize(value: str) -> str:
    return "".join(character for character in value.casefold() if character.isalnum())


def _canonical_crop(crop_name: str) -> str | None:
    normalized = _normalize(crop_name)
    for model_crop, aliases in CROP_ALIASES.items():
        if normalized == _normalize(model_crop) or normalized in {
            _normalize(alias) for alias in aliases
        }:
            return model_crop
    return None


def _year_key(year: str) -> tuple[int, str]:
    try:
        return int(year[:4]), year
    except ValueError:
        return 0, year


def _display_crop_name(crop: str) -> str:
    names = {
        "blackgram": "Black gram",
        "chickpea": "Chickpea",
        "kidneybeans": "Kidney beans",
        "mothbeans": "Moth bean",
        "mungbean": "Mung bean",
        "pigeonpeas": "Pigeon pea",
        "soyabean": "Soybean",
        "arhar/tur": "Pigeon pea (arhar/tur)",
    }
    return names.get(crop, crop.title())
