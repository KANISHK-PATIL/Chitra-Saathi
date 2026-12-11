
import { useEffect, useMemo, useState } from "react";
import useDiagramNavigation from "../hooks/useDiagramNavigation";
import { deriveRelatedComponents } from "../utils/navigationUtils";
import { deriveRelationsFromDescriptions } from "../utils/relations";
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

export default function DiagramExplorer({ diagram, analysis, onAnalysisUpdate }) {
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
  // Connections the backend could verify, plus edges read back out of the
  // component descriptions. Derived edges are marked so the UI can say so.
  const graphEdges = useMemo(
    () => [
      ...(analysis?.connections || []),
      ...deriveRelationsFromDescriptions(components),
    ],
    [analysis, components]
  );
  const hasDerivedEdges = graphEdges.some((edge) => edge.derived);
  const graphRelated = currentComponent
    ? graphEdges
        .filter(
          (edge) =>
            (edge.from || edge.source_id) === currentComponent.id ||
            (edge.to || edge.target_id) === currentComponent.id
        )
        .map((edge) => {
          const source = edge.from || edge.source_id;
          const target = edge.to || edge.target_id;
          const other = source === currentComponent.id ? target : source;
          return components.find((component) => component.id === other);
        })
        .filter(Boolean)
    : [];
  const visibleRelatedComponents =
    graphRelated.length > 0
      ? graphRelated
      : relatedComponents.length > 0
        ? relatedComponents
        : deriveRelatedComponents(components, currentComponent);
  const relatedFromGraph = graphRelated.length > 0;

  const announce = (text, id = "") => {
    if (!text) return;
    window.dispatchEvent(
      new CustomEvent("chitra-announce", { detail: { text, id } })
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
      }`,
      component.id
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
          onAnalysisUpdate={onAnalysisUpdate}
        />

      </section>

      {/* Related components */}
      <section className="related-components">

        <h3>
          Related components
        </h3>
        <p>
          {relatedFromGraph
            ? hasDerivedEdges
              ? "Connected by a relation described in this diagram's own component text. Marked for review."
              : "Connected by a recorded relation in this session."
            : "Approximate only - derived from shared labels or nearby position, not from verified connections."}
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
