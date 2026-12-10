
const { GoogleGenerativeAI } = require("@google/generative-ai");
const { requestGroqJson } = require("./groq");

const DEFAULT_GEMINI_MODEL = "gemini-3.6-flash";
const DEFAULT_GROQ_MODEL = "qwen/qwen3.8-27b";
const DEFAULT_TIMEOUT_MS = 30000;

const MAX_COMPONENTS = 100;
const MAX_CONNECTIONS = 200;

function positiveInteger(value, fallback) {
  const parsed = Number.parseInt(value, 10);

  return Number.isSafeInteger(parsed) && parsed > 0
    ? parsed
    : fallback;
}

function visionConfiguration(env = process.env) {
  const provider = (env.VISION_PROVIDER || "gemini").toLowerCase();

  const geminiApiKey =
    env.VISION_API_KEY || env.GEMINI_API_KEY || "";

  const groqApiKey = env.GROQ_API_KEY || "";

  const geminiModel =
    env.VISION_MODEL ||
    env.GEMINI_MODEL ||
    DEFAULT_GEMINI_MODEL;

  const groqModel =
    env.GROQ_MODEL || DEFAULT_GROQ_MODEL;

  const isGroq = provider === "groq";

  return {
    provider,
    apiKey: isGroq ? groqApiKey : geminiApiKey,
    model: isGroq ? groqModel : geminiModel,

    geminiApiKey,
    groqApiKey,
    geminiModel,
    groqModel,

    timeoutMs: positiveInteger(
      env.VISION_TIMEOUT_MS || env.AI_TIMEOUT_MS,
      DEFAULT_TIMEOUT_MS
    ),
  };
}

function requireText(value, field, maxLength = 1200) {
  if (
    typeof value !== "string" ||
    !value.trim() ||
    value.length > maxLength
  ) {
    throw new Error(`Vision response has an invalid ${field}.`);
  }

  return value.trim();
}

function requireObject(value, field, allowedFields) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error(`Vision response has an invalid ${field}.`);
  }

  if (
    Object.keys(value).some((key) => !allowedFields.has(key))
  ) {
    throw new Error(`Vision response has unsupported ${field} fields.`);
  }
}

function validateLabelIds(labelIds, knownIds, field) {
  if (!Array.isArray(labelIds)) {
    throw new Error(`Vision response has invalid label_ids for ${field}.`);
  }

  if (
    labelIds.some(
      (id) => typeof id !== "string" || !knownIds.has(id)
    )
  ) {
    throw new Error(
      `Vision response references an unknown label in ${field}.`
    );
  }

  if (new Set(labelIds).size !== labelIds.length) {
    throw new Error(`Vision response repeats a label in ${field}.`);
  }

  return labelIds;
}

function componentIdFor(name, usedIds) {
  const slug = name
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");

  const base = slug || `component_${usedIds.size + 1}`;

  let candidate = base;
  let suffix = 2;

  while (usedIds.has(candidate)) {
    candidate = `${base}_${suffix}`;
    suffix++;
  }

  usedIds.add(candidate);
  return candidate;
}

function normalizePosition(position) {
  let description = "Position uncertain";

  if (typeof position === "string" && position.trim()) {
    description = position.trim();
  } else if (
    position &&
    typeof position === "object" &&
    !Array.isArray(position) &&
    typeof position.description === "string" &&
    position.description.trim()
  ) {
    description = position.description.trim();
  }

  return description;
}

function approximatePosition(description) {
  const cleanDescription = requireText(
    description,
    "position description",
    300
  );

  return /\bapproximate(?:ly)?\b/i.test(cleanDescription)
    ? cleanDescription
    : `Approximate: ${cleanDescription}`;
}

