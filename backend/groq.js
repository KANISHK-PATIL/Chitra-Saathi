const GROQ_CHAT_COMPLETIONS_URL = "https://api.groq.com/openai/v1/chat/completions";

class GroqRequestError extends Error {
  constructor(status) {
    super(`Groq chat completion failed with HTTP ${status}.`);
    this.status = status;
  }
}

class GroqOutputError extends Error {
  constructor() {
    super("Groq chat completion returned invalid JSON output.");
  }
}

async function requestGroqJson({
  messages,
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
        messages,
        response_format: { type: "json_object" },
      }),
      signal: controller.signal,
    });
    if (!response.ok) {
      throw new GroqRequestError(response.status);
    }

    let result;
    try {
      result = await response.json();
    } catch {
      throw new GroqOutputError();
    }
    const content = result?.choices?.[0]?.message?.content;
    if (typeof content !== "string") {
      throw new GroqOutputError();
    }
    try {
      return JSON.parse(content);
    } catch {
      throw new GroqOutputError();
    }
  } finally {
    clearTimeout(timeout);
  }
}

module.exports = {
  GROQ_CHAT_COMPLETIONS_URL,
  GroqOutputError,
  GroqRequestError,
  requestGroqJson,
};
