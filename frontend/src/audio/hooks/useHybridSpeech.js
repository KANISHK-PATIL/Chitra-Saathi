
import { useCallback, useEffect, useRef, useState } from "react";

import {
  generateSarvamAudio,
  releaseSarvamAudio
} from "../services/sarvamAudioService";

export default function useHybridSpeech() {
  const [status, setStatus] = useState("idle");
  const [engine, setEngine] = useState(null);
  const [error, setError] = useState(null);

  const audioRef = useRef(null);
  const urlRef = useRef(null);
  const utteranceRef = useRef(null);
  const generationRef = useRef(0);
  const lastRequestRef = useRef(null);

  const cleanupAudio = useCallback(() => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.removeAttribute("src");
      audioRef.current.load();
      audioRef.current = null;
    }

    if (urlRef.current) {
      releaseSarvamAudio(urlRef.current);
      urlRef.current = null;
    }
  }, []);

  const stop = useCallback(() => {
    generationRef.current++;

    cleanupAudio();

    if (
      typeof window !== "undefined" &&
      window.speechSynthesis
    ) {
      window.speechSynthesis.cancel();
    }

    utteranceRef.current = null;
    setStatus("idle");
    setEngine(null);
    setError(null);
  }, [cleanupAudio]);

  const speakWithBrowser = useCallback(
    (text, language, rate, generation) => {
      if (
        typeof window === "undefined" ||
        !("speechSynthesis" in window) ||
        !("SpeechSynthesisUtterance" in window)
      ) {
        setStatus("error");
        setError("Browser speech is not supported.");
        return;
      }

      const utterance = new SpeechSynthesisUtterance(text);

      utterance.lang = language;
      utterance.rate = rate;

      utterance.onstart = () => {
        if (generation !== generationRef.current) return;

        setEngine("browser");
        setStatus("speaking");
      };

      utterance.onend = () => {
        if (generation !== generationRef.current) return;

        utteranceRef.current = null;
        setStatus("completed");
      };

      utterance.onerror = (event) => {
        if (generation !== generationRef.current) return;

        if (
          event.error === "canceled" ||
          event.error === "interrupted"
        ) return;

        setStatus("error");
        setError("Browser speech playback failed.");
      };

      utteranceRef.current = utterance;
      setEngine("browser");

      window.speechSynthesis.speak(utterance);
    },
    []
  );

  const speak = useCallback(async ({
    text,
    language = "en-IN",
    pace = 1
  }) => {
    const generation = ++generationRef.current;

    cleanupAudio();

    if (typeof window !== "undefined") {
      window.speechSynthesis?.cancel();
    }

    utteranceRef.current = null;
    setStatus("loading");
    setEngine(null);
    setError(null);

    lastRequestRef.current = {
      text,
      language,
      pace
    };

    try {
      const result = await generateSarvamAudio({
        text,
        language,
        pace
      });

      if (generation !== generationRef.current) {
        releaseSarvamAudio(result.audioUrl);
        return;
      }

      const audio = new Audio(result.audioUrl);

      audioRef.current = audio;
      urlRef.current = result.audioUrl;

      audio.onplay = () => {
        if (generation !== generationRef.current) return;

        setEngine("sarvam");
        setStatus("speaking");
      };

      audio.onpause = () => {
        if (generation !== generationRef.current) return;

        if (!audio.ended) setStatus("paused");
      };

      audio.onended = () => {
        if (generation !== generationRef.current) return;

        cleanupAudio();
        setStatus("completed");
      };

      audio.onerror = () => {
        if (generation !== generationRef.current) return;

        cleanupAudio();

        speakWithBrowser(
          text,
          language,
          pace,
          generation
        );
      };

      try {
        await audio.play();
      } catch (playError) {
        if (generation !== generationRef.current) return;

        cleanupAudio();

        speakWithBrowser(
          text,
          language,
          pace,
          generation
        );
      }

    } catch (sarvamError) {
      if (generation !== generationRef.current) return;

      console.warn(
        "Sarvam unavailable. Switching to browser speech:",
        sarvamError.message
      );

      speakWithBrowser(
        text,
        language,
        pace,
        generation
      );
    }
  }, [cleanupAudio, speakWithBrowser]);

  const pause = useCallback(() => {
    if (engine === "sarvam" && audioRef.current) {
      audioRef.current.pause();
    } else if (engine === "browser") {
      generationRef.current++;
      window.speechSynthesis?.cancel();
      utteranceRef.current = null;
      setStatus("paused");
    }
  }, [engine]);

  const resume = useCallback(() => {
    if (engine === "sarvam" && audioRef.current) {
      audioRef.current.play().catch(() => {
        setError("Unable to resume audio.");
      });
    } else if (engine === "browser") {
      if (lastRequestRef.current) {
        speak(lastRequestRef.current);
      }
    }
  }, [engine, speak]);

  const replay = useCallback(() => {
    if (lastRequestRef.current) {
      speak(lastRequestRef.current);
    }
  }, [speak]);

  useEffect(() => {
    const generationRefForCleanup = generationRef;
    return () => {
      generationRefForCleanup.current++;

      cleanupAudio();

      if (typeof window !== "undefined") {
        window.speechSynthesis?.cancel();
      }
    };
  }, [cleanupAudio]);

  return {
    status,
    engine,
    error,
    speak,
    pause,
    resume,
    stop,
    replay
  };
}
