import csv
import gzip
from functools import lru_cache
from pathlib import Path
from typing import Any

DATASET_PATH = (
    Path(__file__).resolve().parents[1]
    / "data"
    / "district_season_crop_production.csv.gz"
)
SEASON_TO_DATASET_SEASON = {
    "Kharif": "Kharif",
    "Rabi": "Rabi",
    "Zaid": "Summer",
}
HISTORY_YEARS = 5
MAX_HISTORY_CROPS = 8


@lru_cache(maxsize=1)
def _crop_years_by_location() -> dict[tuple[str, str, str, str], set[str]]:
    if not DATASET_PATH.is_file():
        raise FileNotFoundError(f"District crop history dataset not found: {DATASET_PATH}")

    with gzip.open(DATASET_PATH, "rt", encoding="utf-8-sig", newline="") as dataset_file:
        reader = csv.DictReader(dataset_file)
        required = {
            "year",
            "state_name",
            "district_name",
            "crop_name",
            "season",
            "production",
        }
        if not reader.fieldnames or not required.issubset(reader.fieldnames):
            raise ValueError("District crop history dataset is missing required columns.")

        crop_years: dict[tuple[str, str, str, str], set[str]] = {}
        for row in reader:
            production_text = row["production"].strip()
            if not production_text:
                continue
            try:
                production = float(production_text)
            except ValueError:
                continue
            if production <= 0:
                continue

            key = (
                row["state_name"].strip().casefold(),
                row["district_name"].strip().casefold(),
                row["season"].strip().casefold(),
                row["crop_name"].strip(),
            )
            crop_years.setdefault(key, set()).add(row["year"].strip())
        return crop_years


def get_district_crop_history(
    state: str,
    district: str,
    season: str,
) -> dict[str, Any]:
    dataset_season = SEASON_TO_DATASET_SEASON[season]
    state_key = state.strip().casefold()
    district_key = district.strip().casefold()
    season_key = dataset_season.casefold()
    records = _crop_years_by_location()

    matching = [
        (crop, years)
        for (record_state, record_district, record_season, crop), years in records.items()
        if (
            record_state == state_key
            and record_district == district_key
            and record_season == season_key
        )
    ]
    available_years = sorted(
        {year for _crop, years in matching for year in years},
        key=_year_sort_key,
    )
    selected_years = set(available_years[-HISTORY_YEARS:])
    crop_rows = [
        {
            "crop": crop,
            "years_reported": len(years & selected_years),
            "latest_year": max(years & selected_years, key=_year_sort_key),
        }
        for crop, years in matching
        if years & selected_years
    ]
    crop_rows.sort(
        key=lambda row: (
            -row["years_reported"],
            _year_sort_key(row["latest_year"]),
            row["crop"].casefold(),
        ),
        reverse=True,
    )

    return {
        "dataset_season": dataset_season,
        "years": sorted(selected_years, key=_year_sort_key),
        "crops": crop_rows[:MAX_HISTORY_CROPS],
        "reported_crops": [row["crop"] for row in crop_rows],
    }


def _year_sort_key(year: str) -> tuple[int, str]:
    try:
        return int(year[:4]), year
    except ValueError:
        return 0, year


def crop_has_district_history(crop: str, history_crops: list[str]) -> bool:
    aliases = {
        "arhar/tur": "pigeonpeas",
        "gram": "chickpea",
        "moong(green gram)": "mungbean",
        "urad": "blackgram",
    }
    normalized_crop = crop.strip().casefold()
    return any(
        aliases.get(item.strip().casefold(), item.strip().casefold())
        == normalized_crop
        for item in history_crops
    )
