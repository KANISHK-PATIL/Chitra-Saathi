
import { useState, useEffect, useRef, useCallback } from "react";
import useHybridSpeech from "../hooks/useHybridSpeech";

export default function AudioPlayer({
  text,
  language = "en-IN",
}) {
  const audio = useHybridSpeech();
  const stopAudio = audio.stop;
  const [rate, setRate] = useState(1);
  const audioActiveRef = useRef(false);

  const announceAudioStart = useCallback(() => {
    if (audioActiveRef.current) return;
    audioActiveRef.current = true;
    window.dispatchEvent(new CustomEvent("chitra-audio-start"));
  }, []);

  const announceAudioStop = useCallback(() => {
    if (!audioActiveRef.current) return;
    audioActiveRef.current = false;
    window.dispatchEvent(new CustomEvent("chitra-audio-stop"));
  }, []);

  // Stop previous audio when text or language changes.
  useEffect(() => {
    stopAudio();

    return () => {
      stopAudio();
      announceAudioStop();
    };
  }, [text, language, stopAudio, announceAudioStop]);

  useEffect(() => {
    if (audio.status === "loading" || audio.status === "speaking") {
      announceAudioStart();
    } else {
      announceAudioStop();
    }
  }, [audio.status, announceAudioStart, announceAudioStop]);

  useEffect(() => () => {
    announceAudioStop();
  }, [announceAudioStop]);

  const handlePlay = () => {
    if (!text) return;

    announceAudioStart();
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

  const engineName = audio.engine === "browser"
    ? "Browser voice"
    : audio.engine === "sarvam"
      ? "Sarvam"
      : null;

  return (
    <section className="audio-panel" aria-label="Audio explanation">
      <h3>Listen to explanation</h3>
      <p>{languageNames[language] || language}</p>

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

      {audio.status === "speaking" && engineName && (
        <p>Active engine: {engineName}</p>
      )}

      {audio.error && (
        <p role="alert" style={{ color: "red" }}>
          {audio.error}
        </p>
      )}

      <label htmlFor="speech-rate">Speed</label>
      <select
        id="speech-rate"
        value={rate}
        onChange={(event) => setRate(Number(event.target.value))}
      >
        {[0.75, 1, 1.25, 1.5, 2].map((speed) => (
          <option key={speed} value={speed}>{speed}x</option>
        ))}
      </select>
    </section>
  );
}
