from app.crop_history import crop_has_district_history, get_district_crop_history


def test_returns_recent_pune_kharif_history_from_dataset() -> None:
    history = get_district_crop_history("Maharashtra", "Pune", "Kharif")

    assert history["dataset_season"] == "Kharif"
    assert history["years"] == [
        "2018-2019",
        "2019-2020",
        "2020-2021",
        "2021-2022",
        "2022-2023",
    ]
    assert any(crop["crop"] == "Rice" for crop in history["crops"])
    assert any(crop["crop"] == "Soyabean" for crop in history["crops"])


def test_maps_common_crop_names_for_context_matching() -> None:
    history = [
        "Arhar/Tur",
        "Moong(Green Gram)",
    ]

    assert crop_has_district_history("pigeonpeas", history)
    assert crop_has_district_history("mungbean", history)
    assert not crop_has_district_history("rice", history)


def test_reports_empty_history_for_unmatched_district() -> None:
    history = get_district_crop_history("Maharashtra", "Unknown district", "Rabi")

    assert history["years"] == []
    assert history["crops"] == []
