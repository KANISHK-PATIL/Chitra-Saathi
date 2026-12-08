
const axios = require("axios");

const SARVAM_URL = "https://api.sarvam.ai/text-to-speech";

const SUPPORTED_LANGUAGES = {
  "en-IN": "aparna_en_edtech",
  "hi-IN": "aparna_hi_customer",
  "mr-IN": "soham_mr_narration"
};

async function generateSpeech({
  text,
  language = "en-IN",
  pace = 1
}) {
  if (!process.env.SARVAM_API_KEY) {
    throw new Error("Sarvam API key is not configured.");
  }

  if (typeof text !== "string" || !text.trim()) {
    throw new Error("Please provide text to convert.");
  }

  if (text.length > 2500) {
    throw new Error("Text must not exceed 2500 characters.");
  }

  const speaker = SUPPORTED_LANGUAGES[language];

  if (!speaker) {
    throw new Error("Unsupported language.");
  }

  if (!Number.isFinite(pace) || pace < 0.5 || pace > 2) {
    throw new Error("Speech pace must be between 0.5 and 2.");
  }

  try {
    const response = await axios.post(
      SARVAM_URL,
      {
        text: text.trim(),
        model: "bulbul:v4-flash",
        language_code: language,
        speaker,
        pace,
        output_audio_codec: "mp3"
      },
      {
        headers: {
          "api-subscription-key": process.env.SARVAM_API_KEY,
          "Content-Type": "application/json"
        },
        timeout: 60000
      }
    );

    const audio = response.data.audios?.[0];

    if (!audio) {
      throw new Error("Sarvam returned no audio.");
    }

    return {
      audio,
      contentType: "audio/mpeg",
      requestId: response.data.request_id,
      language,
      speaker
    };

  } catch (error) {
    console.error(
      "Sarvam TTS error:",
      error.response?.data || error.message
    );

    throw new Error("Unable to generate speech using Sarvam AI.");
  }
}

module.exports = { generateSpeech };
