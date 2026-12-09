
const API_URL = (
  import.meta.env.VITE_API_URL || ""
).replace(/\/$/, "");

const API_URL = API_BASE_URL
  ? `${API_BASE_URL}/api/audio/speak`
  : "/api/audio/speak";

export async function generateSarvamAudio({
  text,
  language = "en-IN",
  pace = 1
}) {
  if (!text || !text.trim()) {
    throw new Error("No explanation available.");
  }

  const response = await fetch(API_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      text,
      language,
      pace
    })
  });

  const result = await response.json();

  if (!response.ok || !result.success) {
    throw new Error(
      result.message || "Sarvam audio generation failed."
    );
  }

  const base64Audio = result.data.audio;

  // Convert Base64 into binary audio data
  const binaryString = atob(base64Audio);
  const bytes = new Uint8Array(binaryString.length);

  for (let i = 0; i < binaryString.length; i++) {
    bytes[i] = binaryString.charCodeAt(i);
  }

  const audioBlob = new Blob(
    [bytes],
    { type: result.data.contentType || "audio/mpeg" }
  );

  // Create a URL that the browser can play
  const audioUrl = URL.createObjectURL(audioBlob);

  return {
    audioUrl,
    language: result.data.language
  };
}

export function releaseSarvamAudio(audioUrl) {
  if (audioUrl) {
    URL.revokeObjectURL(audioUrl);
  }
}
