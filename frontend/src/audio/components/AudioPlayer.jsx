
import { useState, useEffect } from "react";
import useHybridSpeech from "../hooks/useHybridSpeech";

export default function AudioPlayer({
  text,
  language = "en-IN",
}) {
  const audio = useHybridSpeech();
  const [rate, setRate] = useState(1);

  // Stop previous audio when text or language changes.
  useEffect(() => {
    audio.stop();

    return () => {
      audio.stop();
    };
  }, [text, language]);

  const handlePlay = () => {
    if (!text) return;

    audio.speak({
      text,
      language,
      pace: rate,
    });
  };

  const languageNames = {
    "en-IN": "English",
    "hi-IN": "Hindi",
    "mr-IN": "Marathi",
  };

  return (
    <section aria-label="Audio explanation">
      <h3>
        Listen to explanation (
        {languageNames[language] || language})
      </h3>

      <p aria-live="polite">
        {audio.status === "loading" && "Generating audio..."}
        {audio.status === "speaking" && "Speaking..."}
        {audio.status === "paused" && "Paused"}
        {audio.status === "completed" && "Explanation completed"}
        {audio.status === "idle" && "Ready to play"}
        {audio.status === "error" && audio.error}
      </p>

      <div>
        <button
          onClick={handlePlay}
          disabled={!text || audio.status === "loading"}
        >
          Play
        </button>

        <button
          onClick={audio.pause}
          disabled={audio.status !== "speaking"}
        >
          Pause
        </button>

        <button
          onClick={audio.resume}
          disabled={audio.status !== "paused"}
        >
          Resume
        </button>

        <button
          onClick={audio.replay}
          disabled={!text}
        >
          Replay
        </button>

        <button onClick={audio.stop}>
          Stop
        </button>
      </div>

      <label htmlFor="speech-rate">
        Speech speed: {rate.toFixed(1)}x
      </label>

      <input
        id="speech-rate"
        type="range"
        min="0.5"
        max="1.5"
        step="0.1"
        value={rate}
        onChange={(event) =>
          setRate(Number(event.target.value))
        }
      />

      <p>
        Active engine: {audio.engine || "None"}
      </p>

      {audio.error && (
        <p role="alert" style={{ color: "red" }}>
          {audio.error}
        </p>
      )}
    </section>
  );
}
