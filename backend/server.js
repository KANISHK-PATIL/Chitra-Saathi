const fs = require("node:fs");
const { spawn } = require("node:child_process");
const path = require("node:path");
const express = require("express");
const helmet = require("helmet");
const multer = require("multer");
const { analyzeWithVision } = require("./vision");
const {
  GraphError,
  createGraph,
  getConnections,
  lookupComponent,
  tracePath,
} = require("./graph");

const app = express();
const repositoryRoot = path.resolve(__dirname, "..");
const maxUploadBytes = positiveInteger(process.env.MAX_UPLOAD_BYTES, 10 * 1024 * 1024);
const workerTimeoutMs = positiveInteger(process.env.WORKER_TIMEOUT_MS, 45_000);
const maxWorkerOutputBytes = positiveInteger(
  process.env.MAX_WORKER_OUTPUT_BYTES,
  2 * 1024 * 1024
);

class RequestError extends Error {
  constructor(status, code, message, internalMessage = "") {
    super(message);
    this.status = status;
    this.code = code;
    this.internalMessage = internalMessage;
  }
}

function positiveInteger(value, fallback) {
  const parsed = Number.parseInt(value, 10);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : fallback;
}

function defaultPythonExecutable() {
  const virtualenvPython = process.platform === "win32"
    ? path.join(repositoryRoot, "python", ".venv", "Scripts", "python.exe")
    : path.join(repositoryRoot, "python", ".venv", "bin", "python");
  return fs.existsSync(virtualenvPython) ? virtualenvPython : "python3";
}

function supportedImage(file) {
  const extension = path.extname(file.originalname || "").toLowerCase();
  const expectedMime = extension === ".png"
    ? "image/png"
    : [".jpg", ".jpeg"].includes(extension)
      ? "image/jpeg"
      : null;
  return expectedMime !== null && file.mimetype.toLowerCase() === expectedMime;
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: maxUploadBytes,
    files: 1,
    fields: 0,
    parts: 1,
  },
  fileFilter(_req, file, callback) {
    if (!supportedImage(file)) {
      callback(new RequestError(415, "unsupported_file_type", "Upload a JPG or PNG image."));
      return;
    }
    callback(null, true);
  },
});

app.disable("x-powered-by");
app.use(helmet());
app.use(express.json({ limit: "1mb", strict: true }));

function runWorker(action, payload) {
  return new Promise((resolve, reject) => {
    const executable = process.env.PYTHON_EXECUTABLE || process.env.PYTHON || defaultPythonExecutable();
    const child = spawn(executable, ["-m", "python.preprocess"], {
      cwd: repositoryRoot,
      shell: false,
      stdio: ["pipe", "pipe", "pipe"],
      env: process.env,
    });
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    let outputTooLarge = false;
    const timeout = setTimeout(() => {
      timedOut = true;
      child.kill("SIGKILL");
    }, workerTimeoutMs);

    child.stdout.on("data", (chunk) => {
      stdout += chunk.toString("utf8");
      if (Buffer.byteLength(stdout, "utf8") > maxWorkerOutputBytes) {
        outputTooLarge = true;
        child.kill("SIGKILL");
      }
    });
    child.stderr.on("data", (chunk) => {
      if (Buffer.byteLength(stderr, "utf8") < 16_384) {
        stderr += chunk.toString("utf8").slice(0, 16_384);
      }
    });
    child.on("error", (error) => {
      clearTimeout(timeout);
      reject(new RequestError(
        503,
        "ocr_unavailable",
        "Text recognition is temporarily unavailable. Please try again later.",
        error.message
      ));
    });
    child.on("close", (code) => {
      clearTimeout(timeout);
      if (timedOut) {
        reject(new RequestError(
          503,
          "ocr_timeout",
          "Text recognition took too long. Please try again with a smaller image.",
          stderr
        ));
        return;
      }
      if (outputTooLarge) {
        reject(new RequestError(502, "worker_output_too_large", "The diagram could not be processed."));
        return;
      }
      let result;
      try {
        result = JSON.parse(stdout);
      } catch {
        reject(new RequestError(
          502,
          "invalid_worker_response",
          "The diagram could not be processed.",
          `worker exit=${code}; ${stderr}`
        ));
        return;
      }
      if (!result.ok) {
        reject(new RequestError(
          result.status || 500,
          result.code || "analysis_error",
          result.message || "The diagram could not be processed.",
          stderr
        ));
        return;
      }
      resolve(result);
    });
    child.stdin.on("error", () => {});
    child.stdin.end(JSON.stringify({ action, ...payload }));
  });
}

