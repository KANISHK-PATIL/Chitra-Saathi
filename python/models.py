from __future__ import annotations

import os
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator


class StrictModel(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True, populate_by_name=True)


class BoundingBox(StrictModel):
    x: int = Field(ge=0)
    y: int = Field(ge=0)
    width: int = Field(gt=0)
    height: int = Field(gt=0)


class DiagramImage(StrictModel):
    width: int = Field(gt=0)
    height: int = Field(gt=0)
    format: Literal["jpg", "png"]


class DiagramMetadata(StrictModel):
    title: str = Field(min_length=1)
    type: str = Field(min_length=1)
    overview: str = Field(min_length=1)
    image: DiagramImage


class OCRLabel(StrictModel):
    id: str = Field(min_length=1)
    text: str = Field(min_length=1)
    bounding_box: BoundingBox
    ocr_confidence: int | float | None = Field(default=None, ge=0, le=100)


class ComponentPosition(StrictModel):
    description: str = Field(min_length=1)


class Component(StrictModel):
    id: str = Field(min_length=1)
    name: str = Field(min_length=1)
    description: str = Field(min_length=1)
    position: ComponentPosition
    label_ids: list[str]
    ai_confidence: int | float | None = None
    needs_review: Literal[True] = True


class Connection(StrictModel):
    id: str = Field(min_length=1)
    source_id: str = Field(alias="from", min_length=1)
    target_id: str = Field(alias="to", min_length=1)
    relationship: str = Field(min_length=1)
    direction: str = Field(min_length=1)
    needs_review: Literal[True] = True


class AnalysisResponse(StrictModel):
    schema_version: Literal["1.0"]
    diagram: DiagramMetadata
    labels: list[OCRLabel]
    components: list[Component]
    connections: list[Connection]
    warnings: list[str]

    @model_validator(mode="after")
    def validate_references(self) -> AnalysisResponse:
        label_ids = [label.id for label in self.labels]
        component_ids = [component.id for component in self.components]
        connection_ids = [connection.id for connection in self.connections]

        if len(label_ids) != len(set(label_ids)):
            raise ValueError("label IDs must be unique")
        if len(component_ids) != len(set(component_ids)):
            raise ValueError("component IDs must be unique")
        if len(connection_ids) != len(set(connection_ids)):
            raise ValueError("connection IDs must be unique")

        known_labels = set(label_ids)
        known_components = set(component_ids)
        for component in self.components:
            if not set(component.label_ids).issubset(known_labels):
                raise ValueError(f"component {component.id} references an unknown label")
        for connection in self.connections:
            if connection.source_id not in known_components:
                raise ValueError(f"connection {connection.id} has an unknown from reference")
            if connection.target_id not in known_components:
                raise ValueError(f"connection {connection.id} has an unknown to reference")
        return self


def build_analysis(
    *,
    width: int,
    height: int,
    image_format: str,
    labels: list[dict],
    warnings: list[str],
) -> AnalysisResponse:
    response = {
        "schema_version": "1.0",
        "diagram": {
            "title": "Unclear",
            "type": "Unclear",
            "overview": "Description not available",
            "image": {
                "width": width,
                "height": height,
                "format": image_format,
            },
        },
        "labels": labels,
        "components": [],
        "connections": [],
        "warnings": warnings,
    }
    return AnalysisResponse.model_validate(response)


def _correction_object(value: object, field: str, allowed_fields: set[str]) -> dict:
    if not isinstance(value, dict):
        raise ValueError(f"{field} must be an object")
    unsupported = set(value) - allowed_fields
    if unsupported:
        raise ValueError(f"{field} contains unsupported fields")
    return value


def _correction_text(value: object, field: str, max_length: int = 1200) -> str:
    if not isinstance(value, str) or not value.strip() or len(value) > max_length:
        raise ValueError(f"{field} must be non-empty text of at most {max_length} characters")
    return value.strip()


