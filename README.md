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
may incur charges. On missing keys, timeouts, rate limits, invalid JSON, or
failed validation, the service makes no automatic retry and returns the
validated OCR-only analysis with a warning. Automated tests mock provider
responses and make no network or paid API calls.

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
these responses unless independently verified connections are provided.
Adaptive OCR preprocessing improved recognition only partially in a local
heart-diagram test; it still misses or misreads labels and can produce
false-positive text. Treat OCR output as unverified, even when its confidence
is high.

Run the offline test suites with:

```sh
python/.venv/bin/pytest -q python/tests
npm test --prefix backend
```