app.post("/analyze", upload.single("image"), async (req, res, next) => {
  try {
    if (!req.file) {
      throw new RequestError(400, "missing_file", "Choose a JPG or PNG image to analyze.");
    }
    if (req.file.size === 0) {
      throw new RequestError(400, "empty_file", "The uploaded image is empty.");
    }
    const result = await runWorker("analyze", {
      image_base64: req.file.buffer.toString("base64"),
    });
    const visionResult = await analyzeWithVision(
      result.data,
      req.file.buffer,
      req.file.mimetype
    );
    if (!visionResult.usedVision) {
      const validated = await runWorker("validate", {
        analysis: visionResult.analysis,
      });
      res.status(200).json(validated.data);
      return;
    }

    try {
      const validated = await runWorker("validate", {
        analysis: visionResult.analysis,
      });
      res.status(200).json(validated.data);
    } catch (validationError) {
      console.error(
        "Vision result failed final schema validation; returning OCR-only results:",
        validationError.message
      );
      const fallback = {
        ...result.data,
        warnings: [
          ...result.data.warnings,
          "Vision output did not pass schema validation; this response contains OCR-only results.",
        ],
      };
      const validatedFallback = await runWorker("validate", { analysis: fallback });
      res.status(200).json(validatedFallback.data);
    }
  } catch (error) {
    next(error);
  }
});

app.post("/export", async (req, res, next) => {
  try {
    const result = await runWorker("export", { analysis: req.body });
    res
      .status(200)
      .set("Content-Type", "text/plain; charset=utf-8")
      .set("Content-Disposition", 'attachment; filename="diagram-analysis.txt"')
      .send(result.text);
  } catch (error) {
    next(error);
  }
});

async function loadGraphRequest(body) {
  if (
    !body
    || typeof body !== "object"
    || Array.isArray(body)
    || !body.analysis
    || typeof body.analysis !== "object"
    || Array.isArray(body.analysis)
  ) {
    throw new RequestError(
      400,
      "invalid_analysis",
      "A valid schema_version 1.0 analysis is required."
    );
  }
  const validated = await runWorker("validate", { analysis: body.analysis });
  return { graph: createGraph(validated.data), body };
}

function graphErrorResponse(error, next) {
  if (error instanceof GraphError) {
    next(new RequestError(error.status, error.code, error.message));
    return true;
  }
  return false;
}

app.post("/graph/component", async (req, res, next) => {
  try {
    const { graph, body } = await loadGraphRequest(req.body);
    res.status(200).json(lookupComponent(graph, body.component_id));
  } catch (error) {
    if (!graphErrorResponse(error, next)) {
      next(error);
    }
  }
});

app.post("/graph/connections", async (req, res, next) => {
  try {
    const { graph, body } = await loadGraphRequest(req.body);
    res.status(200).json(getConnections(graph, body.component_id));
  } catch (error) {
    if (!graphErrorResponse(error, next)) {
      next(error);
    }
  }
});

app.post("/graph/trace", async (req, res, next) => {
  try {
    const { graph, body } = await loadGraphRequest(req.body);
    res.status(200).json(
      tracePath(graph, body.start_component_id, body.end_component_id)
    );
  } catch (error) {
    if (!graphErrorResponse(error, next)) {
      next(error);
    }
  }
});

app.use((error, _req, res, next) => {
  if (res.headersSent) {
    next(error);
    return;
  }
  if (error instanceof multer.MulterError) {
    const tooLarge = error.code === "LIMIT_FILE_SIZE";
    res.status(tooLarge ? 413 : 400).json({
      code: tooLarge ? "file_too_large" : "invalid_upload",
      error: tooLarge
        ? "The uploaded file exceeds the allowed size."
        : "The upload request is invalid.",
    });
    return;
  }
  if (error instanceof SyntaxError && error.status === 400 && "body" in error) {
    res.status(400).json({ code: "invalid_json", error: "The JSON request body is invalid." });
    return;
  }
  if (error instanceof RequestError) {
    if (error.internalMessage) {
      console.error(`Request processing error (${error.code}): ${error.internalMessage}`);
    }
    res.status(error.status).json({ code: error.code, error: error.message });
    return;
  }
  console.error("Unexpected request failure:", error);
  res.status(500).json({
    code: "internal_error",
    error: "The request could not be completed.",
  });
});

if (require.main === module) {
  const port = positiveInteger(process.env.PORT, 3001);
  app.listen(port, "0.0.0.0", () => {
    console.log(`Chitra Saathi API listening on port ${port}`);
  });
}

module.exports = { app, runWorker };