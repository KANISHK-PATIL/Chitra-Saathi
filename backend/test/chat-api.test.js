const assert = require("node:assert/strict");
const http = require("node:http");
const test = require("node:test");
const { app } = require("../server");

const analysis = {
  schema_version: "1.0",
  diagram: {
    title: "Test diagram",
    type: "Scientific illustration",
    overview: "A sample diagram.",
    image: { width: 40, height: 30, format: "png" },
  },
  labels: [
    {
      id: "label_1",
      text: "Sun",
      bounding_box: { x: 1, y: 1, width: 10, height: 5 },
      ocr_confidence: 90,
    },
  ],
  components: [
    {
      id: "sun",
      name: "Sun",
      description: "A labeled object.",
      position: { description: "Approximate: upper region" },
      label_ids: ["label_1"],
      ai_confidence: null,
      needs_review: true,
    },
  ],
  connections: [],
  warnings: [],
};

function postJson(port, path, payload) {
  return new Promise((resolve, reject) => {
    const body = JSON.stringify(payload);
    const request = http.request(
      {
        host: "127.0.0.1",
        port,
        path,
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Content-Length": Buffer.byteLength(body),
        },
      },
      (response) => {
        let responseBody = "";
        response.setEncoding("utf8");
        response.on("data", (chunk) => {
          responseBody += chunk;
        });
        response.on("end", () => {
          resolve({ status: response.statusCode, body: JSON.parse(responseBody) });
        });
      }
    );
    request.on("error", reject);
    request.end(body);
  });
}

test("POST /chat validates analysis, returns safe answers, and handles provider failures", async () => {
  const savedEnvironment = {
    VISION_PROVIDER: process.env.VISION_PROVIDER,
    GROQ_API_KEY: process.env.GROQ_API_KEY,
    GROQ_MODEL: process.env.GROQ_MODEL,
    VISION_TIMEOUT_MS: process.env.VISION_TIMEOUT_MS,
    PYTHON_EXECUTABLE: process.env.PYTHON_EXECUTABLE,
  };
  const originalFetch = globalThis.fetch;
  process.env.VISION_PROVIDER = "groq";
  process.env.GROQ_API_KEY = "test-key-not-a-secret";
  process.env.GROQ_MODEL = "test-model";
  process.env.VISION_TIMEOUT_MS = "1000";
  process.env.PYTHON_EXECUTABLE = "python3";

  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const { port } = server.address();
  let calls = 0;
  let requestBody;
  globalThis.fetch = async (_url, options) => {
    calls += 1;
    requestBody = JSON.parse(options.body);
    return {
      ok: true,
      json: async () => ({
        choices: [{
          message: {
            content: JSON.stringify({
              answer: "The analysis contains the OCR label Sun.",
              references: [{ type: "label", id: "label_1" }],
            }),
          },
        }],
      }),
    };
  };

  try {
    const success = await postJson(port, "/chat", {
      analysis,
      question: "Which label is present?",
    });
    assert.equal(success.status, 200);
    assert.deepEqual(success.body.references, [{ type: "label", id: "label_1" }]);
    assert.equal(calls, 1);
    assert.deepEqual(requestBody.response_format, { type: "json_object" });
    assert.match(requestBody.messages[1].content, /Which label is present/);
    assert.equal(requestBody.messages[1].content.includes("image_url"), false);

    globalThis.fetch = async () => {
      calls += 1;
      return {
        ok: true,
        json: async () => ({
          choices: [{
            message: {
              content: JSON.stringify({
                answer: "Unsupported reference.",
                references: [{ type: "connection", id: "invented" }],
              }),
            },
          }],
        }),
      };
    };
    const invalid = await postJson(port, "/chat", { analysis, question: "Trace it." });
    assert.equal(invalid.status, 502);
    assert.equal(invalid.body.code, "invalid_chat_response");
    assert.equal(calls, 2);

    globalThis.fetch = async () => {
      calls += 1;
      return { ok: false, status: 429 };
    };
    const unavailable = await postJson(port, "/chat", { analysis, question: "Try again?" });
    assert.equal(unavailable.status, 503);
    assert.equal(unavailable.body.code, "chat_unavailable");
    assert.equal(calls, 3);
  } finally {
    globalThis.fetch = originalFetch;
    for (const [name, value] of Object.entries(savedEnvironment)) {
      if (value === undefined) {
        delete process.env[name];
      } else {
        process.env[name] = value;
      }
    }
    await new Promise((resolve) => server.close(resolve));
  }
});
