from __future__ import annotations

import io
from copy import deepcopy

import pytest
from PIL import Image
from pytesseract.pytesseract import TesseractNotFoundError
from pydantic import ValidationError

from python import preprocess
from python.models import AnalysisResponse, apply_corrections, format_export


def png_bytes(width: int = 120, height: int = 80) -> bytes:
    image = Image.new("RGB", (width, height), color="white")
    buffer = io.BytesIO()
    image.save(buffer, format="PNG")
    return buffer.getvalue()


def empty_ocr(*_args, **_kwargs):
    return {
        "text": [""],
        "conf": ["-1"],
        "left": [0],
        "top": [0],
        "width": [0],
        "height": [0],
    }


def valid_analysis() -> dict:
    return {
        "schema_version": "1.0",
        "diagram": {
            "title": "Heart",
            "type": "Scientific Illustration",
            "overview": "A diagram of the heart.",
            "image": {"width": 200, "height": 100, "format": "png"},
        },
        "labels": [
            {
                "id": "label_1",
                "text": "Left Ventricle",
                "bounding_box": {"x": 1, "y": 2, "width": 40, "height": 10},
                "ocr_confidence": 96.0,
            },
            {
                "id": "label_2",
                "text": "Aorta",
                "bounding_box": {"x": 50, "y": 1, "width": 25, "height": 10},
                "ocr_confidence": 91.0,
            },
        ],
        "components": [
            {
                "id": "left_ventricle",
                "name": "Left Ventricle",
                "description": "A chamber.",
                "position": {"description": "Approximate: lower right"},
                "label_ids": ["label_1"],
                "ai_confidence": None,
                "needs_review": True,
            },
            {
                "id": "aorta",
                "name": "Aorta",
                "description": "An artery.",
                "position": {"description": "Approximate: upper region"},
                "label_ids": ["label_2"],
                "ai_confidence": None,
                "needs_review": True,
            },
        ],
        "connections": [
            {
                "id": "connection_1",
                "from": "left_ventricle",
                "to": "aorta",
                "relationship": "Blood flows from the left ventricle into the aorta.",
                "direction": "left_ventricle_to_aorta",
                "needs_review": True,
            }
        ],
        "warnings": ["Review AI estimates."],
    }


def test_valid_image_without_text_returns_normal_ocr_only_response(monkeypatch):
    monkeypatch.setattr(preprocess, "_ocr", empty_ocr)

    result = preprocess.analyze_bytes(png_bytes())

    assert result.schema_version == "1.0"
    assert result.labels == []
    assert result.components == []
    assert result.connections == []
    assert result.diagram.title == "Unclear"
    assert result.diagram.type == "Unclear"
    assert result.diagram.overview == "Description not available"
    assert result.diagram.image.format == "png"
    assert any("No readable text" in warning for warning in result.warnings)
    assert any("OCR labels only" in warning for warning in result.warnings)


def test_upload_byte_and_pixel_limits_are_enforced(monkeypatch):
    content = png_bytes()
    monkeypatch.setenv("MAX_UPLOAD_BYTES", str(len(content) - 1))

    with pytest.raises(preprocess.WorkerError) as byte_error:
        preprocess.analyze_bytes(content)
    assert byte_error.value.code == "file_too_large"
    assert byte_error.value.status == 413

    monkeypatch.setenv("MAX_UPLOAD_BYTES", str(len(content) + 1))
    monkeypatch.setenv("MAX_IMAGE_PIXELS", "100")
    with pytest.raises(preprocess.WorkerError) as dimension_error:
        preprocess.analyze_bytes(content)
    assert dimension_error.value.code == "image_too_large"
    assert dimension_error.value.status == 413


def test_missing_tesseract_is_an_explicit_service_error(monkeypatch):
    def missing_engine(*_args, **_kwargs):
        raise TesseractNotFoundError()

    monkeypatch.setattr(preprocess, "_ocr", missing_engine)

    with pytest.raises(preprocess.WorkerError) as error:
        preprocess.analyze_bytes(png_bytes())

    assert error.value.code == "ocr_unavailable"
    assert error.value.status == 503
    assert "temporarily unavailable" in error.value.message


