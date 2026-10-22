import fitz
import pytest
from PIL import Image

import app.soil_report as soil_report
from app.soil_report import parse_soil_values, read_report_text


def test_extracts_explicit_soil_values() -> None:
    result = parse_soil_values(
        "Nitrogen: 90 kg/ha\n"
        "Phosphorus: 42 kg/ha\n"
        "Potassium: 43 kg/ha\n"
        "Soil pH: 6.5\n"
    )

    assert result.nitrogen == 90
    assert result.phosphorus == 42
    assert result.potassium == 43
    assert result.ph == 6.5
    assert result.missing == []


def test_does_not_guess_when_a_value_is_missing_or_ambiguous() -> None:
    result = parse_soil_values(
        "Nitrogen: 90 kg/ha\nNitrogen: 91 kg/ha\n"
        "Potassium: 43 kg/ha\nSoil pH: 6.5\n"
    )

    assert result.nitrogen is None
    assert result.phosphorus is None
    assert result.potassium == 43
    assert result.missing == ["nitrogen", "phosphorus"]


def test_extracts_values_from_a_table_with_headers_and_value_row() -> None:
    result = parse_soil_values(
        "Available N (kg/ha) P (kg/ha) K (kg/ha) Soil pH\n"
        "90 42 43 6.5\n"
    )

    assert result.nitrogen == 90
    assert result.phosphorus == 42
    assert result.potassium == 43
    assert result.ph == 6.5
    assert result.missing == []


def test_extracts_labeled_values_on_the_following_line() -> None:
    result = parse_soil_values(
        "Available Nitrogen (kg/ha)\n90\n"
        "Available Phosphorus (kg/ha)\n42\n"
        "Available Potassium (kg/ha)\n43\n"
        "Soil pH\n6.5\n"
    )

    assert result.nitrogen == 90
    assert result.phosphorus == 42
    assert result.potassium == 43
    assert result.ph == 6.5


def test_nutrient_names_in_advice_do_not_make_extracted_values_ambiguous() -> None:
    result = parse_soil_values(
        "Available Nitrogen (N)\n210 kg/ha\nLow\n"
        "Available Phosphorus (P)\n14 kg/ha\nLow to Medium\n"
        "Available Potassium (K)\n340 kg/ha\nHigh\n"
        "Macro-Nutrients: Apply split doses of Nitrogen (Urea).\n"
        "address sulfur deficiency and reduce Potassium (MOP) dosage.\n"
        "Apply 10 kg/acre of Zinc Sulfate and spray 0.5% Ferrous Sulfate.\n"
        "Soil pH\n7.9\n"
    )

    assert result.nitrogen == 210
    assert result.phosphorus == 14
    assert result.potassium == 340
    assert result.ph == 7.9
    assert result.missing == []


def test_reads_text_based_pdf_without_needing_ocr() -> None:
    document = fitz.open()
    page = document.new_page()
    page.insert_text((72, 72), "Nitrogen: 90\nPhosphorus: 42\nPotassium: 43\nSoil pH: 6.5")

    text = read_report_text(document.tobytes(), "application/pdf")
    values = parse_soil_values(text)

    assert values.nitrogen == 90
    assert values.phosphorus == 42
    assert values.potassium == 43
    assert values.ph == 6.5


def test_scanned_report_explains_missing_tesseract(monkeypatch) -> None:
    def missing_tesseract(*_args, **_kwargs):
        raise soil_report.TesseractNotFoundError()

    monkeypatch.setattr(soil_report.pytesseract, "image_to_string", missing_tesseract)

    with pytest.raises(RuntimeError, match="Install Tesseract OCR"):
        soil_report._image_text(Image.new("RGB", (10, 10)))
