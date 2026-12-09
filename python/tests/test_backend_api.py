from __future__ import annotations

import io
import json
import os
import socket
import subprocess
import time
import urllib.error
import urllib.request
from pathlib import Path

import pytest
from PIL import Image


ROOT = Path(__file__).resolve().parents[2]
BACKEND = ROOT / "backend"


def _free_port() -> int:
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


def _multipart(file_name: str, mime_type: str, content: bytes) -> tuple[bytes, str]:
    boundary = "----chitra-saathi-test-boundary"
    body = (
        f"--{boundary}\r\n"
        f'Content-Disposition: form-data; name="image"; filename="{file_name}"\r\n'
        f"Content-Type: {mime_type}\r\n\r\n"
    ).encode() + content + f"\r\n--{boundary}--\r\n".encode()
    return body, f"multipart/form-data; boundary={boundary}"


def _request(port: int, path: str, body: bytes, content_type: str):
    request = urllib.request.Request(
        f"http://127.0.0.1:{port}{path}",
        data=body,
        headers={"Content-Type": content_type},
        method="POST",
    )
    try:
        with urllib.request.urlopen(request, timeout=10) as response:
            return response.status, response.headers, response.read()
    except urllib.error.HTTPError as error:
        return error.code, error.headers, error.read()


@pytest.fixture(scope="module")
def api_server():
    port = _free_port()
    environment = os.environ.copy()
    environment.update(
        {
            "PORT": str(port),
            "PYTHON_EXECUTABLE": os.environ.get("PYTHON_EXECUTABLE", "python3"),
            "TESSERACT_CMD": "/path/that/does/not/exist/tesseract",
            "MAX_UPLOAD_BYTES": "2048",
            "MAX_IMAGE_PIXELS": "10000",
            "VISION_PROVIDER": "groq",
        }
    )
    environment.pop("VISION_API_KEY", None)
    environment.pop("GEMINI_API_KEY", None)
    environment.pop("GROQ_API_KEY", None)
    process = subprocess.Popen(
        ["node", "server.js"],
        cwd=BACKEND,
        env=environment,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    deadline = time.monotonic() + 10
    while time.monotonic() < deadline:
        if process.poll() is not None:
            pytest.fail("backend server exited before becoming ready")
        try:
            with socket.create_connection(("127.0.0.1", port), timeout=0.2):
                break
        except OSError:
            time.sleep(0.05)
    else:
        process.terminate()
        pytest.fail("backend server did not start")
    yield port
    process.terminate()
    try:
        process.wait(timeout=5)
    except subprocess.TimeoutExpired:
        process.kill()
        process.wait(timeout=5)


def _png(width: int = 40, height: int = 30) -> bytes:
    buffer = io.BytesIO()
    Image.new("RGB", (width, height), "white").save(buffer, format="PNG")
    return buffer.getvalue()


def _valid_analysis() -> dict:
    return {
        "schema_version": "1.0",
        "diagram": {
            "title": "Ciclo del agua",
            "type": "Scientific diagram",
            "overview": "Evaporation precedes condensation.",
            "image": {"width": 50, "height": 40, "format": "png"},
        },
        "labels": [
            {
                "id": "label_1",
                "text": "Évaporation",
                "bounding_box": {"x": 1, "y": 1, "width": 20, "height": 8},
                "ocr_confidence": 90.0,
            },
            {
                "id": "label_2",
                "text": "Condensation",
                "bounding_box": {"x": 1, "y": 20, "width": 20, "height": 8},
                "ocr_confidence": 88.0,
            },
        ],
        "components": [
            {
                "id": "evaporation",
                "name": "Évaporation",
                "description": "Water becomes vapour.",
                "position": {"description": "Approximate: upper region"},
                "label_ids": ["label_1"],
                "ai_confidence": None,
                "needs_review": True,
            },
            {
                "id": "condensation",
                "name": "Condensation",
                "description": "Vapour forms droplets.",
                "position": {"description": "Approximate: lower region"},
                "label_ids": ["label_2"],
                "ai_confidence": None,
                "needs_review": True,
            },
        ],
        "connections": [
            {
                "id": "connection_1",
                "from": "evaporation",
                "to": "condensation",
                "relationship": "Water vapour cools and condenses.",
                "direction": "evaporation_to_condensation",
                "needs_review": True,
            }
        ],
        "warnings": ["Review AI estimates."],
    }


def test_bad_file_type_returns_json_error(api_server):
    body, content_type = _multipart("notes.txt", "text/plain", b"not an image")

    status, headers, response = _request(api_server, "/analyze", body, content_type)

    assert status == 415
    assert headers.get_content_type() == "application/json"
    assert json.loads(response)["code"] == "unsupported_file_type"


def test_empty_file_returns_json_error(api_server):
    body, content_type = _multipart("empty.png", "image/png", b"")

    status, _headers, response = _request(api_server, "/analyze", body, content_type)

    assert status == 400
    assert json.loads(response)["code"] == "empty_file"


def test_corrupt_png_returns_json_error(api_server):
    body, content_type = _multipart("broken.png", "image/png", b"not a png")

    status, _headers, response = _request(api_server, "/analyze", body, content_type)

    assert status == 400
    assert json.loads(response)["code"] == "invalid_image"


def test_upload_byte_and_pixel_limits_return_clear_errors(api_server):
    large_body, content_type = _multipart("large.png", "image/png", b"x" * 2049)
    size_status, _headers, size_response = _request(
        api_server,
        "/analyze",
        large_body,
        content_type,
    )
    assert size_status == 413
    assert json.loads(size_response)["code"] == "file_too_large"

    pixel_body, pixel_content_type = _multipart(
        "large-dimensions.png",
        "image/png",
        _png(101, 101),
    )
    pixel_status, _headers, pixel_response = _request(
        api_server,
        "/analyze",
        pixel_body,
        pixel_content_type,
    )
    assert pixel_status == 413
    assert json.loads(pixel_response)["code"] == "image_too_large"


def test_missing_tesseract_returns_structured_503(api_server):
    body, content_type = _multipart("diagram.png", "image/png", _png())

    status, _headers, response = _request(api_server, "/analyze", body, content_type)
    payload = json.loads(response)

    assert status == 503
    assert payload["code"] == "ocr_unavailable"
    assert "temporarily unavailable" in payload["error"]
    assert "Traceback" not in response.decode("utf-8")


def test_export_returns_utf8_attachment_and_validates_references(api_server):
    payload = _valid_analysis()
    status, headers, response = _request(
        api_server,
        "/export",
        json.dumps(payload, ensure_ascii=False).encode("utf-8"),
        "application/json",
    )
    exported = response.decode("utf-8")

    assert status == 200
    assert headers.get_content_type() == "text/plain"
    assert headers.get_content_charset() == "utf-8"
    assert "attachment" in headers.get("Content-Disposition", "")
    assert exported.index("Title:") < exported.index("Overview:")
    assert exported.index("Overview:") < exported.index("Recognized text labels:")
    assert exported.index('The recognized label is "Évaporation"') < exported.index(
        'The recognized label is "Condensation"'
    )
    assert exported.index("1. Évaporation") < exported.index("2. Condensation")
    assert "Approximate position:" in exported
    assert "Water vapour cools and condenses." in exported
    assert "Review AI estimates." in exported
    assert "may be incorrect." in exported

    payload["connections"][0]["to"] = "missing_component"
    invalid_status, _headers, invalid_response = _request(
        api_server,
        "/export",
        json.dumps(payload).encode("utf-8"),
        "application/json",
    )
    assert invalid_status == 400
    assert json.loads(invalid_response)["code"] == "invalid_diagram"


def test_export_rejects_old_internal_contract(api_server):
    old_contract = {
        "schema_version": "1.0",
        "diagram": {
            "title": "Old",
            "diagram_type": "Diagram",
            "overview": "Old shape",
            "image_width": 40,
            "image_height": 30,
        },
        "labels": [],
        "components": [],
        "connections": [],
        "warnings": [],
    }
    status, _headers, response = _request(
        api_server,
        "/export",
        json.dumps(old_contract).encode("utf-8"),
        "application/json",
    )

    assert status == 400
    assert json.loads(response)["code"] == "invalid_diagram"


def test_correct_endpoint_returns_validated_copy_and_exports_corrections(api_server):
    source = _valid_analysis()
    request_payload = {
        "analysis": source,
        "corrections": {
            "labels": [
                {
                    "source_label_id": "label_1",
                    "text": "Évaporation corrigée",
                    "component_id": "evaporation",
                }
            ],
            "components": [
                {
                    "name": "Cloud",
                    "description": "A manually supplied component.",
                    "position_description": "Approximate: upper region",
                    "label_ids": [],
                }
            ],
            "connections": [
                {
                    "from": "manual_component_1",
                    "to": "condensation",
                    "relationship": "User-supplied directed relationship.",
                }
            ],
        },
    }
    status, _headers, response = _request(
        api_server,
        "/correct",
        json.dumps(request_payload, ensure_ascii=False).encode("utf-8"),
        "application/json",
    )
    corrected = json.loads(response)

    assert status == 200
    assert corrected["schema_version"] == "1.0"
    assert corrected["labels"][0] == source["labels"][0]
    assert corrected["labels"][-1]["text"] == "Évaporation corrigée"
    assert corrected["labels"][-1]["ocr_confidence"] is None
    assert corrected["components"][-1]["id"] == "manual_component_1"
    assert corrected["connections"][-1]["needs_review"] is True
    assert any("not independently verified" in warning for warning in corrected["warnings"])

    export_status, _headers, export_response = _request(
        api_server,
        "/export",
        json.dumps(corrected, ensure_ascii=False).encode("utf-8"),
        "application/json",
    )
    exported = export_response.decode("utf-8")
    assert export_status == 200
    assert "Évaporation corrigée" in exported
    assert "User-supplied directed relationship." in exported
    assert "Human-supplied connections" in exported


def test_correct_and_chat_endpoints_return_clear_errors(api_server):
    invalid_correction = {
        "analysis": _valid_analysis(),
        "corrections": {
            "connections": [
                {
                    "from": "evaporation",
                    "to": "unknown",
                    "relationship": "Invalid reference.",
                }
            ]
        },
    }
    correction_status, _headers, correction_response = _request(
        api_server,
        "/correct",
        json.dumps(invalid_correction).encode("utf-8"),
        "application/json",
    )
    assert correction_status == 400
    assert json.loads(correction_response)["code"] == "invalid_correction"

    chat_status, _headers, chat_response = _request(
        api_server,
        "/chat",
        json.dumps({"analysis": _valid_analysis(), "question": "What is shown?"}).encode("utf-8"),
        "application/json",
    )
    assert chat_status == 503
    assert json.loads(chat_response)["code"] == "chat_unavailable"