function validateAndApplyProposal(proposal, analysis) {
  requireObject(
    proposal,
    "proposal",
    new Set([
      "title",
      "type",
      "overview",
      "components",
      "connections",
    ])
  );

  if (
    !Array.isArray(proposal.components) ||
    proposal.components.length > MAX_COMPONENTS
  ) {
    throw new Error("Vision response has an invalid components array.");
  }

  if (
    !Array.isArray(proposal.connections) ||
    proposal.connections.length > MAX_CONNECTIONS
  ) {
    throw new Error("Vision response has an invalid connections array.");
  }

  const knownLabels = new Set(
    (analysis.labels || []).map((label) => label.id)
  );

  const usedComponentIds = new Set();

  const components = proposal.components.map((candidate, index) => {
    requireObject(
      candidate,
      `component ${index}`,
      new Set([
        "name",
        "description",
        "position",
        "label_ids",
      ])
    );

    const name = requireText(
      candidate.name,
      `component ${index} name`
    );

    const positionDescription = normalizePosition(
      candidate.position
    );

    return {
      id: componentIdFor(name, usedComponentIds),
      name,

      description: requireText(
        candidate.description,
        `component ${index} description`
      ),

      position: {
        description: approximatePosition(positionDescription),
      },

      label_ids: validateLabelIds(
        candidate.label_ids,
        knownLabels,
        `component ${index}`
      ),

      ai_confidence: null,
      needs_review: true,
    };
  });

  proposal.connections.forEach((candidate, index) => {
    requireObject(
      candidate,
      `connection ${index}`,
      new Set([
        "from_index",
        "to_index",
        "relationship",
      ])
    );

    const {
      from_index: fromIndex,
      to_index: toIndex,
    } = candidate;

    if (
      !Number.isInteger(fromIndex) ||
      !Number.isInteger(toIndex) ||
      fromIndex < 0 ||
      toIndex < 0 ||
      fromIndex >= components.length ||
      toIndex >= components.length ||
      fromIndex === toIndex
    ) {
      throw new Error(
        `Vision response has invalid endpoints for connection ${index}.`
      );
    }

    requireText(
      candidate.relationship,
      `connection ${index} relationship`
    );
  });

  const warnings = (analysis.warnings || []).filter(
    (warning) =>
      !warning.startsWith("Vision analysis was not performed")
  );

  warnings.push(
    "AI-generated overview, components, and approximate positions are estimates and need review. OCR boxes locate text labels only."
  );

  warnings.push(
    "AI-generated connections were omitted because they are unverified."
  );

  return {
    ...analysis,

    diagram: {
      ...analysis.diagram,
      title: requireText(proposal.title, "diagram title"),
      type: requireText(proposal.type, "diagram type"),
      overview: requireText(proposal.overview, "diagram overview"),
    },

    components,
    connections: [],
    warnings,
  };
}

// General-purpose educational image analysis prompt.
// Works with diagrams, charts, maps, timelines, infographics,
// flowcharts, scientific illustrations and other visual material.
function createPrompt(analysis) {
  return [
    "You are an expert visual analysis assistant helping students who cannot see an image.",
    "",
    "Analyze the ATTACHED IMAGE itself. Do not depend only on OCR text.",
    "The image may be a textbook diagram, scientific illustration, flowchart, graph, chart, map, timeline, infographic, labelled photograph, educational poster, or another visual.",
    "",
    "YOUR TASK:",
    "1. Identify what the complete image represents.",
    "2. Give it a short, meaningful title.",
    "3. Identify its visual type.",
    "4. Explain the overall purpose and main idea in clear, student-friendly language.",
    "5. Identify the important visible components and explain their appearance, purpose, and approximate location.",
    "6. Describe visible arrows, lines, connections, directions, colour groupings, shapes, legends, axes, and other important visual relationships.",
    "7. For charts and graphs, identify visible axes, trends, categories, and comparisons where possible.",
    "8. For maps, describe visible regions, boundaries, labels, symbols, and legends where possible.",
    "9. For timelines, describe the sequence and the relationship between dates, events, and visual markers.",
    "10. For scientific diagrams, explain the visible structures and their roles without inventing details.",
    "",
    "IMPORTANT RULES:",
    "- Examine the original image independently, even if the OCR label list is empty.",
    "- OCR text is supporting evidence, not the complete representation of the image.",
    "- Do not invent text, dates, values, names, objects, or relationships that cannot be reasonably seen.",
    "- If something is unclear, explicitly say that it is unclear.",
    "- Do not assume that every image is a textbook diagram.",
    "- Use simple, descriptive language suitable for a student.",
    "- Component positions should be approximate descriptions such as top-left, centre, bottom-right, or along the right side.",
    "- OCR bounding boxes locate text labels only. They do not establish the position or shape of visual components.",
    "- Use only the OCR label IDs provided below in label_ids.",
    "- If a component has no corresponding OCR label, use an empty label_ids array.",
    "- Do not create connections unless the image clearly supports them.",
    "- All visual interpretations are estimates and require human review.",
    "",
    "RETURN FORMAT:",
    "Return ONLY valid JSON. Do not include Markdown fences or any text outside JSON.",
    "",
    "Use exactly these top-level keys:",
    "{",
    '  "title": "Short title",',
    '  "type": "Image type",',
    '  "overview": "Clear overall explanation of the image",',
    '  "components": [',
    "    {",
    '      "name": "Component name",',
    '      "description": "What is visible and what it represents",',
    '      "position": "Approximate position in the image",',
    '      "label_ids": []',
    "    }",
    "  ],",
    '  "connections": [',
    "    {",
    '      "from_index": 0,',
    '      "to_index": 1,',
    '      "relationship": "Clearly visible relationship"',
    "    }",
    "  ]",
    "}",
    "",
    "If no reliable components can be identified, return an empty components array.",
    "If no clear relationships can be identified, return an empty connections array.",
    "",
    `OCR labels: ${JSON.stringify(analysis.labels || [])}`,
  ].join("\n");
}