def test_ocr_labels_are_sorted_and_not_misrepresented_as_components(monkeypatch):
    def fake_ocr(*_args, **_kwargs):
        return {
            "text": ["Right", "Top", "Left"],
            "conf": ["95", "92", "90"],
            "left": [72, 30, 10],
            "top": [40, 8, 40],
            "width": [30, 25, 28],
            "height": [12, 12, 12],
            "page_num": [1, 1, 1],
            "block_num": [1, 1, 1],
            "par_num": [1, 1, 1],
            "line_num": [2, 1, 2],
        }

    monkeypatch.setattr(preprocess, "_ocr", fake_ocr)
    result = preprocess.analyze_bytes(png_bytes())

    assert [label.text for label in result.labels] == ["Top", "Left", "Right"]
    assert [label.id for label in result.labels] == ["label_1", "label_2", "label_3"]
    assert result.labels[0].bounding_box.y == 8
    assert result.labels[1].bounding_box.x == 10
    assert result.components == []
    assert result.connections == []


def test_adaptive_sparse_text_pass_is_selected_without_dropping_low_confidence(
    monkeypatch,
):
    calls = []
    monkeypatch.setenv("OCR_TIMEOUT_SECONDS", "15")
    monkeypatch.setenv("WORKER_TIMEOUT_MS", "12000")

    def fake_ocr(_data, _language, timeout, *, page_segmentation_mode=6):
        calls.append((page_segmentation_mode, timeout))
        if page_segmentation_mode == 11:
            return {
                "text": ["Clear", "Faint"],
                "conf": ["92", "28"],
                "left": [16, 28],
                "top": [12, 64],
                "width": [56, 48],
                "height": [20, 22],
                "page_num": [1, 1],
                "block_num": [1, 1],
                "par_num": [1, 1],
                "line_num": [1, 2],
            }
        return empty_ocr()

    monkeypatch.setattr(preprocess, "_ocr", fake_ocr)

    result = preprocess.analyze_bytes(png_bytes())

    assert [mode for mode, _timeout in calls] == [6, 6, 11]
    assert all(timeout <= 3 for _mode, timeout in calls)
    assert [label.text for label in result.labels] == ["Clear", "Faint"]
    assert [label.ocr_confidence for label in result.labels] == [92, 28]
    assert result.labels[1].bounding_box.x == 14
    assert result.labels[1].bounding_box.y == 32
    assert result.labels[1].bounding_box.width == 24
    assert result.labels[1].bounding_box.height == 11
    assert any('"Faint" (label_2, 28%)' in warning for warning in result.warnings)


@pytest.mark.parametrize(
    ("exception_type", "message", "warning_text"),
    [
        (RuntimeError, "Tesseract timeout", "adaptive OCR pass timed out"),
        (OSError, "Tesseract failed", "adaptive OCR pass failed"),
    ],
)
def test_adaptive_ocr_failure_preserves_earlier_results_and_warns(
    monkeypatch, exception_type, message, warning_text
):
    def fake_ocr(_data, _language, _timeout, *, page_segmentation_mode=6):
        if page_segmentation_mode == 11:
            raise exception_type(message)
        return {
            "text": ["Earlier"],
            "conf": ["88"],
            "left": [8],
            "top": [6],
            "width": [28],
            "height": [10],
            "page_num": [1],
            "block_num": [1],
            "par_num": [1],
            "line_num": [1],
        }

    monkeypatch.setattr(preprocess, "_ocr", fake_ocr)

    result = preprocess.analyze_bytes(png_bytes())

    assert [label.text for label in result.labels] == ["Earlier"]
    assert any(warning_text in warning for warning in result.warnings)
    assert any("results from earlier OCR passes were retained" in warning for warning in result.warnings)


