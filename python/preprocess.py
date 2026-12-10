
from __future__ import annotations

import base64
import json
import logging
import math
import os
import re
import statistics
import sys
import unicodedata
import warnings
from collections import defaultdict
from io import BytesIO

import cv2
import numpy as np
import pytesseract
from PIL import Image, UnidentifiedImageError
from PIL.Image import DecompressionBombError, DecompressionBombWarning
from pydantic import ValidationError
from pytesseract import Output
from pytesseract.pytesseract import TesseractNotFoundError

from python.models import (
    AnalysisResponse,
    apply_corrections,
    build_analysis,
    format_export,
    low_confidence_warning_threshold,
)


logger = logging.getLogger("chitra_saathi.worker")


class WorkerError(Exception):
    def __init__(self, code: str, message: str, status: int) -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.status = status


def _positive_int(name: str, default: int) -> int:
    try:
        value = int(os.environ.get(name, default))
    except (TypeError, ValueError):
        return default
    return value if value > 0 else default


def _confidence_threshold() -> float:
    try:
        value = float(os.environ.get("OCR_CONFIDENCE_THRESHOLD", "40"))
    except (TypeError, ValueError):
        return 40.0
    return min(100.0, max(0.0, value))


def _ocr(
    data: np.ndarray,
    language: str,
    timeout: int,
    *,
    page_segmentation_mode: int = 6,
) -> dict:
    command = os.environ.get("TESSERACT_CMD")
    if command:
        pytesseract.pytesseract.tesseract_cmd = command

    return pytesseract.image_to_data(
        data,
        lang=language,
        output_type=Output.DICT,
        timeout=timeout,
        config=f"--oem 1 --psm {page_segmentation_mode}",
    )


def _decode_image(
    content: bytes,
    max_pixels: int,
) -> tuple[np.ndarray, int, int, str]:
    try:
        with warnings.catch_warnings():
            warnings.simplefilter("error", DecompressionBombWarning)
            image = Image.open(BytesIO(content))
            image_format = image.format
            width, height = image.size

            if image_format not in {"JPEG", "PNG"}:
                raise WorkerError(
                    "unsupported_file_type",
                    "Upload a JPG or PNG image.",
                    415,
                )
            if width <= 0 or height <= 0:
                raise WorkerError("invalid_image", "The uploaded image is invalid.", 400)
            if width * height > max_pixels:
                raise WorkerError(
                    "image_too_large",
                    "The image dimensions exceed the allowed limit.",
                    413,
                )

            image.verify()
            image = Image.open(BytesIO(content))
            image.load()

    except WorkerError:
        raise
    except (
        UnidentifiedImageError,
        OSError,
        ValueError,
        DecompressionBombError,
        DecompressionBombWarning,
    ) as exc:
        raise WorkerError(
            "invalid_image",
            "The uploaded image is invalid or unreadable.",
            400,
        ) from exc

    raster = cv2.imdecode(np.frombuffer(content, dtype=np.uint8), cv2.IMREAD_COLOR)
    if raster is None or raster.size == 0:
        raise WorkerError("invalid_image", "The uploaded image is invalid or unreadable.", 400)

    decoded_height, decoded_width = raster.shape[:2]
    if decoded_width != width or decoded_height != height:
        raise WorkerError("invalid_image", "The uploaded image is invalid or unreadable.", 400)

    normalized_format = "jpg" if image_format == "JPEG" else "png"
    return raster, width, height, normalized_format


def _records(
    data: dict,
    width: int,
    height: int,
    *,
    coordinate_scale: float = 1.0,
    rotated_clockwise: bool = False,
) -> list[dict]:
    """Convert Tesseract boxes back to coordinates in the uploaded image."""
    records = []
    count = len(data.get("text", []))

    for index in range(count):
        text = str(data["text"][index]).strip()
        if not text:
            continue

        try:
            left = int(data["left"][index])
            top = int(data["top"][index])
            box_width = int(data["width"][index])
            box_height = int(data["height"][index])
        except (KeyError, TypeError, ValueError, IndexError):
            continue

        try:
            confidence = float(data["conf"][index])
            if not math.isfinite(confidence) or not 0 <= confidence <= 100:
                confidence = None
        except (KeyError, TypeError, ValueError, IndexError):
            confidence = None

        if box_width <= 0 or box_height <= 0:
            continue

        # Undo optional 2x/other scaling first.
        left_f = left / coordinate_scale
        top_f = top / coordinate_scale
        right_f = (left + box_width) / coordinate_scale
        bottom_f = (top + box_height) / coordinate_scale

        if rotated_clockwise:
            # A clockwise-rotated image has dimensions (height, width).
            # Map its box back to the original image coordinate system.
            original_left = top_f
            original_top = height - right_f
            original_right = bottom_f
            original_bottom = height - left_f
            left_f, top_f, right_f, bottom_f = (
                original_left,
                original_top,
                original_right,
                original_bottom,
            )

        x1 = max(0, min(math.floor(left_f), width - 1))
        y1 = max(0, min(math.floor(top_f), height - 1))
        x2 = max(x1 + 1, min(math.ceil(right_f), width))
        y2 = max(y1 + 1, min(math.ceil(bottom_f), height))

        records.append(
            {
                "text": text,
                "confidence": confidence,
                "x1": x1,
                "y1": y1,
                "x2": x2,
                "y2": y2,
                "page": data.get("page_num", [0] * count)[index],
                "block": data.get("block_num", [0] * count)[index],
                "paragraph": data.get("par_num", [0] * count)[index],
                "line": data.get("line_num", [0] * count)[index],
            }
        )

    return records


