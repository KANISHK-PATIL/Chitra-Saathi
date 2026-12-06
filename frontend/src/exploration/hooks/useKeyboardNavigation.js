
import { useEffect } from "react";

export default function useKeyboardNavigation({
  nextComponent,
  previousComponent,
  speakCurrent,
  pauseSpeech,
  resumeSpeech,
  stopSpeech,
  speechStatus
}) {
  useEffect(() => {
    const handleKeyDown = (event) => {
      const target = event.target;

      if (
        target instanceof HTMLElement &&
        (
          target.isContentEditable ||
          ["INPUT", "TEXTAREA", "SELECT", "BUTTON"].includes(target.tagName)
        )
      ) {
        return;
      }

      switch (event.key) {
        case "ArrowRight":
          event.preventDefault();
          nextComponent();
          break;

        case "ArrowLeft":
          event.preventDefault();
          previousComponent();
          break;

        case "Enter":
          event.preventDefault();
          speakCurrent();
          break;

        case " ":
          event.preventDefault();

          if (speechStatus === "speaking") {
            pauseSpeech();
          } else if (speechStatus === "paused") {
            resumeSpeech();
          }

          break;

        case "Escape":
          stopSpeech();
          break;

        default:
          break;
      }
    };

    window.addEventListener("keydown", handleKeyDown);

    return () => {
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [
    nextComponent,
    previousComponent,
    speakCurrent,
    pauseSpeech,
    resumeSpeech,
    stopSpeech,
    speechStatus
  ]);
}
