
import { useCallback, useEffect, useRef, useState } from "react";
import useSpeechSynthesis from "./useSpeechSynthesis";

export default function useSequentialSpeech(components = []) {
  const audio = useSpeechSynthesis();

  const [currentIndex, setCurrentIndex] = useState(0);
  const [continuous, setContinuous] = useState(false);

  const indexRef = useRef(0);
  const activeRef = useRef(false);
  const componentsRef = useRef(components);

  useEffect(() => {
    componentsRef.current = components;
  }, [components]);

  const speakAt = useCallback((index) => {
    const list = componentsRef.current;

    if (!list.length || index < 0 || index >= list.length) {
      activeRef.current = false;
      setContinuous(false);
      return;
    }

    indexRef.current = index;
    setCurrentIndex(index);

    const component = list[index];

    audio.speak(
      component.detailedDescription ||
      component.description,
      {
        onEnd: () => {
          if (!activeRef.current) return;

          const next = indexRef.current + 1;

          if (next < componentsRef.current.length) {
            speakAt(next);
          } else {
            activeRef.current = false;
            setContinuous(false);
          }
        }
      }
    );
  }, [audio.speak]);

  const playAll = useCallback(() => {
    if (!componentsRef.current.length) return;

    activeRef.current = true;
    setContinuous(true);
    speakAt(0);
  }, [speakAt]);

  const stopAll = useCallback(() => {
    activeRef.current = false;
    setContinuous(false);
    audio.stop();
  }, [audio.stop]);

  const next = useCallback(() => {
    const nextIndex = Math.min(
      indexRef.current + 1,
      componentsRef.current.length - 1
    );

    if (!componentsRef.current.length) return;

    activeRef.current = continuous;
    speakAt(nextIndex);
  }, [continuous, speakAt]);

  const previous = useCallback(() => {
    const previousIndex = Math.max(
      indexRef.current - 1,
      0
    );

    if (!componentsRef.current.length) return;

    activeRef.current = continuous;
    speakAt(previousIndex);
  }, [continuous, speakAt]);

  useEffect(() => {
    return () => {
      activeRef.current = false;
      audio.stop();
    };
  }, [audio.stop]);

  return {
    ...audio,
    currentIndex,
    continuous,
    setContinuous,
    playAll,
    stopAll,
    next,
    previous
  };
}