def _make_phrase(words: list[dict]) -> dict:
    confidences = [word["confidence"] for word in words]
    confidence = (
        min(confidences)
        if all(value is not None for value in confidences)
        else None
    )

    left = min(word["x1"] for word in words)
    top = min(word["y1"] for word in words)
    right = max(word["x2"] for word in words)
    bottom = max(word["y2"] for word in words)

    return {
        "text": " ".join(word["text"] for word in words),
        "bounding_box": {
            "x": left,
            "y": top,
            "width": right - left,
            "height": bottom - top,
        },
        "ocr_confidence": confidence,
    }


def _phrases(records: list[dict]) -> list[dict]:
    """Group words from one OCR pass into lines/phrases."""
    lines = defaultdict(list)
    for record in records:
        line_key = (
            record["page"],
            record["block"],
            record["paragraph"],
            record["line"],
        )
        lines[line_key].append(record)

    phrases = []
    for words in lines.values():
        words.sort(key=lambda word: (word["x1"], word["y1"]))
        current = []

        for word in words:
            if current:
                median_height = statistics.median(
                    item["y2"] - item["y1"] for item in current
                )
                gap = word["x1"] - current[-1]["x2"]
                if gap > max(2, 1.25 * median_height):
                    phrases.append(_make_phrase(current))
                    current = []
            current.append(word)

        if current:
            phrases.append(_make_phrase(current))

    return phrases


def _normalise_text(text: str) -> str:
    text = unicodedata.normalize("NFKC", text).casefold()
    return re.sub(r"[^\w]+", "", text, flags=re.UNICODE)


def _intersection_over_union(box_a: dict, box_b: dict) -> float:
    ax1, ay1 = box_a["x"], box_a["y"]
    ax2, ay2 = ax1 + box_a["width"], ay1 + box_a["height"]
    bx1, by1 = box_b["x"], box_b["y"]
    bx2, by2 = bx1 + box_b["width"], by1 + box_b["height"]

    intersection_width = max(0, min(ax2, bx2) - max(ax1, bx1))
    intersection_height = max(0, min(ay2, by2) - max(ay1, by1))
    intersection = intersection_width * intersection_height
    if not intersection:
        return 0.0

    area_a = box_a["width"] * box_a["height"]
    area_b = box_b["width"] * box_b["height"]
    union = area_a + area_b - intersection
    return intersection / union if union else 0.0


def _merge_phrase_passes(pass_phrases: list[list[dict]]) -> list[dict]:
    """Merge useful detections from several OCR modes without dropping unique labels."""
    merged: list[dict] = []

    # Prefer higher-confidence detections when duplicate text overlaps.
    candidates = [phrase for phrases in pass_phrases for phrase in phrases]
    candidates.sort(
        key=lambda item: (
            item["ocr_confidence"] is not None,
            item["ocr_confidence"] if item["ocr_confidence"] is not None else -1,
            item["bounding_box"]["width"] * item["bounding_box"]["height"],
        ),
        reverse=True,
    )

    for candidate in candidates:
        normalized = _normalise_text(candidate["text"])
        if not normalized:
            continue

        duplicate = False
        for existing in merged:
            if normalized != _normalise_text(existing["text"]):
                continue
            if _intersection_over_union(
                candidate["bounding_box"],
                existing["bounding_box"],
            ) >= 0.20:
                duplicate = True
                break

        if not duplicate:
            merged.append(candidate)

    merged.sort(
        key=lambda item: (
            item["bounding_box"]["y"],
            item["bounding_box"]["x"],
        )
    )

    for index, phrase in enumerate(merged, start=1):
        phrase["id"] = f"label_{index}"

    return merged


