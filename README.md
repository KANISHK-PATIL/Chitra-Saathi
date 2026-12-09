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

## User corrections and manual connections

`POST /correct` accepts the original analysis and one or more correction arrays.
It returns a new, fully validated schema 1.0 analysis; it does not mutate or
replace the submitted analysis:

```json
{
  "analysis": {
    "schema_version": "1.0",
    "diagram": {
      "title": "Unclear",
      "type": "Scientific illustration",
      "overview": "Description not available",
      "image": { "width": 100, "height": 60, "format": "png" }
    },
    "labels": [
      {
        "id": "label_1",
        "text": "Part A",
        "bounding_box": { "x": 5, "y": 5, "width": 30, "height": 10 },
        "ocr_confidence": 86
      }
    ],
    "components": [
      {
        "id": "part_1",
        "name": "Part A",
        "description": "A labeled diagram part.",
        "position": { "description": "Approximate: left region" },
        "label_ids": ["label_1"],
        "ai_confidence": null,
        "needs_review": true
      },
      {
        "id": "part_2",
        "name": "Part B",
        "description": "Another diagram part.",
        "position": { "description": "Approximate: right region" },
        "label_ids": [],
        "ai_confidence": null,
        "needs_review": true
      }
    ],
    "connections": [],
    "warnings": []
  },
  "corrections": {
    "labels": [
      { "source_label_id": "label_1", "text": "Corrected text", "component_id": "part_1" }
    ],
    "components": [
      { "id": "part_1", "description": "User-corrected description.", "position_description": "Upper region" },
      {
        "name": "Part C",
        "description": "A manually supplied component.",
        "position_description": "Approximate: lower region",
        "label_ids": []
      }
    ],
    "connections": [
      { "from": "manual_component_1", "to": "part_2", "relationship": "User-supplied relationship." }
    ]
  }
}
```

Save a full analysis and corrections in `correction-request.json`, then send it
with:

```sh
curl -H "Content-Type: application/json" \
  --data-binary @correction-request.json \
  http://localhost:3001/correct
```

Each correction array is optional, but at least one correction is required. Label corrections require
an existing `source_label_id`, add a separate `manual_label_N` record using the
source text box, and set its OCR confidence to `null`; original OCR labels and
confidence values are preserved. An optional `component_id` associates the
corrected label with a component in the submitted analysis or one added in the
same request. Component corrections can change
an existing component's `name`, `description`, and/or `position_description`,
or add a user-supplied component by omitting `id` and providing `name`,
`description`, and `position_description` (with optional existing `label_ids`).
New components receive a `manual_component_N` ID, `ai_confidence: null`, and
`needs_review: true`. Manual connections can refer to existing or newly added
component IDs, receive generated IDs and a direction derived from `from` and
`to`, and always remain `needs_review: true`. Invalid IDs/references or an
invalid resulting schema return `400 invalid_correction`.

All corrections and user-supplied connections remain marked for review. A
human-supplied connection is stored as supplied; the system does not
independently verify it. Send the returned analysis directly to `/export` to
produce notes containing the corrections and warnings.

The separate graph branch accepts the returned analysis inside its
`{"analysis": ...}` request field and uses stored `from`/`to` references. For
example, its `POST /graph/trace` request has `analysis`,
`start_component_id`, and `end_component_id`; `POST /graph/component` and
`POST /graph/connections` take `analysis` and `component_id`. That branch is
not integrated into this backend. After separate integration, only manually
supplied or otherwise stored connections can be used for path tracing;
automatically generated vision connections remain omitted.

## Diagram questions

`POST /chat` accepts a complete schema 1.0 analysis and a question:

```sh
curl -H "Content-Type: application/json" \
  --data-binary @chat-request.json \
  http://localhost:3001/chat
```

Create `chat-request.json` with the complete `/analyze` response as its
`analysis` value and a `question` string, for example: “Which labels are listed,
and are any connections stored?”

