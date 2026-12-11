
from __future__ import annotations

import base64
import json
import logging
import math
import os
import statistics
import sys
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
        config=f"--psm {page_segmentation_mode}",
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
                raise WorkerError(
                    "invalid_image",
                    "The uploaded image is invalid.",
                    400,
                )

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

    raster = cv2.imdecode(
        np.frombuffer(content, dtype=np.uint8),
        cv2.IMREAD_COLOR,
    )

    if raster is None or raster.size == 0:
        raise WorkerError(
            "invalid_image",
            "The uploaded image is invalid or unreadable.",
            400,
        )

    decoded_height, decoded_width = raster.shape[:2]

    if decoded_width != width or decoded_height != height:
        raise WorkerError(
            "invalid_image",
            "The uploaded image is invalid or unreadable.",
            400,
        )

    normalized_format = "jpg" if image_format == "JPEG" else "png"

    return raster, width, height, normalized_format


def _records(
    data: dict,
    width: int,
    height: int,
    *,
    coordinate_scale: int = 1,
) -> list[dict]:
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

        right = left + box_width
        bottom = top + box_height

        left = math.floor(left / coordinate_scale)
        top = math.floor(top / coordinate_scale)
        right = math.ceil(right / coordinate_scale)
        bottom = math.ceil(bottom / coordinate_scale)

        x1 = max(0, min(left, width - 1))
        y1 = max(0, min(top, height - 1))
        x2 = max(x1 + 1, min(right, width))
        y2 = max(y1 + 1, min(bottom, height))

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
                    item["y2"] - item["y1"]
                    for item in current
                )

                gap = word["x1"] - current[-1]["x2"]

                if gap > max(1, 0.75 * median_height):
                    phrases.append(_make_phrase(current))
                    current = []

            current.append(word)

        if current:
            phrases.append(_make_phrase(current))

    phrases.sort(
        key=lambda phrase: (
            phrase["bounding_box"]["y"],
            phrase["bounding_box"]["x"],
        )
    )

    for index, phrase in enumerate(phrases, start=1):
        phrase["id"] = f"label_{index}"

    return phrases