// GEMINI VISION
async function requestGeminiProposal({
  analysis,
  imageBytes,
  mimeType,
  apiKey,
  model,
  timeoutMs,
}) {
  const client = new GoogleGenerativeAI(apiKey);

  const generativeModel = client.getGenerativeModel(
    {
      model,
      generationConfig: {
        responseMimeType: "application/json",
        maxOutputTokens: 4096,
      },
    },
    { timeout: timeoutMs }
  );

  const response = await generativeModel.generateContent({
    contents: [
      {
        role: "user",
        parts: [
          { text: createPrompt(analysis) },
          {
            inlineData: {
              mimeType,
              data: imageBytes.toString("base64"),
            },
          },
        ],
      },
    ],
  });

  const responseText = response.response.text();

  if (!responseText) {
    throw new Error("Gemini returned an empty response.");
  }

  return JSON.parse(responseText);
}

// GROQ VISION
async function requestGroqProposal({
  analysis,
  imageBytes,
  mimeType,
  apiKey,
  model,
  timeoutMs,
  fetchImpl = globalThis.fetch,
}) {
  return requestGroqJson({
    apiKey,
    model,
    timeoutMs,
    fetchImpl,

    messages: [
      {
        role: "system",
        content: createPrompt(analysis),
      },
      {
        role: "user",
        content: [
          {
            type: "text",
            text: "Analyze the attached image itself and follow the system instructions.",
          },
          {
            type: "image_url",
            image_url: {
              url: `data:${mimeType};base64,${imageBytes.toString("base64")}`,
            },
          },
        ],
      },
    ],
  });
}

function getErrorDetails(error) {
  return {
    status:
      error?.status ||
      error?.response?.status ||
      error?.httpStatus,

    message: error?.message || String(error),
  };
}

function createOcrOnlyResult(analysis, reason) {
  const warnings = (analysis.warnings || []).filter(
    (warning) =>
      !warning.startsWith("Vision analysis was not performed")
  );

  warnings.push(
    `Vision analysis was unavailable: ${reason}. This response contains OCR-only results.`
  );

  return {
    analysis: {
      ...analysis,
      warnings,
    },
    usedVision: false,
  };
}

// Selected provider -> alternate provider -> OCR only.
async function analyzeWithVision(
  analysis,
  imageBytes,
  mimeType,
  {
    config = visionConfiguration(),
    requestProposal = requestGeminiProposal,
    requestGroqProposal: requestGroqProposalImpl = requestGroqProposal,
  } = {}
) {
  const geminiApiKey =
    config.geminiApiKey ||
    (config.provider === "gemini" ? config.apiKey : "") ||
    "";

  const groqApiKey =
    config.groqApiKey ||
    (config.provider === "groq" ? config.apiKey : "") ||
    "";

  const geminiModel =
    config.geminiModel ||
    (config.provider === "gemini" ? config.model : "") ||
    DEFAULT_GEMINI_MODEL;

  const groqModel =
    config.groqModel ||
    (config.provider === "groq" ? config.model : "") ||
    DEFAULT_GROQ_MODEL;

  const timeoutMs = config.timeoutMs || DEFAULT_TIMEOUT_MS;

  const providers = {
    gemini: {
      name: "Gemini",
      apiKey: geminiApiKey,
      model: geminiModel,
      request: requestProposal,
    },

    groq: {
      name: "Groq",
      apiKey: groqApiKey,
      model: groqModel,
      request: requestGroqProposalImpl,
    },
  };

  const preferredProvider =
    config.provider === "groq" ? "groq" : "gemini";

  const fallbackProvider =
    preferredProvider === "gemini" ? "groq" : "gemini";

  const providerOrder = [
    preferredProvider,
    fallbackProvider,
  ];

  const failures = [];

  for (const providerName of providerOrder) {
    const provider = providers[providerName];

    if (!provider.apiKey) {
      console.warn(
        `${provider.name} API key missing. Skipping provider.`
      );

      failures.push(`${provider.name}: API key missing`);
      continue;
    }

    try {
      console.log(
        `Starting Vision analysis with ${provider.name} (${provider.model})...`
      );

      const proposal = await provider.request({
        analysis,
        imageBytes,
        mimeType,
        apiKey: provider.apiKey,
        model: provider.model,
        timeoutMs,
      });

      const validatedAnalysis = validateAndApplyProposal(
        proposal,
        analysis
      );

      console.log(
        `Vision analysis successful using ${provider.name}.`
      );

      return {
        analysis: validatedAnalysis,
        usedVision: true,
        provider: providerName,
      };
    } catch (error) {
      const details = getErrorDetails(error);

      const failureMessage =
        `${provider.name}` +
        `${details.status ? ` (HTTP ${details.status})` : ""}: ` +
        details.message;

      failures.push(failureMessage);

      console.error(
        `Vision analysis failed using ${failureMessage}`
      );

      if (providerName === preferredProvider) {
        console.log(
          `Attempting fallback Vision analysis with ${fallbackProvider}.`
        );
      }
    }
  }

  const reason = failures.length
    ? failures.join(" | ")
    : "No Vision provider is configured";

  console.error("All Vision providers failed:", reason);

  return createOcrOnlyResult(analysis, reason);
}

module.exports = {
  analyzeWithVision,
  requestGeminiProposal,
  requestGroqProposal,
  validateAndApplyProposal,
  visionConfiguration,
};
