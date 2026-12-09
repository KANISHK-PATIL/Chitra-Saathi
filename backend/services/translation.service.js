
const axios = require("axios");

const SARVAM_TRANSLATE_URL = "https://api.sarvam.ai/translate";

// Translate English text into the selected language
async function translateText(input, targetLanguageCode) {
  const response = await axios.post(
    SARVAM_TRANSLATE_URL,
    {
      input: input,
      source_language_code: "en-IN",
      target_language_code: targetLanguageCode,
      model: "sarvam-translate:v1"
    },
    {
      headers: {
        "api-subscription-key": process.env.SARVAM_API_KEY,
        "Content-Type": "application/json"
      }
    }
  );

  return response.data.translated_text;
}

module.exports = { translateText };