def test_ocr_warning_threshold_keeps_labels_and_only_warns_below_70(monkeypatch):
    monkeypatch.setenv("OCR_CONFIDENCE_THRESHOLD", "40")
    monkeypatch.setenv("OCR_LOW_CONFIDENCE_WARNING_THRESHOLD", "70")

    def fake_ocr(*_args, **_kwargs):
        return {
            "text": ["Below", "Equal", "Above"],
            "conf": ["69", "70", "71"],
            "left": [10, 10, 10],
            "top": [5, 25, 45],
            "width": [30, 30, 30],
            "height": [12, 12, 12],
            "page_num": [1, 1, 1],
            "block_num": [1, 1, 1],
            "par_num": [1, 1, 1],
            "line_num": [1, 2, 3],
        }

    monkeypatch.setattr(preprocess, "_ocr", fake_ocr)
    result = preprocess.analyze_bytes(png_bytes())

    assert [label.text for label in result.labels] == ["Below", "Equal", "Above"]
    assert [label.ocr_confidence for label in result.labels] == [69, 70, 71]
    confidence_warnings = [
        warning for warning in result.warnings if "confidence warning threshold" in warning
    ]
    assert len(confidence_warnings) == 1
    assert '"Below" (label_1, 69%)' in confidence_warnings[0]
    assert "Equal" not in confidence_warnings[0]
    assert "Above" not in confidence_warnings[0]


@pytest.mark.parametrize("confidence_data", [None, [None]], ids=["missing", "null"])
def test_missing_ocr_confidence_preserves_label_and_exports_clear_warning(
    monkeypatch, confidence_data
):
    def fake_ocr(*_args, **_kwargs):
        data = {
            "text": ["Unrated"],
            "left": [12],
            "top": [10],
            "width": [45],
            "height": [14],
            "page_num": [1],
            "block_num": [1],
            "par_num": [1],
            "line_num": [1],
        }
        if confidence_data is not None:
            data["conf"] = confidence_data
        return data

    monkeypatch.setattr(preprocess, "_ocr", fake_ocr)
    result = preprocess.analyze_bytes(png_bytes())
    exported = format_export(result.model_dump(mode="json", by_alias=True))

    assert len(result.labels) == 1
    assert result.labels[0].text == "Unrated"
    assert result.labels[0].ocr_confidence is None
    assert any(
        'OCR confidence is unavailable for these labels; review them manually: '
        '"Unrated" (label_1).'
        in warning
        for warning in result.warnings
    )
    assert '"Unrated" (label_1)' in exported
    assert "confidence is unavailable" in exported


def test_schema_checks_component_and_connection_references():
    response = valid_analysis()
    assert AnalysisResponse.model_validate(response).schema_version == "1.0"

    response["components"][0]["label_ids"] = ["missing_label"]
    with pytest.raises(ValidationError, match="unknown label"):
        AnalysisResponse.model_validate(response)

    response = valid_analysis()
    response["connections"][0]["to"] = "missing_component"
    with pytest.raises(ValidationError, match="unknown to reference"):
        AnalysisResponse.model_validate(response)


def test_schema_rejects_non_reviewed_ai_estimates():
    response = valid_analysis()
    response["components"][0]["needs_review"] = False

    with pytest.raises(ValidationError):
        AnalysisResponse.model_validate(response)


def test_corrections_preserve_originals_and_add_unrated_manual_label_and_connection():
    original = valid_analysis()
    before = deepcopy(original)
    corrected = apply_corrections(
        original,
        {
            "labels": [
                {
                    "source_label_id": "label_1",
                    "text": "Corrected ventricle label",
                    "component_id": "left_ventricle",
                }
            ],
            "components": [
                {
                    "id": "aorta",
                    "name": "Aortic artery",
                    "description": "A corrected user-supplied description.",
                },
                {
                    "name": "Vena cava",
                    "description": "A manually supplied component.",
                    "position_description": "Approximate: upper region",
                    "label_ids": [],
                },
            ],
            "connections": [
                {
                    "from": "manual_component_1",
                    "to": "left_ventricle",
                    "relationship": "User-supplied relationship.",
                }
            ],
        },
    )

    assert original == before
    assert corrected["schema_version"] == "1.0"
    assert corrected["labels"][:2] == before["labels"]
    manual_label = corrected["labels"][2]
    assert manual_label["id"] == "manual_label_1"
    assert manual_label["text"] == "Corrected ventricle label"
    assert manual_label["ocr_confidence"] is None
    assert manual_label["bounding_box"] == before["labels"][0]["bounding_box"]
    ventricle = corrected["components"][0]
    assert manual_label["id"] in ventricle["label_ids"]
    assert ventricle["needs_review"] is True
    aorta = corrected["components"][1]
    assert aorta["name"] == "Aortic artery"
    assert aorta["description"] == "A corrected user-supplied description."
    assert aorta["ai_confidence"] is None
    assert aorta["needs_review"] is True
    manual_component = corrected["components"][2]
    assert manual_component["id"] == "manual_component_1"
    assert manual_component["name"] == "Vena cava"
    assert manual_component["ai_confidence"] is None
    assert manual_component["needs_review"] is True
    manual_connection = corrected["connections"][1]
    assert manual_connection == {
        "id": "manual_connection_1",
        "from": "manual_component_1",
        "to": "left_ventricle",
        "relationship": "User-supplied relationship.",
        "direction": "manual_component_1_to_left_ventricle",
        "needs_review": True,
    }
    assert any("original OCR labels were preserved" in warning for warning in corrected["warnings"])
    assert any("not independently verified" in warning for warning in corrected["warnings"])
    AnalysisResponse.model_validate(corrected)

    exported = format_export(corrected)
    assert "Corrected ventricle label" in exported
    assert "User-supplied relationship." in exported
    assert "Human-supplied connections" in exported


