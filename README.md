# Diagram recognition and accessible text export

The backend exposes OCR and optional vision analysis, plus a UTF-8 plain-text
export. It uses Python, Node.js, OpenCV, Pillow, Pydantic, and Tesseract OCR.

## Setup

Install Node.js and Python 3. Install Tesseract and its English (`eng`) language
data: `brew install tesseract` on macOS or `sudo apt install tesseract-ocr` on
Debian/Ubuntu. On Windows, install a Tesseract distribution and set
`TESSERACT_CMD` to the executable path.

```sh
python3 -m venv python/.venv
python/.venv/bin/pip install -r python/requirements-dev.txt
npm ci --prefix backend
npm start --prefix backend
```

The API listens on port `3001` by default. Set `PYTHON_EXECUTABLE` if the
backend should use a different Python executable.

## API

`POST /analyze` accepts one multipart file field named `image`. Upload a JPG or
PNG image:

```sh
curl -F "image=@diagram.png" \
  -o analysis.json \
  http://localhost:3001/analyze
```

The JSON response follows `schema_version: "1.0"`: it contains diagram title,
type, overview and image metadata, OCR labels with text bounding boxes,
components, connections, and warnings. OCR boxes describe printed labels only;
they are not component positions. Without vision analysis, components and
connections remain empty and the response says that vision analysis was not
performed. If a valid image contains no readable text, the service still
returns `200`; when vision is configured it can analyze the image and return
unlabelled estimates with review warnings. If vision is not configured or
fails, components and connections remain empty with an OCR-only warning.
Missing Tesseract returns a structured `503` error (`ocr_unavailable`).

`POST /export` accepts the analysis JSON returned by `/analyze` and sends a
downloadable UTF-8 text file:

```sh
curl -H "Content-Type: application/json" \
  --data-binary @analysis.json \
  -o diagram-analysis.txt \
  http://localhost:3001/export
```

Both endpoints use the schema above. The older `diagram_type` and
`image_width`/`image_height` response shape is not supported; this is an
intentional alignment with the agreed schema, and incompatible export requests
receive a `400 invalid_diagram` response.

## In-memory graph exploration

The graph endpoints accept an existing schema 1.0 analysis in each request.
They validate the analysis and all references, then build a temporary
component-ID map and directed adjacency lists from each connection's `from`
and `to` fields. Nothing is persisted. Components are looked up by ID only;
names are display text and are not assumed unique.

Look up a component:

```sh
jq -n --slurpfile analysis analysis.json \
  '{analysis: $analysis[0], component_id: "left_ventricle"}' |
  curl -H "Content-Type: application/json" --data-binary @- \
    http://localhost:3001/graph/component
```

The response contains the component's ID, name, description, position, review
status and any review warning.

Get its incoming and outgoing stored connections:

```sh
jq -n --slurpfile analysis analysis.json \
  '{analysis: $analysis[0], component_id: "left_ventricle"}' |
  curl -H "Content-Type: application/json" --data-binary @- \
    http://localhost:3001/graph/connections
```

The response has separate `incoming` and `outgoing` arrays. Each entry
preserves the connection ID, endpoint IDs and names, relationship description,
and review status. An isolated component returns empty arrays and a clear
message.

Trace the shortest directed path by number of stored connections:

```sh
jq -n --slurpfile analysis analysis.json \
  '{analysis: $analysis[0], start_component_id: "left_ventricle", end_component_id: "aorta"}' |
  curl -H "Content-Type: application/json" --data-binary @- \
    http://localhost:3001/graph/trace
```

A successful response contains an ordered `components` list and `steps` with
the original relationship descriptions, stored direction, and review warnings.
For example:

```json
{
  "found": true,
  "message": "Found a path with 1 directed stored connection(s).",
  "steps": [
    {
      "id": "connection_1",
      "stored_direction": "outgoing",
      "from": {"id": "left_ventricle", "name": "Left Ventricle"},
      "to": {"id": "aorta", "name": "Aorta"},
      "relationship": "Blood flows from the left ventricle into the aorta.",
      "direction": "left_ventricle_to_aorta",
      "needs_review": true,
      "review_warning": "This stored relationship is marked as needing review and is not verified.",
      "text": "From Left Ventricle (left_ventricle) to Aorta (aorta): Blood flows from the left ventricle into the aorta."
    }
  ]
}
```

The API reports a path according only to the supplied `from`/`to` references;
it does not interpret a connection as blood flow, process flow, or verified
causality. AI-generated connections remain unverified and carry review
warnings. If no directed path is present in the supplied data, the response
message is exactly `No path was found in the available diagram data.` This
does not establish that no path exists in the real diagram. Invalid analyses
or references return a JSON error; unknown component IDs return
`404 component_not_found`.

## Optional vision analysis

Vision analysis is disabled unless a server-side Gemini key is configured.
Without a key, the service remains OCR-only and makes no provider request.

```sh
export VISION_PROVIDER=gemini
export VISION_API_KEY="your-key"
# Optional:
export VISION_MODEL=gemini-2.0-flash
export VISION_TIMEOUT_MS=20000
```

`GEMINI_API_KEY`, `GEMINI_MODEL`, and `AI_TIMEOUT_MS` are accepted as legacy
aliases. Never put provider keys in frontend code or commit them to the
repository. Provider usage may incur charges; this project makes no claim that
the configured service is free. Images are sent to Gemini whenever a key is
configured, including images with no OCR labels. Automated tests mock provider
responses and do not make network or paid API calls. If the provider fails,
returns malformed data, or references unknown labels/components, the service
returns validated OCR-only data with a warning.

## Limits and known limitations

Uploads are limited by `MAX_UPLOAD_BYTES` (default 10 MiB) and
`MAX_IMAGE_PIXELS` (default 20 million decoded pixels). OCR language, pass
selection threshold, low-confidence warning threshold, and timeout can be set
with `OCR_LANGUAGE`, `OCR_CONFIDENCE_THRESHOLD` (default 40),
`OCR_LOW_CONFIDENCE_WARNING_THRESHOLD` (default 70), and
`OCR_TIMEOUT_SECONDS`. The warning threshold is separate from the OCR pass
selection threshold, so changing it does not change pass selection. Labels
below it are retained and explicitly identified in warnings; labels with
missing confidence are also retained and reported as unrated. A threshold of
70 is a heuristic, not a guarantee of correctness. OCR confidence applies only
to recognized text and does not measure the accuracy of AI-generated
components or relationships. AI-generated component positions and
relationships are estimates and are marked for review; AI confidence is `null`
because the provider does not supply a meaningful calibrated score. OCR quality
depends on image quality and installed Tesseract language data. Do not treat
generated descriptions or relationships as verified facts.

Run the offline test suites with:

```sh
python/.venv/bin/pytest -q python/tests
npm test --prefix backend
```