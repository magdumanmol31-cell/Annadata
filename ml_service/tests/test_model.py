import joblib
import pytest

from app.model import (
    FEATURES,
    FEATURE_SCHEMA_VERSION,
    evaluate_model,
    load_dataset,
    load_model,
    prepare_feature_row,
    rank_crop_candidates,
    save_model_artifact,
)


def test_model_trains_on_public_dataset_and_returns_crop_labels() -> None:
    features, labels = load_dataset()
    model = load_model()

    assert len(features) == 2200
    assert len(set(labels)) == 22
    assert model.predict_proba([features[0]]).shape == (1, 22)


def test_loaded_model_is_reused() -> None:
    assert load_model() is load_model()


def test_classifier_ranks_all_supported_crop_candidates() -> None:
    features = load_dataset()[0]
    candidates = rank_crop_candidates(dict(zip(FEATURES, features[0], strict=True)))

    assert len(candidates) == 22
    assert candidates[0]["model_probability"] >= candidates[-1]["model_probability"]
    assert sum(candidate["model_probability"] for candidate in candidates) == pytest.approx(1)


def test_training_and_inference_use_one_ordered_feature_preparation() -> None:
    values = dict(zip(FEATURES, [90, 42, 43, 20, 82, 6.5, 203], strict=True))

    assert prepare_feature_row(values) == [90, 42, 43, 20, 82, 6.5, 203]
    with pytest.raises(ValueError, match="Missing required"):
        prepare_feature_row({"N": 90})


def test_evaluation_reports_classification_metrics() -> None:
    result = evaluate_model()

    assert result["rows"] == 2200
    assert result["features"] == list(FEATURES)
    assert result["feature_schema_version"] == FEATURE_SCHEMA_VERSION
    assert result["evaluation_method"] == (
        "stratified group 80/20 holdout grouped by exact feature vector"
    )
    assert result["overlapping_feature_groups"] == 0
    assert result["training_rows"] + result["test_rows"] == result["rows"]
    assert 0 <= result["accuracy"] <= 1
    assert 0 <= result["macro_f1"] <= 1


def test_training_script_saves_reusable_model_artifact(tmp_path) -> None:
    artifact_path = tmp_path / "crop_suitability.joblib"
    save_model_artifact(artifact_path)

    artifact = joblib.load(artifact_path)
    assert artifact["features"] == FEATURES
    assert artifact["schema_version"] == FEATURE_SCHEMA_VERSION
    assert artifact["model"].predict_proba([[90, 42, 43, 20, 82, 6.5, 203]]).shape == (1, 22)
