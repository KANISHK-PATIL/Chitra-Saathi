
import useSpeechSynthesis from "../hooks/useSpeechSynthesis";
import VoiceSelector from "./VoiceSelector";

export default function AudioPlayer({ text }) {
  const {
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
  } = useSpeechSynthesis();

  if (!supported) {
    return <p>Your browser does not support audio explanations.</p>;
  }

  return (
    <section aria-label="Audio explanation">

      <h3>Listen to explanation</h3>

      <p aria-live="polite">
        {status === "speaking" && "Speaking..."}
        {status === "paused" && "Paused"}
        {status === "completed" && "Explanation completed"}
        {status === "idle" && "Ready to play"}
        {status === "error" && error}
      </p>

      <div>
        <button onClick={() => speak(text)}>
          Play
        </button>

        <button
          onClick={pause}
          disabled={status !== "speaking"}
        >
          Pause
        </button>

        <button
          onClick={resume}
          disabled={status !== "paused"}
        >
          Resume
        </button>

        <button onClick={() => speak(text)}>
          Replay
        </button>

        <button onClick={stop}>
          Stop
        </button>
      </div>

      <VoiceSelector
        voices={voices}
        selectedVoice={selectedVoice}
        onVoiceChange={setSelectedVoice}
      />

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
        onChange={e => setRate(Number(e.target.value))}
      />

    </section>
  );
}