def test_ocr_only_analysis_can_receive_user_supplied_components_and_connections():
    source = valid_analysis()
    source["labels"] = []
    source["components"] = []
    source["connections"] = []
    corrected = apply_corrections(
        source,
        {
            "components": [
                {
                    "name": "Part A",
                    "description": "Manually described part A.",
                    "position_description": "Approximate: left side",
                },
                {
                    "name": "Part B",
                    "description": "Manually described part B.",
                    "position_description": "Approximate: right side",
                },
            ],
            "connections": [
                {
                    "from": "manual_component_1",
                    "to": "manual_component_2",
                    "relationship": "Human-supplied directed relationship.",
                }
            ],
        },
    )

    assert corrected["labels"] == []
    assert [component["id"] for component in corrected["components"]] == [
        "manual_component_1",
        "manual_component_2",
    ]
    assert corrected["connections"][0]["from"] == "manual_component_1"
    assert corrected["connections"][0]["to"] == "manual_component_2"
    assert all(component["needs_review"] for component in corrected["components"])
    AnalysisResponse.model_validate(corrected)


@pytest.mark.parametrize(
    "corrections",
    [
        {"labels": [{"source_label_id": "missing", "text": "Corrected"}]},
        {"components": [{"id": "missing", "name": "Unknown"}]},
        {
            "components": [
                {
                    "name": "Invalid part",
                    "description": "References a missing label.",
                    "position_description": "Unknown",
                    "label_ids": ["missing"],
                }
            ]
        },
        {"connections": [{"from": "left_ventricle", "to": "missing", "relationship": "Unknown"}]},
    ],
)
def test_corrections_reject_invalid_references(corrections):
    with pytest.raises(ValueError):
        apply_corrections(valid_analysis(), corrections)


def test_worker_correct_action_returns_schema_and_rejects_invalid_references():
    source = valid_analysis()
    result = preprocess.handle_request(
        {
            "action": "correct",
            "analysis": source,
            "corrections": {
                "connections": [
                    {
                        "from": "left_ventricle",
                        "to": "aorta",
                        "relationship": "Human-supplied connection.",
                    }
                ]
            },
        }
    )
    assert result["data"]["connections"][-1]["needs_review"] is True
    assert source["connections"] == valid_analysis()["connections"]

    with pytest.raises(preprocess.WorkerError) as error:
        preprocess.handle_request(
            {
                "action": "correct",
                "analysis": source,
                "corrections": {
                    "connections": [
                        {
                            "from": "left_ventricle",
                            "to": "missing",
                            "relationship": "Invalid connection.",
                        }
                    ]
                },
            }
        )
    assert error.value.code == "invalid_correction"


def test_export_preserves_utf8_positions_order_relationships_and_warnings():
    exported = format_export(valid_analysis())

    assert exported.index("Title:") < exported.index("Diagram type:")
    assert exported.index("Diagram type:") < exported.index("Overview:")
    assert exported.index("Overview:") < exported.index("Recognized text labels:")
    assert exported.index("Recognized text labels:") < exported.index("Components:")
    assert exported.index('The recognized label is "Left Ventricle"') < exported.index(
        'The recognized label is "Aorta"'
    )
    assert exported.index("1. Left Ventricle") < exported.index("2. Aorta")
    assert "text bounding box is x=1, y=2, width=40, height=10 pixels." in exported
    assert "Approximate position: lower right." in exported
    assert "Blood flows from the left ventricle into the aorta." in exported
    assert "Review AI estimates." in exported
    assert "OCR boxes locate text, not component boundaries." in exported


