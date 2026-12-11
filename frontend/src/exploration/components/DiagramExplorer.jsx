
import { useEffect, useState } from "react";
import useDiagramNavigation from "../hooks/useDiagramNavigation";
import { deriveRelatedComponents } from "../utils/navigationUtils";
import VoicePanel from "./VoicePanel";

// Supported explanation languages
const LANGUAGES = [
  {
    value: "english",
    label: "English",
    code: "en-IN",
  },
  {
    value: "hindi",
    label: "हिंदी",
    code: "hi-IN",
  },
  {
    value: "marathi",
    label: "मराठी",
    code: "mr-IN",
  },
];

// Backend URL
const API_BASE_URL = (
  import.meta.env.VITE_API_URL || ""
).replace(/\/$/, "");

const TRANSLATION_URL = API_BASE_URL
  ? `${API_BASE_URL}/api/translation`
  : "/api/translation";

export default function DiagramExplorer({ diagram, analysis }) {
  const components = diagram?.components || [];

  const {
    currentIndex,
    currentComponent,
    relatedComponents,
    progress,
    nextComponent,
    previousComponent,
    selectComponent,
  } = useDiagramNavigation(components);
  const visibleRelatedComponents =
    relatedComponents.length > 0
      ? relatedComponents
      : deriveRelatedComponents(components, currentComponent);

  const announce = (text) => {
    if (!text) return;
    window.dispatchEvent(
      new CustomEvent("chitra-announce", { detail: { text } })
    );
  };

  const announceComponent = (component) => {
    if (!component) return;
    announce(
      `${component.name}. ${
        component.explanation ||
        component.detailedDescription ||
        component.description ||
        ""
      }`
    );
  };

  const handleSelectComponent = (component) => {
    announceComponent(component);
    selectComponent(component.id);
  };

  const handlePreviousComponent = () => {
    const component = components[Math.max(currentIndex - 1, 0)];
    announceComponent(component);
    previousComponent();
  };

  const handleNextComponent = () => {
    const component = components[Math.min(currentIndex + 1, components.length - 1)];
    announceComponent(component);
    nextComponent();
  };

  // Language selection
  const [language, setLanguage] = useState("english");

  // Translation state
  const [translatedText, setTranslatedText] = useState("");
  const [loading, setLoading] = useState(false);
  const [translationError, setTranslationError] = useState("");
  const [retryCount, setRetryCount] = useState(0);

  // Original English explanation
  const originalText =
    currentComponent?.detailedDescription ||
    currentComponent?.description ||
    "";

  const selectedLanguage = LANGUAGES.find(
    (item) => item.value === language
  );

  // Translation logic
  useEffect(() => {
    if (!originalText.trim()) {
      setTranslatedText("");
      setTranslationError("");
      setLoading(false);
      return;
    }

    // English does not need translation
    if (language === "english") {
      setTranslatedText(originalText);
      setTranslationError("");
      setLoading(false);
      return;
    }

    const controller = new AbortController();

    async function translateExplanation() {
      setLoading(true);
      setTranslationError("");
      setTranslatedText("");

      try {
        const response = await fetch(TRANSLATION_URL, {
          method: "POST",

          headers: {
            "Content-Type": "application/json",
          },

          body: JSON.stringify({
            text: originalText,
            targetLanguage: language,
          }),

          signal: controller.signal,
        });

        // Parse backend response
        const result = await response.json();

        if (!response.ok || !result.success) {
          throw new Error(
            result.message || "Translation failed."
          );
        }

        if (
          typeof result.translatedText !== "string" ||
          !result.translatedText.trim()
        ) {
          throw new Error(
            "No translated text received from Sarvam."
          );
        }

        setTranslatedText(result.translatedText);
        setTranslationError("");

      } catch (error) {
        if (error.name === "AbortError") {
          return;
        }

        console.error("Translation error:", error);

        setTranslationError(
          error.message ||
          "Unable to translate explanation. Please try again."
        );

      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    }

    translateExplanation();

    // Cancel old request when language or component changes
    return () => {
      controller.abort();
    };

  }, [originalText, language, retryCount]);

  // Retry translation
  const handleRetryTranslation = () => {
    setRetryCount((count) => count + 1);
  };

  // Language selection
  const handleLanguageChange = (event) => {
    setLanguage(event.target.value);
  };

  // No diagram components
  if (!components.length || !currentComponent) {
    return (
      <main>
        <p>No diagram components available.</p>
      </main>
    );
  }

  return (
    <main aria-label="Interactive diagram explorer">

      {/* Diagram title */}
      <h2>
        {diagram?.title || "Explore Diagram"}
      </h2>

      {/* Navigation progress */}
      <div className="exploration-progress">

        <p>
          Component {currentIndex + 1} of {components.length}
        </p>

        <progress
          value={progress}
          max="100"
        >
          {progress}%
        </progress>

      </div>

      {/* Component navigation */}
      <section className="component-navigation">

        <h3>Explore components</h3>

        <div>
          {components.map((component, index) => (
            <button
              key={component.id}
              onClick={() => handleSelectComponent(component)}
              aria-current={
                currentIndex === index ? "step" : undefined
              }
            >
              {index + 1}. {component.name}
            </button>
          ))}
        </div>

      </section>

      {analysis?.labels?.length > 0 && (
        <section className="recognized-labels">
          <h3>Recognised labels</h3>
          <div>
            {analysis.labels.map((label) => (
              <button
                key={label.id}
                type="button"
                onClick={() => announce(label.text)}
              >
                {label.text}
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Current component */}
      <section
        className="component-explanation"
        aria-live="polite"
      >

        <h2>
          {currentComponent.name}
        </h2>

        {/* Language selector */}
        <div className="language-selector">

          <label htmlFor="explanation-language">
            Select explanation language:
          </label>

          <select
            id="explanation-language"
            value={language}
            onChange={handleLanguageChange}
          >
            {LANGUAGES.map((item) => (
              <option
                key={item.value}
                value={item.value}
              >
                {item.label}
              </option>
            ))}
          </select>

        </div>

        {/* Explanation */}
        <div className="explanation-content">

          <h3>
            Explanation ({selectedLanguage?.label})
          </h3>

          {/* Loading state */}
          {loading && (
            <p role="status">
              Translating explanation using Sarvam AI...
            </p>
          )}

          {/* Translation error */}
          {translationError && (
            <div
              className="translation-error"
              role="alert"
            >

              <p>
                {translationError}
              </p>

              <button
                onClick={handleRetryTranslation}
                disabled={loading}
              >
                Retry translation
              </button>

            </div>
          )}

          {/* Translated explanation */}
          {!loading &&
            !translationError &&
            translatedText && (
              <p>
                {translatedText}
              </p>
            )}

          {/* Empty explanation */}
          {!originalText && (
            <p>
              No explanation available for this component.
            </p>
          )}

        </div>

        {/* Audio player */}
        <VoicePanel
          analysis={analysis}
          diagram={diagram}
          currentComponent={currentComponent}
          relatedComponents={visibleRelatedComponents}
          text={translatedText}
          language={selectedLanguage?.code || "en-IN"}
          selectedLanguage={selectedLanguage}
        />

      </section>

      {/* Related components */}
      <section className="related-components">

        <h3>
          Related components
        </h3>
        <p>
          Approximate only - derived from shared labels or nearby position, not
          from verified connections.
        </p>

        {visibleRelatedComponents.length > 0 ? (

          <div>
            {visibleRelatedComponents.map((component) => (
              <button
                key={component.id}
                onClick={() => handleSelectComponent(component)}
              >
                {component.name}
              </button>
            ))}
          </div>

        ) : (

          <p>
            No related components are available in this analysis.
          </p>

        )}

      </section>

      {/* Previous / Next navigation */}
      <div className="component-controls">

        <button
          onClick={handlePreviousComponent}
          disabled={currentIndex === 0}
        >
          Previous
        </button>

        <button
          onClick={handleNextComponent}
          disabled={currentIndex === components.length - 1}
        >
          Next
        </button>

      </div>

    </main>
  );
}
