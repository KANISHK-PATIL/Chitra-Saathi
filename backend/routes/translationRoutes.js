
const express = require("express");
const { translate } = require("../controllers/translation.controller");

const router = express.Router();

// Translation endpoint
router.post("/", translate);

module.exports = router;