def apply_corrections(analysis_payload: dict, corrections_payload: dict) -> dict:
    analysis = AnalysisResponse.model_validate(analysis_payload)
    corrections = _correction_object(
        corrections_payload,
        "corrections",
        {"labels", "components", "connections"},
    )
    label_corrections = corrections.get("labels", [])
    component_corrections = corrections.get("components", [])
    manual_connections = corrections.get("connections", [])
    if not all(
        isinstance(items, list)
        for items in (label_corrections, component_corrections, manual_connections)
    ):
        raise ValueError("labels, components, and connections corrections must be arrays")
    if not label_corrections and not component_corrections and not manual_connections:
        raise ValueError("At least one correction or manual connection is required")

    result = analysis.model_dump(mode="json", by_alias=True)
    label_ids = {label["id"] for label in result["labels"]}
    component_by_id = {component["id"]: component for component in result["components"]}
    component_ids = set(component_by_id)
    connection_ids = {connection["id"] for connection in result["connections"]}
    used_source_labels: set[str] = set()

    def next_id(prefix: str, used_ids: set[str]) -> str:
        index = 1
        while f"{prefix}_{index}" in used_ids:
            index += 1
        new_id = f"{prefix}_{index}"
        used_ids.add(new_id)
        return new_id

    def append_warning(warning: str) -> None:
        if warning not in result["warnings"]:
            result["warnings"].append(warning)

    updated_components: set[str] = set()
    for index, value in enumerate(component_corrections):
        correction = _correction_object(
            value,
            f"component correction {index}",
            {"id", "name", "description", "position_description", "label_ids"},
        )
        if "id" in correction:
            component_id = _correction_text(correction["id"], "component id", 200)
            component = component_by_id.get(component_id)
            if component is None:
                raise ValueError(f"component correction {index} references an unknown component")
            if component_id in updated_components:
                raise ValueError(f"component {component_id} is corrected more than once")
            if "label_ids" in correction:
                raise ValueError("label_ids can only be supplied when adding a component")
            updates = set(correction) - {"id"}
            if not updates:
                raise ValueError(f"component correction {index} contains no changes")
            updated_components.add(component_id)
            if "name" in correction:
                component["name"] = _correction_text(correction["name"], "component name", 300)
            if "description" in correction:
                component["description"] = _correction_text(
                    correction["description"], "component description", 2000
                )
            if "position_description" in correction:
                component["position"] = {
                    "description": _correction_text(
                        correction["position_description"], "position description", 500
                    )
                }
            component["ai_confidence"] = None
            component["needs_review"] = True
            continue

        required_fields = {"name", "description", "position_description"}
        if not required_fields.issubset(correction):
            raise ValueError(
                f"new component {index} requires name, description, and position_description"
            )
        new_label_ids = correction.get("label_ids", [])
        if (
            not isinstance(new_label_ids, list)
            or any(not isinstance(label_id, str) or label_id not in label_ids for label_id in new_label_ids)
            or len(new_label_ids) != len(set(new_label_ids))
        ):
            raise ValueError(f"new component {index} references invalid label IDs")
        component_id = next_id("manual_component", component_ids)
        component = {
            "id": component_id,
            "name": _correction_text(correction["name"], "component name", 300),
            "description": _correction_text(
                correction["description"], "component description", 2000
            ),
            "position": {
                "description": _correction_text(
                    correction["position_description"], "position description", 500
                )
            },
            "label_ids": list(new_label_ids),
            "ai_confidence": None,
            "needs_review": True,
        }
        component_by_id[component_id] = component
        result["components"].append(component)

    for index, value in enumerate(label_corrections):
        correction = _correction_object(
            value,
            f"label correction {index}",
            {"source_label_id", "text", "component_id"},
        )
        source_id = _correction_text(correction.get("source_label_id"), "source_label_id", 200)
        if source_id not in label_ids:
            raise ValueError(f"label correction {index} references an unknown source label")
        if source_id in used_source_labels:
            raise ValueError(f"label {source_id} is corrected more than once")
        used_source_labels.add(source_id)

        component_id = correction.get("component_id")
        if component_id is not None:
            component_id = _correction_text(component_id, "component_id", 200)
            if component_id not in component_by_id:
                raise ValueError(f"label correction {index} references an unknown component")

        manual_id = next_id("manual_label", label_ids)
        source_label = next(label for label in result["labels"] if label["id"] == source_id)
        result["labels"].append(
            {
                "id": manual_id,
                "text": _correction_text(correction.get("text"), "corrected label text", 1000),
                "bounding_box": dict(source_label["bounding_box"]),
                "ocr_confidence": None,
            }
        )
        if component_id is not None:
            component = component_by_id[component_id]
            if manual_id not in component["label_ids"]:
                component["label_ids"].append(manual_id)
            component["ai_confidence"] = None
            component["needs_review"] = True

    for index, value in enumerate(manual_connections):
        connection = _correction_object(
            value,
            f"manual connection {index}",
            {"from", "to", "relationship"},
        )
        source_id = _correction_text(connection.get("from"), "connection from", 200)
        target_id = _correction_text(connection.get("to"), "connection to", 200)
        if source_id not in component_by_id or target_id not in component_by_id:
            raise ValueError(f"manual connection {index} references an unknown component")
        connection_id = next_id("manual_connection", connection_ids)
        result["connections"].append(
            {
                "id": connection_id,
                "from": source_id,
                "to": target_id,
                "relationship": _correction_text(
                    connection.get("relationship"), "relationship", 2000
                ),
                "direction": f"{source_id}_to_{target_id}",
                "needs_review": True,
            }
        )

    if label_corrections:
        append_warning(
            "User-corrected labels were added separately with no OCR confidence; original OCR labels were preserved."
        )
    if component_corrections:
        append_warning(
            "User-corrected or manually supplied component details remain marked for review and are not independently verified."
        )
    if manual_connections:
        append_warning(
            "Human-supplied connections are stored as provided, remain marked for review, and are not independently verified by the system."
        )

    return AnalysisResponse.model_validate(result).model_dump(mode="json", by_alias=True)


