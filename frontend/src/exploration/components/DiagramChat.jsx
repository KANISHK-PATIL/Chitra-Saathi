
import { useState } from "react";
import "./DiagramChat.css";

const API_BASE_URL = (import.meta.env.VITE_API_URL || "").replace(/\/$/, "");

export default function DiagramChat({ analysis }) {
  const [question, setQuestion] = useState("");
  const [messages, setMessages] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const getReferenceName = (reference) => {
    if (reference.type === "component") {
      return analysis.components?.find(
        (item) => item.id === reference.id
      )?.name;
    }

    if (reference.type === "label") {
      return analysis.labels?.find(
        (item) => item.id === reference.id
      )?.text;
    }

    if (reference.type === "connection") {
      return `Connection ${reference.id}`;
    }

    return null;
  };

  const sendMessage = async (event) => {
    event.preventDefault();

    const text = question.trim();

    if (!text || loading) return;

    setQuestion("");
    setError("");

    setMessages((previous) => [
      ...previous,
      { role: "user", content: text },
    ]);

    setLoading(true);

    try {
      const response = await fetch(`${API_BASE_URL}/chat`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          analysis,
          question: text,
        }),
      });

      const result = await response.json();

      if (!response.ok) {
        throw new Error(
          result.error || "Unable to get an answer."
        );
      }

      setMessages((previous) => [
        ...previous,
        {
          role: "assistant",
          content: result.answer,
          references: result.references || [],
          warnings: result.warnings || [],
        },
      ]);
    } catch (err) {
      setError(err.message || "Something went wrong.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <section className="diagram-chat">
      <div className="diagram-chat-header">
        <div>
          <span className="chat-eyebrow">YOUR LEARNING COMPANION</span>
          <h2>Ask about this diagram</h2>
          <p>
            Understand components, labels and concepts through questions.
          </p>
        </div>

        <span className="chat-status">AI CHAT</span>
      </div>

      <div className="chat-messages" aria-live="polite">
        {messages.length === 0 && (
          <div className="chat-empty">
            <div className="chat-empty-icon">✦</div>
            <h3>What would you like to understand?</h3>
            <p>
              Ask a question about the diagram you just uploaded.
            </p>

            <div className="chat-suggestions">
              {[
                "Explain this diagram simply.",
                "What are its main components?",
                "Explain the important labels.",
              ].map((suggestion) => (
                <button
                  type="button"
                  key={suggestion}
                  onClick={() => setQuestion(suggestion)}
                >
                  {suggestion}
                </button>
              ))}
            </div>
          </div>
        )}

        {messages.map((message, index) => (
          <article
            className={`chat-message ${message.role}`}
            key={index}
          >
            <span className="chat-message-role">
              {message.role === "user" ? "YOU" : "CHITRA SAATHI"}
            </span>

            <p>{message.content}</p>

            {message.references?.length > 0 && (
              <div className="chat-references">
                <span>Based on analysis records:</span>

                {message.references.map((reference, refIndex) => (
                  <span
                    className="chat-reference"
                    key={`${reference.type}-${reference.id}-${refIndex}`}
                  >
                    {getReferenceName(reference) ||
                      `${reference.type}: ${reference.id}`}
                  </span>
                ))}
              </div>
            )}
          </article>
        ))}

        {loading && (
          <div className="chat-loading" role="status">
            <span />
            <span />
            <span />
            Thinking...
          </div>
        )}
      </div>

      {error && (
        <p className="chat-error" role="alert">
          {error}
        </p>
      )}

      <form className="chat-input-area" onSubmit={sendMessage}>
        <input
          type="text"
          value={question}
          onChange={(event) => setQuestion(event.target.value)}
          placeholder="Ask something about this diagram..."
          maxLength={2000}
          disabled={loading}
          aria-label="Ask a question about the diagram"
        />

        <button
          type="submit"
          disabled={loading || !question.trim()}
          aria-label="Send question"
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path
              d="M22 2 11 13"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
            />
            <path
              d="m22 2-7 20-4-9-9-4 20-7Z"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinejoin="round"
            />
          </svg>
        </button>
      </form>

      <p className="chat-disclaimer">
        AI responses are based on the available diagram analysis and may
        need verification.
      </p>
    </section>
  );
}
