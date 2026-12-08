
const express = require("express");
const { generateAudio } = require("../controllers/audio.controller");

const router = express.Router();

// Generate speech using Sarvam AI
router.post("/speak", generateAudio);

module.exports = router;