def _sentence(text: str) -> str:
    return text.rstrip(".!?") + "."


def low_confidence_warning_threshold() -> float:
    try:
        value = float(os.environ.get("OCR_LOW_CONFIDENCE_WARNING_THRESHOLD", "70"))
    except (TypeError, ValueError):
        return 70.0
    return min(100.0, max(0.0, value))


def _format_ocr_label(index: int, label: OCRLabel) -> str:
    confidence = (
        "not available"
        if label.ocr_confidence is None
        else f"{label.ocr_confidence:g}%"
    )
    box = label.bounding_box
    return (
        f'{index}. The recognized label is "{label.text}"; OCR confidence is '
        f"{confidence}; its text bounding box is x={box.x}, y={box.y}, "
        f"width={box.width}, height={box.height} pixels."
    )


def format_export(payload: dict) -> str:
    analysis = AnalysisResponse.model_validate(payload)
    lines = [
        f"Title: {analysis.diagram.title}",
        f"Diagram type: {analysis.diagram.type}",
        f"Overview: {analysis.diagram.overview}",
        (
            f"Image: {analysis.diagram.image.width} by {analysis.diagram.image.height} "
            f"pixels, {analysis.diagram.image.format.upper()}."
        ),
        "",
        "Recognized text labels:",
    ]

    if analysis.labels:
        warning_threshold = low_confidence_warning_threshold()
        indexed_labels = list(enumerate(analysis.labels, start=1))
        higher_confidence = [
            (index, label)
            for index, label in indexed_labels
            if label.ocr_confidence is not None
            and label.ocr_confidence >= warning_threshold
        ]
        lower_or_unrated = [
            (index, label)
            for index, label in indexed_labels
            if label.ocr_confidence is None
            or label.ocr_confidence < warning_threshold
        ]

        lines.extend(
            [
                "",
                f"Higher-confidence readings (at or above {warning_threshold:g}%):",
            ]
        )
        if higher_confidence:
            lines.extend(_format_ocr_label(index, label) for index, label in higher_confidence)
        else:
            lines.append("None.")

        lines.extend(
            [
                "",
                f"Lower-confidence or unrated readings (below {warning_threshold:g}% or unavailable):",
            ]
        )
        if lower_or_unrated:
            lines.extend(_format_ocr_label(index, label) for index, label in lower_or_unrated)
        else:
            lines.append("None.")
    else:
        lines.append("No readable text labels were identified.")

    lines.extend(
        [
            "",
            "OCR confidence is a heuristic and does not guarantee that a label is correct.",
        ]
    )

    lines.extend(["", "Components:"])

    if analysis.components:
        for index, component in enumerate(analysis.components, start=1):
            lines.append(f"{index}. {component.name}. {_sentence(component.description)}")
            position = component.position.description
            if position.lower().startswith("approximate:"):
                position = position.partition(":")[2].strip()
            lines.append(f"   Approximate position: {position}.")
            if component.needs_review:
                lines.append("   This component needs review.")
    else:
        lines.append("No components were identified.")

    lines.extend(["", "Relationships:"])
    if analysis.connections:
        components_by_id = {component.id: component.name for component in analysis.components}
        for index, connection in enumerate(analysis.connections, start=1):
            source = components_by_id[connection.source_id]
            target = components_by_id[connection.target_id]
            lines.append(f"{index}. {_sentence(connection.relationship)}")
            lines.append(
                f"   From {source} to {target}; direction: {connection.direction}."
            )
            if connection.needs_review:
                lines.append("   This relationship needs review.")
    else:
        lines.append("No relationship descriptions are available in this analysis.")

    lines.extend(["", "Warnings:"])
    if analysis.warnings:
        lines.extend(f"- {warning}" for warning in analysis.warnings)
    else:
        lines.append("- None.")

    lines.extend(
        [
            "",
            "AI-generated descriptions and approximate positions, when present, are estimates "
            "and may be incorrect. OCR boxes locate text, not component boundaries. Review "
            "these notes before relying on them.",
            "",
        ]
    )
    return "\n".join(lines)
