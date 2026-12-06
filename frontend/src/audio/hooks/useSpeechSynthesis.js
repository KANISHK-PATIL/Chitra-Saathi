
import { useCallback, useEffect, useRef, useState } from "react";

import {
  speakText,
  pauseSpeech,
  resumeSpeech,
  stopSpeech,
  getAvailableVoices,
  isSpeechSupported
} from "../services/speechService";

export default function useSpeechSynthesis() {
  const [supported] = useState(isSpeechSupported);

  const [status, setStatus] = useState("idle");
  const [voices, setVoices] = useState([]);
  const [selectedVoice, setSelectedVoice] = useState(null);
  const [rate, setRate] = useState(1);
  const [error, setError] = useState(null);

  const utteranceRef = useRef(null);

  useEffect(() => {
    if (!supported) return;

    const loadVoices = () => {
      const available = getAvailableVoices();

      setVoices(available);

      setSelectedVoice(current => {
        if (current && available.some(v =>
          v.voiceURI === current.voiceURI
        )) {
          return current;
        }

        return (
          available.find(v => v.lang === "en-IN") ||
          available.find(v => v.lang.startsWith("en")) ||
          available[0] ||
          null
        );
      });
    };

    loadVoices();

    window.speechSynthesis.addEventListener(
      "voiceschanged",
      loadVoices
    );

    return () => {
      window.speechSynthesis.removeEventListener(
        "voiceschanged",
        loadVoices
      );

      stopSpeech();
    };
  }, [supported]);

  const speak = useCallback((text, options = {}) => {
    if (!supported) {
      setError("Speech is not supported in this browser.");
      setStatus("error");
      return;
    }

    setError(null);
    setStatus("idle");

    try {
      const utterance = speakText(text, {
        lang: options.lang || "en-IN",
        voice: options.voice || selectedVoice,
        rate,
        onStart: () => {
          setStatus("speaking");
          options.onStart?.();
        },
        onEnd: () => {
          setStatus("completed");
          utteranceRef.current = null;
          options.onEnd?.();
        },
        onError: (event) => {
          if (event.error === "canceled" ||
              event.error === "interrupted") {
            return;
          }

          setError(event.error);
          setStatus("error");
          utteranceRef.current = null;
          options.onError?.(event);
        }
      });

      utteranceRef.current = utterance;
    } catch (err) {
      setError(err.message);
      setStatus("error");
    }
  }, [supported, selectedVoice, rate]);

  const pause = useCallback(() => {
    pauseSpeech();
    setStatus("paused");
  }, []);

  const resume = useCallback(() => {
    resumeSpeech();
    setStatus("speaking");
  }, []);

  const stop = useCallback(() => {
    stopSpeech();
    utteranceRef.current = null;
    setStatus("idle");
  }, []);

  return {
    supported,
    status,
    voices,
    selectedVoice,
    setSelectedVoice,
    rate,
    setRate,
    error,
    speak,
    pause,
    resume,
    stop
  };
}
