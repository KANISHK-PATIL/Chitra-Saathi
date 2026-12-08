const assert = require("node:assert/strict");
const test = require("node:test");
const { analyzeWithVision, visionConfiguration } = require("../vision");

const analysis = {
  schema_version: "1.0",
  diagram: {
    title: "Unclear",
    type: "Unclear",
    overview: "Description not available",
    image: { width: 100, height: 60, format: "png" },
  },
  labels: [
    {
      id: "label_1",
      text: "Sun",
      bounding_box: { x: 1, y: 1, width: 20, height: 10 },
      ocr_confidence: 92,
    },
    {
      id: "label_2",
      text: "Plant",
      bounding_box: { x: 40, y: 30, width: 20, height: 10 },
      ocr_confidence: 90,
    },
  ],
  components: [],
  connections: [],
  warnings: ["Vision analysis was not performed; this result contains OCR labels only."],
};

function validProposal() {
  return {
    title: "Plant growth",
    type: "Scientific illustration",
    overview: "The image shows sunlight reaching a plant.",
    components: [
      {
        name: "Sun",
        description: "A bright object shown above the plant.",
        position: { description: "Upper left region" },
        label_ids: ["label_1"],
      },
      {
        name: "Plant",
        description: "A plant shown below the sun.",
        position: { description: "Lower right region" },
        label_ids: ["label_2"],
      },
      {
        name: "Soil",
        description: "The ground supporting the plant.",
        position: { description: "Bottom of the image" },
        label_ids: [],
      },
    ],
    connections: [
      {
        from_index: 0,
        to_index: 1,
        relationship: "Sunlight reaches the plant.",
      },
    ],
  };
}

async function withSilentConsole(callback) {
  const originalError = console.error;
  console.error = () => {};
  try {
    return await callback();
  } finally {
    console.error = originalError;
  }
}

test("vision configuration defaults to gemini-3.6-flash", () => {
  const config = visionConfiguration({});

  assert.deepEqual(config, {
    provider: "gemini",
    apiKey: "",
    model: "gemini-3.6-flash",
    timeoutMs: 20_000,
  });
});

test("vision and legacy environment overrides select the configured model", () => {
  const config = visionConfiguration({
    VISION_PROVIDER: "gemini",
    VISION_API_KEY: "test-key",
    VISION_MODEL: "test-model",
    VISION_TIMEOUT_MS: "12000",
  });
  const legacyModelConfig = visionConfiguration({
    GEMINI_MODEL: "legacy-override",
  });
  const preferredModelConfig = visionConfiguration({
    VISION_MODEL: "preferred-override",
    GEMINI_MODEL: "legacy-override",
  });

  assert.deepEqual(config, {
    provider: "gemini",
    apiKey: "test-key",
    model: "test-model",
    timeoutMs: 12000,
  });
  assert.equal(legacyModelConfig.model, "legacy-override");
  assert.equal(preferredModelConfig.model, "preferred-override");
});

test("no API key keeps results OCR-only without calling the provider", async () => {
  let called = false;
  const result = await analyzeWithVision(analysis, Buffer.from("image"), "image/png", {
    config: { provider: "gemini", apiKey: "", model: "test-model", timeoutMs: 1000 },
    requestProposal: async () => {
      called = true;
      return validProposal();
    },
  });

  assert.equal(called, false);
  assert.equal(result.usedVision, false);
  assert.equal(result.analysis.components.length, 0);
  assert.ok(result.analysis.warnings.some((warning) => warning.includes("not configured")));
});

test("no OCR labels and no API key keeps empty OCR-only results with a warning", async () => {
  const noText = { ...analysis, labels: [] };
  let called = false;
  const result = await analyzeWithVision(noText, Buffer.from("image"), "image/png", {
    config: { provider: "gemini", apiKey: "", model: "test-model", timeoutMs: 1000 },
    requestProposal: async () => {
      called = true;
      return validProposal();
    },
  });

  assert.equal(called, false);
  assert.equal(result.usedVision, false);
  assert.deepEqual(result.analysis.labels, []);
  assert.deepEqual(result.analysis.components, []);
  assert.deepEqual(result.analysis.connections, []);
  assert.ok(result.analysis.warnings.some((warning) => warning.includes("not configured")));
});

test("successful proposal creates IDs, estimates, references, and review flags in code", async () => {
  const result = await analyzeWithVision(analysis, Buffer.from("image"), "image/png", {
    config: { provider: "gemini", apiKey: "test-key", model: "test-model", timeoutMs: 1000 },
    requestProposal: async () => validProposal(),
  });
  const enriched = result.analysis;

  assert.equal(result.usedVision, true);
  assert.equal(enriched.diagram.title, "Plant growth");
  assert.deepEqual(
    enriched.components.map(({ id, label_ids, ai_confidence, needs_review }) => ({
      id,
      label_ids,
      ai_confidence,
      needs_review,
    })),
    [
      { id: "sun", label_ids: ["label_1"], ai_confidence: null, needs_review: true },
      { id: "plant", label_ids: ["label_2"], ai_confidence: null, needs_review: true },
      { id: "soil", label_ids: [], ai_confidence: null, needs_review: true },
    ]
  );
  assert.equal(enriched.components[0].position.description, "Approximate: Upper left region");
  assert.deepEqual(enriched.connections, [
    {
      id: "connection_1",
      from: "sun",
      to: "plant",
      relationship: "Sunlight reaches the plant.",
      direction: "sun_to_plant",
      needs_review: true,
    },
  ]);
  assert.ok(enriched.warnings.some((warning) => warning.includes("OCR boxes locate text")));
});

