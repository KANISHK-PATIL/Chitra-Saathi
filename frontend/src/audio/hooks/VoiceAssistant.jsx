
import "./VoiceAssistant.css";
import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import useHybridSpeech from "./useHybridSpeech";

const LANGUAGES = {
  english: "en-IN",
  hindi: "hi-IN",
  marathi: "mr-IN",
};

function dispatchWindowEvent(name, detail) {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(name, { detail }));
  }
}

export default function VoiceAssistant({ onClose }) {
  const navigate = useNavigate();
  const location = useLocation();

  const { status, error, speak, stop, replay } = useHybridSpeech();

  const [language, setLanguage] = useState("en-IN");
  const [listening, setListening] = useState(false);
  const [message, setMessage] = useState("Voice assistant is ready.");

  const recognitionRef = useRef(null);
  const lastResponseRef = useRef("");
  const audioAnnouncedRef = useRef(false);

  const say = useCallback(
    async (text, selectedLanguage = language) => {
      lastResponseRef.current = text;
      setMessage(text);
      if (!audioAnnouncedRef.current) {
        audioAnnouncedRef.current = true;
        dispatchWindowEvent("chitra-audio-start");
      }

      await speak({
        text,
        language: selectedLanguage,
        pace: 1,
      });
    },
    [language, speak]
  );

  const handleCommand = useCallback(
    async (rawCommand) => {
      const command = rawCommand.toLowerCase().trim();

      setMessage(`You said: ${rawCommand}`);

      if (
        command.includes("stop speaking") ||
        command.includes("stop audio") ||
        command === "stop"
      ) {
        stop();
        setMessage("Speech stopped.");
        return;
      }

      if (
        /^(read( from the beginning| from start)?|next|previous|repeat|say again|pause|resume|play|speed up|faster|slow down|slower|quiz me|notes?|i have a doubt|i have doubt)\b/.test(command)
      ) {
        dispatchWindowEvent("chitra-voice-command", rawCommand);
        return;
      }

      if (
        command.includes("repeat") ||
        command.includes("say again")
      ) {
        if (lastResponseRef.current) {
          replay();
        } else {
          await say("Nothing to repeat.");
        }
        return;
      }

      if (
        command.includes("help") ||
        command.includes("commands")
      ) {
        await say(
          "You can say: go home, upload diagram, explore diagram, change language to Hindi, change language to Marathi. Shared page commands are: read from the beginning, next, previous, repeat, pause, resume, play, speed up, slow down, quiz me, notes, I have a doubt."
        );
        return;
      }

      if (
        command.includes("hindi") ||
        command.includes("हिंदी")
      ) {
        setLanguage(LANGUAGES.hindi);
        await say("हिंदी भाषा चुनी गई है।", LANGUAGES.hindi);
        return;
      }

      if (
        command.includes("marathi") ||
        command.includes("मराठी")
      ) {
        setLanguage(LANGUAGES.marathi);
        await say("मराठी भाषा निवडली आहे.", LANGUAGES.marathi);
        return;
      }

      if (command.includes("english")) {
        setLanguage(LANGUAGES.english);
        await say("English language selected.", LANGUAGES.english);
        return;
      }

      if (
        command.includes("go home") ||
        command.includes("home page")
      ) {
        navigate("/");
        await say("Opening home page.");
        return;
      }

      if (
        command.includes("upload") ||
        command.includes("select diagram")
      ) {
        navigate("/upload");
        await say(
          "Opening the upload page. You can now select your diagram."
        );
        return;
      }

      if (
        command.includes("explore") ||
        command.includes("open diagram")
      ) {
        navigate("/explore");
        await say("Opening diagram exploration.");
        return;
      }

      if (command.includes("go back") || command === "back") {
        if (location.pathname === "/") {
          await say("You are already on the home page.");
        } else {
          navigate(-1);
          await say("Going back.");
        }
        return;
      }

      const relayEvent = new CustomEvent("chitra-voice-command", {
        detail: rawCommand,
      });
      relayEvent.relayAcknowledgement = true;
      window.dispatchEvent(relayEvent);
      await say("Handled on this page.");
    },
    [navigate, location.pathname, say, stop, replay]
  );

  const startListening = useCallback(() => {
    const SpeechRecognition =
      window.SpeechRecognition ||
      window.webkitSpeechRecognition;

    if (!SpeechRecognition) {
      setMessage(
        "Speech recognition is not supported in this browser. Please use Chrome or Edge."
      );
      return;
    }

    recognitionRef.current?.stop();

    const recognition = new SpeechRecognition();

    recognition.lang = language;
    recognition.continuous = false;
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;

    recognition.onstart = () => {
      setListening(true);
      setMessage("Listening. Please speak your command.");
    };

    recognition.onresult = async (event) => {
      const transcript = event.results[0][0].transcript;
      await handleCommand(transcript);
    };

    recognition.onerror = (event) => {
      setListening(false);

      if (event.error === "not-allowed") {
        setMessage(
          "Microphone permission denied. Please allow microphone access."
        );
      } else if (event.error !== "no-speech") {
        setMessage(`Speech recognition error: ${event.error}`);
      }
    };

    recognition.onend = () => {
      setListening(false);
      if (recognitionRef.current === recognition) {
        recognitionRef.current = null;
        dispatchWindowEvent("chitra-microphone-stop", {
          owner: "navbar-assistant",
        });
      }
    };

    recognitionRef.current = recognition;

    try {
      dispatchWindowEvent("chitra-microphone-start", {
        owner: "navbar-assistant",
      });
      recognition.start();
    } catch {
      recognitionRef.current = null;
      dispatchWindowEvent("chitra-microphone-stop", {
        owner: "navbar-assistant",
      });
      setListening(false);
      setMessage("Unable to start the microphone.");
    }
  }, [language, handleCommand]);

  useEffect(() => {
    if (status === "loading" || status === "speaking") {
      if (!audioAnnouncedRef.current) {
        audioAnnouncedRef.current = true;
        dispatchWindowEvent("chitra-audio-start");
      }
    } else if (audioAnnouncedRef.current) {
      audioAnnouncedRef.current = false;
      dispatchWindowEvent("chitra-audio-stop");
    }
  }, [status]);

  useEffect(() => {
    const onMicrophoneStart = (event) => {
      if (event.detail?.owner === "navbar-assistant") return;
      const recognition = recognitionRef.current;
      if (!recognition) return;
      try {
        recognition.abort();
      } catch {
        // Recognition may already have stopped.
      }
    };
    const onAudioStart = () => {
      const recognition = recognitionRef.current;
      if (!recognition) return;
      try {
        recognition.abort();
      } catch {
        // Recognition may already have stopped.
      }
    };
    window.addEventListener("chitra-microphone-start", onMicrophoneStart);
    window.addEventListener("chitra-audio-start", onAudioStart);
    return () => {
      window.removeEventListener("chitra-microphone-start", onMicrophoneStart);
      window.removeEventListener("chitra-audio-start", onAudioStart);
      const recognitionRefForCleanup = recognitionRef;
      const recognition = recognitionRefForCleanup.current;
      recognitionRefForCleanup.current = null;
      try {
        recognition?.abort();
      } catch {
        // Recognition may already have stopped.
      }
      if (recognition) {
        dispatchWindowEvent("chitra-microphone-stop", {
          owner: "navbar-assistant",
        });
      }
      const audioAnnouncedRefForCleanup = audioAnnouncedRef;
      if (audioAnnouncedRefForCleanup.current) {
        audioAnnouncedRefForCleanup.current = false;
        dispatchWindowEvent("chitra-audio-stop");
      }
      stop();
    };
  }, [stop]);

  return (
    <section
      className="voice-assistant-panel"
      aria-label="Chitra Saathi voice assistant"
    >
      <div className="voice-assistant-heading">
        <div>
          <span>CHITRA SAATHI</span>
          <h2>Voice Assistant</h2>
        </div>

        <button
          type="button"
          className="voice-close-button"
          onClick={onClose}
          aria-label="Close voice assistant"
        >
          ×
        </button>
      </div>

      <p aria-live="polite" role="status">
        {message}
      </p>

      <p className="voice-status">
        {listening
          ? "Microphone is listening..."
          : status === "speaking"
            ? "Assistant is speaking..."
            : "Assistant is ready."}
      </p>

      <button
        type="button"
        className="voice-speak-button"
        onClick={startListening}
        disabled={listening}
      >
        {listening ? "Listening..." : "Start speaking"}
      </button>

      <button
        type="button"
        className="voice-stop-button"
        onClick={stop}
      >
        Stop audio
      </button>

      {error && (
        <p role="alert" className="voice-error">
          {error}
        </p>
      )}
    </section>
  );
}
