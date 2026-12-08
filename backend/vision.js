const { GoogleGenerativeAI } = require("@google/generative-ai");

const DEFAULT_GEMINI_MODEL = "gemini-3.6-flash";
const DEFAULT_GROQ_MODEL = "qwen/qwen3.8-27b";
const DEFAULT_TIMEOUT_MS = 20_000;
const GROQ_CHAT_COMPLETIONS_URL = "https://api.groq.com/openai/v1/chat/completions";
const MAX_COMPONENTS = 100;
const MAX_CONNECTIONS = 200;

function positiveInteger(value, fallback) {
  const parsed = Number.parseInt(value, 10);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : fallback;
}

function visionConfiguration(env = process.env) {
  const provider = env.VISION_PROVIDER || "gemini";
  const isGroq = provider === "groq";
  const apiKey = isGroq
    ? env.GROQ_API_KEY || ""
    : provider === "gemini"
      ? env.VISION_API_KEY || env.GEMINI_API_KEY || ""
      : "";
  return {
    provider,
    apiKey,
    model: isGroq
      ? env.GROQ_MODEL || DEFAULT_GROQ_MODEL
      : env.VISION_MODEL || env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL,
    timeoutMs: positiveInteger(
      env.VISION_TIMEOUT_MS || env.AI_TIMEOUT_MS,
      DEFAULT_TIMEOUT_MS
    ),
  };
}

function requireText(value, field, maxLength = 1200) {
  if (typeof value !== "string" || !value.trim() || value.length > maxLength) {
    throw new Error(`Vision response has an invalid ${field}.`);
  }
  return value.trim();
}

function requireObject(value, field, allowedFields) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error(`Vision response has an invalid ${field}.`);
  }
  if (Object.keys(value).some((key) => !allowedFields.has(key))) {
    throw new Error(`Vision response has unsupported ${field} fields.`);
  }
}

function validateLabelIds(labelIds, knownIds, field) {
  if (!Array.isArray(labelIds)) {
    throw new Error(`Vision response has invalid label_ids for ${field}.`);
  }
  if (labelIds.some((id) => typeof id !== "string" || !knownIds.has(id))) {
    throw new Error(`Vision response references an unknown label in ${field}.`);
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
    suffix += 1;
  }
  usedIds.add(candidate);
  return candidate;
}

function approximatePosition(description) {
  const cleanDescription = requireText(description, "position description", 300);
  return /\bapproximate(?:ly)?\b/i.test(cleanDescription)
    ? cleanDescription
    : `Approximate: ${cleanDescription}`;
}