test("no OCR labels can still be analyzed with valid unlinked vision components", async () => {
  const noText = { ...analysis, labels: [] };
  const proposal = validProposal();
  for (const component of proposal.components) {
    component.label_ids = [];
  }

  const result = await analyzeWithVision(noText, Buffer.from("image"), "image/png", {
    config: { provider: "gemini", apiKey: "test-key", model: "test-model", timeoutMs: 1000 },
    requestProposal: async () => proposal,
  });

  assert.equal(result.usedVision, true);
  assert.deepEqual(result.analysis.labels, []);
  assert.equal(result.analysis.components.length, 3);
  assert.ok(result.analysis.components.every((component) => component.label_ids.length === 0));
  assert.equal(result.analysis.connections[0].from, "sun");
  assert.equal(result.analysis.connections[0].to, "plant");
  assert.ok(result.analysis.components.every((component) => component.needs_review));
  assert.ok(result.analysis.warnings.some((warning) => warning.includes("need review")));
});

test("no OCR labels and unavailable vision returns empty OCR-only results with a warning", async () => {
  const noText = { ...analysis, labels: [] };
  const result = await withSilentConsole(() =>
    analyzeWithVision(noText, Buffer.from("image"), "image/png", {
      config: { provider: "gemini", apiKey: "test-key", model: "test-model", timeoutMs: 1000 },
      requestProposal: async () => {
        throw new Error("provider unavailable");
      },
    })
  );

  assert.equal(result.usedVision, false);
  assert.deepEqual(result.analysis.labels, []);
  assert.deepEqual(result.analysis.components, []);
  assert.deepEqual(result.analysis.connections, []);
  assert.ok(result.analysis.warnings.some((warning) => warning.includes("OCR-only results")));
});

test("provider failures preserve OCR results and add an OCR-only warning", async () => {
  const result = await withSilentConsole(() =>
    analyzeWithVision(analysis, Buffer.from("image"), "image/png", {
      config: { provider: "gemini", apiKey: "test-key", model: "test-model", timeoutMs: 1000 },
      requestProposal: async () => {
        throw new Error("provider request failed");
      },
    })
  );

  assert.equal(result.usedVision, false);
  assert.deepEqual(result.analysis.labels, analysis.labels);
  assert.deepEqual(result.analysis.components, []);
  assert.ok(result.analysis.warnings.some((warning) => warning.includes("OCR-only results")));
});

test("unknown label IDs are rejected when there are no OCR labels", async () => {
  const noText = { ...analysis, labels: [] };
  const proposal = validProposal();
  proposal.components[0].label_ids = ["unknown_label"];

  const result = await withSilentConsole(() =>
    analyzeWithVision(noText, Buffer.from("image"), "image/png", {
      config: { provider: "gemini", apiKey: "test-key", model: "test-model", timeoutMs: 1000 },
      requestProposal: async () => proposal,
    })
  );

  assert.equal(result.usedVision, false);
  assert.equal(result.analysis.components.length, 0);
  assert.ok(result.analysis.warnings.some((warning) => warning.includes("OCR-only results")));
});

test("invalid connection indexes and malformed provider output fall back safely", async () => {
  const invalidProposal = validProposal();
  invalidProposal.connections[0].to_index = 100;
  const invalidResult = await withSilentConsole(() =>
    analyzeWithVision(analysis, Buffer.from("image"), "image/png", {
      config: { provider: "gemini", apiKey: "test-key", model: "test-model", timeoutMs: 1000 },
      requestProposal: async () => invalidProposal,
    })
  );
  const malformedResult = await withSilentConsole(() =>
    analyzeWithVision(analysis, Buffer.from("image"), "image/png", {
      config: { provider: "gemini", apiKey: "test-key", model: "test-model", timeoutMs: 1000 },
      requestProposal: async () => {
        throw new SyntaxError("invalid JSON");
      },
    })
  );

  assert.equal(invalidResult.usedVision, false);
  assert.equal(malformedResult.usedVision, false);
  assert.equal(malformedResult.analysis.diagram.title, "Unclear");
});

test("unsupported configured provider falls back without pretending to analyze", async () => {
  const result = await withSilentConsole(() =>
    analyzeWithVision(analysis, Buffer.from("image"), "image/png", {
      config: { provider: "unknown", apiKey: "test-key", model: "test-model", timeoutMs: 1000 },
    })
  );

  assert.equal(result.usedVision, false);
  assert.ok(result.analysis.warnings.some((warning) => warning.includes("OCR-only results")));
});
