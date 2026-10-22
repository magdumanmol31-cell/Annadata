import csv
import math
from functools import lru_cache
from pathlib import Path
from typing import Any, Mapping

import joblib
from sklearn.ensemble import RandomForestClassifier
from sklearn.metrics import accuracy_score, f1_score, precision_score, recall_score
from sklearn.model_selection import StratifiedGroupKFold

DATASET_PATH = Path(__file__).resolve().parents[1] / "data" / "crop_recommendation.csv"
MODEL_PATH = Path(__file__).resolve().parent / "artifacts" / "crop_suitability.joblib"
FEATURES = ("N", "P", "K", "temperature", "humidity", "ph", "rainfall")
FEATURE_SCHEMA_VERSION = "numeric-soil-and-seasonal-climate-v1"


def prepare_feature_row(values: Mapping[str, Any]) -> list[float]:
    missing = [name for name in FEATURES if name not in values]
    if missing:
        raise ValueError(f"Missing required crop model features: {', '.join(missing)}.")
    row: list[float] = []
    for name in FEATURES:
        try:
            value = float(values[name])
        except (TypeError, ValueError) as error:
            raise ValueError(f"Crop model feature {name} must be numeric.") from error
        if not math.isfinite(value):
            raise ValueError(f"Crop model feature {name} must be finite.")
        row.append(value)
    return row


def load_dataset() -> tuple[list[list[float]], list[str]]:
    if not DATASET_PATH.is_file():
        raise FileNotFoundError(f"Crop training dataset not found: {DATASET_PATH}")

    with DATASET_PATH.open(encoding="utf-8", newline="") as dataset_file:
        reader = csv.DictReader(dataset_file)
        if not reader.fieldnames or not set((*FEATURES, "label")).issubset(reader.fieldnames):
            raise ValueError("Crop training dataset is missing required columns.")

        rows = list(reader)

    if not rows:
        raise ValueError("Crop training dataset is empty.")

    features: list[list[float]] = []
    labels: list[str] = []
    for row in rows:
        features.append(prepare_feature_row(row))
        labels.append(row["label"].strip())
    return features, labels


@lru_cache(maxsize=1)
def feature_ranges() -> dict[str, tuple[float, float]]:
    features = load_dataset()[0]
    return {
        name: (
            min(row[index] for row in features),
            max(row[index] for row in features),
        )
        for index, name in enumerate(FEATURES)
    }


def new_classifier() -> RandomForestClassifier:
    return RandomForestClassifier(
        n_estimators=250,
        min_samples_leaf=2,
        class_weight="balanced",
        random_state=42,
        n_jobs=-1,
    )


@lru_cache(maxsize=1)
def load_model() -> RandomForestClassifier:
    if MODEL_PATH.is_file():
        artifact = joblib.load(MODEL_PATH)
        if (
            not isinstance(artifact, dict)
            or artifact.get("features") != FEATURES
            or artifact.get("schema_version") != FEATURE_SCHEMA_VERSION
            or not isinstance(artifact.get("model"), RandomForestClassifier)
        ):
            raise ValueError("Crop suitability model artifact is incompatible.")
        return artifact["model"]

    features, labels = load_dataset()
    model = new_classifier()
    model.fit(features, labels)
    return model


def evaluate_model() -> dict[str, Any]:
    features, labels = load_dataset()
    group_labels: dict[tuple[float, ...], str] = {}
    group_ids_by_vector: dict[tuple[float, ...], int] = {}
    groups: list[int] = []
    for row, label in zip(features, labels, strict=True):
        vector = tuple(row)
        previous_label = group_labels.setdefault(vector, label)
        if previous_label != label:
            raise ValueError(
                "Identical crop feature vectors have conflicting target labels."
            )
        groups.append(group_ids_by_vector.setdefault(vector, len(group_ids_by_vector)))
    splitter = StratifiedGroupKFold(n_splits=5, shuffle=True, random_state=42)
    train_indices, test_indices = next(
        splitter.split(features, labels, groups=groups)
    )
    train_features = [features[index] for index in train_indices]
    test_features = [features[index] for index in test_indices]
    train_labels = [labels[index] for index in train_indices]
    test_labels = [labels[index] for index in test_indices]
    model = new_classifier()
    model.fit(train_features, train_labels)
    predictions = model.predict(test_features)
    train_groups = {groups[index] for index in train_indices}
    test_groups = {groups[index] for index in test_indices}
    return {
        "rows": len(labels),
        "classes": len(set(labels)),
        "features": list(FEATURES),
        "feature_schema_version": FEATURE_SCHEMA_VERSION,
        "evaluation_method": (
            "stratified group 80/20 holdout grouped by exact feature vector"
        ),
        "random_state": 42,
        "training_rows": len(train_labels),
        "test_rows": len(test_labels),
        "overlapping_feature_groups": len(train_groups & test_groups),
        "accuracy": accuracy_score(test_labels, predictions),
        "macro_precision": precision_score(
            test_labels, predictions, average="macro", zero_division=0
        ),
        "macro_recall": recall_score(
            test_labels, predictions, average="macro", zero_division=0
        ),
        "macro_f1": f1_score(
            test_labels, predictions, average="macro", zero_division=0
        ),
    }


def save_model_artifact(path: Path = MODEL_PATH) -> None:
    features, labels = load_dataset()
    model = new_classifier()
    model.fit(features, labels)
    path.parent.mkdir(parents=True, exist_ok=True)
    joblib.dump({
        "features": FEATURES,
        "schema_version": FEATURE_SCHEMA_VERSION,
        "model": model,
    }, path)


def rank_crop_candidates(values: dict[str, float]) -> list[dict[str, Any]]:
    feature_row = prepare_feature_row(values)
    model = load_model()
    scores = model.predict_proba([feature_row])[0]
    return [
        {
            "crop": crop,
            "model_probability": float(score),
            "model_probability_percent": float(score) * 100,
        }
        for crop, score in sorted(
            zip(model.classes_, scores, strict=True),
            key=lambda item: item[1],
            reverse=True,
        )
    ]
