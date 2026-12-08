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
        }
    )
    environment.pop("VISION_API_KEY", None)
    environment.pop("GEMINI_API_KEY", None)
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


def _graph_analysis() -> dict:
    payload = _valid_analysis()
    payload["labels"] = []
    component_ids = ["a", "b", "c", "d", "isolated"]
    payload["components"] = [
        {
            "id": component_id,
            "name": "Duplicate" if component_id in {"a", "b"} else component_id.upper(),
            "description": f"Description for {component_id}.",
            "position": {"description": "Approximate: center"},
            "label_ids": [],
            "ai_confidence": None,
            "needs_review": True,
        }
        for component_id in component_ids
    ]
    payload["connections"] = [
        {
            "id": connection_id,
            "from": source,
            "to": target,
            "relationship": f"Stored relationship {source} to {target}.",
            "direction": f"{source}_to_{target}",
            "needs_review": True,
        }
        for connection_id, source, target in [
            ("ab", "a", "b"),
            ("ba", "b", "a"),
            ("bd", "b", "d"),
            ("ac", "a", "c"),
            ("cd", "c", "d"),
        ]
    ]
    return payload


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


def test_graph_trace_uses_shortest_directed_path_and_handles_reverse_and_cycles(api_server):
    payload = _graph_analysis()
    status, _headers, response = _request(
        api_server,
        "/graph/trace",
        json.dumps(
            {
                "analysis": payload,
                "start_component_id": "a",
                "end_component_id": "d",
            }
        ).encode(),
        "application/json",
    )
    trace = json.loads(response)

    assert status == 200
    assert [component["id"] for component in trace["components"]] == ["a", "b", "d"]
    assert [step["id"] for step in trace["steps"]] == ["ab", "bd"]
    assert trace["steps"][0]["relationship"] == "Stored relationship a to b."
    assert "needing review" in trace["steps"][0]["review_warning"]
    assert any("not verified" in warning for warning in trace["warnings"])

    reverse_status, _headers, reverse_response = _request(
        api_server,
        "/graph/trace",
        json.dumps(
            {
                "analysis": payload,
                "start_component_id": "d",
                "end_component_id": "a",
            }
        ).encode(),
        "application/json",
    )
    reverse_trace = json.loads(reverse_response)
    assert reverse_status == 200
    assert reverse_trace["found"] is False
    assert reverse_trace["message"] == "No path was found in the available diagram data."

    cycle_status, _headers, cycle_response = _request(
        api_server,
        "/graph/trace",
        json.dumps(
            {
                "analysis": payload,
                "start_component_id": "a",
                "end_component_id": "a",
            }
        ).encode(),
        "application/json",
    )
    cycle_trace = json.loads(cycle_response)
    assert cycle_status == 200
    assert cycle_trace["found"] is True
    assert cycle_trace["steps"] == []


def test_graph_component_lookup_is_by_id_and_connections_are_directional(api_server):
    payload = _graph_analysis()
    lookup_status, _headers, lookup_response = _request(
        api_server,
        "/graph/component",
        json.dumps({"analysis": payload, "component_id": "b"}).encode(),
        "application/json",
    )
    lookup = json.loads(lookup_response)
    assert lookup_status == 200
    assert lookup["component"]["id"] == "b"
    assert lookup["component"]["name"] == "Duplicate"

    connections_status, _headers, connections_response = _request(
        api_server,
        "/graph/connections",
        json.dumps({"analysis": payload, "component_id": "b"}).encode(),
        "application/json",
    )
    connections = json.loads(connections_response)
    assert connections_status == 200
    assert [edge["id"] for edge in connections["incoming"]] == ["ab"]
    assert [edge["id"] for edge in connections["outgoing"]] == ["ba", "bd"]
    assert all(edge["stored_direction"] == "incoming" for edge in connections["incoming"])
    assert all(edge["stored_direction"] == "outgoing" for edge in connections["outgoing"])
    assert any("not verified" in warning for warning in connections["warnings"])

    isolated_status, _headers, isolated_response = _request(
        api_server,
        "/graph/connections",
        json.dumps({"analysis": payload, "component_id": "isolated"}).encode(),
        "application/json",
    )
    isolated = json.loads(isolated_response)
    assert isolated_status == 200
    assert isolated["incoming"] == []
    assert isolated["outgoing"] == []
    assert "No incoming or outgoing stored connections" in isolated["message"]


def test_graph_endpoints_reject_invalid_ids_references_and_empty_graph_ids(api_server):
    payload = _graph_analysis()
    status, _headers, response = _request(
        api_server,
        "/graph/component",
        json.dumps({"analysis": payload, "component_id": "missing"}).encode(),
        "application/json",
    )
    assert status == 404
    assert json.loads(response)["code"] == "component_not_found"

    status, _headers, response = _request(
        api_server,
        "/graph/trace",
        json.dumps(
            {
                "analysis": payload,
                "start_component_id": "",
                "end_component_id": "d",
            }
        ).encode(),
        "application/json",
    )
    assert status == 400
    assert json.loads(response)["code"] == "invalid_component_id"

    invalid_reference = _graph_analysis()
    invalid_reference["connections"][0]["to"] = "missing"
    status, _headers, response = _request(
        api_server,
        "/graph/trace",
        json.dumps(
            {
                "analysis": invalid_reference,
                "start_component_id": "a",
                "end_component_id": "d",
            }
        ).encode(),
        "application/json",
    )
    assert status == 422
    assert json.loads(response)["code"] == "invalid_analysis"

    empty_analysis = _graph_analysis()
    empty_analysis["components"] = []
    empty_analysis["connections"] = []
    status, _headers, response = _request(
        api_server,
        "/graph/trace",
        json.dumps(
            {
                "analysis": empty_analysis,
                "start_component_id": "a",
                "end_component_id": "b",
            }
        ).encode(),
        "application/json",
    )
    assert status == 404
    assert json.loads(response)["code"] == "component_not_found"
