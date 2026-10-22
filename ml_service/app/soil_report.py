import io
import os
import re
from pathlib import Path
from typing import NamedTuple

import fitz
import pytesseract
from PIL import Image
from pytesseract import TesseractNotFoundError


class ExtractedSoilValues(NamedTuple):
    nitrogen: float | None
    phosphorus: float | None
    potassium: float | None
    ph: float | None
    missing: list[str]

MAX_IMAGE_PIXELS = 20_000_000

LABEL_PATTERNS = {
    "nitrogen": re.compile(
        r"\b(?:available\s+)?nitrogen\b|\bN\s*(?:\(|:|=)",
        re.IGNORECASE,
    ),
    "phosphorus": re.compile(
        r"\bphosph(?:orus|orous)\b|\bP\s*(?:\(|:|=)",
        re.IGNORECASE,
    ),
    "potassium": re.compile(
        r"\bpotassium\b|\bK\s*(?:\(|:|=)",
        re.IGNORECASE,
    ),
    "ph": re.compile(r"\bsoil\s+pH\b|\bpH\b", re.IGNORECASE),
}
NUMBER_PATTERN = re.compile(r"[-+]?\d+(?:\.\d+)?")


def parse_soil_values(text: str) -> ExtractedSoilValues:
    lines = text.splitlines()
    matches: dict[str, list[float]] = {label: [] for label in LABEL_PATTERNS}

    def labels_in(line: str) -> list[tuple[int, int, str]]:
        found = [
            (match.start(), match.end(), label)
            for label, pattern in LABEL_PATTERNS.items()
            for match in pattern.finditer(line)
        ]
        return sorted(found)

    def numbers_in(line: str) -> list[float]:
        return [float(match.group()) for match in NUMBER_PATTERN.finditer(line)]

    index = 0
    while index < len(lines):
        line_labels = labels_in(lines[index])
        line_numbers = numbers_in(lines[index])

        if line_labels and not line_numbers and all(
            not matches[label] for _, _, label in line_labels
        ):
            label_group = [item[2] for item in line_labels]
            next_index = index + 1
            while (
                next_index < len(lines)
                and labels_in(lines[next_index])
                and not numbers_in(lines[next_index])
            ):
                next_labels = labels_in(lines[next_index])
                if any(matches[label] for _, _, label in next_labels):
                    break
                label_group.extend(item[2] for item in next_labels)
                next_index += 1

            while next_index < len(lines) and not lines[next_index].strip():
                next_index += 1
            if next_index < len(lines) and not labels_in(lines[next_index]):
                row_numbers = numbers_in(lines[next_index])
                if len(row_numbers) == len(label_group):
                    for label, value in zip(label_group, row_numbers, strict=True):
                        matches[label].append(value)
                    index = next_index + 1
                    continue

        if line_labels:
            for label_index, (_, end, label) in enumerate(line_labels):
                segment_end = (
                    line_labels[label_index + 1][0]
                    if label_index + 1 < len(line_labels)
                    else len(lines[index])
                )
                segment_numbers = numbers_in(lines[index][end:segment_end])
                if len(segment_numbers) == 1:
                    matches[label].append(segment_numbers[0])

            if len(line_labels) == 1 and not line_numbers:
                next_index = index + 1
                while next_index < len(lines) and not lines[next_index].strip():
                    next_index += 1
                if next_index < len(lines) and not labels_in(lines[next_index]):
                    next_numbers = numbers_in(lines[next_index])
                    if len(next_numbers) == 1:
                        matches[line_labels[0][2]].append(next_numbers[0])

        index += 1

    values = {
        label: next(iter(set(found))) if len(set(found)) == 1 else None
        for label, found in matches.items()
    }

    missing = [label for label, value in values.items() if value is None]
    return ExtractedSoilValues(
        nitrogen=values["nitrogen"],
        phosphorus=values["phosphorus"],
        potassium=values["potassium"],
        ph=values["ph"],
        missing=missing,
    )


def read_report_text(content: bytes, content_type: str) -> str:
    if content_type == "application/pdf":
        document = fitz.open(stream=content, filetype="pdf")
        if len(document) > 10:
            raise ValueError("Use a soil report of 10 pages or fewer.")
        text = "\n".join(page.get_text() for page in document)
        if text.strip():
            return text

        pages = []
        for page in document:
            scale = 200 / 72
            if page.rect.width * page.rect.height * scale * scale > MAX_IMAGE_PIXELS:
                raise ValueError("The soil report page is too large to process.")
            pages.append(
                Image.open(io.BytesIO(page.get_pixmap(dpi=200).tobytes("png")))
            )
        return "\n".join(_image_text(page) for page in pages)

    if content_type in {"image/jpeg", "image/png"}:
        image = Image.open(io.BytesIO(content))
        if image.width * image.height > MAX_IMAGE_PIXELS:
            raise ValueError("The soil report image is too large to process.")
        return _image_text(image)

    raise ValueError("Choose a PDF, JPG, or PNG soil report.")


def _image_text(image: Image.Image) -> str:
    configured_command = os.getenv("TESSERACT_CMD")
    if configured_command:
        pytesseract.pytesseract.tesseract_cmd = configured_command
    elif os.name == "nt":
        windows_install = (
            Path(os.environ.get("ProgramFiles", r"C:\Program Files"))
            / "Tesseract-OCR"
            / "tesseract.exe"
        )
        if windows_install.is_file():
            pytesseract.pytesseract.tesseract_cmd = str(windows_install)

    try:
        return pytesseract.image_to_string(image)
    except TesseractNotFoundError as error:
        raise RuntimeError(
            "This appears to be a scanned report. Install Tesseract OCR on the "
            "API server and ensure it is available on PATH, then upload the "
            "report again."
        ) from error
    except pytesseract.TesseractError as error:
        raise RuntimeError(
            "OCR could not read this report. Check the scan quality and try again. "
            "You can enter the soil values manually."
        ) from error