def analyze_bytes(content: bytes, *, language: str | None = None):
    max_bytes = _positive_int(
        "MAX_UPLOAD_BYTES",
        10 * 1024 * 1024,
    )

    max_pixels = _positive_int(
        "MAX_IMAGE_PIXELS",
        20_000_000,
    )

    if not content:
        raise WorkerError(
            "empty_file",
            "The uploaded image is empty.",
            400,
        )

    if len(content) > max_bytes:
        raise WorkerError(
            "file_too_large",
            "The uploaded file exceeds the allowed size.",
            413,
        )

    raster, width, height, image_format = _decode_image(
        content,
        max_pixels,
    )

    language = language or os.environ.get("OCR_LANGUAGE", "eng")
    threshold = _confidence_threshold()

    timeout = _positive_int(
        "OCR_TIMEOUT_SECONDS",
        18,
    )

    worker_timeout_seconds = (
        _positive_int("WORKER_TIMEOUT_MS", 90_000) / 1000
    )

    worker_reserve_seconds = min(
        8,
        worker_timeout_seconds * 0.15,
    )

    ocr_budget_seconds = max(
        0,
        worker_timeout_seconds - worker_reserve_seconds,
    )

    grayscale = cv2.cvtColor(
        raster,
        cv2.COLOR_BGR2GRAY,
    )

    _, preprocessed = cv2.threshold(
        grayscale,
        0,
        255,
        cv2.THRESH_BINARY + cv2.THRESH_OTSU,
    )

    # Adaptive preprocessing
    adaptive = None
    adaptive_scale = 1

    min_dimension = min(grayscale.shape)

    if min_dimension >= 3:

        if width * height <= 2_000_000:
            adaptive_scale = 2

            adaptive_grayscale = cv2.resize(
                grayscale,
                None,
                fx=adaptive_scale,
                fy=adaptive_scale,
                interpolation=cv2.INTER_CUBIC,
            )

        else:
            adaptive_grayscale = grayscale

        block_size = min(
            71,
            max(15, min_dimension // 18),
        )

        block_size *= adaptive_scale

        if block_size % 2 == 0:
            block_size -= 1

        if block_size > min(adaptive_grayscale.shape):
            block_size = (
                min(adaptive_grayscale.shape)
                if min(adaptive_grayscale.shape) % 2
                else min(adaptive_grayscale.shape) - 1
            )

        if block_size >= 3:
            adaptive = cv2.adaptiveThreshold(
                adaptive_grayscale,
                255,
                cv2.ADAPTIVE_THRESH_GAUSSIAN_C,
                cv2.THRESH_BINARY,
                block_size,
                12,
            )

    # Prepare OCR passes
    ocr_passes = [
        ("original", raster, 6, 1),
        ("otsu", preprocessed, 6, 1),
    ]

    if adaptive is not None:
        ocr_passes.append(
            ("adaptive", adaptive, 11, adaptive_scale)
        )

    # Divide available OCR time between passes.
    pass_count = len(ocr_passes)

    if ocr_budget_seconds < pass_count:
        ocr_passes = ocr_passes[:2]
        pass_count = len(ocr_passes)

    pass_timeout = min(
        timeout,
        max(1, math.floor(ocr_budget_seconds / max(1, pass_count))),
    )

    # Independent OCR execution.
    # A failed pass will not discard successful results.
    pass_results: dict[str, dict] = {}
    ocr_pass_warnings: list[str] = []

    for pass_name, pass_image, psm, coordinate_scale in ocr_passes:

        try:
            result = _ocr(
                pass_image,
                language,
                pass_timeout,
                page_segmentation_mode=psm,
            )

            pass_results[pass_name] = result

            logger.info(
                "OCR pass completed: %s",
                pass_name,
            )

        except RuntimeError as exc:

            if "timeout" in str(exc).casefold():

                message = (
                    f"The {pass_name} OCR pass timed out; "
                    "results from other successful OCR passes were retained."
                )

                ocr_pass_warnings.append(message)

                logger.warning(
                    "OCR pass timed out: %s",
                    pass_name,
                )

                continue

            message = (
                f"The {pass_name} OCR pass failed; "
                "results from other successful OCR passes were retained."
            )

            ocr_pass_warnings.append(message)

            logger.exception(
                "OCR pass failed: %s",
                pass_name,
            )

        except (
            TesseractNotFoundError,
            FileNotFoundError,
            OSError,
        ) as exc:

            raise WorkerError(
                "ocr_unavailable",
                "Text recognition is temporarily unavailable. Please try again later.",
                503,
            ) from exc

    # If every OCR pass failed, return an error.
    if not pass_results:
        raise WorkerError(
            "ocr_timeout",
            "Text recognition took too long. Please try again with a smaller image.",
            503,
        )

    # Convert OCR output to records.
    records_by_pass: dict[str, list[dict]] = {}

    for pass_name, data in pass_results.items():

        coordinate_scale = (
            adaptive_scale
            if pass_name == "adaptive"
            else 1
        )

        records_by_pass[pass_name] = _records(
            data,
            width,
            height,
            coordinate_scale=coordinate_scale,
        )

    # Score OCR passes using confidence.
    def _score(records: list[dict]) -> int:
        return sum(
            record["confidence"] is not None
            and record["confidence"] >= threshold
            for record in records
        )

    # Select the best successful OCR pass.
    chosen_name = max(
        records_by_pass,
        key=lambda name: _score(records_by_pass[name]),
    )

    labels = _phrases(
        records_by_pass[chosen_name]
    )

    result_warnings = [
        "Vision analysis was not performed; this result contains OCR labels only."
    ]

    result_warnings.extend(ocr_pass_warnings)

    if not labels:

        result_warnings.insert(
            0,
            "No readable text was detected. Review the image or try a clearer, upright copy.",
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
            label
            for label in labels
            if label["ocr_confidence"] is None
        ]

        if unavailable_confidence_labels:

            result_warnings.append(
                "OCR confidence is unavailable for these labels; review them manually: "
                + ", ".join(
                    f'"{label["text"]}" ({label["id"]})'
                    for label in unavailable_confidence_labels
                )
                + "."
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
            content = base64.b64decode(
                request.get("image_base64", ""),
                validate=True,
            )

        except (ValueError, TypeError) as exc:

            raise WorkerError(
                "invalid_image",
                "The uploaded image is invalid.",
                400,
            ) from exc

        return {
            "data": analyze_bytes(content).model_dump(
                mode="json",
                by_alias=True,
            )
        }

    if action == "correct":

        analysis = request.get("analysis")
        corrections = request.get("corrections")

        if not isinstance(analysis, dict):
            raise WorkerError(
                "invalid_analysis",
                "A valid analysis JSON body is required.",
                400,
            )

        try:
            data = apply_corrections(
                analysis,
                corrections,
            )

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
            raise WorkerError(
                "invalid_diagram",
                "A valid analysis JSON body is required.",
                400,
            )

        try:
            return {
                "text": format_export(payload)
            }

        except ValidationError as exc:

            raise WorkerError(
                "invalid_diagram",
                "The diagram JSON is invalid or incomplete.",
                400,
            ) from exc

    if action == "validate":

        payload = request.get("analysis")

        if not isinstance(payload, dict):
            raise WorkerError(
                "invalid_analysis",
                "A valid analysis JSON body is required.",
                422,
            )

        try:
            analysis = AnalysisResponse.model_validate(payload)

        except ValidationError as exc:

            raise WorkerError(
                "invalid_analysis",
                "The analysis response did not match schema_version 1.0.",
                422,
            ) from exc

        return {
            "data": analysis.model_dump(
                mode="json",
                by_alias=True,
            )
        }

    raise WorkerError(
        "invalid_action",
        "The requested operation is not supported.",
        400,
    )


def main() -> None:
    logging.basicConfig(level=logging.INFO)

    try:
        request = json.load(sys.stdin)
        result = handle_request(request)

        response = {
            "ok": True,
            **result,
        }

    except WorkerError as exc:

        if exc.code in {"ocr_unavailable", "ocr_timeout"}:
            logger.exception(
                "OCR worker failed: %s",
                exc,
            )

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

    sys.stdout.write(
        json.dumps(
            response,
            ensure_ascii=False,
        )
    )


if __name__ == "__main__":
    main()