function validateAndApplyProposal(proposal, analysis) {
  requireObject(
    proposal,
    "proposal",
    new Set(["title", "type", "overview", "components", "connections"])
  );
  if (!Array.isArray(proposal.components) || proposal.components.length > MAX_COMPONENTS) {
    throw new Error("Vision response has an invalid components array.");
  }
  if (!Array.isArray(proposal.connections) || proposal.connections.length > MAX_CONNECTIONS) {
    throw new Error("Vision response has an invalid connections array.");
  }

  const knownLabels = new Set(analysis.labels.map((label) => label.id));
  const usedComponentIds = new Set();
  const components = proposal.components.map((candidate, index) => {
    requireObject(
      candidate,
      `component ${index}`,
      new Set(["name", "description", "position", "label_ids"])
    );
    requireObject(candidate.position, `component ${index} position`, new Set(["description"]));
    const name = requireText(candidate.name, `component ${index} name`);
    const id = componentIdFor(name, usedComponentIds);
    return {
      id,
      name,
      description: requireText(candidate.description, `component ${index} description`),
      position: {
        description: approximatePosition(candidate.position.description),
      },
      label_ids: validateLabelIds(candidate.label_ids, knownLabels, `component ${index}`),
      ai_confidence: null,
      needs_review: true,
    };
  });

  proposal.connections.forEach((candidate, index) => {
    requireObject(
      candidate,
      `connection ${index}`,
      new Set(["from_index", "to_index", "relationship"])
    );
    const { from_index: fromIndex, to_index: toIndex } = candidate;
    if (
      !Number.isInteger(fromIndex)
      || !Number.isInteger(toIndex)
      || fromIndex < 0
      || toIndex < 0
      || fromIndex >= components.length
      || toIndex >= components.length
      || fromIndex === toIndex
    ) {
      throw new Error(`Vision response has invalid endpoints for connection ${index}.`);
    }
    requireText(candidate.relationship, `connection ${index} relationship`);
  });

  const warnings = analysis.warnings.filter(
    (warning) => !warning.startsWith("Vision analysis was not performed")
  );
  warnings.push(
    "AI-generated overview, components, and approximate positions are estimates and need review. OCR boxes locate text labels only."
  );
  warnings.push("AI-generated connections were omitted because they are unverified.");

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

function createPrompt(analysis) {
  return [
    "Describe this textbook diagram for a student who cannot see the image.",
    "Return only JSON with keys title, type, overview, components, connections.",
    "Components must contain name, description, position {description}, and label_ids.",
    "Connections must contain from_index, to_index, and relationship. Use array indexes into your proposed components, starting at zero.",
    "Do not return IDs or confidence scores; code assigns IDs, and no meaningful AI confidence score is available.",
    "Use only OCR label IDs supplied below in label_ids; an unlabeled visual component must use an empty label_ids array.",
    "Describe component positions as approximate words relative to the image. OCR bounding boxes locate printed text, not component geometry.",
    "Only include a component or relationship when visually supported. If details are unclear, say so plainly in descriptions and overview.",
    "All AI-generated content is an estimate and will be marked for human review.",
    `OCR labels: ${JSON.stringify(analysis.labels)}`,
  ].join("\n");
}

async function requestGeminiProposal({ analysis, imageBytes, mimeType, apiKey, model, timeoutMs }) {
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
  return JSON.parse(response.response.text());
}

async function requestGroqProposal({
  analysis,
  imageBytes,
  mimeType,
  apiKey,
  model,
  timeoutMs,
  fetchImpl = globalThis.fetch,
}) {
  if (typeof fetchImpl !== "function") {
    throw new Error("Fetch is unavailable in this Node.js runtime.");
  }
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(GROQ_CHAT_COMPLETIONS_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model,
        messages: [
          { role: "system", content: createPrompt(analysis) },
          {
            role: "user",
            content: [
              { type: "text", text: "Analyze the attached diagram image." },
              {
                type: "image_url",
                image_url: {
                  url: `data:${mimeType};base64,${imageBytes.toString("base64")}`,
                },
              },
            ],
          },
        ],
        response_format: { type: "json_object" },
      }),
      signal: controller.signal,
    });
    if (!response.ok) {
      throw new Error(`Groq chat completion failed with HTTP ${response.status}.`);
    }
    const result = await response.json();
    const content = result?.choices?.[0]?.message?.content;
    if (typeof content !== "string") {
      throw new Error("Groq chat completion returned no JSON content.");
    }
    return JSON.parse(content);
  } finally {
    clearTimeout(timeout);
  }
}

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
  if (!config.apiKey) {
    const providerName = config.provider === "groq"
      ? "Groq"
      : config.provider === "gemini"
        ? "Gemini"
        : "Vision";
    return {
      analysis: {
        ...analysis,
        warnings: [
          ...analysis.warnings.filter(
            (warning) => !warning.startsWith("Vision analysis was not performed")
          ),
          `${providerName} vision is not configured; this response contains OCR-only results.`,
        ],
      },
      usedVision: false,
    };
  }
  try {
    if (config.provider !== "gemini" && config.provider !== "groq") {
      throw new Error(`Unsupported vision provider: ${config.provider}`);
    }
    const providerRequest = config.provider === "groq"
      ? requestGroqProposalImpl
      : requestProposal;
    const proposal = await providerRequest({
      analysis,
      imageBytes,
      mimeType,
      apiKey: config.apiKey,
      model: config.model,
      timeoutMs: config.timeoutMs,
    });
    return {
      analysis: validateAndApplyProposal(proposal, analysis),
      usedVision: true,
    };
  } catch {
    console.error("Optional vision analysis failed; returning OCR-only results.");
    return {
      analysis: {
        ...analysis,
        warnings: [
          ...analysis.warnings.filter(
            (warning) => !warning.startsWith("Vision analysis was not performed")
          ),
          "Vision analysis was unavailable or invalid; this response contains OCR-only results.",
        ],
      },
      usedVision: false,
    };
  }
}

module.exports = {
  analyzeWithVision,
  requestGroqProposal,
  validateAndApplyProposal,
  visionConfiguration,
};
