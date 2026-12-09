
import { useState, useEffect } from "react";
import useHybridSpeech from "../hooks/useHybridSpeech";

export default function AudioPlayer({ text }) {
  const audio = useHybridSpeech();

  const [language, setLanguage] = useState("en-IN");
  const [rate, setRate] = useState(1);

  // Stop old audio when explanation or language changes
  useEffect(() => {
    audio.stop();
  }, [text, language]);

  const handlePlay = () => {
    audio.speak({
      text,
      language,
      pace: rate
    });
  };

  return (
    <section aria-label="Audio explanation">
      <h3>Listen to explanation</h3>

      <label htmlFor="audio-language">
        Select language:
      </label>

      <select
        id="audio-language"
        value={language}
        onChange={(e) => setLanguage(e.target.value)}
      >
        <option value="en-IN">English</option>
        <option value="hi-IN">Hindi</option>
        <option value="mr-IN">Marathi</option>
      </select>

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
        onChange={(e) => setRate(Number(e.target.value))}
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
