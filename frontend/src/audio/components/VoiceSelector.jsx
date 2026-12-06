
export default function VoiceSelector({
  voices,
  selectedVoice,
  onVoiceChange
}) {
  return (
    <div>
      <label htmlFor="voice-select">
        Select voice
      </label>

      <select
        id="voice-select"
        value={selectedVoice?.voiceURI || ""}
        onChange={(e) => {
          const voice = voices.find(
            v => v.voiceURI === e.target.value
          );

          onVoiceChange(voice || null);
        }}
      >
        {voices.map(voice => (
          <option
            key={voice.voiceURI}
            value={voice.voiceURI}
          >
            {voice.name} ({voice.lang})
          </option>
        ))}
      </select>
    </div>
  );
}