def test_export_groups_all_ocr_labels_by_configured_confidence_threshold(monkeypatch):
    monkeypatch.setenv("OCR_LOW_CONFIDENCE_WARNING_THRESHOLD", "70")
    response = valid_analysis()
    response["labels"] = [
        {
            "id": "label_below",
            "text": "Below",
            "bounding_box": {"x": 1, "y": 2, "width": 10, "height": 5},
            "ocr_confidence": 69,
        },
        {
            "id": "label_equal",
            "text": "Equal",
            "bounding_box": {"x": 11, "y": 12, "width": 20, "height": 6},
            "ocr_confidence": 70,
        },
        {
            "id": "label_above",
            "text": "Above",
            "bounding_box": {"x": 31, "y": 22, "width": 30, "height": 7},
            "ocr_confidence": 71,
        },
        {
            "id": "label_unrated",
            "text": "Unrated",
            "bounding_box": {"x": 61, "y": 32, "width": 40, "height": 8},
            "ocr_confidence": None,
        },
    ]
    for component in response["components"]:
        component["label_ids"] = []
    response["warnings"] = ["Keep this existing warning."]

    exported = format_export(response)

    higher_heading = "Higher-confidence readings (at or above 70%):"
    lower_heading = "Lower-confidence or unrated readings (below 70% or unavailable):"
    assert exported.index(higher_heading) < exported.index(lower_heading)
    assert exported.index('"Equal"') < exported.index('"Above"')
    assert exported.index('"Below"') < exported.index('"Unrated"')
    for text in ("Below", "Equal", "Above", "Unrated"):
        assert exported.count(f'The recognized label is "{text}"') == 1
    for detail in (
        "OCR confidence is 69%; its text bounding box is x=1, y=2, width=10, height=5 pixels.",
        "OCR confidence is 70%; its text bounding box is x=11, y=12, width=20, height=6 pixels.",
        "OCR confidence is 71%; its text bounding box is x=31, y=22, width=30, height=7 pixels.",
        "OCR confidence is not available; its text bounding box is x=61, y=32, width=40, height=8 pixels.",
        "OCR confidence is a heuristic and does not guarantee that a label is correct.",
        "Keep this existing warning.",
        "Blood flows from the left ventricle into the aorta.",
    ):
        assert detail in exported


def test_export_includes_unlabelled_ai_analysis_and_its_warnings():
    response = valid_analysis()
    response["labels"] = []
    for component in response["components"]:
        component["label_ids"] = []
    response["warnings"] = [
        "No readable text was detected.",
        "AI-generated descriptions and approximate positions are estimates and need review.",
    ]

    exported = format_export(response)

    assert "No readable text labels were identified." in exported
    assert "1. Left Ventricle" in exported
    assert "Approximate position: lower right." in exported
    assert "Blood flows from the left ventricle into the aorta." in exported
    assert "No readable text was detected." in exported
    assert "AI-generated descriptions and approximate positions are estimates and need review." in exported


def test_export_preserves_warning_when_unverified_connections_are_omitted():
    response = valid_analysis()
    response["connections"] = []
    warning = "AI-generated connections were omitted because they are unverified."
    response["warnings"].append(warning)

    exported = format_export(response)

    assert "No relationship descriptions are available in this analysis." in exported
    assert "No relationships were identified." not in exported
    assert warning in exported
    assert "Blood flows from the left ventricle into the aorta." not in exported


def test_worker_export_rejects_incompatible_legacy_shape():
    with pytest.raises(preprocess.WorkerError) as error:
        preprocess.handle_request(
            {
                "action": "export",
                "analysis": {
                    "schema_version": "1.0",
                    "diagram": {"diagram_type": "legacy"},
                },
            }
        )

    assert error.value.code == "invalid_diagram"


def test_worker_validate_returns_canonical_schema():
    result = preprocess.handle_request(
        {"action": "validate", "analysis": valid_analysis()}
    )

    assert result["data"]["diagram"]["type"] == "Scientific Illustration"
    assert result["data"]["connections"][0]["from"] == "left_ventricle"
