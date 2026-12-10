
import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import useHybridSpeech from "./useHybridSpeech";

const LANGUAGES = {
  english: "en-IN",
  hindi: "hi-IN",
  marathi: "mr-IN",
};

export default function VoiceAssistant({ onClose }) {
  const navigate = useNavigate();
  const location = useLocation();

  const {
    status,
    error,
    speak,
    stop,
    replay,
  } = useHybridSpeech();

  const [language, setLanguage] = useState("en-IN");
  const [listening, setListening] = useState(false);
  const [message, setMessage] = useState(
    "Voice assistant is ready."
  );

  const recognitionRef = useRef(null);
  const lastResponseRef = useRef("");

  const say = useCallback(
    async (text, selectedLanguage = language) => {
      lastResponseRef.current = text;
      setMessage(text);

      await speak({
        text,
        language: selectedLanguage,
        pace: 1,
      });
    },
    [language, speak]
  );

  const stopListening = useCallback(() => {
    if (recognitionRef.current) {
      recognitionRef.current.stop();
      recognitionRef.current = null;
    }

    setListening(false);
  }, []);

  const handleCommand = useCallback(
    async (rawCommand) => {
      const command = rawCommand.toLowerCase().trim();

      setMessage(`You said: ${rawCommand}`);

      // STOP SPEAKING
      if (
        command.includes("stop speaking") ||
        command.includes("stop audio") ||
        command === "stop"
      ) {
        stop();
        setMessage("Speech stopped.");
        return;
      }

      // REPEAT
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

      // HELP
      if (
        command.includes("help") ||
        command.includes("commands")
      ) {
        await say(
          "You can say: go home, upload diagram, explore diagram, change language to Hindi, change language to Marathi, repeat, or stop."
        );
        return;
      }

      // LANGUAGE CHANGE
      if (
        command.includes("hindi") ||
        command.includes("हिंदी")
      ) {
        setLanguage(LANGUAGES.hindi);
        await say(
          "हिंदी भाषा चुनी गई है।",
          LANGUAGES.hindi
        );
        return;
      }

      if (
        command.includes("marathi") ||
        command.includes("मराठी")
      ) {
        setLanguage(LANGUAGES.marathi);
        await say(
          "मराठी भाषा निवडली आहे.",
          LANGUAGES.marathi
        );
        return;
      }

      if (command.includes("english")) {
        setLanguage(LANGUAGES.english);
        await say(
          "English language selected.",
          LANGUAGES.english
        );
        return;
      }

      // NAVIGATION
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

      if (command.includes("go back") || command.includes("back")) {
        if (location.pathname === "/") {
          await say("You are already on the home page.");
        } else {
          navigate(-1);
          await say("Going back.");
        }
        return;
      }

      await say(
        "Sorry, I did not understand that command. Say help to hear the available commands."
      );
    },
    [navigate, location.pathname, language, say, stop, replay]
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

    // Stop any previous recognition session.
    if (recognitionRef.current) {
      recognitionRef.current.stop();
    }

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
      const transcript =
        event.results[0][0].transcript;

      await handleCommand(transcript);
    };

    recognition.onerror = (event) => {
      setListening(false);

      if (event.error === "not-allowed") {
        setMessage(
          "Microphone permission denied. Please allow microphone access."
        );
      } else if (event.error !== "no-speech") {
        setMessage(
          `Speech recognition error: ${event.error}`
        );
      }
    };

    recognition.onend = () => {
      setListening(false);
      recognitionRef.current = null;
    };

    recognitionRef.current = recognition;

    try {
      recognition.start();
    } catch (err) {
      setListening(false);
      setMessage("Unable to start the microphone.");
    }
  }, [language, handleCommand]);

  useEffect(() => {
    return () => {
      recognitionRef.current?.stop();
      stop();
    };
  }, [stop]);

  return (
    <section
      aria-label="Chitra Saathi voice assistant"
      style={{
        position: "fixed",
        right: "20px",
        bottom: "20px",
        zIndex: 9999,
        width: "min(320px, calc(100vw - 40px))",
        padding: "16px",
        borderRadius: "16px",
        background: "#241b25",
        color: "#ffffff",
        boxShadow: "0 4px 20px rgba(0,0,0,0.25)",
      }}
    >
      <h2 style={{ margin: "0 0 8px", fontSize: "18px" }}>
        Chitra Saathi Assistant
      </h2>

      <p aria-live="polite" role="status">
        {message}
      </p>

      <p style={{ fontSize: "13px" }}>
        {listening
          ? "Microphone is listening..."
          : status === "speaking"
            ? "Assistant is speaking..."
            : "Assistant is ready."}
      </p>

      <button
        type="button"
        onClick={startListening}
        disabled={listening}
        aria-label="Start voice command"
        style={{
          width: "100%",
          padding: "14px",
          borderRadius: "10px",
          border: "none",
          cursor: listening ? "default" : "pointer",
          background: listening ? "#777" : "#7c3aed",
          color: "white",
          fontSize: "16px",
          fontWeight: "bold",
        }}
      >
        {listening ? "Listening..." : "Speak"}
      </button>

      <button
        type="button"
        onClick={stop}
        style={{
          width: "100%",
          marginTop: "8px",
          padding: "10px",
          borderRadius: "10px",
          border: "1px solid #aaa",
          background: "transparent",
          color: "white",
          cursor: "pointer",
        }}
      >
        Stop audio
      </button>

      {error && (
        <p role="alert" style={{ color: "#ffaaaa" }}>
          {error}
        </p>
      )}
    </section>
  );
}
