
import { useEffect, useState } from "react";
import useDiagramNavigation from "../hooks/useDiagramNavigation";
import AudioPlayer from "../../audio/components/AudioPlayer";

const LANGUAGES = [
  { value: "english", label: "English", code: "en-IN" },
  { value: "hindi", label: "हिंदी", code: "hi-IN" },
  { value: "marathi", label: "मराठी", code: "mr-IN" },
];

export default function DiagramExplorer({ diagram }) {
  const components = diagram?.components || [];

  const {
    currentIndex,
    currentComponent,
    relatedComponents,
    progress,
    nextComponent,
    previousComponent,
    selectComponent,
    goToRelatedComponent,
  } = useDiagramNavigation(components);

  const [language, setLanguage] = useState("english");
  const [translatedText, setTranslatedText] = useState("");
  const [loading, setLoading] = useState(false);
  const [translationError, setTranslationError] = useState("");
  const [retryCount, setRetryCount] = useState(0);

  const originalText =
    currentComponent?.detailedDescription ||
    currentComponent?.description ||
    "";

  const selectedLanguage = LANGUAGES.find(
    (item) => item.value === language
  );

  // Translate whenever the component or selected language changes.
  useEffect(() => {
    if (!originalText) {
      setTranslatedText("");
      setTranslationError("");
      setLoading(false);
      return;
    }

    // English is already the original explanation.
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
        const response = await fetch("/api/translation", {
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

        const result = await response.json();

        if (!response.ok || !result.success) {
          throw new Error(
            result.message || "Translation failed."
          );
        }

        if (!result.translatedText) {
          throw new Error("No translated text received.");
        }

        setTranslatedText(result.translatedText);
      } catch (error) {
        if (error.name !== "AbortError") {
          console.error("Translation error:", error);
          setTranslationError(
            error.message || "Unable to translate explanation."
          );
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    }

    translateExplanation();

    return () => {
      controller.abort();
    };
  }, [originalText, language, retryCount]);

  if (!components.length || !currentComponent) {
    return <p>No diagram components available.</p>;
  }

  return (
    <main aria-label="Interactive diagram explorer">
      <h2>{diagram.title}</h2>

      <p>
        Component {currentIndex + 1} of {components.length}
      </p>

      <progress value={progress} max="100">
        {progress}%
      </progress>

      <h3>Explore components</h3>

      <div>
        {components.map((component, index) => (
          <button
            key={component.id}
            onClick={() => selectComponent(component.id)}
            aria-current={
              currentIndex === index ? "step" : undefined
            }
          >
            {index + 1}. {component.name}
          </button>
        ))}
      </div>

      <section aria-live="polite">
        <h2>{currentComponent.name}</h2>

        <label htmlFor="explanation-language">
          Select explanation language:
        </label>

        <select
          id="explanation-language"
          value={language}
          onChange={(event) => setLanguage(event.target.value)}
        >
          {LANGUAGES.map((item) => (
            <option key={item.value} value={item.value}>
              {item.label}
            </option>
          ))}
        </select>

        <h3>
          Explanation ({selectedLanguage?.label})
        </h3>

        {loading && (
          <p role="status">
            Translating explanation...
          </p>
        )}

        {translationError && (
          <div role="alert">
            <p>{translationError}</p>

            <button
              onClick={() => setRetryCount((count) => count + 1)}
            >
              Retry translation
            </button>
          </div>
        )}

        {!loading && !translationError && translatedText && (
          <p>{translatedText}</p>
        )}

        {!loading &&
          !translationError &&
          !translatedText &&
          !originalText && (
            <p>No explanation available.</p>
          )}

        <AudioPlayer
          key={`${currentComponent.id}-${language}`}
          text={translatedText}
          language={selectedLanguage?.code || "en-IN"}
        />
      </section>

      <section>
        <h3>Related components</h3>

        {relatedComponents.length ? (
          relatedComponents.map((component) => (
            <button
              key={component.id}
              onClick={() => goToRelatedComponent(component.id)}
            >
              {component.name}
            </button>
          ))
        ) : (
          <p>No related components available.</p>
        )}
      </section>

      <div>
        <button
          onClick={previousComponent}
          disabled={currentIndex === 0}
        >
          Previous
        </button>

        <button
          onClick={nextComponent}
          disabled={currentIndex === components.length - 1}
        >
          Next
        </button>
      </div>
    </main>
  );
}
