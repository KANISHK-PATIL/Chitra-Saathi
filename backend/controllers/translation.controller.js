
const { translateText } = require("../services/translation.service");

async function translate(req, res) {
  try {
    const { text, targetLanguage } = req.body;

    // Check whether required fields are provided
    if (!text || !targetLanguage) {
      return res.status(400).json({
        success: false,
        message: "Text and target language are required."
      });
    }

    // Map frontend language choices to Sarvam language codes
    const languageCodes = {
      english: "en-IN",
      hindi: "hi-IN",
      marathi: "mr-IN"
    };

    const targetLanguageCode = languageCodes[targetLanguage.toLowerCase()];

    if (!targetLanguageCode) {
      return res.status(400).json({
        success: false,
        message: "Unsupported target language."
      });
    }

    // Translate the text
    const translatedText = await translateText(text, targetLanguageCode);

    return res.json({
      success: true,
      originalText: text,
      translatedText: translatedText,
      targetLanguage: targetLanguage
    });

  } catch (error) {
    console.error("Translation error:", error.response?.data || error.message);

    return res.status(500).json({
      success: false,
      message: "Translation failed. Please try again."
    });
  }
}

module.exports = { translate };
