

require("dotenv").config();

const express = require("express");
const cors = require("cors");
const helmet = require("helmet");

const audioRoutes = require("./routes/audio.routes");
const translationRoutes = require("./routes/translationRoutes");

const app = express();

// Security middleware
app.use(helmet());


// Allow requests from your Vite frontend
app.use(
  cors({
    origin: process.env.CLIENT_URL || "http://localhost:5173"
  })
);

// Parse JSON request bodies
app.use(express.json({ limit: "1mb" }));

// Health check
app.get("/api/health", (req, res) => {
  res.json({
    success: true,
    message: "Chitra Saathi backend is running!"
  });
});

app.use("/api/audio", audioRoutes);
app.use("/api/translation", translationRoutes);

// Start server
const PORT = process.env.PORT || 5000;

app.listen(PORT, () => {
  console.log(`Backend running on http://localhost:${PORT}`);
});

