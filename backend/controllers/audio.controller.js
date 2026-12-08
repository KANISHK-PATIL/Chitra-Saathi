
const { generateSpeech } = require("../services/sarvamTts.service");

async function generateAudio(req, res) {
  try {
    const {
      text,
      language = "en-IN",
      pace = 1
    } = req.body;

    const result = await generateSpeech({
      text,
      language,
      pace
    });

    return res.status(200).json({
      success: true,
      message: "Audio generated successfully",
      data: {
        audio: result.audio,
        contentType: result.contentType,
        language: result.language,
        speaker: result.speaker
      }
    });

  } catch (error) {
    console.error("Audio controller error:", error.message);

    return res.status(502).json({
      success: false,
      message: error.message || "Audio generation failed"
    });
  }
}

module.exports = { generateAudio };
