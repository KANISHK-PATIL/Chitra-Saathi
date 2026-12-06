
import useDiagramNavigation from "../hooks/useDiagramNavigation";
import AudioPlayer from "../../audio/components/AudioPlayer";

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
    goToRelatedComponent
  } = useDiagramNavigation(components);

  if (!components.length) {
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

        <p>{currentComponent.description}</p>

        <AudioPlayer
          key={currentComponent.id}
          text={
            currentComponent.detailedDescription ||
            currentComponent.description
          }
        />
      </section>

      <section>
        <h3>Related components</h3>

        {relatedComponents.length ? (
          relatedComponents.map(component => (
            <button
              key={component.id}
              onClick={() =>
                goToRelatedComponent(component.id)
              }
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
