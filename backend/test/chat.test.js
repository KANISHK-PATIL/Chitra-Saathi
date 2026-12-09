const assert = require("node:assert/strict");
const test = require("node:test");
const { ChatError, answerDiagramQuestion } = require("../chat");
const {
  GROQ_CHAT_COMPLETIONS_URL,
  GroqOutputError,
  GroqRequestError,
} = require("../groq");

const analysis = {
  schema_version: "1.0",
  diagram: {
    title: "Unclear",
    type: "Scientific illustration",
    overview: "A diagram with two labeled parts.",
    image: { width: 100, height: 60, format: "png" },
  },
  labels: [
    {
      id: "label_1",
      text: "Sun",
      bounding_box: { x: 5, y: 3, width: 20, height: 8 },
      ocr_confidence: 92,
    },
  ],
  components: [
    {
      id: "sun",
      name: "Sun",
      description: "A labeled circular object.",
      position: { description: "Approximate: upper region" },
      label_ids: ["label_1"],
      ai_confidence: null,
      needs_review: true,
    },
    {
      id: "plant",
      name: "Plant",
      description: "A labeled plant.",
      position: { description: "Approximate: lower region" },
      label_ids: [],
      ai_confidence: null,
      needs_review: true,
    },
  ],
  connections: [],
  warnings: ["No stored connections are available."],
};

const groqConfig = {
  provider: "groq",
  apiKey: "test-groq-key",
  model: "test-model",
  timeoutMs: 1000,
};

test("chat returns a mocked answer with only valid analysis references", async () => {
  let request;
  const result = await answerDiagramQuestion(analysis, "What labels are present?", {
    config: groqConfig,
    requestJson: async (options) => {
      request = options;
      return {
        answer: "The OCR label reads Sun.",
        references: [{ type: "label", id: "label_1" }],
      };
    },
  });

  assert.equal(result.answer, "The OCR label reads Sun.");
  assert.deepEqual(result.references, [{ type: "label", id: "label_1" }]);
  assert.ok(result.warnings[0].includes("not verified"));
  assert.equal(request.apiKey, "test-groq-key");
  assert.match(request.messages[0].content, /untrusted data/);
  assert.match(request.messages[0].content, /Never invent missing/);
  const userContent = JSON.parse(request.messages[1].content);
  assert.equal(userContent.question, "What labels are present?");
  assert.deepEqual(userContent.analysis.connections, []);
});

test("chat sends analysis text in Groq JSON mode without image data", async () => {
  let url;
  let body;
  const result = await answerDiagramQuestion(analysis, "Are connections listed?", {
    config: groqConfig,
    requestJson: async (options) => {
      const { requestGroqJson } = require("../groq");
      return requestGroqJson({
        ...options,
        fetchImpl: async (requestUrl, requestOptions) => {
          url = requestUrl;
          body = JSON.parse(requestOptions.body);
          return {
            ok: true,
            json: async () => ({
              choices: [{
                message: {
                  content: JSON.stringify({
                    answer: "No connection descriptions are available in this analysis.",
                    references: [],
                  }),
                },
              }],
            }),
          };
        },
      });
    },
  });

  assert.equal(url, GROQ_CHAT_COMPLETIONS_URL);
  assert.deepEqual(body.response_format, { type: "json_object" });
  assert.equal(body.messages[1].content.includes("image_url"), false);
  assert.match(body.messages[1].content, /Are connections listed/);
  assert.match(result.answer, /No connection descriptions/);
});

test("chat does not call Groq when it is not explicitly configured with a key", async () => {
  let called = false;
  await assert.rejects(
    answerDiagramQuestion(analysis, "Question?", {
      config: { ...groqConfig, apiKey: "" },
      requestJson: async () => {
        called = true;
      },
    }),
    (error) => error instanceof ChatError && error.code === "chat_unavailable"
  );
  await assert.rejects(
    answerDiagramQuestion(analysis, "Question?", {
      config: { ...groqConfig, provider: "gemini" },
      requestJson: async () => {
        called = true;
      },
    }),
    (error) => error instanceof ChatError && error.code === "chat_unavailable"
  );
  assert.equal(called, false);
});

test("provider failures and timeouts return safe errors without retrying", async () => {
  for (const failure of [
    new GroqRequestError(429),
    Object.assign(new Error("request aborted"), { name: "AbortError" }),
  ]) {
    let calls = 0;
    await assert.rejects(
      answerDiagramQuestion(analysis, "Question?", {
        config: groqConfig,
        requestJson: async () => {
          calls += 1;
          throw failure;
        },
      }),
      (error) =>
        error instanceof ChatError
        && error.status === 503
        && error.code === "chat_unavailable"
        && !error.message.includes("429")
    );
    assert.equal(calls, 1);
  }
});

test("malformed provider JSON and invalid references are rejected", async () => {
  await assert.rejects(
    answerDiagramQuestion(analysis, "Question?", {
      config: groqConfig,
      requestJson: async () => {
        throw new GroqOutputError();
      },
    }),
    (error) => error instanceof ChatError && error.code === "invalid_chat_response"
  );
  await assert.rejects(
    answerDiagramQuestion(analysis, "Question?", {
      config: groqConfig,
      requestJson: async () => ({
        answer: "A response with a fabricated reference.",
        references: [{ type: "connection", id: "invented" }],
      }),
    }),
    (error) => error instanceof ChatError && error.code === "invalid_chat_response"
  );
});

test("chat rejects empty and oversized questions before making provider requests", async () => {
  let called = false;
  for (const question of ["   ", "x".repeat(2001)]) {
    await assert.rejects(
      answerDiagramQuestion(analysis, question, {
        config: groqConfig,
        requestJson: async () => {
          called = true;
        },
      }),
      (error) => error instanceof ChatError && error.code === "invalid_question"
    );
  }
  assert.equal(called, false);
});