def _run_ocr_pass(
    image: np.ndarray,
    *,
    language: str,
    timeout: int,
    width: int,
    height: int,
    psm: int,
    coordinate_scale: float = 1.0,
    rotated_clockwise: bool = False,
) -> list[dict]:
    data = _ocr(
        image,
        language,
        timeout,
        page_segmentation_mode=psm,
    )
    records = _records(
        data,
        width,
        height,
        coordinate_scale=coordinate_scale,
        rotated_clockwise=rotated_clockwise,
    )
    return _phrases(records)


def analyze_bytes(content: bytes, *, language: str | None = None):
    max_bytes = _positive_int("MAX_UPLOAD_BYTES", 10 * 1024 * 1024)
    max_pixels = _positive_int("MAX_IMAGE_PIXELS", 20_000_000)

    if not content:
        raise WorkerError("empty_file", "The uploaded image is empty.", 400)
    if len(content) > max_bytes:
        raise WorkerError("file_too_large", "The uploaded file exceeds the allowed size.", 413)

    raster, width, height, image_format = _decode_image(content, max_pixels)
    language = language or os.environ.get("OCR_LANGUAGE", "eng")
    threshold = _confidence_threshold()

    configured_pass_timeout = _positive_int("OCR_TIMEOUT_SECONDS", 18)
    worker_timeout_seconds = _positive_int("WORKER_TIMEOUT_MS", 90_000) / 1000
    reserve_seconds = min(8, worker_timeout_seconds * 0.15)
    ocr_budget_seconds = max(1, worker_timeout_seconds - reserve_seconds)

    grayscale = cv2.cvtColor(raster, cv2.COLOR_BGR2GRAY)

    # Enhance local contrast without changing the original coordinate system.
    clahe = cv2.createCLAHE(clipLimit=2.0, tileGridSize=(8, 8))
    enhanced = clahe.apply(grayscale)

    _, otsu = cv2.threshold(
        enhanced,
        0,
        255,
        cv2.THRESH_BINARY + cv2.THRESH_OTSU,
    )

    # Adaptive thresholding is useful for uneven backgrounds and light labels.
    adaptive_source = enhanced
    adaptive_scale = 1.0
    max_dimension = _positive_int("OCR_MAX_DIMENSION", 1800)
    largest_dimension = max(width, height)

    if largest_dimension < 1200:
        adaptive_scale = min(2.0, max_dimension / largest_dimension)
        if adaptive_scale > 1.0:
            adaptive_source = cv2.resize(
                enhanced,
                None,
                fx=adaptive_scale,
                fy=adaptive_scale,
                interpolation=cv2.INTER_CUBIC,
            )

    min_dimension = min(adaptive_source.shape[:2])
    if min_dimension >= 3:
        block_size = max(3, min(75, (min_dimension // 12) | 1))
        if block_size >= min_dimension:
            block_size = min_dimension - 1 if min_dimension % 2 == 0 else min_dimension - 2
        block_size = max(3, block_size | 1)
        adaptive = cv2.adaptiveThreshold(
            adaptive_source,
            255,
            cv2.ADAPTIVE_THRESH_GAUSSIAN_C,
            cv2.THRESH_BINARY,
            block_size,
            11,
        )
    else:
        adaptive = otsu
        adaptive_scale = 1.0

    # A 90-degree rotation helps diagrams with vertical labels.
    rotated = cv2.rotate(enhanced, cv2.ROTATE_90_CLOCKWISE)

    # Different segmentation modes work better for different layouts.
    # Each pass is independently useful; results are merged rather than choosing one.
    passes = [
        ("enhanced_psm11", enhanced, 11, 1.0, False),
        ("enhanced_psm3", enhanced, 3, 1.0, False),
        ("otsu_psm6", otsu, 6, 1.0, False),
        ("adaptive_psm11", adaptive, 11, adaptive_scale, False),
        ("rotated_psm11", rotated, 11, 1.0, True),
    ]

    per_pass_timeout = min(
        configured_pass_timeout,
        max(1, math.floor(ocr_budget_seconds / len(passes))),
    )

    all_pass_phrases: list[list[dict]] = []
    pass_warnings: list[str] = []
    completed_passes = 0

    for pass_name, pass_image, psm, scale, is_rotated in passes:
        try:
            phrases = _run_ocr_pass(
                pass_image,
                language=language,
                timeout=per_pass_timeout,
                width=width,
                height=height,
                psm=psm,
                coordinate_scale=scale,
                rotated_clockwise=is_rotated,
            )
            all_pass_phrases.append(phrases)
            completed_passes += 1
            logger.info(
                "OCR pass %s completed with %d phrase(s)",
                pass_name,
                len(phrases),
            )
        except (TesseractNotFoundError, FileNotFoundError, OSError) as exc:
            raise WorkerError(
                "ocr_unavailable",
                "Text recognition is temporarily unavailable. Please try again later.",
                503,
            ) from exc
        except RuntimeError as exc:
            if "timeout" in str(exc).casefold():
                pass_warnings.append(
                    f"The {pass_name} OCR pass timed out; results from other passes were retained."
                )
                logger.warning("OCR pass %s timed out", pass_name)
                continue
            pass_warnings.append(
                f"The {pass_name} OCR pass failed; results from other passes were retained."
            )
            logger.exception("OCR pass %s failed", pass_name)

    if completed_passes == 0:
        raise WorkerError(
            "ocr_timeout",
            "Text recognition took too long. Please try again with a smaller or clearer image.",
            503,
        )

    labels = _merge_phrase_passes(all_pass_phrases)
    result_warnings: list[str] = []

    if not labels:
        result_warnings.append(
            "No readable text was detected. The image can still be analyzed by Vision AI."
        )
    else:
        warning_threshold = low_confidence_warning_threshold()
        low_confidence_labels = [
            label
            for label in labels
            if label["ocr_confidence"] is not None
            and label["ocr_confidence"] < warning_threshold
        ]
        if low_confidence_labels:
            result_warnings.append(
                "OCR labels below the "
                f"{warning_threshold:g}% confidence warning threshold may be incorrect "
                "and need review: "
                + ", ".join(
                    f'"{label["text"]}" ({label["id"]}, '
                    f'{label["ocr_confidence"]:g}%)'
                    for label in low_confidence_labels
                )
                + "."
            )

        unavailable_confidence_labels = [
            label for label in labels if label["ocr_confidence"] is None
        ]
        if unavailable_confidence_labels:
            result_warnings.append(
                "OCR confidence is unavailable for some labels; review them manually."
            )

    result_warnings.extend(pass_warnings)
    result_warnings.append(
        "Vision analysis must independently inspect the original image; OCR labels alone do not describe all visual components."
    )

    return build_analysis(
        width=width,
        height=height,
        image_format=image_format,
        labels=labels,
        warnings=result_warnings,
    )


def handle_request(request: dict) -> dict:
    action = request.get("action")

    if action == "analyze":
        try:
            content = base64.b64decode(request.get("image_base64", ""), validate=True)
        except (ValueError, TypeError) as exc:
            raise WorkerError("invalid_image", "The uploaded image is invalid.", 400) from exc
        return {"data": analyze_bytes(content).model_dump(mode="json", by_alias=True)}

    if action == "correct":
        analysis = request.get("analysis")
        corrections = request.get("corrections")
        if not isinstance(analysis, dict):
            raise WorkerError("invalid_analysis", "A valid analysis JSON body is required.", 400)
        try:
            data = apply_corrections(analysis, corrections)
        except (ValidationError, ValueError, TypeError) as exc:
            raise WorkerError(
                "invalid_correction",
                "The corrections are invalid or produced an invalid schema_version 1.0 analysis.",
                400,
            ) from exc
        return {"data": data}

    if action == "export":
        payload = request.get("analysis")
        if not isinstance(payload, dict):
            raise WorkerError("invalid_diagram", "A valid analysis JSON body is required.", 400)
        try:
            return {"text": format_export(payload)}
        except ValidationError as exc:
            raise WorkerError(
                "invalid_diagram",
                "The diagram JSON is invalid or incomplete.",
                400,
            ) from exc

    if action == "validate":
        payload = request.get("analysis")
        if not isinstance(payload, dict):
            raise WorkerError("invalid_analysis", "A valid analysis JSON body is required.", 422)
        try:
            analysis = AnalysisResponse.model_validate(payload)
        except ValidationError as exc:
            raise WorkerError(
                "invalid_analysis",
                "The analysis response did not match schema_version 1.0.",
                422,
            ) from exc
        return {"data": analysis.model_dump(mode="json", by_alias=True)}

    raise WorkerError("invalid_action", "The requested operation is not supported.", 400)


def main() -> None:
    logging.basicConfig(level=logging.INFO, stream=sys.stderr)
    try:
        request = json.load(sys.stdin)
        result = handle_request(request)
        response = {"ok": True, **result}
    except WorkerError as exc:
        if exc.code in {"ocr_unavailable", "ocr_timeout"}:
            logger.exception("OCR worker failed: %s", exc)
        response = {
            "ok": False,
            "code": exc.code,
            "message": exc.message,
            "status": exc.status,
        }
    except Exception:
        logger.exception("Unexpected worker failure")
        response = {
            "ok": False,
            "code": "analysis_error",
            "message": "The diagram could not be processed.",
            "status": 500,
        }

    sys.stdout.write(json.dumps(response, ensure_ascii=False))


if __name__ == "__main__":
    main()
