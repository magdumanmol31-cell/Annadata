import json

from app.model import MODEL_PATH, evaluate_model, save_model_artifact


def main() -> None:
    result = evaluate_model()
    save_model_artifact()
    report_path = MODEL_PATH.with_name("evaluation_report.json")
    report_path.write_text(json.dumps(result, indent=2) + "\n", encoding="utf-8")
    print(f"Dataset rows: {result['rows']}")
    print(f"Crop classes: {result['classes']}")
    print(f"Features: {', '.join(result['features'])}")
    print(f"Evaluation: {result['evaluation_method']}")
    print(
        f"Rows: {result['training_rows']} train / {result['test_rows']} test; "
        f"overlapping feature groups: {result['overlapping_feature_groups']}"
    )
    print(
        "Metrics: "
        f"accuracy {result['accuracy']:.3f}, "
        f"macro precision {result['macro_precision']:.3f}, "
        f"macro recall {result['macro_recall']:.3f}, "
        f"macro F1 {result['macro_f1']:.3f}"
    )
    print(f"Saved model artifact: {MODEL_PATH}")
    print(f"Saved evaluation report: {report_path}")


if __name__ == "__main__":
    main()