Chat uses Groq only when `VISION_PROVIDER=groq` and `GROQ_API_KEY` are set. It
uses the configured `GROQ_MODEL` and `VISION_TIMEOUT_MS`; there is no Gemini
fallback, retry, persistence, or conversation history. The request sends the
submitted analysis JSON (including OCR text) and question to Groq, but does not
send image bytes. Missing configuration returns `503 chat_unavailable`;
provider failures/timeouts return a safe error, and invalid JSON or references
return `502 invalid_chat_response`. The response contains an `answer`, validated
references to existing label/component/connection IDs, and a warning that
answers and references are not verified. Valid references identify analysis
records only; they do not prove the answer is correct. The prompt treats both
diagram text and the question as untrusted data and instructs the model not to
invent missing connections.

A successful response resembles:

```json
{
  "answer": "The OCR label reads Sun.",
  "references": [{ "type": "label", "id": "label_1" }],
  "warnings": ["AI answers and references are not verified; references identify analysis records only."]
}
```

## Optional vision analysis

Vision analysis is optional. Select exactly one provider with
`VISION_PROVIDER`; the default remains Gemini. For Groq:

```sh
export VISION_PROVIDER=groq
export GROQ_API_KEY="your-groq-key"
# Optional; defaults to qwen/qwen3.8-27b:
export GROQ_MODEL=qwen/qwen3.8-27b
export VISION_TIMEOUT_MS=20000
```

For Gemini, set `VISION_PROVIDER=gemini` and provide `VISION_API_KEY` (or the
legacy `GEMINI_API_KEY`); the default model is `gemini-3.6-flash`. Override it
with `VISION_MODEL` (or legacy `GEMINI_MODEL`). `AI_TIMEOUT_MS` remains an alias
for `VISION_TIMEOUT_MS`.

When Groq is selected, only `GROQ_API_KEY` is used for authentication; Gemini
keys are ignored and there is no automatic provider switch. Groq requests use
the image-capable chat completions format with JSON mode. Images and OCR label
context are sent to the selected provider whenever its key is configured,
including images with no OCR labels. Provider keys and request contents are not
logged.

Never put provider keys in frontend code or commit them to the repository.
Groq's free-plan availability, model access, rate limits, and quotas can change;
check the provider's current terms before relying on free usage. Provider usage
may incur charges, including if free-plan limits or terms change. Uploaded
images and OCR label context are sent to Groq or Gemini for `/analyze` whenever
the selected provider is configured; do not upload sensitive images unless
that transfer is acceptable. The `/chat` endpoint sends analysis text and the
question to Groq, not the image. Provider keys, authorization headers, image
bytes, and full provider requests are not logged. On missing keys, timeouts,
rate limits, invalid JSON, or failed vision validation, `/analyze` makes no
automatic retry and returns the validated OCR-only analysis with a warning.
Chat returns an explicit safe error instead of falling back to another
provider. Automated tests mock provider responses and make no network or paid
API calls.

The Gemini integration reuses `@google/generative-ai` 0.24.1 and its
`generateContent` request shape. This is a legacy SDK; Google recommends
migrating to `@google/genai`, which is outside this provider addition. Gemini 3
requests leave temperature at its default. A live Groq test on a heart diagram
completed, but its connections contained factual errors. Gemini has not had a
successful live analysis. Provider output remains unverified; schema validation
checks structure and references, not factual accuracy.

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
generated descriptions or relationships as verified facts. AI-proposed
connections are checked for valid references, then omitted from successful
vision responses because they are unverified; the response includes a warning
explaining this. Consequently, graph path tracing cannot generate paths from
these responses unless connections are supplied separately. A local OCR check
of `diagram-converted.png` recognized Aorta and split atrial labels, plus one
ventricle label, but also emitted noise and missed other heart labels. The
brain sample (`ocr-test2.png`) produced several readable structures such as
Cerebral hemisphere, Corpus callosum, Thalamus, Pons, Cerebellum, and Spinal
cord, alongside many false positives. The small rib sample (`ocr-test1.png`)
was especially noisy; the larger rib sample (`rib-new.jpeg`) recovered several
labels such as Sternum, Ribs 1-12, and Costal cartilage but still contained
noise. These are local observations, not a benchmark or guarantee, and no
image-specific OCR rules were added. Adaptive OCR preprocessing improved
recognition only partially and still misses or misreads labels. Treat OCR
output as unverified, even when its confidence is high.

Run the offline test suites with:

```sh
python/.venv/bin/pytest -q python/tests
npm test --prefix backend
```