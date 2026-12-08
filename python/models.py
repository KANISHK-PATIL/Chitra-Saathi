from __future__ import annotations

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


def _sentence(text: str) -> str:
    return text.rstrip(".!?") + "."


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
        for index, label in enumerate(analysis.labels, start=1):
            confidence = (
                "not available"
                if label.ocr_confidence is None
                else f"{label.ocr_confidence:g}%"
            )
            box = label.bounding_box
            lines.append(
                f'{index}. The recognized label is "{label.text}"; OCR confidence is '
                f"{confidence}; its text bounding box is x={box.x}, y={box.y}, "
                f"width={box.width}, height={box.height} pixels."
            )
    else:
        lines.append("No readable text labels were identified.")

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
